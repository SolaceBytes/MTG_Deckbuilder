// Archidekt-style card list: a toolbar (add card, quick add, view as, group by,
// sort by, local filter) and four ways to show the cards (stacks, grid, text, table).

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  GROUP_LABEL,
  SORT_LABEL,
  VIEW_LABEL,
  filterItems,
  groupItems,
  itemPrice,
  type GroupBy,
  type SortBy,
  type ViewItem,
  type ViewMode,
} from '../lib/cardView';
import { money } from '../lib/util';
import type { Card } from '../lib/types';
import { CardImage, CardSearch, ManaCost } from './ui';
import { CardName } from './HoverPreview';

export interface BrowserPrefs {
  view: ViewMode;
  group: GroupBy;
  sort: SortBy;
}

/** View settings remembered per page type (deck / collection) on this device. */
export function usePrefs(key: string, defaults: BrowserPrefs): [BrowserPrefs, (p: Partial<BrowserPrefs>) => void] {
  const storageKey = `view-prefs:${key}`;
  const [prefs, setPrefs] = useState<BrowserPrefs>(() => {
    try {
      return { ...defaults, ...JSON.parse(localStorage.getItem(storageKey) ?? '{}') };
    } catch {
      return defaults;
    }
  });
  const update = (p: Partial<BrowserPrefs>) => {
    const next = { ...prefs, ...p };
    setPrefs(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* private mode */
    }
  };
  return [prefs, update];
}

