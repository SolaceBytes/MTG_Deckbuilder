import { describe, expect, it } from 'vitest';
import {
  buildFromDescription,
  creatureTypesOf,
  fitScore,
  fits,
  parseDescription,
  planUpdate,
  rankCommanders,
  typeForms,
} from '../src/lib/describe';
import type { ResolvedCard } from '../src/lib/stats';
import type { Card, Color } from '../src/lib/types';
import { mk } from './fixtures';

const R: Color[] = ['R'];
const RG: Color[] = ['R', 'G'];
const HIGH_FANTASY =
  'A high fantasy themed deck that has creatures that only share a creature type found in fantasy environments (i.e. dragons, unicorns, wizards, dwarfs, etc.)';

describe('parseDescription', () => {
  it('reads the high fantasy example: named types first, then the setting, and "only"', () => {
    const p = parseDescription(HIGH_FANTASY);
    expect(p.creatureTypes.slice(0, 4)).toEqual(['Dragon', 'Unicorn', 'Wizard', 'Dwarf']);
    expect(p.creatureTypes).toContain('Elf');
    expect(p.creatureTypes).toContain('Knight');
    expect(p.onlyTypes).toBe(true);
    expect(p.presets.map((x) => x.id)).toContain('fantasy');
    expect(p.creatureTypes).not.toContain('Human');
  });

  it('picks up exclusions, colors and mechanics', () => {
    const p = parseDescription('A mono-red goblin army with lots of tokens, but no humans');
    expect(p.creatureTypes).toEqual(['Goblin']);
    expect(p.excludedTypes).toEqual(['Human']);
    expect(p.colors).toEqual(['R']);
    expect(p.exactColors).toBe(true);
    expect(p.themeIds).toContain('tokens');
    expect(p.onlyTypes).toBe(false);
  });

  it('keeps flavor words but drops filler', () => {
    const p = parseDescription('I want a deck about fire and storms that feels volcanic');
    expect(p.words).toContain('fire');
    expect(p.words).not.toContain('want');
    expect(p.words).not.toContain('deck');
  });

  it('knows irregular plurals', () => {
    expect(typeForms('Elf')).toContain('elves');
    expect(typeForms('Dwarf')).toEqual(expect.arrayContaining(['dwarves', 'dwarfs']));
    expect(parseDescription('only elves and faeries').creatureTypes).toEqual(['Elf', 'Faerie']);
  });
});

const dragon = mk({ name: 'Shivan Dragon', type_line: 'Creature — Dragon', color_identity: R, cmc: 6, edhrec_rank: 3000 });
const dwarf = mk({ name: 'Dwarven Forge-Chanter', type_line: 'Creature — Dwarf Wizard', color_identity: R, cmc: 2, edhrec_rank: 9000 });
const human = mk({ name: 'Raging Goblin Fan', type_line: 'Creature — Human Warrior', color_identity: R, cmc: 1, edhrec_rank: 500 });
const payoff = mk({ name: 'Dragon Tempest', type_line: 'Enchantment', oracle_text: 'Whenever a creature with flying enters, it gains haste. Whenever a Dragon enters, it deals damage.', color_identity: R, cmc: 2 });
const changeling = mk({ name: 'Mirror Entity Kid', type_line: 'Creature — Shapeshifter', keywords: ['Changeling'], oracle_text: 'Changeling', color_identity: [] });

describe('fitScore', () => {
  const p = parseDescription(HIGH_FANTASY);
  it('scores on-type creatures and payoffs, flags off-type creatures', () => {
    expect(fits(fitScore(dragon, p))).toBe(true);
    expect(fitScore(dwarf, p).typeHits).toEqual(expect.arrayContaining(['Dwarf', 'Wizard']));
    expect(fits(fitScore(payoff, p))).toBe(true);
    expect(fitScore(human, p).offType).toBe(true);
    expect(fitScore(changeling, p).offType).toBe(false);
  });
  it('reads creature types from the type line', () => {
    expect(creatureTypesOf(dwarf)).toEqual(['Dwarf', 'Wizard']);
    expect(creatureTypesOf(mk({ name: 'x', type_line: 'Kindred Instant — Elf' }))).toEqual(['Elf']);
    expect(creatureTypesOf(payoff)).toEqual([]);
  });
});

// A small pool: on-theme creatures, off-theme creatures, and staples.
function poolOf(): Card[] {
  const cards: Card[] = [];
  for (let i = 0; i < 25; i++) cards.push(mk({ name: `Dragon ${i}`, type_line: 'Creature — Dragon', color_identity: R, cmc: 4, edhrec_rank: 5000 + i }));
  for (let i = 0; i < 25; i++) cards.push(mk({ name: `Soldier ${i}`, type_line: 'Creature — Human Soldier', color_identity: R, cmc: 2, edhrec_rank: 100 + i }));
  for (let i = 0; i < 12; i++) cards.push(mk({ name: `Rock ${i}`, type_line: 'Artifact', oracle_text: '{T}: Add {C}.', cmc: 2, edhrec_rank: 50 + i }));
  for (let i = 0; i < 10; i++) cards.push(mk({ name: `Bolt ${i}`, type_line: 'Instant', oracle_text: '~ deals 3 damage to any target.', color_identity: R, cmc: 1, edhrec_rank: 200 + i }));
  return cards;
}

