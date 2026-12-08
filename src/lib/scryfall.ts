// Small Scryfall API client (https://scryfall.com/docs/api).
//
// Rate limits: Scryfall allows ~10 requests/second in general, but the heavy
// endpoints (/cards/search, /cards/named, /cards/collection, /cards/random) are
// limited to about 2 requests/second. Going over returns HTTP 429, and the
// browser often reports that only as "Failed to fetch". So every call goes
// through one queue with a per-endpoint gap, and 429s / network errors are retried.

import type { Card, CardFace, Color } from './types';

const API = 'https://api.scryfall.com';

/** Gaps between requests in ms. Exported so tests can set them to 0. */
export const pacing = { fastGapMs: 110, slowGapMs: 550, retryBaseMs: 1000, maxRetries: 3 };

const SLOW = /\/cards\/(search|named|collection|random)\b/;

let last = 0;
let chain: Promise<unknown> = Promise.resolve();

function throttle<T>(path: string, fn: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const gap = SLOW.test(path) ? pacing.slowGapMs : pacing.fastGapMs;
    const wait = last + gap - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      return await fn();
    } finally {
      last = Date.now();
    }
  });
  chain = run.catch(() => undefined);
  return run;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class ScryfallError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function get<T>(path: string, init?: RequestInit): Promise<T> {
  const url = path.startsWith('http') ? path : API + path;
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await throttle(url, () =>
        fetch(url, { ...init, headers: { Accept: 'application/json', ...(init?.headers ?? {}) } }),
      );
    } catch {
      // Network failure, CORS-blocked error response or rate-limit rejection: back off and retry.
      if (attempt < pacing.maxRetries) {
        await sleep(pacing.retryBaseMs * 2 ** attempt);
        continue;
      }
      throw new ScryfallError(
        "Couldn't reach Scryfall (the card database). Check your connection and try again in a minute.",
        0,
      );
    }
    if (res.status === 429 && attempt < pacing.maxRetries) {
      const retryAfter = Number(res.headers.get('Retry-After')) * 1000;
      await sleep(retryAfter > 0 ? retryAfter : pacing.retryBaseMs * 2 ** attempt);
      continue;
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = res.status === 429 ? 'Scryfall is rate-limiting requests. Wait a minute and try again.' : body?.details;
      throw new ScryfallError(msg ?? `Scryfall error ${res.status}`, res.status);
    }
    return body as T;
  }
}

// ---------------------------------------------------------------------------
// Card names with faces: "Delver of Secrets // Insectile Aberration"

