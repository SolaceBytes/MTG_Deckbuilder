// Descriptive deck builder: turn a written description ("a high fantasy deck where every
// creature is a dragon, unicorn, wizard or dwarf") into something cards can be scored
// against, then build a new deck or rework an existing one around it.
// Pure functions only (no network/DB) so the logic is easy to test.

import { THEMES, isCreature, isLand, rolesOf, themeMatches, type Role, type Theme } from './analysis';
import { cardAllowed } from './brackets';
import { ROLE_TARGETS, buildDeck, quality, withinIdentity, type BuildResult, type PoolCard } from './deckBuilder';
import type { ResolvedCard } from './stats';
import type { Bracket, Card, Color } from './types';

// ---------------------------------------------------------------------------
// Vocabulary

/** Creature types people are likely to describe (singular, as printed on cards). */
/** Types that are also everyday words ("wall", "eye"); never read from a description. */
const AMBIGUOUS = new Set(['Egg', 'Eye', 'Orb', 'Prism', 'Sand', 'Spike', 'Splinter', 'Weird', 'Wall', 'Guest', 'Elder', 'Carrier', 'Mount', 'Reflection', 'Coward', 'Deserter', 'Employee', 'Gamer', 'Bringer', 'Glimmer', 'Sponge', 'Sculpture', 'Survivor', 'Child', 'Spawn', 'Processor', 'Incarnation', 'Avatar', 'Pest', 'Drone', 'Mite', 'Germ', 'Ally', 'Rebel', 'Pilot', 'Scout']);

export const CREATURE_TYPES = [
  'Advisor', 'Aetherborn', 'Alien', 'Ally', 'Angel', 'Antelope', 'Ape', 'Archer', 'Archon', 'Armadillo', 'Artificer',
  'Assassin', 'Assembly-Worker', 'Astartes', 'Atog', 'Aurochs', 'Avatar', 'Azra', 'Badger', 'Balloon', 'Barbarian', 'Bard',
  'Basilisk', 'Bat', 'Bear', 'Beast', 'Beeble', 'Beholder', 'Berserker', 'Bird', 'Blinkmoth', 'Boar', 'Bringer',
  'Brushwagg', 'Camarid', 'Camel', 'Capybara', 'Caribou', 'Carrier', 'Cat', 'Centaur', 'Cephalid', 'Child', 'Chimera',
  'Citizen', 'Cleric', 'Clown', 'Cockatrice', 'Construct', 'Coward', 'Coyote', 'Crab', 'Crocodile', 'Cyberman', 'Cyclops',
  'Dalek', 'Dauthi', 'Demigod', 'Demon', 'Deserter', 'Detective', 'Devil', 'Dinosaur', 'Djinn', 'Doctor', 'Dog', 'Dragon',
  'Drake', 'Dreadnought', 'Drone', 'Druid', 'Dryad', 'Dwarf', 'Efreet', 'Egg', 'Elder', 'Eldrazi', 'Elemental', 'Elephant',
  'Elf', 'Elk', 'Employee', 'Eye', 'Faerie', 'Ferret', 'Fish', 'Flagbearer', 'Fox', 'Fractal', 'Frog', 'Fungus', 'Gamer',
  'Gargoyle', 'Germ', 'Giant', 'Gith', 'Glimmer', 'Gnoll', 'Gnome', 'Goat', 'Goblin', 'God', 'Golem', 'Gorgon', 'Graveborn',
  'Gremlin', 'Griffin', 'Guest', 'Hag', 'Halfling', 'Hamster', 'Harpy', 'Hellion', 'Hippo', 'Hippogriff', 'Homarid',
  'Homunculus', 'Horror', 'Horse', 'Human', 'Hydra', 'Hyena', 'Illusion', 'Imp', 'Incarnation', 'Inkling', 'Inquisitor',
  'Insect', 'Jackal', 'Jellyfish', 'Juggernaut', 'Kavu', 'Kirin', 'Kithkin', 'Knight', 'Kobold', 'Kor', 'Kraken', 'Llama',
  'Lamia', 'Lammasu', 'Leech', 'Leviathan', 'Lhurgoyf', 'Licid', 'Lizard', 'Manticore', 'Masticore', 'Mercenary', 'Merfolk',
  'Metathran', 'Minion', 'Minotaur', 'Mite', 'Mole', 'Monger', 'Mongoose', 'Monk', 'Monkey', 'Moonfolk', 'Mount', 'Mouse',
  'Mutant', 'Myr', 'Mystic', 'Naga', 'Nautilus', 'Necron', 'Nephilim', 'Nightmare', 'Nightstalker', 'Ninja', 'Noble',
  'Noggle', 'Nomad', 'Nymph', 'Octopus', 'Ogre', 'Ooze', 'Orb', 'Orc', 'Orgg', 'Otter', 'Ouphe', 'Ox', 'Oyster', 'Pangolin',
  'Peasant', 'Pegasus', 'Pentavite', 'Performer', 'Pest', 'Phelddagrif', 'Phoenix', 'Phyrexian', 'Pilot', 'Pincher',
  'Pirate', 'Plant', 'Porcupine', 'Possum', 'Praetor', 'Primarch', 'Prism', 'Processor', 'Rabbit', 'Raccoon', 'Ranger',
  'Rat', 'Rebel', 'Reflection', 'Rhino', 'Rigger', 'Robot', 'Rogue', 'Sable', 'Salamander', 'Samurai', 'Sand', 'Saproling',
  'Satyr', 'Scarecrow', 'Scientist', 'Scion', 'Scorpion', 'Scout', 'Sculpture', 'Serf', 'Serpent', 'Servo', 'Shade',
  'Shaman', 'Shapeshifter', 'Shark', 'Sheep', 'Siren', 'Skeleton', 'Skunk', 'Slith', 'Sliver', 'Sloth', 'Slug', 'Snail',
  'Snake', 'Soldier', 'Soltari', 'Spawn', 'Specter', 'Spellshaper', 'Sphinx', 'Spider', 'Spike', 'Spirit', 'Splinter',
  'Sponge', 'Squid', 'Squirrel', 'Starfish', 'Surrakar', 'Survivor', 'Synth', 'Tentacle', 'Tetravite', 'Thalakos', 'Thopter',
  'Thrull', 'Tiefling', 'Time Lord', 'Toy', 'Treefolk', 'Trilobite', 'Triskelavite', 'Troll', 'Turtle', 'Tyranid', 'Unicorn',
  'Vampire', 'Varmint', 'Vedalken', 'Volver', 'Wall', 'Walrus', 'Warlock', 'Warrior', 'Weasel', 'Weird', 'Werewolf',
  'Whale', 'Wizard', 'Wolf', 'Wolverine', 'Wombat', 'Worm', 'Wraith', 'Wurm', 'Yeti', 'Zombie', 'Zubera',
];

