import { describe, expect, it } from 'vitest';
import { ownKey, syntheticBasic, withOwnership, type ResolvedCard } from '../src/lib/stats';
import { mk } from './fixtures';

const rc = (name: string, p: Partial<ResolvedCard> = {}): ResolvedCard => {
  const card = p.card ?? mk({ name });
  return { cardId: card.id, name, quantity: 1, board: 'main', card, ...p };
};

describe('withOwnership', () => {
  it('clears a stale "need" mark once the card is in the collection', () => {
    const [sol] = withOwnership([rc('Sol Ring', { missing: true })], new Set(['sol ring']));
    expect(sol.missing).toBeUndefined();
  });
  it('marks a card as needed when it is not (or no longer) in the collection', () => {
    const [bolt] = withOwnership([rc('Lightning Bolt', { missing: undefined })], new Set());
    expect(bolt.missing).toBe(true);
  });
  it('matches double-faced cards by either spelling and ignores case', () => {
    expect(ownKey('Delver of Secrets // Insectile Aberration')).toBe(ownKey('delver of secrets'));
    const [dfc] = withOwnership([rc('Delver of Secrets // Insectile Aberration', { missing: true })], new Set([ownKey('Delver of Secrets')]));
    expect(dfc.missing).toBeUndefined();
  });
  it('never marks basic lands', () => {
    const [forest] = withOwnership([rc('Forest', { card: syntheticBasic('Forest'), quantity: 12, missing: true })], new Set());
    expect(forest.missing).toBeUndefined();
  });
});
