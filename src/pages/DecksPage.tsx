import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid } from '../lib/db';
import { BRACKETS } from '../lib/brackets';
import { CardImage } from '../components/ui';
import type { Deck } from '../lib/types';

export default function DecksPage() {
  const nav = useNavigate();
  const data = useLiveQuery(async () => {
    const decks = await db.decks.orderBy('updatedAt').reverse().toArray();
    const cmdIds = decks.map((d) => d.cards.find((c) => c.board === 'commander')?.cardId ?? '');
    const cmds = await db.cards.bulkGet(cmdIds.map((x) => x || '-'));
    return decks.map((d, i) => ({ deck: d, commander: cmds[i] }));
  }, []);

  const newDeck = async () => {
    const name = prompt('Deck name', 'New Commander deck');
    if (!name) return;
    const deck: Deck = { id: uid(), name, format: 'commander', cards: [], createdAt: Date.now(), updatedAt: Date.now() };
    await db.decks.add(deck);
    nav(`/deck/${deck.id}`);
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Decks</h1>
          <p className="muted">Build your own, or let the Deck Maker suggest one from your collection.</p>
        </div>
        <div className="row">
          <button onClick={newDeck}>+ Build my own</button>
          <Link className="button primary" to="/maker">
            ✨ Deck Maker
          </Link>
        </div>
      </div>
      {data?.length === 0 && <p className="muted">No decks yet.</p>}
      <div className="grid folders">
        {data?.map(({ deck, commander }) => (
          <Link key={deck.id} to={`/deck/${deck.id}`} className="folder-card">
            <CardImage card={commander} size="small" />
            <div>
              <h3>{deck.name}</h3>
              <p className="muted small">
                {deck.cards.reduce((t, c) => t + (c.board === 'maybe' ? 0 : c.quantity), 0)} cards
                {deck.bracket ? ` · Bracket ${deck.bracket} (${BRACKETS[deck.bracket].name})` : ''}
                {deck.generated ? ' · generated' : ''}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
