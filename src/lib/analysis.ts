// Rules-text heuristics: what role does a card play, and what themes does a
// commander care about? These are intentionally simple regexes over Oracle text.

import type { Card } from './types';

export type Role =
  | 'land'
  | 'ramp'
  | 'draw'
  | 'removal'
  | 'wipe'
  | 'counter'
  | 'tutor'
  | 'protection'
  | 'recursion'
  | 'finisher';

export const ROLE_LABEL: Record<Role, string> = {
  land: 'Lands',
  ramp: 'Ramp',
  draw: 'Card Draw',
  removal: 'Removal',
  wipe: 'Board Wipes',
  counter: 'Counterspells',
  tutor: 'Tutors',
  protection: 'Protection',
  recursion: 'Recursion',
  finisher: 'Finishers',
};

const text = (c: Card) => (c.oracle_text ?? '').toLowerCase().replace(new RegExp(escapeRe(c.name.toLowerCase()), 'g'), '~');

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const frontType = (c: Card) => (c.type_line.split('//')[0] ?? '').trim();
export const isLand = (c: Card) => /\bLand\b/.test(frontType(c));
export const isCreature = (c: Card) => /\bCreature\b/.test(frontType(c));
export const isBasicLand = (c: Card) => /\bBasic\b.*\bLand\b/.test(c.type_line);

export function canBeCommander(c: Card): boolean {
  if (!c.legal_commander) return false;
  const front = frontType(c);
  if (/\bLegendary\b/.test(front) && /\bCreature\b/.test(front)) return true;
  // Some legendary vehicles/spacecraft also qualify; "can be your commander" covers planeswalkers etc.
  return /can be your commander/i.test(c.oracle_text);
}