const IRREGULAR_PLURAL: Record<string, string[]> = {
  Elf: ['elves'], Dwarf: ['dwarves', 'dwarfs'], Wolf: ['wolves'], Werewolf: ['werewolves'], Fungus: ['fungi', 'funguses'],
  Mouse: ['mice'], Ox: ['oxen'], Octopus: ['octopuses', 'octopi'], Pegasus: ['pegasi', 'pegasuses'], Cyclops: ['cyclopes', 'cyclopses'],
  Djinn: ['djinni', 'djinns'], Efreet: ['efreets'], Fish: ['fish', 'fishes'], Sphinx: ['sphinxes'], Merfolk: ['merfolk', 'mermaids', 'mermen', 'merpeople'],
  Moonfolk: ['moonfolk'], Kithkin: ['kithkin'], Sheep: ['sheep'], Samurai: ['samurai'], Ninja: ['ninjas', 'ninja'],
  Child: ['children'], Ally: ['allies'], Mercenary: ['mercenaries'], Harpy: ['harpies'], Fox: ['foxes'], Lammasu: ['lammasu'],
  Lamia: ['lamias'], Gith: ['gith'], Kor: ['kor'], Volver: ['volvers'], 'Time Lord': ['time lords'], Mystic: ['mystics'],
  Hippo: ['hippos', 'hippopotamus', 'hippopotamuses'], Phoenix: ['phoenixes'], Walrus: ['walruses'], Platypus: ['platypuses'],
  Dog: ['dogs', 'puppies', 'hounds', 'hound'], Cat: ['cats', 'kitties', 'kittens'], Dinosaur: ['dinosaurs', 'dinos', 'dino'],
  Wizard: ['wizards', 'mages', 'mage', 'sorcerers', 'sorcerer', 'sorceress'], Faerie: ['faeries', 'fairies', 'fairy', 'fae', 'fey', 'pixies', 'pixie', 'sprites', 'sprite'],
  Knight: ['knights', 'paladins', 'paladin'], Skeleton: ['skeletons', 'skeletal'], Vampire: ['vampires', 'vampiric'],
  Demon: ['demons', 'demonic', 'fiends', 'fiend'], Angel: ['angels', 'angelic', 'seraphim', 'seraph'], Zombie: ['zombies', 'undead'],
  Golem: ['golems'], Robot: ['robots', 'robotic'], Pirate: ['pirates', 'buccaneers'], Treefolk: ['treefolk', 'ents', 'tree people'],
};

const lc = (s: string) => s.toLowerCase();
/** Every spelling a person might use for a creature type. */
export function typeForms(type: string): string[] {
  const t = lc(type);
  const forms = new Set([t]);
  for (const f of IRREGULAR_PLURAL[type] ?? []) forms.add(f);
  if (/(s|x|ch|sh)$/.test(t)) forms.add(`${t}es`);
  else if (/[^aeiou]y$/.test(t)) forms.add(`${t.slice(0, -1)}ies`);
  else forms.add(`${t}s`);
  return [...forms];
}

/** Display plural ("Dragons", "Elves"). */
export function pluralType(type: string): string {
  const p = IRREGULAR_PLURAL[type]?.[0];
  const f = p ?? typeForms(type).find((x) => x !== lc(type)) ?? lc(type);
  return f.replace(/\b\w/g, (m) => m.toUpperCase());
}

/** Flavor presets: a setting or genre named in the description, and the creature types and words it brings. */
export interface Preset {
  id: string;
  label: string;
  match: RegExp;
  types: string[];
  words: string[];
}

