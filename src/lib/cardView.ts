// How a list of cards is shown: filtered, grouped and sorted (the "View as",
// "Group by", "Sort by" and "Local filter" controls on the deck and collection pages).
// Pure functions so they're easy to test.

import { frontType } from './analysis';
import { nameMatches } from './scryfall';
import type { Card, Color } from './types';

export type ViewMode = 'stacks' | 'grid' | 'text' | 'table';
export type GroupBy = 'category' | 'type' | 'cmc' | 'color' | 'rarity' | 'folder' | 'set' | 'none';
export type SortBy = 'name' | 'cmc' | 'price' | 'added' | 'rarity';

export const VIEW_LABEL: Record<ViewMode, string> = { stacks: 'Stacks', grid: 'Grid', text: 'Text', table: 'Table' };
export const GROUP_LABEL: Record<GroupBy, string> = {
  category: 'Categories',
  type: 'Card type',
  cmc: 'Mana value',
  color: 'Color',
  rarity: 'Rarity',
  folder: 'Folder',
  set: 'Set',
  none: 'Nothing',
};
export const SORT_LABEL: Record<SortBy, string> = { name: 'Alphabet', cmc: 'Mana value', price: 'Price', added: 'Recently added', rarity: 'Rarity' };

/** One row in a view: N copies of a card, with where it lives. */
export interface ViewItem {
  key: string;
  card: Card;
  quantity: number;
  /** Deck category (e.g. "Ramp"). */
  category?: string;
  /** Collection folder name. */
  folder?: string;
  addedAt?: number;
  foil?: boolean;
  /** Not in the collection. */
  missing?: boolean;
  /** Pinned to the top group (the commander). */
  pinned?: string;
}

export interface ViewGroup {
  label: string;
  items: ViewItem[];
  count: number;
  price: number;
}

export const itemPrice = (i: ViewItem) => Number((i.foil ? i.card.prices?.usd_foil : i.card.prices?.usd) ?? i.card.prices?.usd ?? 0) * i.quantity;

