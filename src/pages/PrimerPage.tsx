import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { generatePrimer } from '../lib/primer';
import { markdownToHtml } from '../lib/markdown';
import { copyText, resolveDeck, shareOrDownload, slug } from '../lib/util';
import { useToast } from '../components/ui';

export default function PrimerPage() {
  const { id = '' } = useParams();
  const deck = useLiveQuery(() => db.decks.get(id), [id]);
  const [md, setMd] = useState('');
  const toast = useToast();

  useEffect(() => {
    if (deck) resolveDeck(deck).then((cards) => setMd(generatePrimer(deck, cards)));
  }, [deck]);

  if (!deck) return <div className="page muted">Loading…</div>;

  return (
    <div className="page">
      <div className="row spread no-print">
        <Link to={`/deck/${id}`} className="muted small">
          ← Back to deck
        </Link>
        <div className="row">
          <button
            onClick={async () => {
              await copyText(md);
              toast.show('Primer copied as Markdown (paste into Moxfield/Archidekt description)');
            }}
          >
            Copy Markdown
          </button>
          <button onClick={() => shareOrDownload(`${slug(deck.name)}-primer.md`, md, 'text/markdown')}>Download .md</button>
          <button className="primary" onClick={() => window.print()}>
            Print / Save PDF
          </button>
        </div>
      </div>
      <details className="no-print">
        <summary>Edit notes for the primer</summary>
        <textarea
          rows={5}
          defaultValue={deck.notes}
          placeholder="Your own notes: combos, mulligan tips, play patterns…"
          onBlur={(e) => db.decks.update(id, { notes: e.target.value, updatedAt: Date.now() })}
        />
      </details>
      <article className="primer" dangerouslySetInnerHTML={{ __html: markdownToHtml(md) }} />
      {toast.node}
    </div>
  );
}
