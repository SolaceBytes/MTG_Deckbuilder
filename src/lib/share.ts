// Deck sharing payload.
//
// Two kinds of links use this same format:
//   1. "Link with the deck inside": the payload is compressed into the URL itself
//      (#/view?d=…). No account or server needed.
//   2. Short links (#/s/<slug>): the payload is stored in Supabase (needs an account).
//
// Payloads come from strangers, so parseShareData() validates everything strictly
// and drops anything unexpected. Only card names, Scryfall ids, quantities and
// categories are shared: never collection contents or account details.

import type { Board, Bracket, Deck, DeckCard } from './types';

export interface ShareCard {
  n: string; // name
  q: number; // quantity
  b: 'c' | 'm' | 'y'; // board: commander / main / maybe
  c?: string; // category
  id?: string; // Scryfall printing id
}

export interface ShareData {
  v: 1;
  name: string;
  bracket?: Bracket;
  themes?: string[];
  notes?: string;
  cards: ShareCard[];
}

const BOARD_TO: Record<Board, ShareCard['b']> = { commander: 'c', main: 'm', maybe: 'y' };
const BOARD_FROM: Record<ShareCard['b'], Board> = { c: 'commander', m: 'main', y: 'maybe' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const LIMITS = { cards: 400, name: 120, cardName: 200, category: 60, notes: 4000, themes: 13, payloadChars: 60000 };

export function toShareData(deck: Deck): ShareData {
  return {
    v: 1,
    name: deck.name.slice(0, LIMITS.name),
    bracket: deck.bracket,
    themes: deck.themes?.slice(0, LIMITS.themes),
    notes: deck.notes?.slice(0, LIMITS.notes) || undefined,
    cards: deck.cards.slice(0, LIMITS.cards).map((c) => ({
      n: c.name,
      q: c.quantity,
      b: BOARD_TO[c.board],
      c: c.category,
      id: UUID.test(c.cardId) ? c.cardId : undefined,
    })),
  };
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : undefined);

/** Validates untrusted share data. Throws with a friendly message when it's unusable. */
export function parseShareData(raw: unknown): ShareData {
  if (!raw || typeof raw !== 'object') throw new Error('This share link is damaged.');
  const o = raw as Record<string, unknown>;
  if (o.v !== 1) throw new Error('This share link was made by a newer version of the app.');
  const name = str(o.name, LIMITS.name) ?? 'Shared deck';
  if (!Array.isArray(o.cards) || o.cards.length === 0) throw new Error('This shared deck has no cards.');
  const cards: ShareCard[] = [];
  for (const x of o.cards.slice(0, LIMITS.cards)) {
    if (!x || typeof x !== 'object') continue;
    const c = x as Record<string, unknown>;
    const n = str(c.n, LIMITS.cardName);
    const q = typeof c.q === 'number' && Number.isInteger(c.q) && c.q >= 1 && c.q <= 99 ? c.q : undefined;
    const b = c.b === 'c' || c.b === 'm' || c.b === 'y' ? c.b : undefined;
    if (!n || !q || !b) continue;
    cards.push({
      n,
      q,
      b,
      c: str(c.c, LIMITS.category),
      id: typeof c.id === 'string' && UUID.test(c.id) ? c.id : undefined,
    });
  }
  if (!cards.length) throw new Error('This shared deck has no readable cards.');
  const bracket = typeof o.bracket === 'number' && [1, 2, 3, 4, 5].includes(o.bracket) ? (o.bracket as Bracket) : undefined;
  const themes = Array.isArray(o.themes) ? o.themes.filter((t): t is string => typeof t === 'string' && /^[a-z]{2,20}$/.test(t)).slice(0, LIMITS.themes) : undefined;
  return { v: 1, name, bracket, themes, notes: str(o.notes, LIMITS.notes), cards };
}

export function shareCardsToDeckCards(cards: ShareCard[], owned: Set<string>): DeckCard[] {
  return cards.map((c) => ({
    cardId: c.id ?? `basic:${c.n}`,
    name: c.n,
    quantity: c.q,
    board: BOARD_FROM[c.b],
    category: c.c ?? (c.b === 'c' ? 'Commander' : undefined),
    missing: owned.has(c.n) || /^(Plains|Island|Swamp|Mountain|Forest|Wastes)$/.test(c.n) ? undefined : true,
  }));
}

// ---------------------------------------------------------------------------
// URL encoding: JSON → deflate → base64url

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('This share link is damaged.');
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function encodeShare(data: ShareData): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(data));
  return toBase64Url(await pipe(json, new CompressionStream('deflate-raw')));
}

export async function decodeShare(encoded: string): Promise<ShareData> {
  if (encoded.length > LIMITS.payloadChars) throw new Error('This share link is too long.');
  let text: string;
  try {
    const bytes = await pipe(fromBase64Url(encoded), new DecompressionStream('deflate-raw'));
    if (bytes.length > 1_000_000) throw new Error('too big');
    text = new TextDecoder().decode(bytes);
  } catch {
    throw new Error('This share link is damaged or incomplete. Ask for the link again.');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This share link is damaged.');
  }
  return parseShareData(raw);
}

/** Base URL of the app (works on GitHub Pages sub-paths). */
export const appBase = () => `${location.origin}${location.pathname}`;
export const inlineShareUrl = (encoded: string) => `${appBase()}#/view?d=${encoded}`;
export const shortShareUrl = (slug: string) => `${appBase()}#/s/${slug}`;