const TYPE_ORDER = ['Creature', 'Planeswalker', 'Battle', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Land'];
const RARITY_ORDER = ['mythic', 'rare', 'uncommon', 'common', 'special', 'bonus'];
const COLOR_NAME: Record<Color, string> = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' };
const COLOR_ORDER = ['White', 'Blue', 'Black', 'Red', 'Green', 'Multicolor', 'Colorless'];

/** Main card type, e.g. "Creature" for an artifact creature (Archidekt-style). */
export function mainType(c: Card): string {
  const t = frontType(c);
  return TYPE_ORDER.find((x) => new RegExp(`\\b${x}\\b`).test(t)) ?? 'Other';
}

export function colorGroup(c: Card): string {
  // Lands are grouped by what they are, not their color identity.
  const colors = /\bLand\b/.test(frontType(c)) ? [] : c.colors?.length ? c.colors : c.color_identity;
  if (!colors.length) return 'Colorless';
  if (colors.length > 1) return 'Multicolor';
  return COLOR_NAME[colors[0]];
}

function groupKey(i: ViewItem, by: GroupBy): string {
  switch (by) {
    case 'category':
      return i.category || 'Uncategorized';
    case 'type':
      return mainType(i.card);
    case 'cmc':
      return /\bLand\b/.test(frontType(i.card)) ? 'Lands' : i.card.cmc >= 7 ? '7+' : String(Math.floor(i.card.cmc));
    case 'color':
      return colorGroup(i.card);
    case 'rarity':
      return i.card.rarity ? i.card.rarity[0].toUpperCase() + i.card.rarity.slice(1) : 'Unknown';
    case 'folder':
      return i.folder || 'No folder';
    case 'set':
      return i.card.set_name || i.card.set.toUpperCase() || 'Unknown set';
    case 'none':
      return 'All cards';
  }
}

function orderIndex(label: string, by: GroupBy): number {
  const lower = label.toLowerCase();
  if (by === 'type') return TYPE_ORDER.indexOf(label) === -1 ? 99 : TYPE_ORDER.indexOf(label);
  if (by === 'rarity') return RARITY_ORDER.indexOf(lower) === -1 ? 99 : RARITY_ORDER.indexOf(lower);
  if (by === 'color') return COLOR_ORDER.indexOf(label);
  if (by === 'cmc') return label === 'Lands' ? 99 : label === '7+' ? 7 : Number(label);
  if (by === 'category') return label === 'Lands' ? 98 : label === 'Uncategorized' ? 99 : 0;
  return 0;
}

export function sortItems(items: ViewItem[], by: SortBy): ViewItem[] {
  const byName = (a: ViewItem, b: ViewItem) => a.card.name.localeCompare(b.card.name);
  const cmp: Record<SortBy, (a: ViewItem, b: ViewItem) => number> = {
    name: byName,
    cmc: (a, b) => a.card.cmc - b.card.cmc || byName(a, b),
    price: (a, b) => itemPrice(b) / b.quantity - itemPrice(a) / a.quantity || byName(a, b),
    added: (a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0) || byName(a, b),
    rarity: (a, b) => RARITY_ORDER.indexOf(a.card.rarity) - RARITY_ORDER.indexOf(b.card.rarity) || byName(a, b),
  };
  return [...items].sort(cmp[by]);
}

/** Split items into labeled groups in a sensible order. Pinned items (the commander) come first. */
export function groupItems(items: ViewItem[], by: GroupBy, sort: SortBy = 'name'): ViewGroup[] {
  const map = new Map<string, ViewItem[]>();
  const pinned = new Map<string, ViewItem[]>();
  for (const i of items) {
    const target = i.pinned ? pinned : map;
    const k = i.pinned ?? groupKey(i, by);
    target.set(k, [...(target.get(k) ?? []), i]);
  }
  const make = ([label, list]: [string, ViewItem[]]): ViewGroup => ({
    label,
    items: sortItems(list, sort),
    count: list.reduce((t, i) => t + i.quantity, 0),
    price: list.reduce((t, i) => t + itemPrice(i), 0),
  });
  const rest = [...map]
    .map(make)
    .sort((a, b) => orderIndex(a.label, by) - orderIndex(b.label, by) || (by === 'category' || by === 'folder' || by === 'set' ? b.count - a.count : 0) || a.label.localeCompare(b.label));
  return [...[...pinned].map(make), ...rest];
}

/**
 * Local filter. Plain words match the name, type line or rules text. Also understands a few
 * Scryfall-style terms: t:creature, o:draw, c:r (color), mv<=3 / cmc=2, r:rare, is:foil, is:missing.
 */
export function filterItems(items: ViewItem[], query: string): ViewItem[] {
  const terms = query.trim().toLowerCase().match(/[^\s"]+(?:"[^"]*")?|"[^"]*"/g);
  if (!terms) return items;
  const tests = terms.map((raw) => {
    const neg = raw.startsWith('-') && raw.length > 1;
    const term = (neg ? raw.slice(1) : raw).replace(/"/g, '');
    const t = termTest(term);
    return neg ? (i: ViewItem) => !t(i) : t;
  });
  return items.filter((i) => tests.every((t) => t(i)));
}

function termTest(term: string): (i: ViewItem) => boolean {
  const num = term.match(/^(mv|cmc|price|\$)(<=|>=|=|<|>|:)(\d+(?:\.\d+)?)$/);
  if (num) {
    const v = Number(num[3]);
    const get = (i: ViewItem) => (num[1] === 'price' || num[1] === '$' ? itemPrice(i) / i.quantity : i.card.cmc);
    const op = num[2];
    return (i) => {
      const x = get(i);
      return op === '<' ? x < v : op === '>' ? x > v : op === '<=' ? x <= v : op === '>=' ? x >= v : x === v;
    };
  }
  const kv = term.match(/^(t|type|o|oracle|c|color|r|rarity|is|s|set|cat|f|folder):(.+)$/);
  if (kv) {
    const v = kv[2];
    switch (kv[1]) {
      case 't':
      case 'type':
        return (i) => i.card.type_line.toLowerCase().includes(v);
      case 'o':
      case 'oracle':
        return (i) => i.card.oracle_text.toLowerCase().includes(v);
      case 'c':
      case 'color': {
        if (v === 'c' || v === 'colorless') return (i) => i.card.color_identity.length === 0;
        if (v === 'm' || v === 'multi') return (i) => i.card.color_identity.length > 1;
        const want = v.toUpperCase().split('') as Color[];
        return (i) => want.every((x) => i.card.color_identity.includes(x));
      }
      case 'r':
      case 'rarity':
        return (i) => i.card.rarity.startsWith(v);
      case 's':
      case 'set':
        return (i) => i.card.set.toLowerCase() === v || i.card.set_name.toLowerCase().includes(v);
      case 'cat':
        return (i) => (i.category ?? '').toLowerCase().includes(v);
      case 'f':
      case 'folder':
        return (i) => (i.folder ?? '').toLowerCase().includes(v);
      case 'is':
        if (v === 'foil') return (i) => Boolean(i.foil);
        if (v === 'missing' || v === 'need') return (i) => Boolean(i.missing);
        if (v === 'owned') return (i) => !i.missing;
        if (v === 'gc' || v === 'gamechanger') return (i) => i.card.game_changer;
        if (v === 'commander') return (i) => Boolean(i.pinned);
        return () => true;
    }
  }
  return (i) =>
    nameMatches(i.card.name, term) ||
    i.card.name.toLowerCase().includes(term) ||
    i.card.type_line.toLowerCase().includes(term) ||
    i.card.oracle_text.toLowerCase().includes(term) ||
    (i.category ?? '').toLowerCase().includes(term);
}

/** "2 Sol Ring", "2x Sol Ring", "Sol Ring" or several separated by new lines or semicolons. */
export function parseQuickAdd(text: string): Array<{ quantity: number; name: string }> {
  return text
    .split(/[\n;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = s.match(/^(\d+)\s*x?\s+(.+)$/i);
      return m ? { quantity: Math.max(1, Math.min(99, Number(m[1]))), name: m[2].trim() } : { quantity: 1, name: s };
    });
}

/** Scryfall art crop for a card image (used for the deck banner). */
export function artCrop(c?: Card): string | undefined {
  const src = c?.image ?? c?.faces?.[0]?.image;
  if (!src) return undefined;
  return src.replace(/\/(normal|large|small|png|border_crop)\//, '/art_crop/').replace(/\.png(\?|$)/, '.jpg$1');
}