/** Splits "A // B" (or "A / B", "A//B") into its face names. A plain name returns [name]. */
export function faceNames(name: string): string[] {
  const parts = name
    .split(/\s*\/{1,3}\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length ? parts : [name.trim()];
}

/** True when `query` (possibly "A // B", or just one face) matches a card name or one of its faces. */
export function nameMatches(cardName: string, query: string): boolean {
  const name = cardName.toLowerCase();
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (name.includes(q)) return true;
  return faceNames(q).some((part) => part.length >= 2 && name.includes(part));
}

/** True when `a` and `b` name the same card, allowing either to be a single face name. */
export function sameCardName(a: string, b: string): boolean {
  const fa = faceNames(a.toLowerCase());
  const fb = faceNames(b.toLowerCase());
  return a.toLowerCase() === b.toLowerCase() || fa.some((x) => fb.includes(x));
}

// ---------------------------------------------------------------------------
// Raw → Card

/* eslint-disable @typescript-eslint/no-explicit-any */
export function toCard(raw: any): Card {
  const faces: CardFace[] | undefined = raw.card_faces?.map((f: any) => ({
    name: f.name,
    mana_cost: f.mana_cost,
    type_line: f.type_line,
    oracle_text: f.oracle_text,
    image: f.image_uris?.normal,
  }));
  const img = raw.image_uris ?? raw.card_faces?.[0]?.image_uris;
  const oracle =
    raw.oracle_text ?? faces?.map((f) => f.oracle_text ?? '').join('\n//\n') ?? '';
  const mana = raw.mana_cost ?? faces?.map((f) => f.mana_cost ?? '').filter(Boolean).join(' // ') ?? '';
  return {
    id: raw.id,
    oracle_id: raw.oracle_id ?? raw.card_faces?.[0]?.oracle_id ?? raw.id,
    name: raw.name,
    set: raw.set,
    set_name: raw.set_name,
    collector_number: raw.collector_number,
    lang: raw.lang ?? 'en',
    mana_cost: mana,
    cmc: raw.cmc ?? 0,
    type_line: raw.type_line ?? faces?.map((f) => f.type_line).join(' // ') ?? '',
    oracle_text: oracle,
    colors: (raw.colors ?? raw.card_faces?.[0]?.colors ?? []) as Color[],
    color_identity: (raw.color_identity ?? []) as Color[],
    keywords: raw.keywords ?? [],
    legal_commander: raw.legalities?.commander === 'legal',
    edhrec_rank: raw.edhrec_rank ?? undefined,
    game_changer: Boolean(raw.game_changer),
    games: raw.games ?? [],
    rarity: raw.rarity,
    image: img?.normal,
    image_small: img?.small,
    faces,
    prices: { usd: raw.prices?.usd ?? null, usd_foil: raw.prices?.usd_foil ?? null },
    produced_mana: raw.produced_mana,
    fetched_at: Date.now(),
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ---------------------------------------------------------------------------
// Endpoints

export async function cardByName(name: string, set?: string): Promise<Card> {
  // For "A // B", look up one face (front first, then back): Scryfall matches either face name.
  const candidates = faceNames(name);
  let lastErr: unknown;
  for (const candidate of candidates) {
    const q = new URLSearchParams({ fuzzy: candidate });
    if (set) q.set('set', set);
    try {
      return toCard(await get(`/cards/named?${q}`));
    } catch (e) {
      lastErr = e;
      if (!(e instanceof ScryfallError) || e.status === 0 || e.status === 429) throw e; // network trouble: don't keep trying
    }
  }
  throw lastErr;
}

export async function cardBySetNumber(set: string, number: string, lang?: string): Promise<Card> {
  const path = `/cards/${encodeURIComponent(set.toLowerCase())}/${encodeURIComponent(number)}`;
  return toCard(await get(lang && lang !== 'en' ? `${path}/${lang}` : path));
}

export async function cardById(id: string): Promise<Card> {
  return toCard(await get(`/cards/${id}`));
}

export async function autocomplete(q: string): Promise<string[]> {
  // "Delver of Secrets // Insect…" → autocomplete one face at a time.
  for (const part of faceNames(q)) {
    if (part.length < 2) continue;
    const res = await get<{ data: string[] }>(`/cards/autocomplete?q=${encodeURIComponent(part)}`);
    if (res.data.length) return res.data;
  }
  return [];
}

interface SearchPage {
  data: unknown[];
  has_more: boolean;
  next_page?: string;
  total_cards: number;
}

/** Scryfall full-text search. Returns [] (not an error) when nothing matches. */
export async function search(
  query: string,
  opts: { order?: string; unique?: 'cards' | 'prints' | 'art'; maxPages?: number } = {},
): Promise<Card[]> {
  const q = new URLSearchParams({ q: query, order: opts.order ?? 'edhrec', unique: opts.unique ?? 'cards' });
  const out: Card[] = [];
  let url: string | undefined = `/cards/search?${q}`;
  let pages = 0;
  try {
    while (url && pages < (opts.maxPages ?? 1)) {
      const page: SearchPage = await get<SearchPage>(url);
      out.push(...page.data.map(toCard));
      url = page.has_more ? page.next_page : undefined;
      pages++;
    }
  } catch (e) {
    if (e instanceof ScryfallError && e.status === 404) return out;
    throw e;
  }
  return out;
}

/** Every printing of a card, newest first (for the "which printing?" picker). */
export function printings(oracleId: string): Promise<Card[]> {
  return search(`oracleid:${oracleId}`, { unique: 'prints', order: 'released', maxPages: 2 });
}

export type Identifier = {
  id?: string;
  name?: string;
  set?: string;
  collector_number?: string;
  /** Not sent to Scryfall: name to fall back on if the exact lookup misses (e.g. unknown set code). */
  fallbackName?: string;
};

/** Does `card` satisfy this /cards/collection identifier? */
export function matchesIdentifier(card: Card, idf: Identifier): boolean {
  if (idf.id) return card.id === idf.id;
  if (idf.set && idf.collector_number)
    return card.set === idf.set.toLowerCase() && card.collector_number.toLowerCase() === idf.collector_number.toLowerCase();
  return Boolean(idf.name) && sameCardName(card.name, idf.name!) && (!idf.set || card.set === idf.set.toLowerCase());
}

/** Scryfall wants one face name for double-faced/split cards; send the front face. */
function normalizeIdentifier({ fallbackName: _unused, ...idf }: Identifier): Identifier {
  void _unused;
  return idf.name && /\//.test(idf.name) ? { ...idf, name: faceNames(idf.name)[0] } : idf;
}

/**
 * Looks up many cards. Returns one result per identifier, in the same order
 * (undefined when not found). Requests go 75 at a time; cards Scryfall can't
 * match exactly are retried by name (fuzzy, either face), so typos, back-face
 * names and unknown set codes still resolve. One failing batch doesn't lose the rest.
 */
export async function lookupMany(
  identifiers: Identifier[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ cards: Array<Card | undefined>; errors: string[] }> {
  const cards: Array<Card | undefined> = new Array(identifiers.length).fill(undefined);
  const errors: string[] = [];
  const sent = identifiers.map(normalizeIdentifier);

  for (let i = 0; i < sent.length; i += 75) {
    const chunk = sent.slice(i, i + 75);
    try {
      const res = await get<{ data: unknown[] }>('/cards/collection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifiers: chunk }),
      });
      const found = res.data.map(toCard);
      chunk.forEach((idf, j) => {
        const k = found.findIndex((c) => matchesIdentifier(c, idf));
        if (k >= 0) cards[i + j] = found.splice(k, 1)[0];
      });
    } catch (e) {
      errors.push((e as Error).message);
    }
    onProgress?.(Math.min(i + 75, sent.length), sent.length);
  }

  // Second pass: fuzzy name lookup for anything still missing (deduplicated).
  const retried = new Map<string, Card | undefined>();
  for (let i = 0; i < identifiers.length; i++) {
    const { name: exactName, fallbackName, set } = identifiers[i];
    const name = exactName ?? fallbackName;
    if (cards[i] || !name) continue;
    const key = `${name.toLowerCase()}|${set ?? ''}`;
    if (!retried.has(key)) {
      try {
        // Same set first (keeps the printing), then any printing.
        retried.set(key, await cardByName(name, set).catch((e) => (set && e instanceof ScryfallError && e.status === 404 ? cardByName(name) : Promise.reject(e))));
      } catch (e) {
        retried.set(key, undefined);
        if (e instanceof ScryfallError && (e.status === 0 || e.status === 429)) {
          errors.push(e.message);
          break; // connection trouble: stop retrying, keep what we have
        }
      }
    }
    cards[i] = retried.get(key);
  }
  return { cards, errors: [...new Set(errors)] };
}