export const PRESETS: Preset[] = [
  {
    id: 'fantasy',
    label: 'High fantasy',
    match: /\b(high[- ]fantasy|fantasy|medieval|fairy ?tales?|sword and sorcery|d&d|dungeons? (and|&) dragons|tabletop rpg|storybook|mythical|magical creatures|legendary creatures of myth)\b/,
    types: [
      'Dragon', 'Drake', 'Unicorn', 'Wizard', 'Dwarf', 'Elf', 'Knight', 'Giant', 'Faerie', 'Angel', 'Griffin', 'Pegasus', 'Centaur',
      'Treefolk', 'Hydra', 'Sphinx', 'Troll', 'Ogre', 'Goblin', 'Orc', 'Halfling', 'Gnome', 'Cleric', 'Druid', 'Warlock', 'Bard',
      'Ranger', 'Monk', 'Rogue', 'Barbarian', 'Noble', 'Phoenix', 'Golem', 'Dryad', 'Nymph', 'Satyr', 'Minotaur', 'Cyclops',
      'Djinn', 'Efreet', 'Manticore', 'Chimera', 'Basilisk', 'Cockatrice', 'Hippogriff', 'Kobold', 'Wurm', 'Elemental',
    ],
    words: ['castle', 'kingdom', 'realm', 'quest', 'sword', 'enchanted', 'wizard', 'dragon', 'crown', 'king', 'queen', 'throne', 'spell', 'tower'],
  },
  {
    id: 'horror',
    label: 'Gothic horror',
    match: /\b(horror|spooky|scary|haunted|haunting|gothic|halloween|creepy|undead|necromancy|necromancer|graveyard crawl|nightmares?)\b/,
    types: ['Zombie', 'Vampire', 'Spirit', 'Skeleton', 'Horror', 'Werewolf', 'Wraith', 'Specter', 'Shade', 'Demon', 'Bat', 'Rat', 'Nightmare', 'Scarecrow', 'Hag', 'Warlock'],
    words: ['grave', 'ghost', 'haunt', 'blood', 'night', 'curse', 'crypt', 'tomb', 'ghoul', 'dread', 'shadow', 'death', 'bone'],
  },
  {
    id: 'ocean',
    label: 'Ocean & sea',
    match: /\b(ocean|oceans|sea|seas|nautical|underwater|aquatic|marine|deep sea|tidal|ships?|sailing|maritime|pirates?)\b/,
    types: ['Merfolk', 'Fish', 'Kraken', 'Leviathan', 'Octopus', 'Serpent', 'Crab', 'Shark', 'Whale', 'Turtle', 'Pirate', 'Jellyfish', 'Squid', 'Siren', 'Homarid', 'Nautilus', 'Starfish', 'Otter', 'Walrus'],
    words: ['sea', 'tide', 'wave', 'ocean', 'deep', 'coral', 'reef', 'storm', 'ship', 'harbor', 'shore', 'current', 'drown', 'brine'],
  },
  {
    id: 'nature',
    label: 'Wild nature',
    match: /\b(nature|forest|woods|woodland|wilds?|wilderness|jungle|animals?|beasts?|druidic|primal|garden)\b/,
    types: ['Elf', 'Treefolk', 'Druid', 'Beast', 'Wolf', 'Bear', 'Elk', 'Boar', 'Spider', 'Snake', 'Insect', 'Fungus', 'Plant', 'Dryad', 'Hydra', 'Wurm', 'Squirrel', 'Badger', 'Fox', 'Cat', 'Bird', 'Elephant', 'Rhino', 'Ape'],
    words: ['forest', 'grove', 'wild', 'root', 'bloom', 'thorn', 'vine', 'moss', 'leaf', 'oak', 'beast', 'primal', 'jungle'],
  },
  {
    id: 'machines',
    label: 'Machines & sci-fi',
    match: /\b(sci-?fi|science fiction|robots?|machines?|mechanical|steampunk|clockwork|technology|tech|futuristic|space|cyber\w*|androids?|aliens?)\b/,
    types: ['Construct', 'Golem', 'Robot', 'Thopter', 'Artificer', 'Servo', 'Myr', 'Alien', 'Scientist', 'Drone', 'Pilot', 'Juggernaut', 'Gremlin', 'Assembly-Worker', 'Synth'],
    words: ['machine', 'clockwork', 'gear', 'steam', 'engine', 'mech', 'circuit', 'automaton', 'laser', 'star', 'void', 'reactor', 'forge', 'cog'],
  },
  {
    id: 'celestial',
    label: 'Heavenly & holy',
    match: /\b(heaven\w*|celestial|holy|divine|angelic|sacred|church|temple|paladins?|righteous)\b/,
    types: ['Angel', 'Cleric', 'Spirit', 'Archon', 'Avatar', 'God', 'Monk', 'Pegasus', 'Unicorn', 'Knight'],
    words: ['holy', 'divine', 'heaven', 'light', 'sun', 'dawn', 'sacred', 'blessed', 'radiant', 'angel', 'prayer', 'temple'],
  },
  {
    id: 'infernal',
    label: 'Demonic & infernal',
    match: /\b(hell\w*|infernal|demonic|devilish|satanic|underworld|abyss\w*|fiendish)\b/,
    types: ['Demon', 'Devil', 'Imp', 'Horror', 'Minion', 'Hellion', 'Elemental'],
    words: ['hell', 'infernal', 'fire', 'flame', 'damnation', 'pact', 'soul', 'torment', 'abyss', 'brimstone'],
  },
  {
    id: 'eastern',
    label: 'Feudal East',
    match: /\b(samurai|ninjas?|feudal japan|japanese|eastern|shogun\w*|kami|wuxia|kung fu)\b/,
    types: ['Samurai', 'Ninja', 'Monk', 'Moonfolk', 'Kirin', 'Spirit', 'Fox', 'Rat', 'Snake', 'Ogre', 'Dragon'],
    words: ['blade', 'honor', 'shrine', 'kami', 'shadow', 'katana', 'dojo'],
  },
  {
    id: 'prehistoric',
    label: 'Prehistoric',
    match: /\b(prehistoric|jurassic|dinosaurs?|primeval|stone age|caveman)\b/,
    types: ['Dinosaur', 'Lizard', 'Wurm', 'Beast', 'Elephant'],
    words: ['raptor', 'rex', 'fossil', 'primal', 'ancient', 'roar'],
  },
  {
    id: 'myth',
    label: 'Greek myth',
    match: /\b(greek|mytholog\w*|olymp\w*|titans?|heroes of legend|ancient myth)\b/,
    types: ['God', 'Demigod', 'Satyr', 'Nymph', 'Centaur', 'Minotaur', 'Cyclops', 'Hydra', 'Sphinx', 'Pegasus', 'Siren', 'Gorgon', 'Harpy', 'Giant', 'Soldier'],
    words: ['oracle', 'titan', 'olympus', 'hero', 'myth', 'fate', 'labyrinth'],
  },
  {
    id: 'cute',
    label: 'Cute critters',
    match: /\b(cute|cuddly|adorable|critters?|woodland creatures|pets?|furry|wholesome|cozy)\b/,
    types: ['Cat', 'Dog', 'Rabbit', 'Squirrel', 'Mouse', 'Fox', 'Otter', 'Bird', 'Frog', 'Raccoon', 'Badger', 'Bat', 'Hamster', 'Lizard', 'Ferret', 'Possum', 'Capybara', 'Weasel'],
    words: ['whisker', 'paw', 'burrow', 'nest', 'acorn', 'meadow', 'snug'],
  },
  {
    id: 'insects',
    label: 'Bugs & swarms',
    match: /\b(bugs?|insects?|swarms?|hive|creepy[- ]crawl\w*|arachnids?)\b/,
    types: ['Insect', 'Spider', 'Scorpion', 'Worm', 'Mite', 'Slug', 'Snail', 'Leech'],
    words: ['swarm', 'hive', 'web', 'silk', 'sting', 'brood', 'larva'],
  },
  {
    id: 'royal',
    label: 'Royal court',
    match: /\b(royal\w*|court|kingdom|castle|nobility|nobles?|kings?|queens?|monarch\w*|knights? of the realm)\b/,
    types: ['Noble', 'Knight', 'Soldier', 'Advisor', 'Human', 'Cleric', 'Peasant', 'Citizen'],
    words: ['king', 'queen', 'crown', 'throne', 'royal', 'court', 'castle', 'prince', 'princess', 'regal', 'banner'],
  },
  {
    id: 'cosmic',
    label: 'Cosmic horror',
    match: /\b(cosmic horror|eldritch|lovecraft\w*|tentacles?|from beyond|the void)\b/,
    types: ['Eldrazi', 'Horror', 'Octopus', 'Kraken', 'Nightmare', 'Spawn', 'Scion', 'Processor', 'Tentacle'],
    words: ['void', 'abyss', 'madness', 'eldritch', 'beyond', 'tentacle', 'unknown'],
  },
  {
    id: 'military',
    label: 'Army & war',
    match: /\b(army|armies|military|soldiers?|war|warfare|battalion|legion|troops|battlefield commander)\b/,
    types: ['Soldier', 'Knight', 'Warrior', 'Mercenary', 'Archer', 'Berserker', 'Flagbearer', 'Scout'],
    words: ['war', 'battle', 'legion', 'banner', 'siege', 'march', 'charge', 'rally'],
  },
  {
    id: 'elements',
    label: 'Elemental forces',
    match: /\b(elementals?|elements|weather|storms?|volcan\w*|fire and ice)\b/,
    types: ['Elemental', 'Djinn', 'Efreet', 'Spirit', 'Phoenix'],
    words: ['storm', 'fire', 'flame', 'ice', 'frost', 'lightning', 'thunder', 'wind', 'stone', 'earth', 'magma', 'tempest'],
  },
];

