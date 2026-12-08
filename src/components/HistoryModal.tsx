import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { deckHistory, diffCards } from '../lib/history';
import type { Deck, DeckCard, DeckVersion } from '../lib/types';
import { Modal } from './ui';

const when = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const count = (cards: DeckCard[]) => cards.reduce((t, c) => t + (c.board === 'maybe' ? 0 : c.quantity), 0);

/**
 * Deck history: each entry is the deck as it was just before a change.
 * Lets the user see what changed, view the old list, copy it or restore it.
 */
export function HistoryModal({
  deck,
  open,
  onClose,
  onRestore,
  onCopy,
}: {
  deck: Deck;
  open: boolean;
  onClose: () => void;
  onRestore: (v: DeckVersion) => void;
  onCopy: (cards: DeckCard[]) => void;
}) {
  const versions = useLiveQuery(() => deckHistory(deck.id), [deck.id]) ?? [];
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <Modal open={open} onClose={onClose} title="Deck history">
      <p className="muted small">
        A copy of the deck is saved before every change to its cards (last 200 changes). Restoring a version is also logged, so it can be undone.
      </p>
      {versions.length === 0 && <p className="muted">No changes yet.</p>}
      <ol className="history">
        {versions.map((v, i) => {
          // What this change did = this snapshot → the next state (newer snapshot, or the current deck).
          const after = i === 0 ? deck.cards : versions[i - 1].cards;
          const d = diffCards(v.cards, after);
          const expanded = openId === v.id;
          return (
            <li key={v.id}>
              <div className="row spread wrap">
                <div className="stack" style={{ gap: 2 }}>
                  <strong>{v.summary}</strong>
                  <span className="muted small">
                    {when(v.at)} · deck before this change: {count(v.cards)} cards
                    {d.added.length + d.removed.length > 0 && ` · +${d.added.length} −${d.removed.length}`}
                  </span>
                </div>
                <div className="row">
                  <button className="ghost small" onClick={() => setOpenId(expanded ? null : v.id)}>
                    {expanded ? 'Hide list' : 'View list'}
                  </button>
                  <button
                    className="small"
                    onClick={() => {
                      if (confirm(`Restore the deck to how it was before "${v.summary}"?`)) onRestore(v);
                    }}
                  >
                    Restore
                  </button>
                </div>
              </div>
              {expanded && (
                <div className="history-list">
                  <button className="ghost small" onClick={() => onCopy(v.cards)}>
                    Copy this list
                  </button>
                  <ul>
                    {[...v.cards]
                      .sort((a, b) => (a.board === b.board ? a.name.localeCompare(b.name) : a.board === 'commander' ? -1 : b.board === 'commander' ? 1 : a.board === 'main' ? -1 : 1))
                      .map((c) => (
                        <li key={c.board + c.name} className={d.removed.some((r) => r.name === c.name && r.board === c.board) ? 'removed' : ''}>
                          {c.quantity} {c.name}
                          {c.board !== 'main' && <span className="muted small"> ({c.board === 'maybe' ? 'maybeboard' : c.board})</span>}
                        </li>
                      ))}
                  </ul>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </Modal>
  );
}
