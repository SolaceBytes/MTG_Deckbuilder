// Local-first storage in IndexedDB (via Dexie). Everything lives on the device;
// use Settings → Backup to move data between the phone app and the website.

import Dexie, { type Table } from 'dexie';
import type { Card, CollectionEntry, Deck, DeckVersion, Folder } from './types';

export class DeckbuilderDB extends Dexie {
  cards!: Table<Card, string>;
  folders!: Table<Folder, string>;
  entries!: Table<CollectionEntry, string>;
  decks!: Table<Deck, string>;
  history!: Table<DeckVersion, string>;

  constructor() {
    super('mtg-deckbuilder');
    this.version(1).stores({
      cards: 'id, oracle_id, name',
      folders: 'id, name, createdAt',
      entries: 'id, folderId, cardId, addedAt',
      decks: 'id, name, updatedAt',
    });
    // v2: deck change log (a snapshot of the deck before each change).
    this.version(2).stores({ history: 'id, deckId, at' });
  }
}

export const db = new DeckbuilderDB();

export const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export async function ensureDefaultFolder(): Promise<Folder> {
  const first = await db.folders.orderBy('createdAt').first();
  if (first) return first;
  const folder: Folder = { id: uid(), name: 'Main collection', createdAt: Date.now() };
  await db.folders.add(folder);
  return folder;
}

export async function createFolder(name: string, description?: string): Promise<Folder> {
  const folder: Folder = { id: uid(), name: name.trim() || 'Untitled', description, createdAt: Date.now() };
  await db.folders.add(folder);
  return folder;
}

/** Adds copies of a card to a folder, merging with an existing line for the same printing + finish. */
export async function addToFolder(card: Card, folderId: string, quantity = 1, foil = false): Promise<void> {
  await db.transaction('rw', db.cards, db.entries, async () => {
    await db.cards.put(card);
    // (booleans can't be indexed in IndexedDB, so filter on foil in memory)
    const existing = await db.entries
      .where('cardId')
      .equals(card.id)
      .filter((e) => e.folderId === folderId && e.foil === foil)
      .first();
    if (existing) {
      await db.entries.update(existing.id, { quantity: existing.quantity + quantity });
    } else {
      await db.entries.add({
        id: uid(),
        folderId,
        cardId: card.id,
        quantity,
        foil,
        condition: 'NM',
        addedAt: Date.now(),
      });
    }
  });
}

export async function deleteFolder(folderId: string): Promise<void> {
  await db.transaction('rw', db.folders, db.entries, async () => {
    await db.entries.where('folderId').equals(folderId).delete();
    await db.folders.delete(folderId);
  });
}

export interface OwnedCard {
  card: Card;
  quantity: number;
  folders: string[];
}

/** The whole collection (or some folders), merged by printing. */
export async function ownedCards(folderIds?: string[]): Promise<OwnedCard[]> {
  const entries = folderIds?.length
    ? await db.entries.where('folderId').anyOf(folderIds).toArray()
    : await db.entries.toArray();
  const cards = new Map((await db.cards.bulkGet([...new Set(entries.map((e) => e.cardId))])).filter(Boolean).map((c) => [c!.id, c!]));
  const byId = new Map<string, OwnedCard>();
  for (const e of entries) {
    const card = cards.get(e.cardId);
    if (!card) continue;
    const o = byId.get(card.id) ?? { card, quantity: 0, folders: [] };
    o.quantity += e.quantity;
    if (!o.folders.includes(e.folderId)) o.folders.push(e.folderId);
    byId.set(card.id, o);
  }
  return [...byId.values()];
}

// ---------------------------------------------------------------------------
// Backup / restore (JSON) — the way to sync phone ↔ website without a server.

export interface Backup {
  app: 'mtg-deckbuilder';
  version: 1;
  exportedAt: string;
  cards: Card[];
  folders: Folder[];
  entries: CollectionEntry[];
  decks: Deck[];
  history?: DeckVersion[];
}

export async function exportBackup(): Promise<Backup> {
  return {
    app: 'mtg-deckbuilder',
    version: 1,
    exportedAt: new Date().toISOString(),
    cards: await db.cards.toArray(),
    folders: await db.folders.toArray(),
    entries: await db.entries.toArray(),
    decks: await db.decks.toArray(),
    history: await db.history.toArray(),
  };
}

export async function importBackup(data: Backup, mode: 'merge' | 'replace'): Promise<void> {
  if (data.app !== 'mtg-deckbuilder') throw new Error('This file is not a Deckbuilder backup.');
  await db.transaction('rw', [db.cards, db.folders, db.entries, db.decks, db.history], async () => {
    if (mode === 'replace') {
      await Promise.all([db.cards.clear(), db.folders.clear(), db.entries.clear(), db.decks.clear(), db.history.clear()]);
    }
    if (data.history) await db.history.bulkPut(data.history);
    await db.cards.bulkPut(data.cards);
    await db.folders.bulkPut(data.folders);
    await db.entries.bulkPut(data.entries);
    await db.decks.bulkPut(data.decks);
  });
}
