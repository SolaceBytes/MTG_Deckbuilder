// Commander Brackets (Wizards of the Coast, 2025).
// Game Changer status comes from Scryfall's `game_changer` field so it stays
// current when Wizards updates the list.

import { isExtraTurn, isMassLandDenial } from './analysis';
import type { Bracket, Card } from './types';

export interface BracketInfo {
  n: Bracket;
  name: string;
  summary: string;
  maxGameChangers: number;
  allowMassLandDenial: boolean;
  allowExtraTurns: boolean;
  allowTwoCardCombos: boolean;
}

export const BRACKETS: Record<Bracket, BracketInfo> = {
  1: {
    n: 1,
    name: 'Exhibition',
    summary: 'Ultra-casual, theme first. No Game Changers, land destruction, extra turns or two-card combos.',
    maxGameChangers: 0,
    allowMassLandDenial: false,
    allowExtraTurns: false,
    allowTwoCardCombos: false,
  },
  2: {
    n: 2,
    name: 'Core',
    summary: 'Precon level. No Game Changers, mass land denial, chained extra turns or two-card combos.',
    maxGameChangers: 0,
    allowMassLandDenial: false,
    allowExtraTurns: false,
    allowTwoCardCombos: false,
  },
  3: {
    n: 3,
    name: 'Upgraded',
    summary: 'Tuned decks. Up to three Game Changers; no mass land denial, chained extra turns or early two-card combos.',
    maxGameChangers: 3,
    allowMassLandDenial: false,
    allowExtraTurns: false,
    allowTwoCardCombos: false,
  },
  4: {
    n: 4,
    name: 'Optimized',
    summary: 'High power. No restrictions beyond the banned list.',
    maxGameChangers: Infinity,
    allowMassLandDenial: true,
    allowExtraTurns: true,
    allowTwoCardCombos: true,
  },
  5: {
    n: 5,
    name: 'cEDH',
    summary: 'Competitive. Built to win as fast and consistently as possible.',
    maxGameChangers: Infinity,
    allowMassLandDenial: true,
    allowExtraTurns: true,
    allowTwoCardCombos: true,
  },
};

/**
 * A short list of well-known two-card game-winning combos. Not exhaustive —
 * see Commander Spellbook for the full database.
 */
export const KNOWN_COMBOS: Array<[string, string]> = [
  ["Thassa's Oracle", 'Demonic Consultation'],
  ["Thassa's Oracle", 'Tainted Pact'],
  ['Laboratory Maniac', 'Demonic Consultation'],
  ['Exquisite Blood', 'Sanguine Bond'],
  ['Exquisite Blood', 'Vito, Thorn of the Dusk Rose'],
  ['Heliod, Sun-Crowned', 'Walking Ballista'],
  ['Kiki-Jiki, Mirror Breaker', 'Zealous Conscripts'],
  ['Kiki-Jiki, Mirror Breaker', 'Pestermite'],
  ['Kiki-Jiki, Mirror Breaker', 'Deceiver Exarch'],
  ['Splinter Twin', 'Pestermite'],
  ['Splinter Twin', 'Deceiver Exarch'],
  ['Dramatic Reversal', 'Isochron Scepter'],
  ['Mikaeus, the Unhallowed', 'Triskelion'],
  ['Mikaeus, the Unhallowed', 'Walking Ballista'],
  ['Niv-Mizzet, Parun', 'Curiosity'],
  ['Niv-Mizzet, the Firemind', 'Curiosity'],
  ['Basalt Monolith', 'Rings of Brighthearth'],
  ['Dualcaster Mage', 'Twinflame'],
  ['Painter\'s Servant', 'Grindstone'],
  ['Food Chain', 'Squee, the Immortal'],
  ['Worldgorger Dragon', 'Animate Dead'],
  ['Peregrine Drake', 'Deadeye Navigator'],
  ['Devoted Druid', 'Vizier of Remedies'],
  ['Sanguine Bond', 'Vito, Thorn of the Dusk Rose'],
  ['Underworld Breach', 'Lion\'s Eye Diamond'],
  ['Ghostly Flicker', 'Archaeomancer'],
  ['Dockside Extortionist', 'Temur Sabertooth'],
  ['Marwyn, the Nurturer', 'Umbral Mantle'],
  ['Bloodchief Ascension', 'Mindcrank'],
  ['Nim Deathmantle', 'Ashnod\'s Altar'],
];

export function combosIn(names: Iterable<string>): Array<[string, string]> {
  const set = new Set(names);
  return KNOWN_COMBOS.filter(([a, b]) => set.has(a) && set.has(b));
}

export interface BracketReport {
  bracket: Bracket;
  gameChangers: string[];
  massLandDenial: string[];
  extraTurns: string[];
  combos: Array<[string, string]>;
  reasons: string[];
}

/** Lowest bracket the card list fits in (by the published rules; power level itself is not measured). */
export function evaluateBracket(cards: Card[]): BracketReport {
  const gameChangers = cards.filter((c) => c.game_changer).map((c) => c.name);
  const massLandDenial = cards.filter(isMassLandDenial).map((c) => c.name);
  const extraTurns = cards.filter(isExtraTurn).map((c) => c.name);
  const combos = combosIn(cards.map((c) => c.name));
  const reasons: string[] = [];

  let bracket: Bracket = 2;
  if (gameChangers.length > 0) {
    bracket = 3;
    reasons.push(`${gameChangers.length} Game Changer${gameChangers.length > 1 ? 's' : ''}`);
  }
  if (gameChangers.length > 3) {
    bracket = 4;
    reasons.push('more than three Game Changers');
  }
  if (massLandDenial.length) {
    bracket = 4;
    reasons.push('mass land denial');
  }
  if (extraTurns.length > 1) {
    bracket = Math.max(bracket, 4) as Bracket;
    reasons.push('multiple extra-turn cards');
  } else if (extraTurns.length === 1) {
    bracket = Math.max(bracket, 3) as Bracket;
    reasons.push('an extra-turn card');
  }
  if (combos.length) {
    bracket = 4;
    reasons.push('a two-card combo');
  }
  if (!reasons.length) reasons.push('no Game Changers, land denial, extra turns or known two-card combos');
  return { bracket, gameChangers, massLandDenial, extraTurns, combos, reasons };
}

/** Is this single card allowed in a deck aimed at `bracket`? (Game Changer count is checked by the builder.) */
export function cardAllowed(c: Card, bracket: Bracket): boolean {
  const b = BRACKETS[bracket];
  if (!b.allowMassLandDenial && isMassLandDenial(c)) return false;
  if (!b.allowExtraTurns && isExtraTurn(c)) return false;
  if (b.maxGameChangers === 0 && c.game_changer) return false;
  return true;
}
