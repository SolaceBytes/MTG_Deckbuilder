import { describe, expect, it } from 'vitest';
import { buildDeck, distributeBasics, suggestCommanders } from '../src/lib/deckBuilder';
import { detectThemes, detectTribe, rolesOf } from '../src/lib/analysis';
import { evaluateBracket } from '../src/lib/brackets';
import { upgradeQueries } from '../src/lib/upgrades';
import { commanders, mk, pool } from './fixtures';

const byName = (n: string) => pool.find((c) => c.name === n)!;
const asPool = pool.map((card) => ({ card, quantity: 1 }));

describe('card analysis', () => {
  it('classifies roles from Oracle text', () => {
    expect(rolesOf(byName('Sol Ring'))).toContain('ramp');
    expect(rolesOf(byName('Cultivate'))).toContain('ramp');
    expect(rolesOf(byName('Harmonize'))).toContain('draw');
    expect(rolesOf(byName('Murder'))).toContain('removal');
    expect(rolesOf(byName('Damnation'))).toContain('wipe');
    expect(rolesOf(byName('Demonic Tutor'))).toContain('tutor');
    expect(rolesOf(byName('Overgrown Tomb'))).toEqual(['land']);
  });

  it('detects commander themes and tribes', () => {
    const ids = detectThemes(commanders.meren).map((t) => t.id);
    expect(ids).toContain('graveyard');
    expect(ids).toContain('sacrifice');
    expect(detectTribe(commanders.lathril)).toBe('Elf');
    expect(detectTribe(commanders.meren)).toBeUndefined();
  });
});

describe('buildDeck', () => {
  it('builds within color identity and keeps the land count at target', () => {
    const r = buildDeck(commanders.meren, asPool, { bracket: 2 });
    const lands = r.cards.filter((c) => c.category === 'Lands').reduce((t, c) => t + c.quantity, 0);
    expect(lands).toBe(37);
    expect(r.cards[0]).toMatchObject({ name: 'Meren of Clan Nel Toth', board: 'commander' });
    const names = r.cards.map((c) => c.name);
    expect(names).not.toContain('Lightning Bolt'); // red
    expect(names).not.toContain('Armageddon'); // white
    expect(names).toContain('Sol Ring');
    expect(names).toContain('Overgrown Tomb');
    // Singleton: no duplicates except basics
    const nonBasic = r.cards.filter((c) => !['Forest', 'Swamp'].includes(c.name));
    expect(new Set(nonBasic.map((c) => c.name)).size).toBe(nonBasic.length);
    // Short collection → warning
    expect(r.warnings.join(' ')).toMatch(/cards short/);
  });

  it('respects bracket restrictions', () => {
    const low = buildDeck(commanders.meren, asPool, { bracket: 2 }).cards.map((c) => c.name);
    expect(low).not.toContain('Demonic Tutor'); // Game Changer
    expect(low).not.toContain('Ravages of War'); // mass land denial
    const high = buildDeck(commanders.meren, asPool, { bracket: 4 }).cards.map((c) => c.name);
    expect(high).toContain('Demonic Tutor');
    expect(high).toContain('Ravages of War');
  });

  it('marks basics as missing when they must be scanned', () => {
    const r = buildDeck(commanders.meren, asPool, { bracket: 2, assumeBasics: false });
    const forest = r.cards.find((c) => c.name === 'Forest');
    expect(forest?.quantity).toBe(1);
    expect(r.cards.find((c) => c.name === 'Swamp')).toBeUndefined();
    expect(r.warnings.some((w) => /Swamp/.test(w))).toBe(true);
  });

  it('fills a full 100 from a big enough collection', () => {
    const filler = Array.from({ length: 80 }, (_, i) =>
      mk({ name: `Filler ${i}`, color_identity: ['G'], mana_cost: '{1}{G}', cmc: 2, oracle_text: 'Whenever another creature you control dies, draw a card.', edhrec_rank: 2000 + i }),
    );
    const r = buildDeck(commanders.meren, [...asPool, ...filler.map((card) => ({ card, quantity: 1 }))], { bracket: 2 });
    expect(r.cards.reduce((t, c) => t + c.quantity, 0)).toBe(100);
    expect(r.warnings.filter((w) => /short/.test(w))).toEqual([]);
  });

  it('splits basics by color pips', () => {
    const cards = [mk({ name: 'x', mana_cost: '{G}{G}{G}' }), mk({ name: 'y', mana_cost: '{B}' })];
    const b = distributeBasics(10, ['B', 'G'], cards);
    expect(b.Forest + b.Swamp).toBe(10);
    expect(b.Forest).toBeGreaterThan(b.Swamp);
    expect(distributeBasics(5, [], [])).toEqual({ Wastes: 5 });
  });
});

describe('commander suggestions', () => {
  it('ranks legendary creatures from the collection', () => {
    const s = suggestCommanders(asPool, 2);
    expect(s.map((x) => x.commander.name).sort()).toEqual(['Lathril, Blade of the Elves', 'Meren of Clan Nel Toth']);
    expect(s[0].eligible).toBeGreaterThan(0);
  });
});

describe('brackets', () => {
  it('evaluates the lowest legal bracket', () => {
    expect(evaluateBracket([byName('Sol Ring')]).bracket).toBe(2);
    expect(evaluateBracket([byName('Demonic Tutor')]).bracket).toBe(3);
    expect(evaluateBracket([byName('Ravages of War')]).bracket).toBe(4);
    const combo = [mk({ name: "Thassa's Oracle" }), mk({ name: 'Demonic Consultation' })];
    expect(evaluateBracket(combo).combos).toHaveLength(1);
    expect(evaluateBracket(combo).bracket).toBe(4);
  });
});

describe('upgrade queries', () => {
  it('targets missing roles, themes and color identity', () => {
    const qs = upgradeQueries(commanders.meren, detectThemes(commanders.meren), undefined, { ramp: 2, draw: 10, removal: 9, wipe: 3 }, 2);
    expect(qs[0].query).toContain('id<=BG');
    expect(qs[0].query).toContain('-is:gamechanger');
    expect(qs[0].reason).toMatch(/ramp/);
    expect(qs.some((q) => q.reason.includes('Graveyard'))).toBe(true);
    const q4 = upgradeQueries(commanders.meren, [], undefined, {}, 4);
    expect(q4.every((q) => !q.query.includes('gamechanger'))).toBe(true);
  });
});
