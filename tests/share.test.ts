import { describe, expect, it } from 'vitest';
import { decodeShare, encodeShare, parseShareData, shareCardsToDeckCards, toShareData } from '../src/lib/share';
import { passwordProblem, usernameProblem } from '../src/lib/account';
import type { Deck } from '../src/lib/types';

const deck: Deck = {
  id: 'local-1',
  name: 'Meren Recursion',
  format: 'commander',
  bracket: 2,
  themes: ['graveyard', 'sacrifice'],
  notes: 'Loop creatures.',
  createdAt: 0,
  updatedAt: 0,
  cards: [
    { cardId: '17d154f8-4c4b-4e9b-8a4b-7a3d2f1e0c11', name: 'Meren of Clan Nel Toth', quantity: 1, board: 'commander', category: 'Commander' },
    { cardId: '0f2c5d37-1111-4e9b-8a4b-7a3d2f1e0c22', name: 'Delver of Secrets // Insectile Aberration', quantity: 1, board: 'main', category: 'Synergy' },
    { cardId: 'basic:Swamp', name: 'Swamp', quantity: 18, board: 'main', category: 'Lands', missing: true },
    { cardId: 'x', name: 'Maybe Card', quantity: 1, board: 'maybe' },
  ],
};

describe('share links', () => {
  it('round-trips a deck through a compact URL-safe string', async () => {
    const enc = await encodeShare(toShareData(deck));
    expect(enc).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(enc.length).toBeLessThan(400);
    const back = await decodeShare(enc);
    expect(back.name).toBe('Meren Recursion');
    expect(back.bracket).toBe(2);
    expect(back.cards).toHaveLength(4);
    expect(back.cards[2]).toEqual({ n: 'Swamp', q: 18, b: 'm', c: 'Lands', id: undefined });
    const dcs = shareCardsToDeckCards(back.cards, new Set(['Meren of Clan Nel Toth']));
    expect(dcs[0]).toMatchObject({ board: 'commander', missing: undefined });
    expect(dcs[1]).toMatchObject({ name: 'Delver of Secrets // Insectile Aberration', missing: true });
    expect(dcs[2]).toMatchObject({ cardId: 'basic:Swamp', missing: undefined });
  });

  it('does not share private fields (collection, local ids, ownership)', () => {
    const json = JSON.stringify(toShareData(deck));
    expect(json).not.toContain('local-1');
    expect(json).not.toContain('missing');
    expect(json).not.toContain('"x"'); // non-uuid ids dropped
  });

  it('rejects or cleans hostile payloads', async () => {
    await expect(decodeShare('not base64!!')).rejects.toThrow(/damaged/);
    await expect(decodeShare('A'.repeat(70000))).rejects.toThrow(/too long/);
    await expect(decodeShare('AAAA')).rejects.toThrow();
    expect(() => parseShareData({ v: 2, cards: [] })).toThrow(/newer version/);
    expect(() => parseShareData({ v: 1, name: 'x', cards: [{ n: 'A', q: -1, b: 'm' }] })).toThrow(/no readable cards/);
    const cleaned = parseShareData({
      v: 1,
      name: 'x'.repeat(500),
      bracket: 9,
      themes: ['graveyard', '<script>', 42],
      cards: [
        { n: '<img src=x onerror=alert(1)>', q: 1, b: 'm', id: 'javascript:alert(1)', c: 'y'.repeat(500) },
        { n: 'Sol Ring', q: 1.5, b: 'm' },
        { n: 'Sol Ring', q: 1, b: 'zzz' },
        'junk',
      ],
    });
    expect(cleaned.name).toBe('Shared deck'); // too long → default
    expect(cleaned.bracket).toBeUndefined();
    expect(cleaned.themes).toEqual(['graveyard']);
    expect(cleaned.cards).toHaveLength(1);
    expect(cleaned.cards[0].id).toBeUndefined(); // only real Scryfall UUIDs survive
    expect(cleaned.cards[0].c).toBeUndefined();
    // Card names are kept as plain text; React renders them escaped.
    expect(cleaned.cards[0].n).toBe('<img src=x onerror=alert(1)>');
  });
});

describe('account rules', () => {
  it('checks usernames', () => {
    expect(usernameProblem('sage_player1')).toBeNull();
    expect(usernameProblem('ab')).toMatch(/3–20/);
    expect(usernameProblem('has space')).toMatch(/letters/);
  });
  it('checks passwords', () => {
    expect(passwordProblem('short')).toMatch(/at least/);
    expect(passwordProblem('aaaaaaaaaaaa')).toMatch(/easy/);
    expect(passwordProblem('password12345')).toMatch(/easy/);
    expect(passwordProblem('mysagedeck2026', 'sagedeck')).toMatch(/username/);
    expect(passwordProblem('green-mana-river-42')).toBeNull();
  });
});
