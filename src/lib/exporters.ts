// Export formats for Moxfield, Archidekt and MTG Arena.

import type { ResolvedCard } from './stats';
import type { Card, Condition } from './types';

export interface CollectionRow {
  card: Card;
  quantity: number;
  foil: boolean;
  condition: Condition;
  folder?: string;
  addedAt?: number;
}

// ---------------------------------------------------------------------------
// helpers

export function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

const MOXFIELD_CONDITION: Record<Condition, string> = {
  NM: 'Near Mint',
  LP: 'Lightly Played',
  MP: 'Moderately Played',
  HP: 'Heavily Played',
  DMG: 'Damaged',
};

const LANGUAGE: Record<string, string> = {
  en: 'English', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', pt: 'Portuguese',
  ja: 'Japanese', ko: 'Korean', ru: 'Russian', zhs: 'Chinese Simplified', zht: 'Chinese Traditional', ph: 'Phyrexian',
};

const isSynthetic = (c: Card) => c.id.startsWith('basic:');
const setPart = (c: Card) => (isSynthetic(c) || !c.set ? '' : ` (${c.set.toUpperCase()}) ${c.collector_number}`);

/** Arena expects the front-face name for double-faced/adventure cards, but "A // B" for split cards. */
export function arenaName(c: Card): string {
  if (!c.name.includes(' // ')) return c.name;
  const faces = c.faces ?? [];
  const split = faces.length > 1 && faces.every((f) => /Instant|Sorcery/.test(f.type_line ?? ''));
  return split ? c.name : c.name.split(' // ')[0];
}

// ---------------------------------------------------------------------------
// Collection

/** Moxfield collection CSV (Collection → Import → CSV). */
export function collectionMoxfieldCsv(rows: CollectionRow[]): string {
  return toCsv(
    ['Count', 'Tradelist Count', 'Name', 'Edition', 'Condition', 'Language', 'Foil', 'Tags', 'Last Modified', 'Collector Number', 'Alter', 'Proxy', 'Purchase Price'],
    rows.map((r) => [
      r.quantity,
      0,
      r.card.name,
      r.card.set.toLowerCase(),
      MOXFIELD_CONDITION[r.condition],
      LANGUAGE[r.card.lang] ?? 'English',
      r.foil ? 'foil' : '',
      r.folder ?? '',
      r.addedAt ? new Date(r.addedAt).toISOString().replace('T', ' ').slice(0, 19) : '',
      r.card.collector_number,
      'False',
      'False',
      '',
    ]),
  );
}

/** Archidekt collection CSV (Collection → Import → CSV; columns are matched by header). */
export function collectionArchidektCsv(rows: CollectionRow[]): string {
  return toCsv(
    ['Quantity', 'Name', 'Finish', 'Condition', 'Language', 'Edition Code', 'Edition Name', 'Collector Number', 'Scryfall ID', 'Tags'],
    rows.map((r) => [
      r.quantity,
      r.card.name,
      r.foil ? 'Foil' : 'Normal',
      r.condition,
      LANGUAGE[r.card.lang] ?? 'English',
      r.card.set.toLowerCase(),
      r.card.set_name,
      r.card.collector_number,
      r.card.id,
      r.folder ?? '',
    ]),
  );
}

