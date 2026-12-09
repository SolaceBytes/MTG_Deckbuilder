// Details for one collection line (a printing in a folder): quantity, foil, condition, folder.

import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import type { Condition } from '../lib/types';
import { CardImage, Modal } from './ui';

export function EntryModal({ entryId, onClose }: { entryId: string | null; onClose: () => void }) {
  const data = useLiveQuery(async () => {
    if (!entryId) return null;
    const e = await db.entries.get(entryId);
    return e ? { e, c: await db.cards.get(e.cardId) } : null;
  }, [entryId]);
  const folders = useLiveQuery(() => db.folders.orderBy('createdAt').toArray(), []) ?? [];
  const e = data?.e;
  const c = data?.c;
  return (
    <Modal open={Boolean(entryId && e && c)} onClose={onClose} title={c?.name ?? ''}>
      {e && c && (
        <div className="detail">
          <CardImage card={c} />
          <div className="stack">
            <p className="muted">
              {c.set_name} ({c.set.toUpperCase()}) #{c.collector_number} · {c.rarity}
              {c.prices?.usd ? ` · $${c.prices.usd}` : ''}
            </p>
            <p className="muted small">{c.type_line}</p>
            <p className="oracle">{c.oracle_text}</p>
            <div className="row">
              <button onClick={() => (e.quantity > 1 ? db.entries.update(e.id, { quantity: e.quantity - 1 }) : db.entries.delete(e.id).then(onClose))}>−</button>
              <strong>{e.quantity}</strong>
              <button onClick={() => db.entries.update(e.id, { quantity: e.quantity + 1 })}>+</button>
              <label className="row">
                <input type="checkbox" checked={e.foil} onChange={(ev) => db.entries.update(e.id, { foil: ev.target.checked })} /> Foil
              </label>
            </div>
            <label>
              Condition{' '}
              <select value={e.condition} onChange={(ev) => db.entries.update(e.id, { condition: ev.target.value as Condition })}>
                {['NM', 'LP', 'MP', 'HP', 'DMG'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Folder{' '}
              <select value={e.folderId} onChange={(ev) => db.entries.update(e.id, { folderId: ev.target.value })}>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            <a className="small" href={`https://scryfall.com/search?q=${encodeURIComponent(`!"${c.name}"`)}`} target="_blank" rel="noreferrer">
              View on Scryfall ↗
            </a>
            <button
              className="danger"
              onClick={async () => {
                await db.entries.delete(e.id);
                onClose();
              }}
            >
              Remove from collection
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