describe('buildFromDescription', () => {
  const commander = mk({ name: 'Old Wyrm', type_line: 'Legendary Creature — Dragon', color_identity: R, cmc: 5, oracle_text: 'Flying. Other Dragons you control get +1/+1.' });
  const p = parseDescription('only dragons');
  const cards = poolOf();
  const owned = new Set(cards.map((c) => c.name));
  const build = buildFromDescription(p, commander, cards.map((card) => ({ card, quantity: 1 })), { bracket: 3, owned });
  const names = build.cards.map((c) => c.name);

  it('takes every on-theme card and no off-type creatures when the description says "only"', () => {
    expect(names.filter((n) => n.startsWith('Dragon ')).length).toBe(25);
    expect(names.some((n) => n.startsWith('Soldier'))).toBe(false);
    expect(build.onTheme).toBe(25);
  });
  it('still fills ramp and removal with supporting cards', () => {
    expect(names.filter((n) => n.startsWith('Rock')).length).toBeGreaterThan(5);
    expect(names.filter((n) => n.startsWith('Bolt')).length).toBeGreaterThan(5);
  });
  it('files on-theme creatures under their type', () => {
    expect(build.cards.find((c) => c.name === 'Dragon 0')?.category).toBe('Dragons');
  });
});

describe('rankCommanders', () => {
  it('prefers a commander that fits and has on-theme cards in its colors', () => {
    const cards = poolOf();
    const pool = cards.map((card) => ({ card, quantity: 1 }));
    const wyrm = mk({ name: 'Old Wyrm', type_line: 'Legendary Creature — Dragon', color_identity: R });
    const gruul = mk({ name: 'Forest Chief', type_line: 'Legendary Creature — Human Warrior', color_identity: RG });
    const ranked = rankCommanders(parseDescription('dragons'), [gruul, wyrm], pool, new Set(), 3);
    expect(ranked[0].commander.name).toBe('Old Wyrm');
  });
});

describe('planUpdate', () => {
  const commander = mk({ name: 'Old Wyrm', type_line: 'Legendary Creature — Dragon', color_identity: R });
  const rc = (card: Card, board: 'main' | 'commander' = 'main'): ResolvedCard => ({ cardId: card.id, name: card.name, quantity: 1, board, card });
  const deck: ResolvedCard[] = [
    rc(commander, 'commander'),
    rc(mk({ name: 'Weak Human', type_line: 'Creature — Human', color_identity: R, edhrec_rank: 90000 })),
    rc(mk({ name: 'Strong Human', type_line: 'Creature — Human', color_identity: R, edhrec_rank: 10 })),
    rc(mk({ name: 'Only Rock', type_line: 'Artifact', oracle_text: '{T}: Add {C}.', edhrec_rank: 5 })),
    rc(mk({ name: 'Existing Dragon', type_line: 'Creature — Dragon', color_identity: R })),
  ];
  const candidates = [
    mk({ name: 'New Dragon A', type_line: 'Creature — Dragon', color_identity: R, edhrec_rank: 100 }),
    mk({ name: 'New Dragon B', type_line: 'Creature — Dragon', color_identity: R, edhrec_rank: 200 }),
    mk({ name: 'Blue Dragon', type_line: 'Creature — Dragon', color_identity: ['U'] }),
  ];

  it('with "only", replaces every off-type creature and keeps on-theme cards', () => {
    const plan = planUpdate(parseDescription('only dragons'), deck, candidates, { bracket: 3, owned: new Set() });
    expect(plan.changes.map((c) => c.cut).sort()).toEqual(['Strong Human', 'Weak Human']);
    expect(plan.changes.map((c) => c.add.name)).not.toContain('Blue Dragon');
    expect(plan.changes.map((c) => c.cut)).not.toContain('Existing Dragon');
    expect(plan.changes.map((c) => c.cut)).not.toContain('Only Rock'); // the deck's only ramp
  });

  it('without "only", replaces the least important cards first, up to the limit', () => {
    const plan = planUpdate(parseDescription('more dragons'), deck, candidates, { bracket: 3, owned: new Set(), maxChanges: 1 });
    expect(plan.changes).toHaveLength(1);
    expect(plan.changes[0].cut).toBe('Weak Human');
    expect(plan.changes[0].add.name).toBe('New Dragon A');
  });
});
