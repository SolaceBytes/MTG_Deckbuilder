import { db } from './db';
import { ownKey, syntheticBasic, withOwnership, type ResolvedCard } from './stats';
import type { Deck } from './types';

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for browsers that block the async clipboard API.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function download(filename: string, content: string, type = 'text/plain') {
  const blob = new Blob([content], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Share sheet on phones (falls back to download). */
export async function shareOrDownload(filename: string, content: string, type = 'text/plain') {
  const file = new File([content], filename, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch {
      /* user cancelled → fall back */
    }
  }
  download(filename, content, type);
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'export';

/** Names of every card in the collection (all folders), as ownKey()s. */
export async function ownedKeys(): Promise<Set<string>> {
  const ids = [...new Set((await db.entries.toArray()).filter((e) => e.quantity > 0).map((e) => e.cardId))];
  return new Set((await db.cards.bulkGet(ids)).filter(Boolean).map((c) => ownKey(c!.name)));
}

/**
 * The deck's cards with full card data. The "need" mark is worked out from the collection
 * right now (pass `owned` to reuse a set you already have), not from when the card was added.
 */
export async function resolveDeck(deck: Deck, owned?: Set<string>): Promise<ResolvedCard[]> {
  const ids = deck.cards.map((c) => c.cardId).filter((id) => !id.startsWith('basic:'));
  const cards = new Map((await db.cards.bulkGet(ids)).filter(Boolean).map((c) => [c!.id, c!]));
  const resolved = deck.cards.map((dc) => ({ ...dc, card: cards.get(dc.cardId) ?? syntheticBasic(dc.name) }));
  return withOwnership(resolved, owned ?? (await ownedKeys()));
}

export const money = (n: number) => `$${n.toFixed(2)}`;
