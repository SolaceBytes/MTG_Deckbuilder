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
    if (!lines.length) return setStatus('No cards found in that text/file.');
    setBusy(true);
    setStatus(`Looking up ${lines.length} cards…`);
    try {
      const ids: scryfall.Identifier[] = lines.map((l) =>
        l.set && l.collector_number
          ? { set: l.set, collector_number: l.collector_number, fallbackName: l.name }
          : l.set
            ? { name: l.name, set: l.set }
            : { name: l.name },
      );
      const { cards, errors } = await scryfall.lookupMany(ids, (done, total) =>
        setStatus(`Looking up cards… ${done}/${total}`),
      );
      let added = 0;
      const missing: string[] = [];
      for (let i = 0; i < lines.length; i++) {
        const card = cards[i];
        if (!card) {
          missing.push(lines[i].name);
          continue;
        }
        await addToFolder(card, fid, lines[i].quantity, lines[i].foil);
        added += lines[i].quantity;
      }
      const parts = [`Added ${added} cards.`];
      if (missing.length) parts.push(`Not found (${missing.length}): ${missing.slice(0, 30).join(', ')}${missing.length > 30 ? '…' : ''}`);
      if (errors.length) parts.push(`${errors[0]} The cards that were found are saved; re-import just the ones listed as not found.`);
      setStatus(parts.join(' '));
      if (!missing.length && !errors.length) setTimeout(() => onDone?.(), 900);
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
