// "Find swaps" for one card in a deck: similar cards that do the same job,
// first from the user's collection, then from outside it.

import { ROLE_LABEL, isLand, primaryRole, rolesOf, themeMatches, type Role, type Theme } from './analysis';
import { BRACKETS, cardAllowed } from './brackets';
import { eligiblePool, scoreCard, type PoolCard } from './deckBuilder';
import { ROLE_QUERY, THEME_QUERY } from './upgrades';
import * as scryfall from './scryfall';
import type { Bracket, Card } from './types';

export interface SwapOption {
  card: Card;
  reason: string;
  owned: boolean;
}

export interface SwapContext {
  target: Card;
  commander: Card;
  themes: Theme[];
  tribe?: string;
  bracket: Bracket;
  /** Names of every card already in the deck. */
  deckNames: Set<string>;
  /** Game Changers already in the deck (for the bracket limit). */
  gameChangers: number;
}

/** What the target card does, as a short phrase ("Removal", "Graveyard synergy", …). */
export function jobOf(target: Card, themes: Theme[], tribe?: string): { role?: Role; themeIds: string[]; label: string } {
  const role = primaryRole(target);
  const themeIds = themeMatches(target, themes, tribe);
  const theme = themes.find((t) => themeIds.includes(t.id));
  const label = role ? ROLE_LABEL[role] : theme ? `${theme.label} synergy` : tribe && themeIds.some((x) => x.startsWith('tribe:')) ? `${tribe} synergy` : 'Value';
  return { role, themeIds, label };
}

const gcAllowed = (c: Card, ctx: SwapContext) =>
  !c.game_changer || ctx.target.game_changer || ctx.gameChangers < BRACKETS[ctx.bracket].maxGameChangers;

/** Owned cards (not already in the deck) that do the same job, best first. Pure, no network. */
export function ownedSwaps(ctx: SwapContext, pool: PoolCard[], limit = 6): SwapOption[] {
  const { role, themeIds, label } = jobOf(ctx.target, ctx.themes, ctx.tribe);
  const targetIsLand = isLand(ctx.target);
  return eligiblePool(pool, ctx.commander, ctx.bracket)
    .filter((c) => !ctx.deckNames.has(c.name) && isLand(c) === targetIsLand && gcAllowed(c, ctx))
    .map((c) => {
      const s = scoreCard(c, ctx.themes, ctx.tribe, ctx.bracket);
      const sameRole = role ? rolesOf(c).includes(role) : false;
      const sharedThemes = s.synergy.filter((x) => themeIds.includes(x)).length;
      return { c, s, rank: (sameRole ? 5 : 0) + sharedThemes * 2 + s.score, relevant: sameRole || sharedThemes > 0 || (!role && !themeIds.length) };
    })
    .filter((x) => x.relevant)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit)
    .map(({ c }) => ({ card: c, owned: true, reason: `${label} you own` }));
}

/** Scryfall query for cards that do the same job (pure, for testing). */
export function swapQuery(ctx: SwapContext): string {
  const { role, themeIds } = jobOf(ctx.target, ctx.themes, ctx.tribe);
  const id = ctx.commander.color_identity.join('') || 'C';
  const parts = [`id<=${id}`, 'legal:commander', '-t:basic'];
  if (BRACKETS[ctx.bracket].maxGameChangers === 0) parts.push('-is:gamechanger');
  if (isLand(ctx.target)) parts.push('t:land');
  else {
    parts.push('-t:land', `mv<=${Math.max(2, Math.ceil(ctx.target.cmc) + 1)}`);
    const tribe = themeIds.find((x) => x.startsWith('tribe:'))?.slice(6);
    const job = role && ROLE_QUERY[role] ? ROLE_QUERY[role] : themeIds.map((t) => THEME_QUERY[t]).find(Boolean) ?? (tribe ? `t:${tribe.toLowerCase()}` : undefined);
    if (job) parts.push(job);
    else if (/Creature/.test(ctx.target.type_line)) parts.push('t:creature');
  }
  return parts.join(' ');
}

/** Cards you don't own that do the same job (Scryfall, most played first). */
export async function outsideSwaps(ctx: SwapContext, ownedNames: Set<string>, limit = 6): Promise<SwapOption[]> {
  const { label } = jobOf(ctx.target, ctx.themes, ctx.tribe);
  const results = await scryfall.search(swapQuery(ctx), { order: 'edhrec' });
  return results
    .filter((c) => !ownedNames.has(c.name) && !ctx.deckNames.has(c.name) && c.name !== ctx.commander.name)
    .filter((c) => cardAllowed(c, ctx.bracket) && gcAllowed(c, ctx))
    .slice(0, limit)
    .map((c) => ({ card: c, owned: false, reason: `Popular ${label.toLowerCase()} pick` }));
}
