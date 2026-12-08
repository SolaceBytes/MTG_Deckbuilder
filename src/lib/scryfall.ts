// Small Scryfall API client (https://scryfall.com/docs/api).
// Scryfall asks for 50–100 ms between requests; all calls go through a queue.

import type { Card, CardFace, Color } from './types';

const API = 'https://api.scryfall.com';
const MIN_GAP_MS = 110;

let last = 0;
let chain: Promise<unknown> = Promise.resolve();

function throttle<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = last + MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    return fn();
  });
  chain = run.catch(() => undefined);
  return run;
}

export class ScryfallError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function get<T>(path: string, init?: RequestInit): Promise<T> {
  return throttle(async () => {
    const res = await fetch(path.startsWith('http') ? path : API + path, {
      ...init,
      headers: { Accept: 'application/json', ...(init?.headers ?? {}) },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new ScryfallError(body?.details ?? `Scryfall error ${res.status}`, res.status);
    return body as T;
  });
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
  const q = new URLSearchParams({ fuzzy: name });
  if (set) q.set('set', set);
  return toCard(await get(`/cards/named?${q}`));
}

export async function cardBySetNumber(set: string, number: string, lang?: string): Promise<Card> {
  const path = `/cards/${encodeURIComponent(set.toLowerCase())}/${encodeURIComponent(number)}`;
  return toCard(await get(lang && lang !== 'en' ? `${path}/${lang}` : path));
}

export async function cardById(id: string): Promise<Card> {
  return toCard(await get(`/cards/${id}`));
}

export async function autocomplete(q: string): Promise<string[]> {
  if (q.trim().length < 2) return [];
  const res = await get<{ data: string[] }>(`/cards/autocomplete?q=${encodeURIComponent(q)}`);
  return res.data;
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

/** Batch lookup (max 75 identifiers per request; this chunks for you). */
export async function collection(
  identifiers: Array<{ id?: string; name?: string; set?: string; collector_number?: string }>,
): Promise<{ found: Card[]; notFound: typeof identifiers }> {
  const found: Card[] = [];
  const notFound: typeof identifiers = [];
  for (let i = 0; i < identifiers.length; i += 75) {
    const chunk = identifiers.slice(i, i + 75);
    const res = await get<{ data: unknown[]; not_found: typeof identifiers }>('/cards/collection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifiers: chunk }),
    });
    found.push(...res.data.map(toCard));
    notFound.push(...res.not_found);
  }
  return { found, notFound };
}
