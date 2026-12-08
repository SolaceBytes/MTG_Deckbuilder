// Glue between the pure deck builder and storage/network.

import { THEMES, detectThemes, detectTribe, rolesOf, type Role } from './analysis';
import { db, ownedCards, uid } from './db';
import { buildDeck, type BuildOptions, type BuildResult } from './deckBuilder';
import { findUpgrades } from './upgrades';
import { resolveDeck } from './util';
import type { Bracket, Card, Deck } from './types';

export async function generate(commander: Card, folderIds: string[] | undefined, opts: BuildOptions): Promise<BuildResult> {
  const pool = await ownedCards(folderIds);
  const result = buildDeck(commander, pool, opts);
  const owned = new Set(pool.map((p) => p.card.name));
  if (!owned.has(commander.name)) result.cards[0].missing = true;
  return result;
}

export async function saveGenerated(result: BuildResult, bracket: Bracket, name?: string): Promise<Deck> {
  await db.cards.put(result.commander);
  const deck: Deck = {
    id: uid(),
    name: name ?? `${result.commander.name.split(',')[0]} — ${result.themes[0]?.label ?? 'Generated'}`,
    format: 'commander',
    bracket,
    cards: result.cards,
    themes: result.themes.map((t) => t.id),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    generated: true,
  };
  await db.decks.add(deck);
  return deck;
}

/** Fetch up to 10 upgrade suggestions from Scryfall and store them on the deck. */
export async function refreshUpgrades(deckId: string): Promise<Deck> {
  const deck = await db.decks.get(deckId);
  if (!deck) throw new Error('Deck not found');
  const resolved = await resolveDeck(deck);
  const commander = resolved.find((c) => c.board === 'commander')?.card;
  if (!commander) throw new Error('Pick a commander first.');
  const main = resolved.filter((c) => c.board === 'main').map((c) => c.card);
  const themes = deck.themes?.length ? THEMES.filter((t) => deck.themes!.includes(t.id)) : detectThemes(commander);
  const roleCounts: Partial<Record<Role, number>> = {};
  for (const c of main) for (const r of rolesOf(c)) roleCounts[r] = (roleCounts[r] ?? 0) + 1;
  const owned = new Set((await ownedCards()).map((o) => o.card.name));
  const upgrades = await findUpgrades({
    commander,
    deckCards: main,
    themes,
    tribe: detectTribe(commander),
    roleCounts,
    bracket: deck.bracket ?? 2,
    owned,
  });
  await db.decks.update(deckId, { upgrades, updatedAt: Date.now() });
  return { ...deck, upgrades };
}
