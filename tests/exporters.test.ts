import { describe, expect, it } from 'vitest';
import {
  arenaName,
  archidektPlaytestUrl,
  collectionArchidektCsv,
  collectionMoxfieldCsv,
  collectionText,
  csvToList,
  deckArchidektText,
  deckArenaText,
  deckMoxfieldText,
  parseCardList,
  parseCsv,
} from '../src/lib/exporters';
import { syntheticBasic, type ResolvedCard } from '../src/lib/stats';
import { generatePrimer } from '../src/lib/primer';
import { markdownToHtml } from '../src/lib/markdown';
import { commanders, mk } from './fixtures';

const sol = mk({ name: 'Sol Ring', set: 'cmm', collector_number: '410', type_line: 'Artifact', oracle_text: '{T}: Add {C}{C}.', cmc: 1, mana_cost: '{1}' });
const bolt = mk({ name: 'Lightning Bolt, "Classic"', set: 'm10', collector_number: '146', games: ['paper'] });
const dfc = mk({
  name: 'Delver of Secrets // Insectile Aberration',
  faces: [{ name: 'Delver of Secrets', type_line: 'Creature' }, { name: 'Insectile Aberration', type_line: 'Creature' }],
});
const split = mk({ name: 'Fire // Ice', faces: [{ name: 'Fire', type_line: 'Instant' }, { name: 'Ice', type_line: 'Instant' }] });

const deck: ResolvedCard[] = [
  { cardId: commanders.meren.id, name: commanders.meren.name, quantity: 1, board: 'commander', category: 'Commander', card: commanders.meren },
  { cardId: sol.id, name: sol.name, quantity: 1, board: 'main', category: 'Ramp', card: sol },
  { cardId: 'basic:Forest', name: 'Forest', quantity: 12, board: 'main', category: 'Lands', card: syntheticBasic('Forest') },
  { cardId: bolt.id, name: bolt.name, quantity: 1, board: 'maybe', card: bolt },
];

describe('collection exports', () => {
  const rows = [
    { card: sol, quantity: 2, foil: true, condition: 'LP' as const, folder: 'Binder 1' },
    { card: bolt, quantity: 1, foil: false, condition: 'NM' as const },
  ];
  it('writes Moxfield CSV', () => {
    const csv = collectionMoxfieldCsv(rows);
    const parsed = parseCsv(csv);
    expect(parsed[0].slice(0, 4)).toEqual(['Count', 'Tradelist Count', 'Name', 'Edition']);
    expect(parsed[1]).toEqual(expect.arrayContaining(['2', 'Sol Ring', 'cmm', 'Lightly Played', 'foil', '410']));
    expect(parsed[2][2]).toBe('Lightning Bolt, "Classic"'); // quotes and commas survive
  });
  it('writes Archidekt CSV and text list', () => {
    expect(collectionArchidektCsv(rows).split('\r\n')[1]).toContain('Sol Ring,Foil,LP');
    expect(collectionText(rows)).toBe('2 Sol Ring (CMM) 410 *F*\n1 Lightning Bolt, "Classic" (M10) 146\n');
  });
});

describe('deck exports', () => {
  it('Archidekt text with categories', () => {
    const t = deckArchidektText(deck);
    expect(t.split('\n')[0]).toMatch(/^1x Meren of Clan Nel Toth \(tst\) \d+ \[Commander\{top\}\]$/);
    expect(t).toContain('1x Sol Ring (cmm) 410 [Ramp]');
    expect(t).toContain('12x Forest [Lands]');
    expect(t).toContain('[Maybeboard{noDeck}{noPrice}]');
  });
  it('Moxfield text', () => {
    const t = deckMoxfieldText(deck);
    expect(t.startsWith('Commander\n1 Meren of Clan Nel Toth')).toBe(true);
    expect(t).toContain('Deck\n12 Forest\n1 Sol Ring (CMM) 410');
    expect(t).toContain('Maybeboard');
  });
  it('Arena text', () => {
    const { text, missingOnArena } = deckArenaText(deck);
    expect(text).toBe('Commander\n1 Meren of Clan Nel Toth\n\nDeck\n12 Forest\n1 Sol Ring\n');
    expect(missingOnArena).toEqual([]);
    expect(arenaName(dfc)).toBe('Delver of Secrets');
    expect(arenaName(split)).toBe('Fire // Ice');
  });
});

