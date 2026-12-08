import { useState } from 'react';
import { addToFolder, ensureDefaultFolder } from '../lib/db';
import { csvToList, parseCardList } from '../lib/exporters';
import * as scryfall from '../lib/scryfall';
import { FolderSelect } from './ui';

/** Paste a list ("4 Lightning Bolt (M10) 146") or upload a CSV/TXT to add cards to a folder. */
export function ImportListForm({ folderId: initial, onDone }: { folderId?: string; onDone?: () => void }) {
  const [folderId, setFolderId] = useState(initial ?? '');
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async () => {
    const fid = folderId || (await ensureDefaultFolder()).id;
    const lines = parseCardList(csvToList(text));
    if (!lines.length) return;
    setBusy(true);
    setStatus(`Looking up ${lines.length} cards…`);
    try {
      const ids = lines.map((l) =>
        l.set && l.collector_number ? { set: l.set, collector_number: l.collector_number } : l.set ? { name: l.name, set: l.set } : { name: l.name },
      );
      const { found, notFound } = await scryfall.collection(ids);
      let added = 0;
      for (const line of lines) {
        const card = found.find((c) =>
          line.set && line.collector_number
            ? c.set === line.set && c.collector_number === line.collector_number
            : sameName(c.name, line.name) && (!line.set || c.set === line.set),
        );
        if (!card) continue;
        await addToFolder(card, fid, line.quantity, line.foil);
        added += line.quantity;
      }
      setStatus(
        `Added ${added} cards.` + (notFound.length ? ` Not found: ${notFound.map((n) => n.name ?? `${n.set} ${n.collector_number}`).join(', ')}` : ''),
      );
      if (!notFound.length) setTimeout(() => onDone?.(), 900);
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <label>
        Add to folder <FolderSelect value={folderId} onChange={setFolderId} />
      </label>
      <textarea
        rows={10}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'4 Lightning Bolt\n1 Sol Ring (CMM) 410\n1x Arcane Signet *F*'}
      />
      <input
        type="file"
        accept=".csv,.txt,text/csv,text/plain"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) setText(await f.text());
        }}
      />
      <p className="muted small">Accepts text decklists and Moxfield, Archidekt or Deckbuilder CSV exports.</p>
      <button className="primary" disabled={busy || !text.trim()} onClick={run}>
        Import
      </button>
      {status && <p>{status}</p>}
    </div>
  );
}

const sameName = (a: string, b: string) => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x === y || x.split(' // ')[0] === y;
};
