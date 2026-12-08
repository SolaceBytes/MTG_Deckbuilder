// Deck change log: before every change to a deck's cards, the previous card
// list is saved with a short description, so older versions can be viewed or restored.

import { db, uid } from './db';
import type { Deck, DeckCard, DeckVersion } from './types';

export const MAX_VERSIONS_PER_DECK = 200;

const key = (c: DeckCard) => `${c.board}|${c.name}`;
const boardLabel = { commander: 'commander', main: 'deck', maybe: 'maybeboard' } as const;

export interface CardDiff {
  added: DeckCard[];
  removed: DeckCard[];
  /** Same card, different quantity. */
  changed: Array<{ name: string; board: DeckCard['board']; from: number; to: number }>;
}

export function diffCards(before: DeckCard[], after: DeckCard[]): CardDiff {
  const a = new Map(before.map((c) => [key(c), c]));
  const b = new Map(after.map((c) => [key(c), c]));
  const added = after.filter((c) => !a.has(key(c)));
  const removed = before.filter((c) => !b.has(key(c)));
  const changed = after
    .filter((c) => a.has(key(c)) && a.get(key(c))!.quantity !== c.quantity)
    .map((c) => ({ name: c.name, board: c.board, from: a.get(key(c))!.quantity, to: c.quantity }));
  return { added, removed, changed };
}

/** Human-readable summary of a change, e.g. "Swapped Murder → Go for the Throat". */
export function describeChange(before: DeckCard[], after: DeckCard[]): string {
  const { added, removed, changed } = diffCards(before, after);
  const names = (cs: DeckCard[]) => list(cs.map((c) => c.name));

  // A card moving between boards shows up as removed + added with the same name.
  const moved = added.filter((x) => removed.some((r) => r.name === x.name));
  if (moved.length && moved.length === added.length && moved.length === removed.length) {
    return `Moved ${names(moved)} to the ${boardLabel[moved[0].board]}`;
  }
  const parts: string[] = [];
  if (added.length === 1 && removed.length === 1 && added[0].board === removed[0].board) {
    return `Swapped ${removed[0].name} → ${added[0].name}`;
  }
  if (removed.length) parts.push(`Removed ${names(removed)}`);
  if (added.length) parts.push(`Added ${names(added)}`);
  for (const c of changed) parts.push(`${c.name} ${c.from} → ${c.to}`);
  return parts.join('; ') || 'No card changes';
}

function list(items: string[]) {
  return items.length > 3 ? `${items.slice(0, 3).join(', ')} and ${items.length - 3} more` : items.join(', ');
}

/** Saves a deck change, logging the card list from before it. */
export async function saveDeck(deck: Deck, patch: Partial<Deck>, summary?: string): Promise<void> {
  await db.transaction('rw', db.decks, db.history, async () => {
    if (patch.cards) {
      const text = summary ?? describeChange(deck.cards, patch.cards);
      const version: DeckVersion = { id: uid(), deckId: deck.id, at: Date.now(), summary: text, cards: deck.cards };
      await db.history.add(version);
      const all = await db.history.where('deckId').equals(deck.id).sortBy('at');
      if (all.length > MAX_VERSIONS_PER_DECK) await db.history.bulkDelete(all.slice(0, all.length - MAX_VERSIONS_PER_DECK).map((v) => v.id));
    }
    await db.decks.update(deck.id, { ...patch, updatedAt: Date.now() });
  });
}

export const deckHistory = (deckId: string) => db.history.where('deckId').equals(deckId).reverse().sortBy('at');

/** Steps back one change: restores the newest snapshot and removes it from the log. Returns its summary. */
export async function undoLast(deck: Deck): Promise<string | undefined> {
  return db.transaction('rw', db.decks, db.history, async () => {
    const [last] = await db.history.where('deckId').equals(deck.id).reverse().sortBy('at');
    if (!last) return undefined;
    await db.decks.update(deck.id, { cards: last.cards, updatedAt: Date.now() });
    await db.history.delete(last.id);
    return last.summary;
  });
}