/** Mechanical themes a description can ask for, as words. */
const THEME_WORDS: Array<[string, RegExp]> = [
  ['tokens', /\b(tokens?|go(ing)? wide|swarm the board|army of)\b/],
  ['counters', /(\+1\/\+1|counters?|proliferate)/],
  ['graveyard', /\b(graveyard|reanimat\w*|recursion|self-mill|mill(ing)?|dredge)\b/],
  ['sacrifice', /\b(sacrific\w*|aristocrats?|death triggers?)\b/],
  ['artifacts', /\b(artifacts?|treasures?|equipment matters)\b/],
  ['enchantments', /\b(enchantments?|enchantress|auras?)\b/],
  ['spells', /\b(spellslinger|instants?|sorcer(y|ies)|spells? matter|storm count)\b/],
  ['lifegain', /\b(life ?gain|gain(ing)? life|lifelink)\b/],
  ['landfall', /\b(landfall|lands matter|extra lands?)\b/],
  ['voltron', /\b(voltron|equipment|equip|commander damage|suit(ing)? up)\b/],
  ['combat', /\b(aggro|aggressive|attack\w*|combat|beatdown|haste)\b/],
  ['draw', /\b(card draw|draw(ing)? cards|wheels?)\b/],
  ['blink', /\b(blink|flicker|etb|enters? the battlefield)\b/],
];

const COLOR_WORDS: Array<[RegExp, Color[]]> = [
  [/\bwhite\b/, ['W']], [/\bblue\b/, ['U']], [/\bblack\b/, ['B']], [/\bred\b/, ['R']], [/\bgreen\b/, ['G']],
  [/\bazorius\b/, ['W', 'U']], [/\bdimir\b/, ['U', 'B']], [/\brakdos\b/, ['B', 'R']], [/\bgruul\b/, ['R', 'G']], [/\bselesnya\b/, ['G', 'W']],
  [/\borzhov\b/, ['W', 'B']], [/\bizzet\b/, ['U', 'R']], [/\bgolgari\b/, ['B', 'G']], [/\bboros\b/, ['R', 'W']], [/\bsimic\b/, ['G', 'U']],
  [/\besper\b/, ['W', 'U', 'B']], [/\bgrixis\b/, ['U', 'B', 'R']], [/\bjund\b/, ['B', 'R', 'G']], [/\bnaya\b/, ['R', 'G', 'W']], [/\bbant\b/, ['G', 'W', 'U']],
  [/\babzan\b/, ['W', 'B', 'G']], [/\bjeskai\b/, ['U', 'R', 'W']], [/\bsultai\b/, ['B', 'G', 'U']], [/\bmardu\b/, ['R', 'W', 'B']], [/\btemur\b/, ['G', 'U', 'R']],
];

