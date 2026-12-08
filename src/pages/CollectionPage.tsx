import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { createFolder, db } from '../lib/db';
import { CardImage, Modal } from '../components/ui';
import { ImportListForm } from '../components/ImportListForm';
import { money } from '../lib/util';
import { nameMatches } from '../lib/scryfall';

export default function CollectionPage() {
  const folders = useLiveQuery(() => db.folders.orderBy('createdAt').toArray(), []) ?? [];
  const entries = useLiveQuery(() => db.entries.toArray(), []) ?? [];
  const cards = useLiveQuery(() => db.cards.toArray(), []) ?? [];
  const [q, setQ] = useState('');
  const [importOpen, setImportOpen] = useState(false);

  const byId = new Map(cards.map((c) => [c.id, c]));
  const folderStats = (id: string) => {
    const es = entries.filter((e) => e.folderId === id);
    const count = es.reduce((t, e) => t + e.quantity, 0);
    const value = es.reduce((t, e) => {
      const c = byId.get(e.cardId);
      return t + Number((e.foil ? c?.prices?.usd_foil : c?.prices?.usd) ?? c?.prices?.usd ?? 0) * e.quantity;
    }, 0);
    const cover = es.map((e) => byId.get(e.cardId)).find(Boolean);
    return { count, value, cover };
  };
  const total = entries.reduce((t, e) => t + e.quantity, 0);
  const unique = new Set(entries.map((e) => byId.get(e.cardId)?.oracle_id)).size;

  const matches =
    q.trim().length >= 2
      ? entries
          .map((e) => ({ e, c: byId.get(e.cardId) }))
          .filter(({ c }) => c && nameMatches(c.name, q))
          .slice(0, 60)
      : [];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Collection</h1>
          <p className="muted">
            {total} cards · {unique} unique · {folders.length} folders
          </p>
        </div>
        <div className="row">
          <button
            onClick={async () => {
              const name = prompt('Folder name (e.g. "Binder 1", "Bulk rares")');
              if (name) await createFolder(name);
            }}
          >
            + Folder
          </button>
          <button onClick={() => setImportOpen(true)}>Import list</button>
          <Link className="button primary" to="/scan">
            📷 Scan cards
          </Link>
        </div>
      </div>

      <input type="search" placeholder="Find a card in your collection…" value={q} onChange={(e) => setQ(e.target.value)} />
      {matches.length > 0 && (
        <ul className="list">
          {matches.map(({ e, c }) => (
            <li key={e.id}>
              <Link to={`/folder/${e.folderId}`}>
                {e.quantity}× {c!.name} <span className="muted">({c!.set.toUpperCase()})</span>
                {e.foil && <span className="tag">foil</span>} —{' '}
                <span className="muted">{folders.find((f) => f.id === e.folderId)?.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <div className="grid folders">
        {folders.map((f) => {
          const s = folderStats(f.id);
          return (
            <Link key={f.id} to={`/folder/${f.id}`} className="folder-card">
              <CardImage card={s.cover} size="small" />
              <div>
                <h3>{f.name}</h3>
                <p className="muted">
                  {s.count} cards{s.value ? ` · ${money(s.value)}` : ''}
                </p>
              </div>
            </Link>
          );
        })}
      </div>

      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Import a card list">
        <ImportListForm onDone={() => setImportOpen(false)} />
      </Modal>
    </div>
  );
}
