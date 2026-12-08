// "Cards to buy": up to 10 cards from outside the collection that would improve
// a deck, each paired with a card in the deck to swap out.

import { ROLE_LABEL, isLand, type Role, type Theme } from './analysis';
import { BRACKETS, cardAllowed } from './brackets';
import { ROLE_TARGETS, scoreCard } from './deckBuilder';
import * as scryfall from './scryfall';
import type { Bracket, Card, UpgradeSuggestion } from './types';

export interface UpgradeQuery {
  query: string;
  reason: string;
  /** How many results to take from this query at most. */
  take: number;
}

export const ROLE_QUERY: Partial<Record<Role, string>> = {
  ramp: '(otag:ramp OR otag:mana-rock OR otag:mana-dork)',
  draw: '(otag:draw OR otag:card-advantage)',
  removal: '(otag:removal OR otag:spot-removal)',
  wipe: 'otag:board-wipe',
};

export const THEME_QUERY: Record<string, string> = {
  tokens: 'otag:token-generator',
  counters: '(o:"+1/+1 counter" OR o:proliferate)',
  graveyard: '(otag:reanimate OR otag:self-mill OR o:"from your graveyard")',
  sacrifice: '(otag:sacrifice-outlet OR otag:death-trigger OR otag:aristocrats)',
  artifacts: '(t:artifact o:artifact)',
  enchantments: '(t:enchantment o:enchantment)',
  spells: '(o:"instant or sorcery" OR o:magecraft)',
  lifegain: '(o:"gain life" OR o:lifelink)',
  landfall: '(o:landfall OR o:"additional land")',
  voltron: '(t:equipment OR t:aura)',
  combat: '(o:"extra combat" OR o:"whenever" o:"attacks")',
  draw: 'o:"whenever you draw"',
  blink: '(otag:blink OR otag:flicker)',
};

/** Scryfall searches to run, most important first (pure, for testing). */
export function upgradeQueries(
  commander: Card,
  themes: Theme[],
  tribe: string | undefined,
  roleCounts: Partial<Record<Role, number>>,
  bracket: Bracket,
): UpgradeQuery[] {
  const id = commander.color_identity.join('') || 'C';
  const base = `id<=${id} legal:commander -t:basic`;
  const gc = BRACKETS[bracket].maxGameChangers === 0 ? ' -is:gamechanger' : '';
  const queries: UpgradeQuery[] = [];
  const targets = ROLE_TARGETS[bracket];

  for (const role of ['ramp', 'draw', 'removal', 'wipe'] as Role[]) {
    const want = targets[role] ?? 0;
    const have = roleCounts[role] ?? 0;
    if (have < want) {
      queries.push({
        query: `${base}${gc} ${ROLE_QUERY[role]}`,
        reason: `Deck is short on ${ROLE_LABEL[role].toLowerCase()} (${have}/${want})`,
        take: Math.min(4, want - have),
      });
    }
  }
  if (tribe) {
    queries.push({ query: `${base}${gc} (t:${tribe.toLowerCase()} OR o:${tribe.toLowerCase()})`, reason: `Strong ${tribe} card`, take: 4 });
  }
  for (const t of themes) {
    const q = THEME_QUERY[t.id];
    if (q) queries.push({ query: `${base}${gc} ${q}`, reason: `Supports the ${t.label} plan`, take: 4 });
  }
  // Lands that fix mana for 2+ colors.
  if (commander.color_identity.length >= 2) {
    queries.push({ query: `${base} t:land (otag:dual-land OR otag:fetchland OR otag:tri-land)`, reason: 'Better mana fixing', take: 2 });
  }
  // Staples that are popular with this color identity.
  queries.push({ query: `${base}${gc} -t:land`, reason: `Popular staple in ${id}`, take: 4 });
  return queries;
}

/**
 * Fetches suggestions. `owned` should contain every card name in the collection
 * so we only suggest cards the user doesn't have.
 */
export async function findUpgrades(args: {
  commander: Card;
  deckCards: Card[];
  themes: Theme[];
  tribe?: string;
  roleCounts: Partial<Record<Role, number>>;
  bracket: Bracket;
  owned: Set<string>;
  limit?: number;
}): Promise<UpgradeSuggestion[]> {
  const { commander, deckCards, themes, tribe, roleCounts, bracket, owned } = args;
  const limit = args.limit ?? 10;
  const inDeck = new Set(deckCards.map((c) => c.name));
  let gcCount = deckCards.filter((c) => c.game_changer).length;
  const maxGC = BRACKETS[bracket].maxGameChangers;

  const picks: Array<{ card: Card; reason: string }> = [];
  for (const q of upgradeQueries(commander, themes, tribe, roleCounts, bracket)) {
    if (picks.length >= limit) break;
    let results: Card[] = [];
    try {
      results = await scryfall.search(q.query, { order: 'edhrec' });
    } catch {
      continue; // one bad query shouldn't stop the rest
    }
    let taken = 0;
    for (const c of results) {
      if (taken >= q.take || picks.length >= limit) break;
      if (owned.has(c.name) || inDeck.has(c.name) || picks.some((p) => p.card.name === c.name)) continue;
      if (c.name === commander.name || !cardAllowed(c, bracket)) continue;
      if (c.game_changer && gcCount >= maxGC) continue;
      if (c.game_changer) gcCount++;
      picks.push({ card: c, reason: q.reason });
      taken++;
    }
  }

  const cuts = cutCandidates(deckCards, themes, tribe, bracket);
  return pairCuts(picks, cuts);
}

/** Deck cards ordered from weakest to strongest (nonland, non-commander). */
export function cutCandidates(deckCards: Card[], themes: Theme[], tribe: string | undefined, bracket: Bracket): Card[] {
  return deckCards
    .filter((c) => !isLand(c))
    .map((c) => scoreCard(c, themes, tribe, bracket))
    .sort((a, b) => a.score - b.score)
    .map((s) => s.card);
}

export function pairCuts(picks: Array<{ card: Card; reason: string }>, cuts: Card[]): UpgradeSuggestion[] {
  // Nonland upgrades replace the weakest spells; new lands replace a basic.
  let i = 0;
  return picks.map(({ card, reason }) => {
    if (isLand(card)) return { add: card, cut: 'a basic land', reason };
    return { add: card, cut: cuts[i++]?.name, reason };
  });
}
