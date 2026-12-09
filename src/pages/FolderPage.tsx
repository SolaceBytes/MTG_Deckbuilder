import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { addToFolder, db, deleteFolder } from '../lib/db';
import { useToast } from '../components/ui';
import { ImportListForm } from '../components/ImportListForm';
import { Modal } from '../components/ui';
import { BrowserToolbar, CardBrowser, usePrefs } from '../components/CardBrowser';
import { EntryModal } from '../components/EntryModal';
import { quickAddMessage, quickAddToFolder } from '../lib/collectionAdd';
import { itemPrice, type ViewItem } from '../lib/cardView';
import { money } from '../lib/util';

export default function FolderPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const folder = useLiveQuery(() => db.folders.get(id), [id]);
  const data = useLiveQuery(async () => {
    const entries = await db.entries.where('folderId').equals(id).toArray();
    return { entries, cards: await db.cards.bulkGet(entries.map((e) => e.cardId)) };
  }, [id]);
  const [prefs, setPrefs] = usePrefs('collection', { view: 'grid', group: 'none', sort: 'added' });
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const items = useMemo<ViewItem[]>(() => {
    if (!data) return [];
    const byId = new Map(data.cards.filter(Boolean).map((c) => [c!.id, c!]));
    return data.entries
      .filter((e) => byId.has(e.cardId))
      .map((e) => ({ key: e.id, card: byId.get(e.cardId)!, quantity: e.quantity, foil: e.foil, addedAt: e.addedAt, folder: folder?.name }));
  }, [data, folder?.name]);
  const total = items.reduce((t, i) => t + i.quantity, 0);
  const value = items.reduce((t, i) => t + itemPrice(i), 0);

  if (folder === undefined) return <div className="page muted">Loading…</div>;
  if (folder === null) return <div className="page">Folder not found.</div>;

  return (
    <div className="page wide">
      <div className="page-head">
        <div>
          <Link to="/collection" className="muted small">
            ← Collection
          </Link>
          <h1>{folder.name}</h1>
          <p className="muted">
            {total} cards{value ? ` · ${money(value)}` : ''}
          </p>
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

      <BrowserToolbar
        prefs={prefs}
        onPrefs={setPrefs}
        groups={['none', 'type', 'color', 'cmc', 'rarity', 'set']}
        sorts={['added', 'name', 'cmc', 'price', 'rarity']}
        filter={filter}
        onFilter={setFilter}
        addPlaceholder="Search a card to add to this folder…"
        onAdd={async (c) => {
          await addToFolder(c, id);
          toast.show(`Added ${c.name}`);
        }}
        onQuickAdd={async (text) => toast.show(quickAddMessage(await quickAddToFolder(text, id)))}
      />

      <CardBrowser
        items={items}
        prefs={prefs}
        filter={filter}
        onOpen={(i) => setSelected(i.key)}
        empty="No cards yet. Scan some cards or add them by name."
        badges={(i) => i.foil && <span className="tag">foil</span>}
      />

      <EntryModal entryId={selected} onClose={() => setSelected(null)} />
      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Import into this folder">
        <ImportListForm folderId={id} onDone={() => setImportOpen(false)} />
      </Modal>
      {toast.node}
    </div>
  );
}