const STOPWORDS = new Set(
  `a about above after again against all also am an and any are aren't as at be because been before being below between both but by can
  could did do does doing down during each else etc every few for from further had has have having he her here hers him his how i i'd
  i'm ie eg if in into is isn't it it's its itself just let like make makes making me more most must my myself no nor not of off on once
  only or other our ours out over own really same she should so some such than that the their theirs them then there these they this
  those through to too under until up very was we were what when where which while who whom why will with would you your yours
  deck decks card cards creature creatures commander theme themed themes thematic type types typal tribal kindred based build built
  want wanted wants need needs share shares sharing found find environment environments setting settings world worlds feel flavor
  flavour style playstyle play plays playing high low lot lots kind kinds sort sorts something things thing stuff using use used
  include includes including mostly mainly mostly plus maybe prefer preferably ones one two three many much little big small new old
  good great best better cool fun awesome interesting heavy light focus focused around similar different same given such full
  replace update change changes swap swaps add adding remove removing cut cutting less fewer instead keep keeping existing current
  get gets got going go goes way ways around per sure sounds sound look looks looking like-minded`.split(/\s+/),
);

export interface DescriptionProfile {
  text: string;
  /** Creature types the description asks for (as printed, e.g. "Dragon"). */
  creatureTypes: string[];
  /** "Only" these types: creatures of other types are left out. */
  onlyTypes: boolean;
  excludedTypes: string[];
  /** Mechanical themes asked for (ids from THEMES). */
  themeIds: string[];
  colors: Color[];
  /** "mono-red": exactly these colors. */
  exactColors: boolean;
  /** Other flavor words, matched against card names and type lines. */
  words: string[];
  excludedWords: string[];
  presets: Preset[];
  /** Wants more / fewer of something when updating ("add more dragons", "fewer humans"). */
  notes: string[];
}

const typeIndex: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const t of CREATURE_TYPES) if (!AMBIGUOUS.has(t)) for (const f of typeForms(t)) if (!m.has(f)) m.set(f, t);
  return m;
})();