const ROLE_TESTS: Array<[Role, (t: string, c: Card) => boolean]> = [
  ['land', (_t, c) => isLand(c)],
  [
    'ramp',
    (t, c) =>
      (!isLand(c) && /\{t\}[^.]*: add \{|: add (one|two|three) mana|add \{[wubrgc]\}/.test(t) && c.cmc <= 4) ||
      /search your library for (up to (one|two|three) )?(a |an )?(basic )?(land|forest|plains|island|swamp|mountain)[^.]*(onto the battlefield|put (it|them) onto)/.test(t) ||
      /put (a|up to one) land card from your hand onto the battlefield/.test(t) ||
      /you may play an additional land/.test(t) ||
      /create (a|two|x) treasure token/.test(t),
  ],
  [
    'draw',
    (t) =>
      /\bdraws? (a|two|three|four|x|that many|cards equal)\b|\bdraw (a|two|three|x) cards?\b/.test(t) ||
      /exile the top [^.]* cards? of your library[^.]*you may (play|cast)/.test(t) ||
      /whenever [^.]* (deals combat damage|attacks|dies)[^.]*draw/.test(t),
  ],
  [
    'wipe',
    (t) =>
      /(destroy|exile) all (creatures|nonland permanents|other creatures|artifacts|enchantments|permanents)/.test(t) ||
      /deals \d+ damage to each creature/.test(t) ||
      /all creatures get -\d+\/-\d+/.test(t) ||
      /return all (nonland permanents|creatures) to their owners' hands/.test(t) ||
      /each player sacrifices (all|a creature)/.test(t),
  ],
  [
    'removal',
    (t) =>
      /(destroy|exile) target (creature|artifact|enchantment|planeswalker|permanent|nonland permanent|nonland|attacking|tapped|creature or planeswalker)/.test(t) ||
      /deals (\d+|x) damage to (any target|target creature|target creature or planeswalker)/.test(t) ||
      /target creature gets -\d+\/-\d+|target creature gets -x\/-x/.test(t) ||
      /return target (nonland permanent|creature|artifact or creature) to its owner's hand/.test(t) ||
      /(fights|fight) (target|another target|up to one target)/.test(t) ||
      /target (player|opponent) sacrifices (a|an) (creature|attacking)/.test(t),
  ],
  ['counter', (t) => /counter target (spell|noncreature spell|creature spell|instant|activated)/.test(t)],
  ['tutor', (t) => /search your library for (a|an|up to \w+) (card|creature card|instant|sorcery|artifact|enchantment)(?! named)/.test(t) && !/basic land/.test(t)],
  [
    'protection',
    (t) =>
      /(creatures|permanents) you control (gain|have) (hexproof|indestructible|shroud|protection)/.test(t) ||
      /(target|equipped|enchanted) (creature|permanent)[^.]*(gains?|has) (hexproof|indestructible|shroud|protection)/.test(t) ||
      /phase out/.test(t),
  ],
  [
    'recursion',
    (t) =>
      /return (target|up to \w+ target|a|all) [^.]*cards? from your graveyard to (your hand|the battlefield)/.test(t) ||
      /return [^.]* from your graveyard to the battlefield/.test(t),
  ],
  [
    'finisher',
    (t, c) =>
      /you win the game|each opponent loses \d+ life|extra combat|creatures you control get \+\d+\/\+\d+ and gain trample/.test(t) ||
      (isCreature(c) && c.cmc >= 6 && /(flying|trample|annihilator|double strike)/.test(t)),
  ],
];

export function rolesOf(c: Card): Role[] {
  const t = text(c);
  return ROLE_TESTS.filter(([, test]) => test(t, c)).map(([r]) => r);
}

/** The single role a card is filed under in a deck list. */
export function primaryRole(c: Card): Role | undefined {
  const r = rolesOf(c);
  if (r.includes('land')) return 'land';
  const order: Role[] = ['wipe', 'ramp', 'removal', 'counter', 'draw', 'tutor', 'protection', 'recursion', 'finisher'];
  return order.find((x) => r.includes(x));
}

// ---------------------------------------------------------------------------
// Themes

export interface Theme {
  id: string;
  label: string;
  /** Matches a commander that cares about this theme. */
  commander: RegExp;
  /** Matches a card that supports this theme. */
  card: RegExp;
  /** One sentence used in primers. */
  plan: string;
}

export const THEMES: Theme[] = [
  {
    id: 'tokens',
    label: 'Tokens',
    commander: /create[^.]*tokens?|for each creature you control|whenever (one or more )?(other )?(creatures?|tokens?) (you control )?enters?/,
    card: /create[^.]*creature tokens?|populate|creatures you control get \+|whenever (one or more )?(other )?creatures? (you control )?enters?|tokens? you control/,
    plan: 'go wide with creature tokens and convert the board into damage with anthems and payoffs',
  },
  {
    id: 'counters',
    label: '+1/+1 Counters',
    commander: /\+1\/\+1 counters?|proliferate/,
    card: /\+1\/\+1 counters?|proliferate|modular|evolve|graft/,
    plan: 'spread +1/+1 counters, then multiply them with proliferate and doubling effects',
  },
  {
    id: 'graveyard',
    label: 'Graveyard',
    commander: /from your graveyard|cards? in your graveyard|mill|dredge|whenever [^.]* put into your graveyard/,
    card: /from your graveyard|in your graveyard|\bmills?\b|dredge|flashback|unearth|escape|embalm|eternalize|surveil|self-mill/,
    plan: 'fill the graveyard and recur the best threats from it',
  },
  {
    id: 'sacrifice',
    label: 'Sacrifice / Aristocrats',
    commander: /sacrifices? (a|another|one or more)|whenever [^.]*(creature|permanent)[^.]* dies/,
    card: /sacrifice (a|another) (creature|permanent|artifact)|whenever [^.]*(creature|another creature)[^.]* dies|each opponent loses \d+ life/,
    plan: 'sacrifice fodder for value and drain opponents with death triggers',
  },
  {
    id: 'artifacts',
    label: 'Artifacts',
    commander: /artifacts?( spells?)? you (control|cast)|artifact (spell|enters)|whenever you cast an artifact/,
    card: /artifact|treasure|clue|food|equipment/,
    plan: 'deploy cheap artifacts and turn them into mana, cards and damage',
  },
  {
    id: 'enchantments',
    label: 'Enchantments',
    commander: /enchantment (spell|enters)|enchantments you control|constellation|whenever you cast an enchantment|aura/,
    card: /enchantment|constellation|aura/,
    plan: 'build an engine out of enchantments and their cast/enter triggers',
  },
  {
    id: 'spells',
    label: 'Spellslinger',
    commander: /instant (or|and) sorcery|noncreature spell|whenever you cast (an|a) (instant|sorcery)|magecraft|copy target (instant|sorcery)/,
    card: /instant|sorcery|noncreature spell|magecraft|prowess|copy target/,
    plan: 'chain instants and sorceries to trigger spell payoffs',
  },
  {
    id: 'lifegain',
    label: 'Lifegain',
    commander: /gain(s)? [^.]*life|lifelink|whenever you gain life/,
    card: /gains? [^.]*life|lifelink|whenever you gain life/,
    plan: 'gain life every turn and turn each life-gain trigger into value',
  },
  {
    id: 'landfall',
    label: 'Landfall / Lands',
    commander: /landfall|whenever a land (you control )?enters|play an additional land|lands you control/,
    card: /landfall|whenever a land|additional land|search your library for [^.]*land|lands? you control/,
    plan: 'make extra land drops and trigger landfall payoffs every turn',
  },
  {
    id: 'voltron',
    label: 'Voltron (Equipment & Auras)',
    commander: /equipped|enchanted creature|aura|equipment|commander damage|double strike/,
    card: /equip|equipped creature|enchant creature|enchanted creature gets|double strike|hexproof/,
    plan: 'suit up the commander with equipment and auras and win with commander damage',
  },
  {
    id: 'combat',
    label: 'Aggro / Combat',
    commander: /whenever [^.]* attacks|combat damage to a player|extra combat|attacking creatures/,
    card: /haste|whenever [^.]* attacks|combat damage to a player|extra combat|double strike|menace|trample/,
    plan: 'pressure opponents early and push through combat damage',
  },
  {
    id: 'draw',
    label: 'Card Draw Matters',
    commander: /whenever you draw|second card each turn|wheel|each player draws/,
    card: /whenever you draw|draw (two|three|x) cards|each player draws|discard your hand/,
    plan: 'draw extra cards every turn and punish opponents with draw triggers',
  },
  {
    id: 'blink',
    label: 'Blink / ETB',
    commander: /exile [^.]*then return|enters the battlefield|enters, |flicker/,
    card: /exile [^.]* then return (it|them|that card)|when [^.]* enters|panharmonicon/,
    plan: 'repeatedly flicker creatures to re-use their enter-the-battlefield abilities',
  },
];

export function detectThemes(commander: Card): Theme[] {
  const t = text(commander);
  const found = THEMES.filter((th) => th.commander.test(t));
  return found.slice(0, 3);
}

// --- Tribal ---------------------------------------------------------------

const TRIBES = [
  'Angel', 'Artificer', 'Assassin', 'Beast', 'Bird', 'Cat', 'Cleric', 'Construct', 'Demon', 'Dinosaur',
  'Dog', 'Dragon', 'Druid', 'Dwarf', 'Eldrazi', 'Elemental', 'Elf', 'Faerie', 'Fungus', 'Giant',
  'Goblin', 'Horror', 'Human', 'Hydra', 'Insect', 'Knight', 'Merfolk', 'Minotaur', 'Ninja', 'Phyrexian',
  'Pirate', 'Rat', 'Rogue', 'Saproling', 'Shaman', 'Sliver', 'Snake', 'Soldier', 'Sphinx', 'Spider',
  'Spirit', 'Squirrel', 'Treefolk', 'Vampire', 'Warrior', 'Wizard', 'Wolf', 'Werewolf', 'Zombie',
];

const plural = (t: string) =>
  ({ Elf: 'Elves', Dwarf: 'Dwarves', Wolf: 'Wolves', Werewolf: 'Werewolves', Fungus: 'Fungi', Phyrexian: 'Phyrexians' })[t] ?? `${t}s`;

/** Creature type the commander's text refers to ("Elves you control", "another Zombie", ...). */
export function detectTribe(commander: Card): string | undefined {
  const t = commander.oracle_text;
  return TRIBES.find((tribe) => {
    const either = `(${tribe}|${plural(tribe)})`;
    return new RegExp(
      `\\b(other|another|each|target|chosen) ${tribe}\\b|\\b${plural(tribe)} you control|\\b${tribe} (spells?|cards?|creatures? you control)|\\b${either} (you control )?get \\+`,
    ).test(t);
  });
}

export function supportsTribe(c: Card, tribe: string): boolean {
  return new RegExp(`\\b(${tribe}|${plural(tribe)})\\b`).test(c.type_line) || new RegExp(`\\b(${tribe}|${plural(tribe)})\\b`).test(c.oracle_text);
}

export function themeMatches(c: Card, themes: Theme[], tribe?: string): string[] {
  const t = text(c);
  const hits = themes.filter((th) => th.card.test(t) || (th.id === 'artifacts' && /Artifact/.test(c.type_line)) || (th.id === 'enchantments' && /Enchantment/.test(c.type_line)) || (th.id === 'spells' && /Instant|Sorcery/.test(c.type_line))).map((th) => th.id);
  if (tribe && supportsTribe(c, tribe)) hits.push(`tribe:${tribe}`);
  return hits;
}

// --- Bracket flags -------------------------------------------------------

export const isMassLandDenial = (c: Card) =>
  /(destroy|exile) all (lands|nonbasic lands)|each player sacrifices (all|\w+) lands|lands don't untap during|players can't untap lands/.test(text(c));

export const isExtraTurn = (c: Card) => /take an extra turn/.test(text(c));
