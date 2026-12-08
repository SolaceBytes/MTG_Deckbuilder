import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { addToFolder, db, deleteFolder } from '../lib/db';
import { CardImage, CardSearch, ManaCost, Modal, useToast } from '../components/ui';
import { ImportListForm } from '../components/ImportListForm';
import type { CollectionEntry, Condition } from '../lib/types';
import { nameMatches } from '../lib/scryfall';

type Sort = 'name' | 'added' | 'cmc' | 'price';

export default function FolderPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const folder = useLiveQuery(() => db.folders.get(id), [id]);
  const folders = useLiveQuery(() => db.folders.toArray(), []) ?? [];
  const data = useLiveQuery(async () => {
    const entries = await db.entries.where('folderId').equals(id).toArray();
    return { entries, cards: await db.cards.bulkGet(entries.map((e) => e.cardId)) };
  }, [id]);
  const entries = data?.entries ?? [];
  const cards = data?.cards ?? [];
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [sort, setSort] = useState<Sort>('added');
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<CollectionEntry | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const byId = new Map(cards.filter(Boolean).map((c) => [c!.id, c!]));
  const rows = entries
    .map((e) => ({ e, c: byId.get(e.cardId)! }))
    .filter((r) => r.c && (!filter || nameMatches(r.c.name, filter) || r.c.type_line.toLowerCase().includes(filter.toLowerCase())))
    .sort((a, b) =>
      sort === 'name'
        ? a.c.name.localeCompare(b.c.name)
        : sort === 'cmc'
          ? a.c.cmc - b.c.cmc
          : sort === 'price'
            ? Number(b.c.prices?.usd ?? 0) - Number(a.c.prices?.usd ?? 0)
            : b.e.addedAt - a.e.addedAt,
    );
  const total = entries.reduce((t, e) => t + e.quantity, 0);

  if (folder === undefined) return <div className="page muted">Loading…</div>;
  if (folder === null) return <div className="page">Folder not found.</div>;

  const sel = selected ? { e: entries.find((x) => x.id === selected.id), c: byId.get(selected.cardId) } : null;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <Link to="/collection" className="muted small">
            ← Collection
          </Link>
          <h1>{folder.name}</h1>
          <p className="muted">{total} cards</p>
        </div>
        <div className="row">
          <Link className="button primary" to={`/scan?folder=${id}`}>
            📷 Scan into folder
          </Link>
          <button onClick={() => setImportOpen(true)}>Import list</button>
          <button
            onClick={async () => {
              const name = prompt('Rename folder', folder.name);
              if (name) await db.folders.update(id, { name });
            }}
          >
            Rename
          </button>
          <button
            className="danger"
            onClick={async () => {
              if (confirm(`Delete "${folder.name}" and its ${total} cards?`)) {
                await deleteFolder(id);
                nav('/collection');
              }
            }}
          >
            Delete
          </button>
        </div>
      </div>

      <CardSearch
        placeholder="Add a card by name…"
        onPick={async (c) => {
          await addToFolder(c, id);
          toast.show(`Added ${c.name}`);
        }}
      />

      <div className="row toolbar">
        <input type="search" placeholder="Filter by name or type…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="added">Recently added</option>
          <option value="name">Name</option>
          <option value="cmc">Mana value</option>
          <option value="price">Price</option>
        </select>
        <button className="ghost" onClick={() => setView(view === 'grid' ? 'list' : 'grid')}>
          {view === 'grid' ? '☰ List' : '▦ Grid'}
        </button>
      </div>

      {rows.length === 0 && <p className="muted">No cards yet. Scan some cards or add them by name.</p>}

      {view === 'grid' ? (
        <div className="grid cards">
          {rows.map(({ e, c }) => (
            <div key={e.id} className="card-tile" onClick={() => setSelected(e)}>
              <CardImage card={c} size="normal" />
              {e.quantity > 1 && <span className="qty">×{e.quantity}</span>}
              {e.foil && <span className="foil">foil</span>}
            </div>
          ))}
        </div>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Qty</th>
              <th>Name</th>
              <th>Cost</th>
              <th>Set</th>
              <th>Price</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ e, c }) => (
              <tr key={e.id} onClick={() => setSelected(e)}>
                <td>{e.quantity}</td>
                <td>
                  {c.name} {e.foil && <span className="tag">foil</span>}
                </td>
                <td>
                  <ManaCost cost={c.mana_cost} />
                </td>
                <td>
                  {c.set.toUpperCase()} {c.collector_number}
                </td>
                <td>{c.prices?.usd ? `$${c.prices.usd}` : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <Modal open={Boolean(sel?.e && sel.c)} onClose={() => setSelected(null)} title={sel?.c?.name ?? ''}>
        {sel?.e && sel.c && (
          <div className="detail">
            <CardImage card={sel.c} />
            <div className="stack">
              <p className="muted">
                {sel.c.set_name} ({sel.c.set.toUpperCase()}) #{sel.c.collector_number} · {sel.c.rarity}
              </p>
              <p className="oracle">{sel.c.oracle_text}</p>
              <div className="row">
                <button onClick={() => (sel.e!.quantity > 1 ? db.entries.update(sel.e!.id, { quantity: sel.e!.quantity - 1 }) : db.entries.delete(sel.e!.id))}>
                  −
                </button>
                <strong>{sel.e.quantity}</strong>
                <button onClick={() => db.entries.update(sel.e!.id, { quantity: sel.e!.quantity + 1 })}>+</button>
                <label className="row">
                  <input type="checkbox" checked={sel.e.foil} onChange={(ev) => db.entries.update(sel.e!.id, { foil: ev.target.checked })} /> Foil
                </label>
              </div>
              <label>
                Condition{' '}
                <select value={sel.e.condition} onChange={(ev) => db.entries.update(sel.e!.id, { condition: ev.target.value as Condition })}>
                  {['NM', 'LP', 'MP', 'HP', 'DMG'].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Move to{' '}
                <select value={id} onChange={(ev) => db.entries.update(sel.e!.id, { folderId: ev.target.value }).then(() => setSelected(null))}>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="danger"
                onClick={async () => {
                  await db.entries.delete(sel.e!.id);
                  setSelected(null);
                }}
              >
                Remove from folder
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Import into this folder">
        <ImportListForm folderId={id} onDone={() => setImportOpen(false)} />
      </Modal>
      {toast.node}
    </div>
  );
}