/** Words in the text, lowercased, with multi-word types joined ("time lord"). */
function tokens(text: string): string[] {
  return lc(text)
    .replace(/[’']/g, "'")
    .split(/[^a-z'+/-]+/)
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .filter(Boolean);
}

export function parseDescription(text: string): DescriptionProfile {
  const t = lc(text);
  const words = tokens(text);
  const presets = PRESETS.filter((p) => p.match.test(t));

  // Explicitly excluded things: "no humans", "without goblins", "avoid zombies", "except elves", "but not orcs".
  const excludedTypes = new Set<string>();
  const excludedWords = new Set<string>();
  for (const m of t.matchAll(/\b(?:no|not|without|avoid(?:ing)?|except|exclud(?:e|ing)|never|minus|fewer|less|remove|cut)\s+(?:any\s+|the\s+|more\s+)?([a-z'-]+)(?:\s+(?:or|and|,)\s+([a-z'-]+))?/g)) {
    for (const w of [m[1], m[2]].filter(Boolean)) {
      const type = typeIndex.get(w);
      if (type) excludedTypes.add(type);
      else if (!STOPWORDS.has(w) && w.length > 3) excludedWords.add(w.replace(/s$/, ''));
    }
  }

  const named = new Set<string>();
  for (let i = 0; i < words.length; i++) {
    const two = `${words[i]} ${words[i + 1] ?? ''}`;
    const type = typeIndex.get(two) ?? typeIndex.get(words[i]);
    if (type && !excludedTypes.has(type)) named.add(type);
  }
  // Types the person named come first, then the ones their setting implies.
  const creatureTypes = [...named];
  if (!named.size || /\b(like|such as|i\.?e\.?|e\.?g\.?|etc|and so on|and more|or other)\b/.test(t)) {
    for (const p of presets) for (const ty of p.types) if (!creatureTypes.includes(ty) && !excludedTypes.has(ty)) creatureTypes.push(ty);
  }

  const onlyTypes =
    creatureTypes.length > 0 && /\b(only|exclusively|nothing but|strictly|solely|purely|every creature|all (of )?(my |the )?creatures|all creatures)\b/.test(t);

  const themeIds = THEME_WORDS.filter(([, re]) => re.test(t)).map(([id]) => id);

  let colors: Color[] = [];
  for (const [re, cs] of COLOR_WORDS) if (re.test(t)) for (const c of cs) if (!colors.includes(c)) colors.push(c);
  const exactColors = /\bmono[- ]?(white|blue|black|red|green)\b/.test(t) || /\b(only|just) (white|blue|black|red|green)( and (white|blue|black|red|green))?\b/.test(t);
  if (/\bcolorless\b/.test(t)) colors = [];

  const consumed = new Set<string>([...typeIndex.keys()]);
  const flavor = new Set<string>(presets.flatMap((p) => p.words));
  for (const w of words) {
    if (w.length < 4 || STOPWORDS.has(w) || consumed.has(w) || excludedWords.has(w.replace(/s$/, ''))) continue;
    if (THEME_WORDS.some(([, re]) => re.test(w)) || COLOR_WORDS.some(([re]) => re.test(w))) continue;
    if (presets.some((p) => p.match.test(w))) continue;
    flavor.add(w.replace(/(ies)$/, 'y').replace(/([^s])s$/, '$1'));
  }

  const notes: string[] = [];
  if (excludedTypes.size) notes.push(`Leave out ${[...excludedTypes].map(pluralType).join(', ')}`);
  if (onlyTypes) notes.push(`Creatures must be ${creatureTypes.slice(0, 6).map(pluralType).join(', ')}${creatureTypes.length > 6 ? '…' : ''}`);

  return {
    text,
    creatureTypes,
    onlyTypes,
    excludedTypes: [...excludedTypes],
    themeIds,
    colors,
    exactColors,
    words: [...flavor].slice(0, 24),
    excludedWords: [...excludedWords],
    presets,
    notes,
  };
}

/** True when the description gives the builder something to work with. */
export const profileIsUsable = (p: DescriptionProfile) => p.creatureTypes.length + p.themeIds.length + p.words.length + p.colors.length > 0;

// ---------------------------------------------------------------------------
// Scoring cards against a description

/** Creature subtypes printed on a card (creatures and Kindred/Tribal cards). */
export function creatureTypesOf(c: Card): string[] {
  const out: string[] = [];
  for (const face of c.type_line.split('//')) {
    const [types, subs] = face.split(/\s+[—-]\s+/);
    if (!subs || !/\b(Creature|Kindred|Tribal)\b/.test(types)) continue;
    const s = subs.trim();
    for (const multi of ['Time Lord', 'Assembly-Worker']) if (s.includes(multi)) out.push(multi);
    for (const w of s.split(/\s+/)) if (CREATURE_TYPES.includes(w) && !out.includes(w)) out.push(w);
  }
  return out;
}

export const isChangeling = (c: Card) => c.keywords?.includes('Changeling') || /\bchangeling\b|is every creature type/i.test(c.oracle_text);

export interface Fit {
  score: number;
  reasons: string[];
  /** A creature of none of the wanted types (matters when the description says "only"). */
  offType: boolean;
  /** Has a type or word the description excludes. */
  excluded: boolean;
  /** Wanted creature types this card has. */
  typeHits: string[];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mentions = (text: string, type: string) => new RegExp(`\\b(${typeForms(type).map(escapeRe).join('|')})\\b`, 'i').test(text);

export function fitScore(c: Card, p: DescriptionProfile): Fit {
  const reasons: string[] = [];
  let score = 0;
  const types = creatureTypesOf(c);
  const changeling = isChangeling(c);
  const creature = isCreature(c) || /\b(Kindred|Tribal)\b/.test(c.type_line);
  const typeHits = changeling ? [...p.creatureTypes] : p.creatureTypes.filter((t) => types.includes(t));
  const name = lc(c.name);

  if (creature && typeHits.length) {
    score += 6;
    reasons.push(changeling ? 'Changeling (every type)' : typeHits[0]);
  } else if (p.creatureTypes.length) {
    const supported = p.creatureTypes.filter((t) => mentions(c.oracle_text, t)).slice(0, 2);
    if (supported.length) {
      score += 3.5;
      reasons.push(`supports ${supported.map(pluralType).join(' & ')}`);
    }
  }
  const named = p.creatureTypes.find((t) => mentions(c.name, t));
  if (named && !typeHits.includes(named)) {
    score += 1;
    if (!reasons.length) reasons.push(`name: ${named}`);
  }

  let wordScore = 0;
  for (const w of p.words) {
    const re = new RegExp(`\\b${escapeRe(w)}`, 'i');
    if (re.test(name)) {
      wordScore += 2;
      reasons.push(`“${w}” in the name`);
    } else if (re.test(c.type_line)) wordScore += 1.5;
    else if (re.test(c.oracle_text)) wordScore += 0.4;
  }
  score += Math.min(4, wordScore);

  if (p.themeIds.length) {
    const themes = THEMES.filter((t) => p.themeIds.includes(t.id));
    const hits = themeMatches(c, themes);
    if (hits.length) {
      score += 2 * hits.length;
      reasons.push(themes.filter((t) => hits.includes(t.id)).map((t) => t.label).join(', '));
    }
  }

  const excluded =
    (creature && !changeling && types.some((t) => p.excludedTypes.includes(t))) ||
    p.excludedWords.some((w) => new RegExp(`\\b${escapeRe(w)}`, 'i').test(c.name));
  if (excluded) score -= 12;
  const offType = p.creatureTypes.length > 0 && isCreature(c) && !changeling && typeHits.length === 0;
  return { score: Math.round(score * 10) / 10, reasons: reasons.slice(0, 3), offType, excluded, typeHits };
}

export const FIT_THRESHOLD = 3;
export const fits = (f: Fit) => f.score >= FIT_THRESHOLD && !f.excluded;

/** A card the description forbids: excluded, or an off-type creature when the description says "only". */
export const forbidden = (f: Fit, p: DescriptionProfile) => f.excluded || (p.onlyTypes && f.offType);

// ---------------------------------------------------------------------------
// Picking a commander and a playstyle

export interface CommanderPick {
  commander: Card;
  score: number;
  fitting: number;
  fit: Fit;
  owned: boolean;
}

function colorsOk(c: Card, p: DescriptionProfile): number {
  if (!p.colors.length) return 0;
  const id = c.color_identity;
  if (p.exactColors) return id.length === p.colors.length && p.colors.every((x) => id.includes(x)) ? 4 : -20;
  return p.colors.every((x) => id.includes(x)) ? 3 : -6 * p.colors.filter((x) => !id.includes(x)).length;
}

/** Rank commanders by how well they and the cards available in their colors fit the description. */
export function rankCommanders(p: DescriptionProfile, candidates: Card[], pool: PoolCard[], owned: Set<string>, bracket: Bracket): CommanderPick[] {
  const seen = new Set<string>();
  const fitCache = new Map<string, Fit>();
  const fitOf = (c: Card) => fitCache.get(c.name) ?? (fitCache.set(c.name, fitScore(c, p)), fitCache.get(c.name)!);
  const fittingPool = pool.filter((x) => fits(fitOf(x.card)) && x.card.legal_commander && cardAllowed(x.card, bracket));
  return candidates
    .filter((c) => !seen.has(c.name) && seen.add(c.name))
    .map((commander) => {
      const fit = fitOf(commander);
      let fitting = 0;
      for (const x of fittingPool) if (x.card.name !== commander.name && withinIdentity(x.card, commander.color_identity)) fitting += owned.has(x.card.name) ? 1 : 0.6;
      const own = owned.has(commander.name);
      let score = fit.score * 1.6 + Math.min(fitting, 45) * 0.5 + colorsOk(commander, p) + quality(commander) * 0.4 + (own ? 2 : 0);
      if (p.onlyTypes && fit.offType) score -= 10;
      if (fit.excluded) score -= 30;
      return { commander, score: Math.round(score * 10) / 10, fitting: Math.round(fitting), fit, owned: own };
    })
    .sort((a, b) => b.score - a.score);
}

export interface Playstyle {
  themes: Theme[];
  tribe?: string;
  summary: string;
}

/** After the on-theme cards are known, decide how the deck plays: the mechanics those cards share most. */
export function choosePlaystyle(p: DescriptionProfile, commander: Card, fitting: Card[]): Playstyle {
  const counts = new Map<string, number>();
  for (const id of p.themeIds) counts.set(id, 100); // asked for by name
  const commanderThemes = THEMES.filter((t) => t.commander.test(lc(commander.oracle_text)));
  for (const t of commanderThemes) counts.set(t.id, (counts.get(t.id) ?? 0) + 6);
  for (const c of fitting) for (const id of themeMatches(c, THEMES)) counts.set(id, (counts.get(id) ?? 0) + 1);
  const themes = [...counts]
    .filter(([, n]) => n >= 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([id]) => THEMES.find((t) => t.id === id)!);

  // A tribe if one wanted type clearly leads among the on-theme creatures.
  const typeCount = new Map<string, number>();
  for (const c of fitting) for (const t of creatureTypesOf(c)) if (p.creatureTypes.includes(t)) typeCount.set(t, (typeCount.get(t) ?? 0) + 1);
  const ranked = [...typeCount].sort((a, b) => b[1] - a[1]);
  const total = [...typeCount.values()].reduce((a, b) => a + b, 0);
  const tribe = ranked[0] && ranked[0][1] >= 6 && ranked[0][1] / Math.max(1, total) >= 0.4 ? ranked[0][0] : undefined;

  const bits = [
    p.creatureTypes.length ? `a creature base of ${p.creatureTypes.slice(0, 5).map(pluralType).join(', ')}${p.creatureTypes.length > 5 ? ' and more' : ''}` : '',
    themes.length ? `played as ${themes.map((t) => t.label).join(' + ')}` : 'played as a midrange value deck',
    tribe ? `with ${pluralType(tribe)} as the core` : '',
  ].filter(Boolean);
  return { themes, tribe, summary: bits.join(', ') };
}

// ---------------------------------------------------------------------------
// New deck

export interface DescribedBuild extends BuildResult {
  playstyle: Playstyle;
  /** How many of the 99 match the description. */
  onTheme: number;
  fitByName: Map<string, Fit>;
}

/**
 * Builds a deck that takes on-theme cards first, then fills ramp, draw and removal with the
 * best supporting cards for the playstyle those on-theme cards share.
 */
export function buildFromDescription(
  p: DescriptionProfile,
  commander: Card,
  pool: PoolCard[],
  opts: { bracket: Bracket; assumeBasics?: boolean; owned: Set<string> },
): DescribedBuild {
  const fitByName = new Map<string, Fit>();
  const fitOf = (c: Card) => fitByName.get(c.name) ?? (fitByName.set(c.name, fitScore(c, p)), fitByName.get(c.name)!);
  const fitting = pool
    .map((x) => x.card)
    .filter((c) => c.name !== commander.name && c.legal_commander && withinIdentity(c, commander.color_identity) && fits(fitOf(c)));
  const playstyle = choosePlaystyle(p, commander, fitting);
  const result = buildDeck(commander, pool, {
    bracket: opts.bracket,
    assumeBasics: opts.assumeBasics,
    themeIds: playstyle.themes.map((t) => t.id),
    tribe: playstyle.tribe,
    // On-theme first (big bonus), then owned cards over ones you'd need to buy.
    bonus: (c) => Math.max(0, fitOf(c).score) * 2.2 + (opts.owned.has(c.name) ? 1.5 : 0),
    exclude: (c) => !isLand(c) && forbidden(fitOf(c), p),
  });
  for (const dc of result.cards) {
    if (!opts.owned.has(dc.name) && !dc.cardId.startsWith('basic:')) dc.missing = true;
    const f = fitByName.get(dc.name);
    // On-theme creatures without a job get filed under their type, e.g. "Dragons".
    if (f && f.typeHits.length && dc.board === 'main' && /^(Synergy & Value|Tribal|Finishers)$/.test(dc.category ?? '') ) dc.category = pluralType(f.typeHits[0]);
    else if (f && fits(f) && dc.category === 'Synergy & Value') dc.category = 'On Theme';
  }
  const onTheme = result.cards.filter((dc) => dc.board === 'main' && fitByName.get(dc.name) && fits(fitByName.get(dc.name)!)).length;
  if (p.onlyTypes) {
    const spellsShort = result.warnings.find((w) => /nonland cards/.test(w));
    if (spellsShort) result.warnings.push('Only on-theme creatures were allowed, which limits the card pool. Allow cards you don\'t own to fill the gaps.');
  }
  return { ...result, playstyle, onTheme, fitByName };
}

// ---------------------------------------------------------------------------
// Updating an existing deck

export interface PlannedChange {
  cut: string;
  cutCard: Card;
  add: Card;
  owned: boolean;
  reason: string;
}

export interface UpdatePlan {
  changes: PlannedChange[];
  /** Cards the description wants gone that no replacement could be found for. */
  unresolved: string[];
  /** On-theme cards already in the deck. */
  alreadyFitting: number;
}

const KEY_ROLES: Role[] = ['ramp', 'draw', 'removal', 'wipe'];

/**
 * Works out what to change: cards that clash with the description go first, then the least
 * important off-theme cards. Each cut is replaced by an on-theme card, keeping the deck's
 * ramp, draw and removal counts where a cut was one of the few cards doing that job.
 */
export function planUpdate(
  p: DescriptionProfile,
  deck: ResolvedCard[],
  candidates: Card[],
  opts: { bracket: Bracket; owned: Set<string>; maxChanges?: number; themes?: Theme[] },
): UpdatePlan {
  const commander = deck.find((c) => c.board === 'commander')?.card;
  const identity = commander?.color_identity ?? (['W', 'U', 'B', 'R', 'G'] as Color[]);
  const main = deck.filter((c) => c.board === 'main');
  const inDeck = new Set(deck.map((c) => c.name));
  const targets = ROLE_TARGETS[opts.bracket];
  const roleCount: Partial<Record<Role, number>> = {};
  for (const c of main) for (const r of rolesOf(c.card)) roleCount[r] = (roleCount[r] ?? 0) + c.quantity;

  const fitOf = new Map<string, Fit>();
  const fit = (c: Card) => fitOf.get(c.name) ?? (fitOf.set(c.name, fitScore(c, p)), fitOf.get(c.name)!);
  const themes = opts.themes ?? [];

  const neededRoles = (c: Card) => rolesOf(c).filter((r) => KEY_ROLES.includes(r) && (roleCount[r] ?? 0) <= (targets[r] ?? 0));
  const importance = (c: Card) => {
    const f = fit(c);
    let v = Math.max(0, f.score) * 2 + quality(c) + themeMatches(c, themes).length * 1.5 + Math.min(5, neededRoles(c).length * 3);
    if (forbidden(f, p)) v -= 25;
    return v;
  };

  const cuttable = main
    .filter((c) => !isLand(c.card) && !c.card.id.startsWith('basic:'))
    .map((c) => ({ c, f: fit(c.card), imp: importance(c.card) }))
    .filter(({ f }) => forbidden(f, p) || !fits(f))
    .sort((a, b) => a.imp - b.imp);

  const pool = candidates
    .filter((c, i, all) => all.findIndex((x) => x.name === c.name) === i)
    .filter((c) => !inDeck.has(c.name) && !isLand(c) && c.legal_commander && withinIdentity(c, identity) && cardAllowed(c, opts.bracket))
    .filter((c) => fits(fit(c)) && !forbidden(fit(c), p))
    .map((c) => ({ c, value: fit(c).score * 2 + quality(c) + (opts.owned.has(c.name) ? 1.5 : 0) }))
    .sort((a, b) => b.value - a.value);

  const mustGo = cuttable.filter(({ f }) => forbidden(f, p)).length;
  const max = opts.maxChanges ?? Math.min(40, Math.max(mustGo, Math.min(12, cuttable.length)));
  const used = new Set<string>();
  const changes: PlannedChange[] = [];
  const unresolved: string[] = [];

  for (const { c, f, imp } of cuttable) {
    if (changes.length >= max) break;
    const must = forbidden(f, p);
    const roles = neededRoles(c.card);
    const sameJob = pool.find((x) => !used.has(x.c.name) && rolesOf(x.c).some((r) => roles.includes(r)));
    let pick = roles.length ? sameJob : pool.find((x) => !used.has(x.c.name));
    if (!pick && must) pick = pool.find((x) => !used.has(x.c.name));
    if (!pick) {
      if (must) unresolved.push(c.name);
      continue;
    }
    // Only swap a card that isn't forbidden when the new one is clearly better for the description.
    if (!must && pick.value <= imp) continue;
    used.add(pick.c.name);
    for (const r of rolesOf(c.card)) roleCount[r] = (roleCount[r] ?? 1) - 1;
    for (const r of rolesOf(pick.c)) roleCount[r] = (roleCount[r] ?? 0) + 1;
    const why = fit(pick.c).reasons[0] ?? 'on theme';
    changes.push({
      cut: c.name,
      cutCard: c.card,
      add: pick.c,
      owned: opts.owned.has(pick.c.name),
      reason: must
        ? `${c.name} ${f.excluded ? 'is excluded by the description' : 'is off-type'} → ${pick.c.name} (${why})`
        : `${pick.c.name} fits the theme (${why})${roles.length ? `, and keeps your ${roles.join('/')} count` : ''}`,
    });
  }
  const alreadyFitting = main.filter((c) => fits(fit(c.card))).length;
  return { changes, unresolved, alreadyFitting };
}

// ---------------------------------------------------------------------------
// Scryfall searches for cards you don't own

export function fitQueries(p: DescriptionProfile, identity: Color[] | null): string[] {
  const id = identity ? `id<=${identity.join('') || 'C'} ` : '';
  const base = `${id}legal:commander -t:basic`;
  const out: string[] = [];
  const typeTerms = p.creatureTypes.slice(0, 40).map((t) => (t.includes(' ') ? `t:"${t}"` : `t:${t}`));
  if (typeTerms.length) out.push(`${base} (${typeTerms.join(' OR ')})`);
  const words = p.words.slice(0, 12).map((w) => `name:${w}`);
  if (words.length) out.push(`${base} (${words.join(' OR ')})`);
  return out;
}

export function commanderQuery(p: DescriptionProfile): string | null {
  const parts: string[] = [];
  if (p.creatureTypes.length) parts.push(`(${p.creatureTypes.slice(0, 40).map((t) => (t.includes(' ') ? `t:"${t}"` : `t:${t}`)).join(' OR ')})`);
  else if (p.words.length) parts.push(`(${p.words.slice(0, 8).map((w) => `name:${w}`).join(' OR ')})`);
  if (!parts.length && !p.colors.length) return null;
  if (p.colors.length) parts.push(p.exactColors ? `id=${p.colors.join('')}` : `id>=${p.colors.join('')}`);
  return `is:commander legal:commander ${parts.join(' ')}`;
}