/** Plain list, accepted by Moxfield's and Archidekt's text importers: `2 Sol Ring (CMM) 410 *F*`. */
export function collectionText(rows: CollectionRow[]): string {
  return rows.map((r) => `${r.quantity} ${r.card.name}${setPart(r.card)}${r.foil ? ' *F*' : ''}`).join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Decks

const sorted = (cards: ResolvedCard[]) =>
  [...cards].sort((a, b) => (a.board === b.board ? a.name.localeCompare(b.name) : a.board === 'commander' ? -1 : 1));

/** Moxfield deck import text. Commander in its own block at the top. */
export function deckMoxfieldText(cards: ResolvedCard[]): string {
  const cmd = cards.filter((c) => c.board === 'commander');
  const main = sorted(cards.filter((c) => c.board === 'main'));
  const maybe = sorted(cards.filter((c) => c.board === 'maybe'));
  const line = (c: ResolvedCard) => `${c.quantity} ${c.name}${setPart(c.card)}`;
  const out = [];
  if (cmd.length) out.push('Commander', ...cmd.map(line), '');
  out.push('Deck', ...main.map(line));
  if (maybe.length) out.push('', 'Maybeboard', ...maybe.map(line));
  return out.join('\n') + '\n';
}

/**
 * Archidekt deck import text with categories: `1x Sol Ring (cmm) 410 [Ramp]`.
 * `[Commander{top}]` marks the commander; `{noDeck}` keeps maybeboard cards out of the deck.
 */
export function deckArchidektText(cards: ResolvedCard[]): string {
  return (
    sorted(cards)
      .map((c) => {
        const set = isSynthetic(c.card) || !c.card.set ? '' : ` (${c.card.set.toLowerCase()}) ${c.card.collector_number}`;
        const cat =
          c.board === 'commander' ? '[Commander{top}]' : c.board === 'maybe' ? '[Maybeboard{noDeck}{noPrice}]' : c.category ? `[${c.category}]` : '';
        return `${c.quantity}x ${c.name}${set} ${cat}`.trimEnd();
      })
      .join('\n') + '\n'
  );
}

/** MTG Arena import (Brawl / Historic Brawl). */
export function deckArenaText(cards: ResolvedCard[]): { text: string; missingOnArena: string[] } {
  const cmd = cards.filter((c) => c.board === 'commander');
  const main = sorted(cards.filter((c) => c.board === 'main'));
  const missingOnArena = cards
    .filter((c) => c.board !== 'maybe' && c.card.games.length > 0 && !c.card.games.includes('arena'))
    .map((c) => c.name);
  const line = (c: ResolvedCard) => `${c.quantity} ${arenaName(c.card)}`;
  const out = [];
  if (cmd.length) out.push('Commander', ...cmd.map(line), '');
  out.push('Deck', ...main.map(line));
  return { text: out.join('\n') + '\n', missingOnArena };
}

/** Deck CSV (works with Moxfield/Archidekt CSV import and spreadsheets). */
export function deckCsv(cards: ResolvedCard[]): string {
  return toCsv(
    ['Count', 'Name', 'Edition', 'Collector Number', 'Board', 'Category', 'Mana Value', 'Type', 'Owned', 'Scryfall ID'],
    sorted(cards).map((c) => [
      c.quantity,
      c.name,
      c.card.set.toLowerCase(),
      c.card.collector_number,
      c.board,
      c.category ?? '',
      c.card.cmc,
      c.card.type_line,
      c.missing ? 'no' : 'yes',
      isSynthetic(c.card) ? '' : c.card.id,
    ]),
  );
}

// ---------------------------------------------------------------------------
// Import: parse a text list ("4 Lightning Bolt (M10) 146", "1x Sol Ring", "Sol Ring")

export interface ParsedLine {
  quantity: number;
  name: string;
  set?: string;
  collector_number?: string;
  foil: boolean;
}

export function parseCardList(text: string): ParsedLine[] {
  const out: ParsedLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^(commander|deck|sideboard|maybeboard|companion|\/\/|#)/i.test(line)) continue;
    const m = line.match(/^(\d+)\s*x?\s+(.+?)(?:\s+\(([A-Za-z0-9]{2,6})\)(?:\s+([\w★†-]+))?)?(\s+\*F\*)?(?:\s+\[.*\])?$/i);
    if (m) {
      out.push({ quantity: Number(m[1]), name: m[2].trim(), set: m[3]?.toLowerCase(), collector_number: m[4], foil: Boolean(m[5]) });
    } else {
      out.push({ quantity: 1, name: line.replace(/\s+\*F\*$/i, ''), foil: /\*F\*$/i.test(line) });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// CSV import helpers

/** If the text looks like a CSV with Count/Quantity + Name columns, convert it to "N Name (SET) num" lines. */
export function csvToList(text: string): string {
  text = text.replace(/^\uFEFF/, ''); // byte-order mark added by Excel & co.
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  if (!/,/.test(first) || !/name/i.test(first)) return text;
  const rows = parseCsv(text);
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const qty = col('count', 'quantity', 'qty');
  const name = col('name', 'card name');
  const set = col('edition', 'edition code', 'set', 'set code');
  const num = col('collector number', 'collector_number', 'number');
  const foil = col('foil', 'finish');
  return rows
    .slice(1)
    .filter((r) => r[name])
    .map((r) => {
      const s = set >= 0 && r[set] && /^[a-z0-9]{2,6}$/i.test(r[set]) ? ` (${r[set]})${num >= 0 && r[num] ? ` ${r[num]}` : ''}` : '';
      const f = foil >= 0 && /foil|etched/i.test(r[foil] ?? '') ? ' *F*' : '';
      return `${qty >= 0 ? Number(r[qty]) || 1 : 1} ${r[name]}${s}${f}`;
    })
    .join('\n');
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

export const ARCHIDEKT_PLAYTEST_URL = 'https://archidekt.com/playtester-v2/sandbox';

/**
 * A link that opens the deck straight in Archidekt's playtester, no account or import needed.
 * Same format EDHREC uses: `?format=3&deck=[{c:'c'|'m', f:0, q, u:<scryfall id>}]`
 * (c = commander or main deck, f = foil, q = quantity, u = Scryfall printing id).
 * Maybeboard cards are left out. `idFor` maps a card to its Scryfall id
 * (basic lands added without a printing need one looked up first); cards without one are skipped.
 */
export function archidektPlaytestUrl(cards: ResolvedCard[], idFor: (c: ResolvedCard) => string | undefined = (c) => c.card.id): string {
  const deck = cards
    .filter((c) => c.board !== 'maybe')
    .map((c) => ({ c: c.board === 'commander' ? 'c' : 'm', f: 0, q: c.quantity || 1, u: idFor(c) }))
    .filter((e) => e.u && !e.u.startsWith('basic:'));
  // Commander first, like EDHREC.
  deck.sort((a, b) => (a.c === b.c ? 0 : a.c === 'c' ? -1 : 1));
  const q = new URLSearchParams({ format: '3', deck: JSON.stringify(deck) });
  return `${ARCHIDEKT_PLAYTEST_URL}?${q}`;
}
