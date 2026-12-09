import { describe, expect, it } from 'vitest';
import { artCrop, filterItems, groupItems, mainType, parseQuickAdd, sortItems, type ViewItem } from '../src/lib/cardView';
import { mk } from './fixtures';

const item = (p: Parameters<typeof mk>[0], extra: Partial<ViewItem> = {}): ViewItem => ({ key: p.name, card: mk(p), quantity: 1, ...extra });
const items: ViewItem[] = [
  item({ name: 'Sol Ring', type_line: 'Artifact', cmc: 1, rarity: 'uncommon', prices: { usd: '1.50' } }, { category: 'Ramp' }),
  item({ name: 'Llanowar Elves', type_line: 'Creature — Elf Druid', cmc: 1, color_identity: ['G'], colors: ['G'], oracle_text: '{T}: Add {G}.' }, { category: 'Ramp' }),
  item({ name: 'Shivan Dragon', type_line: 'Creature — Dragon', cmc: 6, color_identity: ['R'], colors: ['R'], rarity: 'rare', prices: { usd: '0.30' } }, { category: 'Finishers', missing: true }),
  item({ name: 'Forest', type_line: 'Basic Land — Forest' }, { category: 'Lands', quantity: 30 }),
  item({ name: 'Meren of Clan Nel Toth', type_line: 'Legendary Creature — Human Shaman', cmc: 4, color_identity: ['B', 'G'], colors: ['B', 'G'] }, { pinned: 'Commander' }),
];

describe('groupItems', () => {
  it('puts the commander first, lands last, and counts quantities', () => {
    const g = groupItems(items, 'category');
    expect(g.map((x) => x.label)).toEqual(['Commander', 'Ramp', 'Finishers', 'Lands']);
    expect(g.find((x) => x.label === 'Lands')!.count).toBe(30);
  });
  it('groups by type, mana value and color in a fixed order', () => {
    expect(groupItems(items, 'type').map((x) => x.label)).toEqual(['Commander', 'Creature', 'Artifact', 'Land']);
    expect(groupItems(items, 'cmc').map((x) => x.label)).toEqual(['Commander', '1', '6', 'Lands']);
    expect(groupItems(items, 'color').map((x) => x.label)).toEqual(['Commander', 'Red', 'Green', 'Colorless']);
  });
  it('treats an artifact creature as a creature', () => {
    expect(mainType(mk({ name: 'x', type_line: 'Artifact Creature — Golem' }))).toBe('Creature');
  });
});

describe('sortItems', () => {
  it('sorts by price (most expensive first) and mana value', () => {
    expect(sortItems(items, 'price')[0].card.name).toBe('Sol Ring');
    expect(sortItems(items, 'cmc').at(-1)!.card.name).toBe('Shivan Dragon');
  });
});

describe('filterItems', () => {
  const names = (q: string) => filterItems(items, q).map((i) => i.card.name);
  it('matches words in name, type and text', () => {
    expect(names('dragon')).toEqual(['Shivan Dragon']);
    expect(names('elf')).toEqual(['Llanowar Elves']);
  });
  it('understands t:, c:, mv, o:, is: and negation', () => {
    expect(names('t:creature c:g')).toEqual(['Llanowar Elves', 'Meren of Clan Nel Toth']);
    expect(names('mv>=4')).toEqual(['Shivan Dragon', 'Meren of Clan Nel Toth']);
    expect(names('o:add')).toEqual(['Llanowar Elves']);
    expect(names('is:missing')).toEqual(['Shivan Dragon']);
    expect(names('t:creature -t:legendary')).toEqual(['Llanowar Elves', 'Shivan Dragon']);
  });
});

describe('parseQuickAdd', () => {
  it('reads quantities and several cards at once', () => {
    expect(parseQuickAdd('2 Sol Ring; 3x Forest\nArcane Signet')).toEqual([
      { quantity: 2, name: 'Sol Ring' },
      { quantity: 3, name: 'Forest' },
      { quantity: 1, name: 'Arcane Signet' },
    ]);
  });
});

describe('artCrop', () => {
  it('turns a Scryfall image URL into the art crop', () => {
    expect(artCrop(mk({ name: 'x', image: 'https://cards.scryfall.io/normal/front/a/b/ab.jpg?1' }))).toBe('https://cards.scryfall.io/art_crop/front/a/b/ab.jpg?1');
  });
});
