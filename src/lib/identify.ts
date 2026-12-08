// Turns OCR text from a card photo into a Scryfall card.
// Strategy: (1) set code + collector number from the bottom-left of modern cards
// gives the exact printing; (2) otherwise fuzzy-match the card name from the title bar.

import * as scryfall from './scryfall';
import type { Card } from './types';

export function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

/** 0–1 similarity between two card names (ignores case, punctuation, accents). */
export function similarity(a: string, b: string): number {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return 0;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}

/** Cleans OCR'd title text: drops mana symbols misread as letters, stray punctuation, etc. */
export function cleanTitle(raw: string): string {
  const line =
    raw
      .split(/\n/)
      .map((l) => l.trim())
      .filter((l) => /[A-Za-z]{2,}/.test(l))
      .sort((a, b) => b.replace(/[^A-Za-z]/g, '').length - a.replace(/[^A-Za-z]/g, '').length)[0] ?? '';
  return line
    .replace(/[|_~`"“”{}[\]<>@#$%^&*=+\\]/g, ' ')
    .replace(/\s[^\sA-Za-z',-]+$/g, '') // trailing junk (mana cost read as symbols)
    .replace(/(\s[A-Za-z0-9]{1,2})+$/g, (m) => (/^[\s]?(of|to|in|the|a)$/i.test(m) ? m : '')) // trailing 1-2 char fragments
    .replace(/\s+/g, ' ')
    .trim();
}

export interface SetNumber {
  set: string;
  number: string;
  lang?: string;
}

const LANGS = ['EN', 'ES', 'FR', 'DE', 'IT', 'PT', 'JA', 'JP', 'KO', 'RU', 'ZHS', 'ZHT', 'CS', 'CT', 'PH'];
const LANG_MAP: Record<string, string> = { JP: 'ja', CS: 'zhs', CT: 'zht' };

/**
 * Parses the collector line of a modern card (2014+), e.g.
 *   "0123/0280 R\nMKM • EN"   or   "R 0123\nWOE • EN  Artist Name".
 */
export function parseCollectorLine(raw: string): SetNumber | undefined {
  const t = raw.toUpperCase().replace(/[•·*°]/g, ' ').replace(/\s+/g, ' ');
  const setM = t.match(new RegExp(`\\b([A-Z0-9]{3,5})\\s+(${LANGS.join('|')})\\b`));
  const numM = t.match(/\b0*(\d{1,4})\s*\/\s*\d{1,4}\b/) ?? t.match(/\b[CURMLSTP]\s+0*(\d{1,4})\b/) ?? t.match(/\b0*(\d{1,4})\s+[CURMLSTP]\b/);
  if (!setM || !numM) return undefined;
  const lang = setM[2];
  return { set: setM[1].toLowerCase(), number: numM[1], lang: LANG_MAP[lang] ?? lang.toLowerCase() };
}

export interface Identification {
  card: Card;
  method: 'set-number' | 'name';
  confidence: number;
  titleText: string;
}

export async function identify(titleOcr: string, collectorOcr: string): Promise<Identification> {
  const title = cleanTitle(titleOcr);
  const sn = parseCollectorLine(collectorOcr);

  if (sn) {
    try {
      const card = await scryfall.cardBySetNumber(sn.set, sn.number, sn.lang).catch(() => scryfall.cardBySetNumber(sn.set, sn.number));
      const sim = title ? similarity(title, card.name.split(' // ')[0]) : 0.6;
      // Accept when the title agrees, or when we couldn't read the title at all (non-English cards, etc.).
      if (sim >= 0.5 || title.length < 3) return { card, method: 'set-number', confidence: Math.max(sim, 0.6), titleText: title };
    } catch {
      /* fall through to name search */
    }
  }

  if (title.length < 3) throw new Error("Couldn't read the card name. Hold the card flat inside the frame, in good light.");

  try {
    const card = await scryfall.cardByName(title);
    return { card, method: 'name', confidence: similarity(title, card.name.split(' // ')[0]), titleText: title };
  } catch {
    // Fuzzy lookup failed (ambiguous/garbled): try autocomplete on progressively shorter prefixes.
    const words = title.split(' ');
    for (let n = words.length; n >= 1; n--) {
      const names = await scryfall.autocomplete(words.slice(0, n).join(' '));
      if (names.length) {
        const best = names.map((nm) => ({ nm, s: similarity(title, nm) })).sort((a, b) => b.s - a.s)[0];
        if (best.s >= 0.45) {
          const card = await scryfall.cardByName(best.nm);
          return { card, method: 'name', confidence: best.s, titleText: title };
        }
      }
    }
  }
  throw new Error(`No card found for "${title}". Try again or search by name.`);
}
