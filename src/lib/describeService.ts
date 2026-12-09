// Glue between the descriptive deck builder (lib/describe.ts) and storage/network.

import { ROLE_LABEL, canBeCommander, primaryRole, type Role } from './analysis';
import { db, ownedCards, uid } from './db';
import type { PoolCard } from './deckBuilder';
import {
  buildFromDescription,
  commanderQuery,
  fitQueries,
  fitScore,
  pluralType,
  planUpdate,
  rankCommanders,
  type CommanderPick,
  type DescribedBuild,
  type DescriptionProfile,
  type PlannedChange,
  type UpdatePlan,
} from './describe';
import { saveDeck } from './history';
import * as scryfall from './scryfall';
import { ROLE_QUERY } from './upgrades';
import { resolveDeck } from './util';
import { THEMES, detectThemes } from './analysis';
import type { Bracket, Card, Color, Deck, DeckCard } from './types';

export interface DescribeOptions {
  bracket: Bracket;
  /** Also use cards you don't own (from Scryfall); they're marked "need". */
  includeUnowned: boolean;
  folderIds?: string[];
  assumeBasics?: boolean;
}

async function safeSearch(q: string, maxPages = 1): Promise<Card[]> {
  try {
    return await scryfall.search(q, { maxPages });
  } catch {
    return []; // offline or a bad query: build from the collection only
  }
}

/** Owned cards plus (optionally) on-theme and staple cards from Scryfall for the given colors. */
async function poolFor(p: DescriptionProfile, identity: Color[] | null, o: DescribeOptions): Promise<{ pool: PoolCard[]; owned: Set<string> }> {
  const mine = await ownedCards(o.folderIds);
  const owned = new Set(mine.map((x) => x.card.name));
  const pool: PoolCard[] = [...mine];
  if (o.includeUnowned) {
    const fetched: Card[] = [];
    for (const q of fitQueries(p, identity)) fetched.push(...(await safeSearch(q, 2)));
    if (identity) {
      // Supporting cards for the jobs every deck needs.
      const id = identity.join('') || 'C';
      for (const role of ['ramp', 'draw', 'removal', 'wipe'] as Role[]) fetched.push(...(await safeSearch(`id<=${id} legal:commander -t:basic ${ROLE_QUERY[role]}`)));
    }
    const seen = new Set(owned);
    for (const c of fetched) if (!seen.has(c.name)) (seen.add(c.name), pool.push({ card: c, quantity: 1 }));
  }
  return { pool, owned };
}

export interface NewDeckPlan {
  picks: CommanderPick[];
  build: DescribedBuild;
}

/** Choose a commander (unless given) and build a deck from the description. */
export async function planNewDeck(p: DescriptionProfile, o: DescribeOptions, commander?: Card, onStep?: (s: string) => void): Promise<NewDeckPlan> {
  let picks: CommanderPick[] = [];
  if (!commander) {
    onStep?.('Finding a commander that fits…');
    const broad = await poolFor(p, null, o);
    const candidates = broad.pool.map((x) => x.card).filter(canBeCommander);
    const q = o.includeUnowned ? commanderQuery(p) : null;
    if (q) candidates.push(...(await safeSearch(q)));
    picks = rankCommanders(p, candidates, broad.pool, broad.owned, o.bracket).slice(0, 6);
    if (!picks.length) throw new Error('No commander found for that description. Try naming a commander, or allow cards you don\'t own.');
    commander = picks[0].commander;
  }
  onStep?.(`Building around ${commander.name}…`);
  const { pool, owned } = await poolFor(p, commander.color_identity, o);
  const build = buildFromDescription(p, commander, pool, { bracket: o.bracket, assumeBasics: o.assumeBasics, owned });
  if (!owned.has(commander.name)) build.cards[0].missing = true;
  return { picks, build };
}

export async function saveDescribedDeck(plan: NewDeckPlan, p: DescriptionProfile, bracket: Bracket, name?: string): Promise<Deck> {
  const { build } = plan;
  await db.cards.bulkPut([build.commander, ...build.scored.map((s) => s.card).filter((c) => build.cards.some((dc) => dc.cardId === c.id))]);
  const flavor = p.presets[0]?.label ?? (p.creatureTypes[0] ? pluralType(p.creatureTypes[0]) : build.playstyle.themes[0]?.label ?? 'Custom');
  const deck: Deck = {
    id: uid(),
    name: name ?? `${build.commander.name.split(',')[0]} — ${flavor}`,
    format: 'commander',
    bracket,
    cards: build.cards,
    themes: build.playstyle.themes.map((t) => t.id),
    description: p.text.trim(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    generated: true,
  };
  await db.decks.add(deck);
  return deck;
}

/** What to change in an existing deck so it matches the description. */
export async function planDeckUpdate(deck: Deck, p: DescriptionProfile, o: DescribeOptions & { maxChanges?: number }): Promise<UpdatePlan> {
  const resolved = await resolveDeck(deck);
  const commander = resolved.find((c) => c.board === 'commander')?.card;
  const { pool, owned } = await poolFor(p, commander?.color_identity ?? null, o);
  const themes = deck.themes?.length ? THEMES.filter((t) => deck.themes!.includes(t.id)) : commander ? detectThemes(commander) : [];
  return planUpdate(
    p,
    resolved,
    pool.map((x) => x.card),
    { bracket: deck.bracket ?? 2, owned, maxChanges: o.maxChanges, themes },
  );
}

/** Applies the chosen changes as one entry in the deck's history (so Undo brings the old list back). */
export async function applyDeckUpdate(deck: Deck, changes: PlannedChange[], p: DescriptionProfile): Promise<void> {
  await db.cards.bulkPut(changes.map((c) => c.add));
  const cutNames = new Set(changes.map((c) => c.cut));
  const cards: DeckCard[] = deck.cards.filter((c) => !(c.board === 'main' && cutNames.has(c.name)));
  for (const ch of changes) {
    const f = fitScore(ch.add, p);
    const role = primaryRole(ch.add);
    cards.push({
      cardId: ch.add.id,
      name: ch.add.name,
      quantity: 1,
      board: 'main',
      category: role && role !== 'finisher' ? ROLE_LABEL[role] : f.typeHits[0] ? pluralType(f.typeHits[0]) : 'On Theme',
      missing: ch.owned ? undefined : true,
    });
  }
  await saveDeck(
    deck,
    { cards, description: p.text.trim() },
    `Updated from description: ${changes.length} swap${changes.length === 1 ? '' : 's'} (${changes
      .slice(0, 3)
      .map((c) => `${c.cut} → ${c.add.name}`)
      .join(', ')}${changes.length > 3 ? '…' : ''})`,
  );
}
