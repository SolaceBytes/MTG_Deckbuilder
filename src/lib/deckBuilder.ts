// Builds a 100-card Commander deck from cards the user owns.
// Pure functions only (no network/DB) so the logic is easy to test.

import {
  ROLE_LABEL,
  THEMES,
  canBeCommander,
  detectThemes,
  detectTribe,
  isBasicLand,
  isLand,
  rolesOf,
  themeMatches,
  type Role,
  type Theme,
} from './analysis';
import { BRACKETS, cardAllowed, combosIn } from './brackets';
import type { Bracket, Card, Color, DeckCard } from './types';

export interface PoolCard {
  card: Card;
  quantity: number;
}

export interface BuildOptions {
  bracket?: Bracket;
  /** Fill the mana base with basic lands even if they were never scanned (most players own plenty). */
  assumeBasics?: boolean;
  /** Override detected themes (theme ids from THEMES). */
  themeIds?: string[];
  /** Override the creature type the commander cares about. */
  tribe?: string;
  /** Extra score per card (the descriptive builder uses it to put on-theme cards first). */
  bonus?: (c: Card) => number;
  /** Cards to leave out entirely. */
  exclude?: (c: Card) => boolean;
}

export interface ScoredCard {
  card: Card;
  roles: Role[];
  synergy: string[];
  score: number;
}

export interface BuildResult {
  commander: Card;
  cards: DeckCard[];
  themes: Theme[];
  tribe?: string;
  scored: ScoredCard[];
  warnings: string[];
  /** Counts per role among the chosen non-land cards. */
  roleCounts: Partial<Record<Role, number>>;
}

export const DECK_SIZE = 100;

export const ROLE_TARGETS: Record<Bracket, Partial<Record<Role, number>> & { land: number }> = {
  1: { land: 38, ramp: 9, draw: 9, removal: 7, wipe: 2 },
  2: { land: 37, ramp: 10, draw: 10, removal: 8, wipe: 3 },
  3: { land: 36, ramp: 11, draw: 10, removal: 9, wipe: 3 },
  4: { land: 35, ramp: 12, draw: 11, removal: 10, wipe: 3 },
  5: { land: 31, ramp: 15, draw: 12, removal: 10, wipe: 1 },
};

const BASIC: Record<Color, string> = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest' };

export const withinIdentity = (c: Card, identity: Color[]) => c.color_identity.every((x) => identity.includes(x));

/** Popularity on EDHREC as a 0–4 quality score (unknown rank ≈ 0.5). */
export function quality(c: Card): number {
  if (!c.edhrec_rank) return 0.5;
  return Math.max(0, Math.min(4, 4 * (1 - Math.log10(c.edhrec_rank) / 4.6)));
}

export function scoreCard(c: Card, themes: Theme[], tribe: string | undefined, bracket: Bracket): ScoredCard {
  const roles = rolesOf(c);
  const synergy = themeMatches(c, themes, tribe);
  const powerWeight = bracket >= 4 ? 2 : bracket === 3 ? 1.5 : 1;
  let score = synergy.length * 3 + quality(c) * powerWeight;
  if (roles.some((r) => r !== 'land' && r !== 'finisher')) score += 1;
  if (!isLand(c)) {
    if (c.cmc >= 7) score -= 2;
    else if (c.cmc === 6) score -= 0.75;
    else if (c.cmc <= 2) score += 0.25;
  }
  return { card: c, roles, synergy, score: Math.round(score * 100) / 100 };
}

/** Commander-legal cards in the commander's colors, one per name, honoring bracket restrictions. */
export function eligiblePool(pool: PoolCard[], commander: Card, bracket: Bracket): Card[] {
  const seen = new Set<string>([commander.name]);
  const out: Card[] = [];
  for (const { card } of pool) {
    if (seen.has(card.name) || isBasicLand(card)) continue;
    if (!card.legal_commander || !withinIdentity(card, commander.color_identity)) continue;
    if (!cardAllowed(card, bracket)) continue;
    seen.add(card.name);
    out.push(card);
  }
  return out;
}

