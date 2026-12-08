import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { createFolder, db } from '../lib/db';
import * as scryfall from '../lib/scryfall';
import type { Card } from '../lib/types';

export function ManaCost({ cost }: { cost: string }) {
  if (!cost) return null;
  const parts = cost.match(/\{[^}]+\}|\s\/\/\s/g) ?? [];
  return (
    <span className="mana">
      {parts.map((p, i) =>
        p.trim() === '//' ? (
          <span key={i}> // </span>
        ) : (
          <img
            key={i}
            alt={p}
            src={`https://svgs.scryfall.io/card-symbols/${p.slice(1, -1).replace('/', '')}.svg`}
            loading="lazy"
          />
        ),
      )}
    </span>
  );
}

export function CardImage({ card, size = 'normal', onClick }: { card?: Card; size?: 'small' | 'normal'; onClick?: () => void }) {
  if (!card) return <div className="card-img placeholder" />;
  const src = size === 'small' ? card.image_small ?? card.image : card.image ?? card.image_small;
  return src ? (
    <img className="card-img" src={src} alt={card.name} loading="lazy" onClick={onClick} />
  ) : (
    <div className="card-img placeholder" onClick={onClick}>
      {card.name}
    </div>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <header>
          <h3>{title}</h3>
          <button className="ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const show = (m: string) => {
    setMsg(m);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(null), 2600);
  };
  const node = msg ? <div className="toast">{msg}</div> : null;
  return { show, node };
}

export function FolderSelect({ value, onChange, allowNew = true }: { value: string; onChange: (id: string) => void; allowNew?: boolean }) {
  const folders = useLiveQuery(() => db.folders.orderBy('createdAt').toArray(), []) ?? [];
  return (
    <select
      value={value}
      onChange={async (e) => {
        if (e.target.value === '__new') {
          const name = prompt('New folder name');
          if (!name) return;
          const f = await createFolder(name);
          onChange(f.id);
        } else onChange(e.target.value);
      }}
    >
      {folders.map((f) => (
        <option key={f.id} value={f.id}>
          {f.name}
        </option>
      ))}
      {allowNew && <option value="__new">+ New folder…</option>}
    </select>
  );
}

/** Name search with Scryfall autocomplete. Calls onPick with the full card. */
export function CardSearch({
  onPick,
  placeholder = 'Search card name…',
  filter,
  autoFocus,
}: {
  onPick: (card: Card) => void;
  placeholder?: string;
  /** Optional Scryfall query fragment, e.g. "is:commander". When set, uses full search instead of autocomplete. */
  filter?: string;
  autoFocus?: boolean;
}) {
  const [q, setQ] = useState('');
  const [names, setNames] = useState<string[]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    setErr('');
    if (q.trim().length < 2) {
      setNames([]);
      setCards([]);
      return;
    }
    const t = setTimeout(async () => {
      try {
        if (filter) {
          // "A // B" → match either face name.
          const faces = scryfall.faceNames(q.replace(/"/g, '')).filter((f) => f.length >= 2);
          const names = faces.map((f) => `name:"${f}"`).join(' OR ');
          setCards(faces.length ? (await scryfall.search(`${filter} (${names})`)).slice(0, 12) : []);
        }
        else setNames(await scryfall.autocomplete(q));
      } catch (e) {
        setErr((e as Error).message);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, filter]);

  const pickName = async (name: string) => {
    setBusy(true);
    try {
      onPick(await scryfall.cardByName(name));
      setQ('');
      setNames([]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="search">
      <input
        type="search"
        value={q}
        autoFocus={autoFocus}
        placeholder={placeholder}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && !filter && q.trim() && pickName(names[0] ?? q)}
      />
      {busy && <div className="muted small">Loading…</div>}
      {err && <div className="error small">{err}</div>}
      {(names.length > 0 || cards.length > 0) && (
        <ul className="suggestions">
          {names.map((n) => (
            <li key={n}>
              <button className="ghost" onClick={() => pickName(n)}>
                {n}
              </button>
            </li>
          ))}
          {cards.map((c) => (
            <li key={c.id}>
              <button
                className="ghost"
                onClick={() => {
                  onPick(c);
                  setQ('');
                  setCards([]);
                }}
              >
                {c.name} <ManaCost cost={c.mana_cost} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function BarChart({ data, labels }: { data: number[]; labels: string[] }) {
  const max = Math.max(1, ...data);
  return (
    <div className="bars" role="img" aria-label="Mana curve">
      {data.map((n, i) => (
        <div key={i} className="bar-col">
          <span className="bar-val">{n}</span>
          <div className="bar" style={{ height: `${(n / max) * 100}%` }} />
          <span className="bar-label">{labels[i]}</span>
        </div>
      ))}
    </div>
  );
}

export function ColorPips({ colors }: { colors: string[] }) {
  if (!colors.length) return <ManaCost cost="{C}" />;
  return <ManaCost cost={colors.map((c) => `{${c}}`).join('')} />;
}
