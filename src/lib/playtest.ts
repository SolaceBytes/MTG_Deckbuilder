// Opens a deck in Archidekt's playtester.

import { archidektPlaytestUrl, deckArchidektText } from './exporters';
import * as scryfall from './scryfall';
import type { ResolvedCard } from './stats';
import { copyText } from './util';

const basicIds = new Map<string, string>();

/** Scryfall ids for basic lands that were added without a scanned printing. */
async function resolveBasics(cards: ResolvedCard[]): Promise<void> {
  const names = [...new Set(cards.filter((c) => c.card.id.startsWith('basic:')).map((c) => c.name))].filter((n) => !basicIds.has(n));
  for (const name of names) {
    try {
      basicIds.set(name, (await scryfall.cardByName(name)).id);
    } catch {
      /* skipped in the link; the text copy still has it */
    }
  }
}

/**
 * Opens the playtester in a new tab with the deck loaded. The tab is opened right away
 * (inside the click) so popup blockers allow it, then pointed at the deck once the link is ready.
 * Also copies the Archidekt import text as a backup. Returns how many cards were left out.
 */
export async function playtestOnArchidekt(cards: ResolvedCard[]): Promise<{ skipped: string[] }> {
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  await resolveBasics(cards);
  const skipped: string[] = [];
  const url = archidektPlaytestUrl(cards, (c) => {
    const id = c.card.id.startsWith('basic:') ? basicIds.get(c.name) : c.card.id;
    if (!id && c.board !== 'maybe') skipped.push(c.name);
    return id;
  });
  copyText(deckArchidektText(cards)).catch(() => {});
  if (tab && !tab.closed) tab.location.replace(url);
  else window.open(url, '_blank', 'noopener');
  return { skipped };
}
