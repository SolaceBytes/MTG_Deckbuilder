import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, exportBackup, importBackup, type Backup } from '../lib/db';
import { collectionArchidektCsv, collectionMoxfieldCsv, collectionText, deckArchidektText, deckArenaText, deckMoxfieldText, type CollectionRow } from '../lib/exporters';
import { copyText, resolveDeck, shareOrDownload, slug } from '../lib/util';
import { useToast } from '../components/ui';

export default function ExportPage() {
  const folders = useLiveQuery(() => db.folders.orderBy('createdAt').toArray(), []) ?? [];
  const decks = useLiveQuery(() => db.decks.orderBy('updatedAt').reverse().toArray(), []) ?? [];
  const [folderId, setFolderId] = useState('');
  const toast = useToast();

  const rows = async (): Promise<CollectionRow[]> => {
    const entries = folderId ? await db.entries.where('folderId').equals(folderId).toArray() : await db.entries.toArray();
    const cards = new Map((await db.cards.bulkGet(entries.map((e) => e.cardId))).filter(Boolean).map((c) => [c!.id, c!]));
    const names = new Map(folders.map((f) => [f.id, f.name]));
    return entries
      .filter((e) => cards.has(e.cardId))
      .map((e) => ({ card: cards.get(e.cardId)!, quantity: e.quantity, foil: e.foil, condition: e.condition, folder: names.get(e.folderId), addedAt: e.addedAt }));
  };
  const scopeName = folderId ? slug(folders.find((f) => f.id === folderId)?.name ?? 'folder') : 'collection';

  const deckExport = async (deckId: string, kind: 'archidekt' | 'moxfield' | 'arena') => {
    const deck = decks.find((d) => d.id === deckId)!;
    const cards = await resolveDeck(deck);
    if (kind === 'arena') {
      const { text, missingOnArena } = deckArenaText(cards);
      await copyText(text);
      return toast.show(missingOnArena.length ? `Copied. Not on Arena: ${missingOnArena.length} cards` : 'Copied for MTG Arena');
    }
    await copyText(kind === 'archidekt' ? deckArchidektText(cards) : deckMoxfieldText(cards));
    toast.show(`Copied "${deck.name}" for ${kind === 'archidekt' ? 'Archidekt' : 'Moxfield'}`);
  };

  return (
    <div className="page">
      <h1>Export &amp; Backup</h1>

      <section className="panel stack">
        <h2>Collection</h2>
        <label>
          What to export{' '}
          <select value={folderId} onChange={(e) => setFolderId(e.target.value)}>
            <option value="">Whole collection</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <div className="row wrap">
          <button onClick={async () => shareOrDownload(`${scopeName}-moxfield.csv`, collectionMoxfieldCsv(await rows()), 'text/csv')}>Moxfield CSV</button>
          <button onClick={async () => shareOrDownload(`${scopeName}-archidekt.csv`, collectionArchidektCsv(await rows()), 'text/csv')}>Archidekt CSV</button>
          <button
            onClick={async () => {
              await copyText(collectionText(await rows()));
              toast.show('Copied — paste into Moxfield or Archidekt collection import');
            }}
          >
            Copy as text list
          </button>
        </div>
        <p className="muted small">
          Moxfield: Collection → Import → CSV. Archidekt: Collection → Import → upload CSV (columns map automatically) or paste the text list. MTG Arena
          doesn't import collections — export individual decks below instead.
        </p>
      </section>

      <section className="panel stack">
        <h2>Decks</h2>
        {decks.length === 0 && <p className="muted">No decks yet.</p>}
        {decks.map((d) => (
          <div key={d.id} className="row spread wrap">
            <strong>{d.name}</strong>
            <div className="row wrap">
              <button className="small" onClick={() => deckExport(d.id, 'archidekt')}>
                Archidekt
              </button>
              <button className="small" onClick={() => deckExport(d.id, 'moxfield')}>
                Moxfield
              </button>
              <button className="small" onClick={() => deckExport(d.id, 'arena')}>
                Arena
              </button>
            </div>
          </div>
        ))}
      </section>

      <section className="panel stack">
        <h2>Backup &amp; sync</h2>
        <p className="muted small">
          Your data is stored on this device. To move it between your phone and the website, download a backup here and restore it on the other device.
        </p>
        <div className="row wrap">
          <button onClick={async () => shareOrDownload(`deckbuilder-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await exportBackup()), 'application/json')}>
            Download backup
          </button>
          <label className="button">
            Restore backup…
            <input
              type="file"
              accept=".json,application/json"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  const data = JSON.parse(await f.text()) as Backup;
                  const replace = confirm('Replace everything on this device with the backup?\n\nOK = replace, Cancel = merge into existing data');
                  await importBackup(data, replace ? 'replace' : 'merge');
                  toast.show('Backup restored');
                } catch (err) {
                  toast.show((err as Error).message);
                }
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </section>
      {toast.node}
    </div>
  );
}