export function buildDeck(commander: Card, pool: PoolCard[], opts: BuildOptions = {}): BuildResult {
  const bracket: Bracket = opts.bracket ?? 2;
  const assumeBasics = opts.assumeBasics ?? true;
  const themes = opts.themeIds?.length
    ? THEMES.filter((t) => opts.themeIds!.includes(t.id))
    : detectThemes(commander);
  const tribe = opts.tribe ?? detectTribe(commander);
  const warnings: string[] = [];
  const targets = ROLE_TARGETS[bracket];
  const maxGC = BRACKETS[bracket].maxGameChangers;

  const scored = eligiblePool(pool, commander, bracket)
    .filter((c) => !opts.exclude?.(c))
    .map((c) => {
      const s = scoreCard(c, themes, tribe, bracket);
      if (opts.bonus) s.score = Math.round((s.score + opts.bonus(c)) * 100) / 100;
      return s;
    })
    .sort((a, b) => b.score - a.score);

  const chosen: ScoredCard[] = [];
  const taken = new Set<string>();
  let gcCount = commander.game_changer ? 1 : 0;
  const take = (s: ScoredCard) => {
    if (taken.has(s.card.name)) return false;
    if (s.card.game_changer && gcCount >= maxGC) return false;
    // Avoid two halves of a known combo in brackets that forbid them.
    if (!BRACKETS[bracket].allowTwoCardCombos && combosIn([...chosen.map((x) => x.card.name), commander.name, s.card.name]).length) return false;
    if (s.card.game_changer) gcCount++;
    taken.add(s.card.name);
    chosen.push(s);
    return true;
  };

  const spells = scored.filter((s) => !s.roles.includes('land'));
  const lands = scored.filter((s) => s.roles.includes('land'));
  const spellSlots = DECK_SIZE - 1 - targets.land;

  // 1. Fill the role quotas with the best-scoring cards that do the job.
  const roleOrder: Role[] = ['ramp', 'draw', 'removal', 'wipe'];
  for (const role of roleOrder) {
    const want = targets[role] ?? 0;
    let have = chosen.filter((s) => s.roles.includes(role)).length;
    for (const s of spells) {
      if (have >= want || chosen.length >= spellSlots) break;
      if (s.roles.includes(role) || (role === 'removal' && s.roles.includes('counter'))) {
        if (take(s)) have++;
      }
    }
    if (have < want) warnings.push(`Only ${have}/${want} ${ROLE_LABEL[role].toLowerCase()} cards available in your collection for these colors.`);
  }

  // 2. Fill the rest with the highest synergy/quality cards.
  for (const s of spells) {
    if (chosen.length >= spellSlots) break;
    take(s);
  }
  const spellsChosen = chosen.length;
  if (spellsChosen < spellSlots) {
    warnings.push(
      `Your collection only has ${spellsChosen} usable nonland cards for this commander (a full deck needs ${spellSlots}). The deck is ${spellSlots - spellsChosen} cards short — add your own picks or use the upgrade suggestions.`,
    );
  }

  // 3. Mana base: owned nonbasic lands that fit, then basics weighted by pips.
  const identity = commander.color_identity;
  // Lands stay at the bracket's target even when spells run short (no padding with basics).
  const landSlots = targets.land;
  const maxNonbasic = Math.max(0, Math.min(landSlots, identity.length <= 1 ? 12 : identity.length * 8));
  const usefulLands = lands.filter((s) => {
    const produced = s.card.produced_mana ?? [];
    // Skip lands that make no mana in our colors, unless they're utility lands with synergy.
    return produced.length === 0 || produced.some((m) => identity.includes(m) || (m as string) === 'C') || s.synergy.length > 0;
  });
  for (const s of usefulLands) {
    if (chosen.length - spellsChosen >= maxNonbasic) break;
    take(s);
  }

  const cards: DeckCard[] = [
    { cardId: commander.id, name: commander.name, quantity: 1, board: 'commander', category: 'Commander' },
    ...chosen.map<DeckCard>((s) => ({
      cardId: s.card.id,
      name: s.card.name,
      quantity: 1,
      board: 'main',
      category: categoryFor(s, themes),
    })),
  ];

  const basicsNeeded = landSlots - (chosen.length - spellsChosen);
  if (basicsNeeded > 0) {
    const basics = distributeBasics(basicsNeeded, identity, chosen.map((s) => s.card).concat(commander));
    const ownedBasics = new Map<string, PoolCard>();
    for (const p of pool) if (isBasicLand(p.card)) ownedBasics.set(p.card.name, p);
    for (const [name, n] of Object.entries(basics)) {
      if (!n) continue;
      const owned = ownedBasics.get(name);
      const usable = assumeBasics ? n : Math.min(n, owned?.quantity ?? 0);
      if (usable > 0)
        cards.push({
          cardId: owned?.card.id ?? `basic:${name}`,
          name,
          quantity: usable,
          board: 'main',
          category: 'Lands',
        });
      if (usable < n) warnings.push(`Need ${n - usable} more ${name} than you've scanned.`);
    }
  }

  const roleCounts: Partial<Record<Role, number>> = {};
  for (const s of chosen) for (const r of s.roles) roleCounts[r] = (roleCounts[r] ?? 0) + 1;

  return { commander, cards, themes, tribe, scored, warnings, roleCounts };
}