describe('importing lists', () => {
  it('parses common decklist formats', () => {
    expect(parseCardList('4 Lightning Bolt (M10) 146\n1x Sol Ring\nArcane Signet *F*\nCommander\n1x Sol Ring (cmm) 410 [Ramp]')).toEqual([
      { quantity: 4, name: 'Lightning Bolt', set: 'm10', collector_number: '146', foil: false },
      { quantity: 1, name: 'Sol Ring', set: undefined, collector_number: undefined, foil: false },
      { quantity: 1, name: 'Arcane Signet', foil: true },
      { quantity: 1, name: 'Sol Ring', set: 'cmm', collector_number: '410', foil: false },
    ]);
  });
  it('round-trips a Moxfield CSV into a list', () => {
    const csv = collectionMoxfieldCsv([{ card: sol, quantity: 3, foil: true, condition: 'NM' }]);
    expect(csvToList(csv)).toBe('3 Sol Ring (cmm) 410 *F*');
  });
});

describe('primer', () => {
  it('includes goal, stats and decklist', () => {
    const md = generatePrimer(
      { id: 'd', name: 'Meren Recursion', format: 'commander', bracket: 2, cards: deck, createdAt: 0, updatedAt: 0 },
      deck,
    );
    expect(md).toContain('# Meren Recursion');
    expect(md).toContain('## Main goal');
    expect(md).toMatch(/graveyard/i);
    expect(md).toContain('### Mana curve');
    expect(md).toContain('| Ramp | 1 |');
    const html = markdownToHtml(md);
    expect(html).toContain('<h1>Meren Recursion</h1>');
    expect(html).toContain('<table>');
    expect(html).not.toContain('<script');
  });

  it('explains the goal and how to play with real cards from the list', () => {
    const md = generatePrimer(
      { id: 'd', name: 'Meren Recursion', format: 'commander', bracket: 2, cards: deck, createdAt: 0, updatedAt: 0 },
      deck,
    );
    expect(md).toContain('**In short:**');
    expect(md).toContain('### How the deck wins');
    expect(md).toContain('### What each part of the deck does');
    expect(md).toContain('### 1. Opening hand & mulligan');
    expect(md).toContain('### 5. Using your interaction');
    expect(md).toContain('**Sol Ring**'); // named as an early play
    expect(md).toMatch(/Meren of Clan Nel Toth\*\* costs 4/);
  });

  it('adds "The idea" for decks built from a description', () => {
    const md = generatePrimer(
      { id: 'd', name: 'Elves', format: 'commander', bracket: 2, cards: deck, description: 'only elves and druids', createdAt: 0, updatedAt: 0 },
      deck,
    );
    expect(md).toContain('## The idea');
    expect(md).toContain('> only elves and druids');
  });
});

describe('Archidekt playtest link', () => {
  const parse = (url: string) => {
    const u = new URL(url);
    return { base: `${u.origin}${u.pathname}`, format: u.searchParams.get('format'), deck: JSON.parse(u.searchParams.get('deck')!) };
  };

  it('opens the playtester with commander first, quantities and Scryfall ids, no maybeboard', () => {
    const { base, format, deck: d } = parse(archidektPlaytestUrl([...deck].reverse(), (c) => (c.card.id.startsWith('basic:') ? 'forest-id' : c.card.id)));
    expect(base).toBe('https://archidekt.com/playtester-v2/sandbox');
    expect(format).toBe('3');
    expect(d).toEqual([
      { c: 'c', f: 0, q: 1, u: commanders.meren.id },
      { c: 'm', f: 0, q: 12, u: 'forest-id' },
      { c: 'm', f: 0, q: 1, u: sol.id },
    ]);
  });

  it('leaves out cards with no Scryfall id', () => {
    const { deck: d } = parse(archidektPlaytestUrl(deck));
    expect(d.map((e: { u: string }) => e.u)).toEqual([commanders.meren.id, sol.id]);
  });
});
