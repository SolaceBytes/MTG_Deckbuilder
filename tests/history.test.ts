import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/lib/db';
import { describeChange, diffCards, deckHistory, saveDeck, undoLast } from '../src/lib/history';
import { ownedSwaps, swapQuery, type SwapContext } from '../src/lib/swaps';
import { detectThemes } from '../src/lib/analysis';
import type { Deck, DeckCard } from '../src/lib/types';
import { commanders, mk, pool } from './fixtures';

const dc = (name: string, board: DeckCard['board'] = 'main', quantity = 1): DeckCard => ({ cardId: name, name, quantity, board });

describe('describeChange', () => {
  const base = [dc('Meren', 'commander'), dc('Murder'), dc('Forest', 'main', 30)];
  it('names removals, additions, swaps, moves and quantity changes', () => {
    expect(describeChange(base, base.filter((c) => c.name !== 'Murder'))).toBe('Removed Murder');
    expect(describeChange(base, [...base, dc('Sol Ring')])).toBe('Added Sol Ring');
    expect(describeChange(base, base.map((c) => (c.name === 'Murder' ? dc('Go for the Throat') : c)))).toBe('Swapped Murder → Go for the Throat');
    expect(describeChange(base, base.map((c) => (c.name === 'Murder' ? { ...c, board: 'maybe' as const } : c)))).toBe('Moved Murder to the maybeboard');
    expect(describeChange(base, base.map((c) => (c.name === 'Forest' ? { ...c, quantity: 29 } : c)))).toBe('Forest 30 → 29');
    expect(diffCards(base, base)).toEqual({ added: [], removed: [], changed: [] });
  });
});

describe('deck history storage', () => {
  beforeEach(async () => {
    await db.decks.clear();
    await db.history.clear();
  });

  it('logs the deck before each change and undoes step by step', async () => {
    const v0 = [dc('Meren', 'commander'), dc('Murder'), dc('Harmonize')];
    const deck: Deck = { id: 'd1', name: 'Test', format: 'commander', cards: v0, createdAt: 0, updatedAt: 0 };
    await db.decks.add(deck);

    const v1 = v0.filter((c) => c.name !== 'Murder');
    await saveDeck(deck, { cards: v1 });
    const deck1 = (await db.decks.get('d1'))!;
    const v2 = [...v1, dc('Sol Ring')];
    await saveDeck(deck1, { cards: v2 });
    await saveDeck((await db.decks.get('d1'))!, { name: 'Renamed' }); // not a card change → not logged

    const log = await deckHistory('d1');
    expect(log.map((v) => v.summary)).toEqual(['Added Sol Ring', 'Removed Murder']);
    expect(log[1].cards.map((c) => c.name)).toContain('Murder'); // original list kept

    expect(await undoLast((await db.decks.get('d1'))!)).toBe('Added Sol Ring');
    expect((await db.decks.get('d1'))!.cards.map((c) => c.name)).toEqual(['Meren', 'Harmonize']);
    expect(await undoLast((await db.decks.get('d1'))!)).toBe('Removed Murder');
    expect((await db.decks.get('d1'))!.cards).toEqual(v0);
    expect(await undoLast((await db.decks.get('d1'))!)).toBeUndefined();
    expect((await db.decks.get('d1'))!.name).toBe('Renamed');
  });
});

describe('swap suggestions', () => {
  const byName = (n: string) => pool.find((c) => c.name === n)!;
  const ctx = (target: string, bracket: 2 | 4 = 2): SwapContext => ({
    target: byName(target),
    commander: commanders.meren,
    themes: detectThemes(commanders.meren),
    bracket,
    deckNames: new Set(['Meren of Clan Nel Toth', target, 'Llanowar Elves']),
    gameChangers: 0,
  });
  const asPool = pool.map((card) => ({ card, quantity: 1 }));

  it('suggests owned cards that do the same job, in colors and bracket', () => {
    const ramp = ownedSwaps(ctx('Cultivate'), asPool).map((o) => o.card.name);
    expect(ramp).toContain('Sol Ring');
    expect(ramp).not.toContain('Llanowar Elves'); // already in the deck
    expect(ramp).not.toContain('Overgrown Tomb'); // lands only replace lands
    const removal = ownedSwaps(ctx('Murder'), asPool).map((o) => o.card.name);
    expect(removal).not.toContain('Lightning Bolt'); // off-color
    expect(ownedSwaps(ctx('Murder'), asPool).every((o) => !o.card.game_changer)).toBe(true);
  });

  it('builds a Scryfall query for the same role', () => {
    const q = swapQuery(ctx('Murder'));
    expect(q).toContain('id<=BG');
    expect(q).toContain('otag:removal');
    expect(q).toContain('-is:gamechanger');
    expect(q).toContain('mv<=4');
    expect(swapQuery(ctx('Overgrown Tomb'))).toContain('t:land');
    expect(swapQuery({ ...ctx('Murder', 4) })).not.toContain('gamechanger');
    expect(swapQuery({ ...ctx('Murder'), target: mk({ name: 'Vanilla', type_line: 'Creature — Bear', cmc: 2 }) })).toContain('t:creature');
  });
});