function categoryFor(s: ScoredCard, themes: Theme[]): string {
  if (s.roles.includes('land')) return 'Lands';
  for (const r of ['ramp', 'draw', 'wipe', 'removal', 'counter', 'tutor', 'protection', 'recursion'] as Role[]) {
    if (s.roles.includes(r)) return ROLE_LABEL[r];
  }
  const theme = themes.find((t) => s.synergy.includes(t.id));
  if (theme) return theme.label;
  if (s.synergy.some((x) => x.startsWith('tribe:'))) return 'Tribal';
  if (s.roles.includes('finisher')) return ROLE_LABEL.finisher;
  return 'Synergy & Value';
}

/** Split N basic lands across the colors in proportion to colored pips in the deck. */
export function distributeBasics(n: number, identity: Color[], cards: Card[]): Record<string, number> {
  if (identity.length === 0) return { Wastes: n };
  const pips: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const c of cards) for (const m of c.mana_cost.matchAll(/\{([WUBRG])(?:\/[WUBRGP])?\}/g)) pips[m[1] as Color]++;
  const total = identity.reduce((t, c) => t + pips[c] + 1, 0); // +1 so every color gets something
  const out: Record<string, number> = {};
  let given = 0;
  const shares = identity.map((c) => ({ c, exact: (n * (pips[c] + 1)) / total }));
  for (const s of shares) {
    out[BASIC[s.c]] = Math.floor(s.exact);
    given += out[BASIC[s.c]];
  }
  shares
    .sort((a, b) => (b.exact % 1) - (a.exact % 1))
    .slice(0, n - given)
    .forEach((s) => out[BASIC[s.c]]++);
  return out;
}

// ---------------------------------------------------------------------------
// Commander suggestions

export interface CommanderSuggestion {
  commander: Card;
  themes: Theme[];
  tribe?: string;
  eligible: number;
  synergy: number;
  score: number;
}

/** Rank the legendary creatures in the collection by how good a deck the collection can make for them. */
export function suggestCommanders(pool: PoolCard[], bracket: Bracket = 2, limit = 12): CommanderSuggestion[] {
  const seen = new Set<string>();
  const candidates = pool.map((p) => p.card).filter((c) => canBeCommander(c) && !seen.has(c.name) && seen.add(c.name));
  const results = candidates.map((commander) => {
    const themes = detectThemes(commander);
    const tribe = detectTribe(commander);
    const elig = eligiblePool(pool, commander, bracket).filter((c) => !isLand(c));
    const scored = elig.map((c) => scoreCard(c, themes, tribe, bracket)).sort((a, b) => b.score - a.score);
    const synergy = scored.filter((s) => s.synergy.length > 0).length;
    // Average score of the best 60 cards, plus a bonus for having enough cards at all.
    const top = scored.slice(0, 60);
    const avg = top.reduce((t, s) => t + s.score, 0) / Math.max(1, top.length);
    const fill = Math.min(1, elig.length / 60);
    return {
      commander,
      themes,
      tribe,
      eligible: elig.length,
      synergy,
      score: Math.round((avg * fill + quality(commander) * 0.5) * 100) / 100,
    };
  });
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}