export function BrowserToolbar({
  prefs,
  onPrefs,
  groups,
  sorts = ['name', 'cmc', 'price', 'rarity'],
  filter,
  onFilter,
  onAdd,
  onQuickAdd,
  addPlaceholder = 'Search any card to add…',
  extra,
}: {
  prefs: BrowserPrefs;
  onPrefs: (p: Partial<BrowserPrefs>) => void;
  groups: GroupBy[];
  sorts?: SortBy[];
  filter: string;
  onFilter: (q: string) => void;
  onAdd?: (card: Card) => void;
  /** Called with the typed text ("2 Sol Ring"); resolves when the cards were added. */
  onQuickAdd?: (text: string) => Promise<void>;
  addPlaceholder?: string;
  /** Extra controls shown before the view options (e.g. a folder picker). */
  extra?: ReactNode;
}) {
  const [quick, setQuick] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);
  const submitQuick = async () => {
    if (!onQuickAdd || !quick.trim()) return;
    setQuickBusy(true);
    try {
      await onQuickAdd(quick);
      setQuick('');
    } finally {
      setQuickBusy(false);
    }
  };
  return (
    <div className="browser-toolbar">
      {(onAdd || onQuickAdd || extra) && (
        <div className="tb-row">
          {onAdd && (
            <label className="tb-field grow">
              <span>Card search</span>
              <CardSearch placeholder={addPlaceholder} onPick={onAdd} />
            </label>
          )}
          {onQuickAdd && (
            <label className="tb-field grow">
              <span>Quick add</span>
              <input
                type="text"
                value={quick}
                disabled={quickBusy}
                placeholder={quickBusy ? 'Adding…' : 'e.g. 2 Sol Ring; Arcane Signet — press Enter'}
                onChange={(e) => setQuick(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submitQuick()}
              />
            </label>
          )}
          {extra}
        </div>
      )}
      <div className="tb-row">
        <label className="tb-field">
          <span>View as</span>
          <select value={prefs.view} onChange={(e) => onPrefs({ view: e.target.value as ViewMode })}>
            {(Object.keys(VIEW_LABEL) as ViewMode[]).map((v) => (
              <option key={v} value={v}>
                {VIEW_LABEL[v]}
              </option>
            ))}
          </select>
        </label>
        <label className="tb-field">
          <span>Group by</span>
          <select value={prefs.group} onChange={(e) => onPrefs({ group: e.target.value as GroupBy })}>
            {groups.map((g) => (
              <option key={g} value={g}>
                {GROUP_LABEL[g]}
              </option>
            ))}
          </select>
        </label>
        <label className="tb-field">
          <span>Sort by</span>
          <select value={prefs.sort} onChange={(e) => onPrefs({ sort: e.target.value as SortBy })}>
            {sorts.map((s) => (
              <option key={s} value={s}>
                {SORT_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="tb-field grow">
          <span>Local filter</span>
          <input
            type="search"
            value={filter}
            placeholder="Name, type or text — or t:creature, mv<=2, c:g, o:draw"
            onChange={(e) => onFilter(e.target.value)}
          />
        </label>
      </div>
    </div>
  );
}

/** How many cards image views draw before asking (keeps big collections fast). */
const IMAGE_LIMIT = 400;

export function CardBrowser({
  items,
  prefs,
  filter,
  onOpen,
  actions,
  badges,
  empty = 'No cards.',
  showFolder,
  showCategory,
}: {
  items: ViewItem[];
  prefs: BrowserPrefs;
  filter: string;
  onOpen: (i: ViewItem) => void;
  /** Per-card options menu. */
  actions?: (i: ViewItem) => ReactNode;
  /** Small tags after the name (e.g. "need", "GC"). */
  badges?: (i: ViewItem) => ReactNode;
  empty?: string;
  showFolder?: boolean;
  showCategory?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const shown = useMemo(() => filterItems(items, filter), [items, filter]);
  const groups = useMemo(() => groupItems(shown, prefs.group, prefs.sort), [shown, prefs.group, prefs.sort]);
  useEffect(() => setShowAll(false), [filter, prefs.view]);

  if (!items.length) return <p className="muted">{empty}</p>;
  if (!shown.length) return <p className="muted">No cards match “{filter}”.</p>;

  const imageView = prefs.view === 'stacks' || prefs.view === 'grid';
  let budget = imageView && !showAll ? IMAGE_LIMIT : Infinity;
  const total = shown.length;
  const capped = groups.map((g) => {
    const items = g.items.slice(0, Math.max(0, budget));
    budget -= items.length;
    return { ...g, items };
  }).filter((g) => g.items.length);
  const hidden = total - capped.reduce((t, g) => t + g.items.length, 0);

  const head = (g: (typeof groups)[number]) => (
    <header className="group-head">
      <h4>{g.label}</h4>
      <span className="muted small">
        Qty: {g.count}
        {g.price ? ` · ${money(g.price)}` : ''}
      </span>
    </header>
  );

  return (
    <div className={`browser view-${prefs.view}`}>
      {prefs.view === 'table' ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Qty</th>
                <th>Name</th>
                <th>Cost</th>
                <th>Type</th>
                {showCategory && <th>Category</th>}
                {showFolder && <th>Folder</th>}
                <th>Set</th>
                <th>Price</th>
                {actions && <th />}
              </tr>
            </thead>
            {capped.map((g) => (
              <tbody key={g.label}>
                {prefs.group !== 'none' && (
                  <tr className="group-row">
                    <th colSpan={99}>
                      {g.label} <span className="muted small">({g.count})</span>
                    </th>
                  </tr>
                )}
                {g.items.map((i) => (
                  <tr key={i.key} onClick={() => onOpen(i)}>
                    <td>{i.quantity}</td>
                    <td>
                      <CardName card={i.card} />
                      {badges?.(i)}
                    </td>
                    <td>
                      <ManaCost cost={i.card.mana_cost} />
                    </td>
                    <td className="small muted">{i.card.type_line}</td>
                    {showCategory && <td className="small">{i.category}</td>}
                    {showFolder && <td className="small">{i.folder}</td>}
                    <td className="small">
                      {i.card.set.toUpperCase()} {i.card.collector_number}
                    </td>
                    <td className="small">{itemPrice(i) ? money(itemPrice(i) / i.quantity) : ''}</td>
                    {actions && <td onClick={(e) => e.stopPropagation()}>{actions(i)}</td>}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      ) : (
        <div className={prefs.view === 'stacks' ? 'stack-columns' : prefs.view === 'text' ? 'text-columns' : 'grid-groups'}>
          {capped.map((g) => (
            <section key={g.label} className="browser-group">
              {head(g)}
              {prefs.view === 'text' && (
                <ul className="text-list">
                  {g.items.map((i) => (
                    <li key={i.key} className="deck-line">
                      <span className="qty-col">{i.quantity}</span>
                      <CardName card={i.card} onClick={() => onOpen(i)} />
                      {badges?.(i)}
                      <ManaCost cost={i.card.mana_cost} />
                      {actions && <span className="line-actions">{actions(i)}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {prefs.view === 'stacks' && (
                <div className="card-stack">
                  {g.items.map((i) => (
                    <div key={i.key} className="stack-card">
                      <CardImage card={i.card} size="normal" onClick={() => onOpen(i)} />
                      {i.quantity > 1 && <span className="qty">×{i.quantity}</span>}
                      {badges && <span className="stack-badges">{badges(i)}</span>}
                      {actions && <span className="stack-actions">{actions(i)}</span>}
                    </div>
                  ))}
                </div>
              )}
              {prefs.view === 'grid' && (
                <div className="grid cards">
                  {g.items.map((i) => (
                    <div key={i.key} className="card-tile">
                      <CardImage card={i.card} size="normal" onClick={() => onOpen(i)} />
                      {i.quantity > 1 && <span className="qty">×{i.quantity}</span>}
                      {i.foil && <span className="foil">foil</span>}
                      {actions && <span className="tile-actions">{actions(i)}</span>}
                    </div>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}
      {hidden > 0 && (
        <div className="row center">
          <button onClick={() => setShowAll(true)}>
            Show all {total} cards ({hidden} more)
          </button>
        </div>
      )}
    </div>
  );
}
