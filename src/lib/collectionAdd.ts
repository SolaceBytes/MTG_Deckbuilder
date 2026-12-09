// Adding cards to the collection by typed name ("Quick add").

import { parseQuickAdd } from './cardView';
import { addToFolder } from './db';
import * as scryfall from './scryfall';

/** Adds "2 Sol Ring; Arcane Signet" to a folder. Returns what was added and what wasn't found. */
export async function quickAddToFolder(text: string, folderId: string): Promise<{ added: string[]; failed: string[] }> {
  const added: string[] = [];
  const failed: string[] = [];
  for (const { quantity, name } of parseQuickAdd(text)) {
    try {
      const card = await scryfall.cardByName(name);
      await addToFolder(card, folderId, quantity);
      added.push(`${quantity}× ${card.name}`);
    } catch {
      failed.push(name);
    }
  }
  return { added, failed };
}

export const quickAddMessage = ({ added, failed }: { added: string[]; failed: string[] }) =>
  [added.length ? `Added ${added.join(', ')}` : '', failed.length ? `Couldn't find: ${failed.join(', ')}` : ''].filter(Boolean).join(' · ');
