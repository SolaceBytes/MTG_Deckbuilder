import { CardName } from './HoverPreview';
import { useEffect, useState } from 'react';
import type { PoolCard } from '../lib/deckBuilder';
import { jobOf, outsideSwaps, ownedSwaps, type SwapContext, type SwapOption } from '../lib/swaps';
import { CardImage, ManaCost, Modal } from './ui';

/** Shows replacement options for one deck card: owned first, then cards to buy. */
export function SwapModal({
  ctx,
  pool,
  ownedNames,
  onSwap,
  onClose,
}: {
  ctx: SwapContext | null;
  pool: PoolCard[];
  ownedNames: Set<string>;
  onSwap: (option: SwapOption) => void;
  onClose: () => void;
}) {
  const [outside, setOutside] = useState<SwapOption[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setOutside(null);
    setError('');
    if (!ctx) return;
    let cancelled = false;
    outsideSwaps(ctx, ownedNames)
      .then((o) => !cancelled && setOutside(o))
      .catch((e) => !cancelled && (setError((e as Error).message), setOutside([])));
    return () => {
      cancelled = true;
    };
  }, [ctx, ownedNames]);

  if (!ctx) return null;
  const owned = ownedSwaps(ctx, pool);
  const job = jobOf(ctx.target, ctx.themes, ctx.tribe).label;

  const row = (o: SwapOption) => (
    <li key={o.card.id} className="swap-option">
      <div className="swap-thumb">
        <CardImage card={o.card} size="small" />
      </div>
      <div className="stack">
        <strong>
          <CardName card={o.card} /> <ManaCost cost={o.card.mana_cost} />
        </strong>
        <span className="muted small">
          {o.reason}
          {!o.owned && o.card.prices?.usd ? ` · $${o.card.prices.usd}` : ''}
        </span>
      </div>
      <button className="small" onClick={() => onSwap(o)}>
        Swap in
      </button>
    </li>
  );

  return (
    <Modal open onClose={onClose} title={`Swap out ${ctx.target.name}`}>
      <p className="muted small">
        Cards that fill the same role (<strong>{job}</strong>) in your commander's colors and bracket {ctx.bracket}. The swap is saved in the deck's history, so you can undo it.
      </p>
      <h4>From your collection</h4>
      {owned.length ? <ul className="swap-list">{owned.map(row)}</ul> : <p className="muted small">No similar cards in your collection that aren't already in the deck.</p>}
      <h4>Cards to get</h4>
      {outside === null ? (
        <p className="muted small">Searching Scryfall…</p>
      ) : outside.length ? (
        <ul className="swap-list">{outside.map(row)}</ul>
      ) : (
        <p className="muted small">{error || 'No suggestions found.'}</p>
      )}
    </Modal>
  );
}
