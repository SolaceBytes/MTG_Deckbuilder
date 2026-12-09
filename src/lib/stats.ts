import { ROLE_LABEL, frontType, isLand, rolesOf, type Role } from './analysis';
import { evaluateBracket, type BracketReport } from './brackets';
import type { Card, Color, DeckCard } from './types';

export interface ResolvedCard extends DeckCard {
  card: Card;
}

const BASIC_COLOR: Record<string, Color | undefined> = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' };

/** How a card name is compared with the collection: front face, case-insensitive ("Fire // Ice" → "fire"). */
export const ownKey = (name: string) => name.split('//')[0].trim().toLowerCase();

/**
 * Sets each card's "need" mark from the collection as it is now, so a card you add to
 * your collection later stops showing as needed. Basic lands are never marked.
 */
export function withOwnership(cards: ResolvedCard[], ownedKeys: Set<string>): ResolvedCard[] {
  return cards.map((c) => {
    const basic = c.card.id.startsWith('basic:') || /\bBasic\b.*\bLand\b/.test(c.card.type_line);
    return { ...c, missing: basic || ownedKeys.has(ownKey(c.name)) ? undefined : true };
  });
}

/** A stand-in Card for basic lands added by the builder without a scanned printing. */
export function syntheticBasic(name: string): Card {
  const color = BASIC_COLOR[name];
  return {
    id: `basic:${name}`,
    oracle_id: `basic:${name}`,
    name,
    set: '',
    set_name: '',
    collector_number: '',
    lang: 'en',
    mana_cost: '',
    cmc: 0,
    type_line: `Basic Land — ${name}`,
    oracle_text: color ? `({T}: Add {${color}}.)` : '{T}: Add {C}.',
    colors: [],
    color_identity: color ? [color] : [],
    keywords: [],
    legal_commander: true,
    game_changer: false,
    games: ['paper', 'arena', 'mtgo'],
    rarity: 'common',
    produced_mana: color ? [color] : [],
    fetched_at: 0,
  };
}

export const CARD_TYPES = ['Creature', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Planeswalker', 'Battle', 'Land'] as const;

export interface DeckStats {
  total: number;
  lands: number;
  nonlands: number;
  avgCmc: number;
  curve: number[]; // index 0..7 (7 = 7+)
  types: Record<string, number>;
  pips: Record<Color, number>;
  sources: Record<Color, number>;
  roles: Partial<Record<Role, number>>;
  price: number;
  bracket: BracketReport;
  notOnArena: string[];
}

export function deckStats(cards: ResolvedCard[]): DeckStats {
  const curve = new Array(8).fill(0);
  const types: Record<string, number> = {};
  const pips: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  const sources: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  const roles: Partial<Record<Role, number>> = {};
  let total = 0,
    lands = 0,
    cmcSum = 0,
    price = 0;
  const notOnArena: string[] = [];

  for (const { card, quantity, board } of cards) {
    if (board === 'maybe') continue;
    total += quantity;
    const front = frontType(card);
    for (const t of CARD_TYPES) if (front.includes(t)) types[t] = (types[t] ?? 0) + quantity;
    if (isLand(card)) {
      lands += quantity;
      for (const m of card.produced_mana ?? []) if (m in sources) sources[m as Color] += quantity;
    } else {
      curve[Math.min(7, Math.floor(card.cmc))] += quantity;
      cmcSum += card.cmc * quantity;
      for (const m of card.mana_cost.matchAll(/\{([WUBRG])(?:\/[WUBRGP])?\}/g)) pips[m[1] as Color] += quantity;
      // Mana rocks/dorks count as sources too.
      if (rolesOf(card).includes('ramp')) for (const m of card.produced_mana ?? []) if (m in sources) sources[m as Color] += quantity;
    }
    for (const r of rolesOf(card)) roles[r] = (roles[r] ?? 0) + quantity;
    price += Number(card.prices?.usd ?? 0) * quantity;
    if (card.games.length && !card.games.includes('arena')) notOnArena.push(card.name);
  }
  const nonlands = total - lands;
  return {
    total,
    lands,
    nonlands,
    avgCmc: nonlands ? Math.round((cmcSum / nonlands) * 100) / 100 : 0,
    curve,
    types,
    pips,
    sources,
    roles,
    price: Math.round(price * 100) / 100,
    bracket: evaluateBracket(cards.filter((c) => c.board !== 'maybe').map((c) => c.card)),
    notOnArena,
  };
}

export const roleSummary = (roles: Partial<Record<Role, number>>) =>
  (Object.keys(ROLE_LABEL) as Role[]).filter((r) => r !== 'land').map((r) => ({ role: r, label: ROLE_LABEL[r], count: roles[r] ?? 0 }));
