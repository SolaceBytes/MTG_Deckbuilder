import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { addToFolder, createFolder, db } from '../lib/db';
import { CardImage, FolderSelect, Modal, useToast } from '../components/ui';
import { ImportListForm } from '../components/ImportListForm';
import { BrowserToolbar, CardBrowser, usePrefs } from '../components/CardBrowser';
import { EntryModal } from '../components/EntryModal';
import { quickAddMessage, quickAddToFolder } from '../lib/collectionAdd';
import { itemPrice, type ViewItem } from '../lib/cardView';
import { money } from '../lib/util';

export default function CollectionPage() {
  const toast = useToast();
  const folders = useLiveQuery(() => db.folders.orderBy('createdAt').toArray(), []) ?? [];
  const entries = useLiveQuery(() => db.entries.toArray(), []) ?? [];
  const cards = useLiveQuery(() => db.cards.toArray(), []) ?? [];
  const [importOpen, setImportOpen] = useState(false);
  const [prefs, setPrefs] = usePrefs('collection-all', { view: 'text', group: 'folder', sort: 'name' });
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [target, setTarget] = useState('');
  useEffect(() => {
    if (!target && folders[0]) setTarget(folders[0].id);
  }, [folders, target]);

  const items = useMemo<ViewItem[]>(() => {
    const byId = new Map(cards.map((c) => [c.id, c]));
    const folderName = new Map(folders.map((f) => [f.id, f.name]));
    return entries
      .filter((e) => byId.has(e.cardId))
      .map((e) => ({ key: e.id, card: byId.get(e.cardId)!, quantity: e.quantity, foil: e.foil, addedAt: e.addedAt, folder: folderName.get(e.folderId) }));
  }, [entries, cards, folders]);

  const folderStats = (name: string) => {
    const es = items.filter((i) => i.folder === name);
    return { count: es.reduce((t, i) => t + i.quantity, 0), value: es.reduce((t, i) => t + itemPrice(i), 0), cover: es[0]?.card };
  };
  const total = items.reduce((t, i) => t + i.quantity, 0);
  const value = items.reduce((t, i) => t + itemPrice(i), 0);
  const unique = new Set(items.map((i) => i.card.oracle_id)).size;

  return (
    <div className="page wide">
      <div className="page-head">
        <div>
          <h1>Collection</h1>
          <p className="muted">
            {total} cards · {unique} unique · {folders.length} folders{value ? ` · ${money(value)}` : ''}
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

      <div className="grid folders">
        {folders.map((f) => {
          const s = folderStats(f.name);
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

      <h2>All cards</h2>
      <BrowserToolbar
        prefs={prefs}
        onPrefs={setPrefs}
        groups={['folder', 'type', 'color', 'cmc', 'rarity', 'set', 'none']}
        sorts={['name', 'added', 'cmc', 'price', 'rarity']}
        filter={filter}
        onFilter={setFilter}
        addPlaceholder="Search a card to add…"
        onAdd={async (c) => {
          if (!target) return;
          await addToFolder(c, target);
          toast.show(`Added ${c.name} to ${folders.find((f) => f.id === target)?.name}`);
        }}
        onQuickAdd={async (text) => {
          if (target) toast.show(quickAddMessage(await quickAddToFolder(text, target)));
        }}
        extra={
          <label className="tb-field">
            <span>Add to folder</span>
            <FolderSelect value={target} onChange={setTarget} />
          </label>
        }
      />
      <CardBrowser
        items={items}
        prefs={prefs}
        filter={filter}
        onOpen={(i) => setSelected(i.key)}
        showFolder
        empty="Your collection is empty. Scan cards, import a list, or add cards by name above."
        badges={(i) => i.foil && <span className="tag">foil</span>}
      />

      <EntryModal entryId={selected} onClose={() => setSelected(null)} />
      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Import a card list">
        <ImportListForm onDone={() => setImportOpen(false)} />
      </Modal>
      {toast.node}
    </div>
  );
}
