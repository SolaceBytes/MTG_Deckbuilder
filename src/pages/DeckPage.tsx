import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, ownedCards, uid, type OwnedCard } from '../lib/db';
import { BRACKETS } from '../lib/brackets';
import { ROLE_LABEL, THEMES, primaryRole } from '../lib/analysis';
import { deckStats, roleSummary, type ResolvedCard } from '../lib/stats';
import { deckArchidektText, deckArenaText, deckCsv, deckMoxfieldText } from '../lib/exporters';
import { refreshUpgrades } from '../lib/deckService';
import { nameMatches } from '../lib/scryfall';
import { copyText, money, resolveDeck, shareOrDownload, slug } from '../lib/util';
import type { Board, Bracket, Card, Deck, DeckCard } from '../lib/types';
import { BarChart, CardImage, CardSearch, ManaCost, Modal, useToast } from '../components/ui';

const ARCHIDEKT_URL = 'https://archidekt.com/';

export default function DeckPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const deck = useLiveQuery(() => db.decks.get(id), [id]);
  const [resolved, setResolved] = useState<ResolvedCard[]>([]);
  const [owned, setOwned] = useState<OwnedCard[]>([]);
  const [preview, setPreview] = useState<Card | null>(null);
  const [localQ, setLocalQ] = useState('');
  const [upgradeBusy, setUpgradeBusy] = useState(false);
  const [upgradeErr, setUpgradeErr] = useState('');

  useEffect(() => {
    if (deck) resolveDeck(deck).then(setResolved);
  }, [deck]);
  useEffect(() => {
    ownedCards().then(setOwned);
  }, []);

  const stats = useMemo(() => deckStats(resolved), [resolved]);
  const ownedNames = useMemo(() => new Set(owned.map((o) => o.card.name)), [owned]);

  if (deck === undefined) return <div className="page muted">Loading…</div>;
  if (deck === null) return <div className="page">Deck not found.</div>;

  const commander = resolved.find((c) => c.board === 'commander');
  const identity = commander?.card.color_identity;

  const save = (patch: Partial<Deck>) => db.decks.update(id, { ...patch, updatedAt: Date.now() });
  const setCards = (cards: DeckCard[]) => save({ cards });

  const addCard = async (card: Card, board: Board = 'main') => {
    await db.cards.put(card);
    const existing = deck.cards.find((c) => c.name === card.name && c.board === board);
    const basic = /Basic/.test(card.type_line);
    if (existing && !basic) return toast.show(`${card.name} is already in the deck`);
    if (identity && board !== 'commander' && !card.color_identity.every((c) => identity.includes(c))) {
      toast.show(`Warning: ${card.name} is outside the commander's colors`);
    }
    const role = primaryRole(card);
    const next: DeckCard[] = existing
      ? deck.cards.map((c) => (c === existing ? { ...c, quantity: c.quantity + 1 } : c))
      : [
          ...(board === 'commander' ? deck.cards.filter((c) => c.board !== 'commander') : deck.cards),
          {
            cardId: card.id,
            name: card.name,
            quantity: 1,
            board,
            category: board === 'commander' ? 'Commander' : role ? ROLE_LABEL[role] : 'Synergy & Value',
            missing: ownedNames.has(card.name) ? undefined : true,
          },
        ];
    await setCards(next);
    toast.show(`Added ${card.name}`);
  };

  const update = (dc: DeckCard, patch: Partial<DeckCard> | null) =>
    setCards(patch === null ? deck.cards.filter((c) => c !== dc) : deck.cards.map((c) => (c === dc ? { ...c, ...patch } : c)));

  const applySwap = async (i: number) => {
    const u = deck.upgrades![i];
    await db.cards.put(u.add);
    const cards = deck.cards.filter((c) => c.name !== u.cut);
    if (u.cut === 'a basic land') {
      const basic = [...cards].filter((c) => /Plains|Island|Swamp|Mountain|Forest|Wastes/.test(c.name)).sort((a, b) => b.quantity - a.quantity)[0];
      if (basic) basic.quantity > 1 ? (basic.quantity -= 1) : cards.splice(cards.indexOf(basic), 1);
    }
    const role = primaryRole(u.add);
    cards.push({ cardId: u.add.id, name: u.add.name, quantity: 1, board: 'main', category: role ? ROLE_LABEL[role] : 'Upgrades', missing: true });
    await save({ cards, upgrades: deck.upgrades!.filter((_, j) => j !== i) });
    toast.show(`Swapped in ${u.add.name}`);
  };

  const loadUpgrades = async () => {
    setUpgradeBusy(true);
    setUpgradeErr('');
    try {
      await refreshUpgrades(id);
    } catch (e) {
      setUpgradeErr((e as Error).message);
    } finally {
      setUpgradeBusy(false);
    }
  };

  const exportArchidekt = async () => {
    await copyText(deckArchidektText(resolved));
    toast.show('Copied! In Archidekt: New deck → Import → paste, then open Playtest.');
    window.open(ARCHIDEKT_URL, '_blank', 'noopener');
  };
  const exportMoxfield = async () => {
    await copyText(deckMoxfieldText(resolved));
    toast.show('Copied for Moxfield (Create deck → Import → paste)');
  };
  const exportArena = async () => {
    const { text, missingOnArena } = deckArenaText(resolved);
    await copyText(text);
    toast.show(missingOnArena.length ? `Copied. ${missingOnArena.length} cards aren't on Arena.` : 'Copied for MTG Arena (Decks → Import)');
  };

  const groups = new Map<string, ResolvedCard[]>();
  for (const c of resolved.filter((c) => c.board === 'main')) {
    const g = c.category ?? 'Other';
    groups.set(g, [...(groups.get(g) ?? []), c]);
  }
  const maybe = resolved.filter((c) => c.board === 'maybe');
  const localMatches =
    localQ.trim().length >= 2
      ? owned
          .filter((o) => nameMatches(o.card.name, localQ))
          .filter((o) => !identity || o.card.color_identity.every((c) => identity.includes(c)))
          .slice(0, 12)
      : [];

  const sizeOk = stats.total === 100;

  return (
    <div className="page deck-page">
      <div className="page-head">
        <div>
          <Link to="/decks" className="muted small">
            ← Decks
          </Link>
          <h1
            className="editable"
            onClick={() => {
              const name = prompt('Deck name', deck.name);
              if (name) save({ name });
            }}
          >
            {deck.name} ✎
          </h1>
          <p className={sizeOk ? 'muted' : 'warn-text'}>
            {stats.total}/100 cards · avg MV {stats.avgCmc}
            {stats.price ? ` · ${money(stats.price)}` : ''} · {resolved.filter((c) => c.missing).length} not owned
          </p>
        </div>
        <div className="row">
          <Link className="button" to={`/deck/${id}/primer`}>
            📄 Primer
          </Link>
          <button className="primary" onClick={exportArchidekt}>
            ▶ Playtest on Archidekt
          </button>
        </div>
      </div>

      <div className="deck-layout">
        <div className="stack">
          <section className="panel">
            <div className="row spread">
              <h3>Commander</h3>
              <label className="small">
                Bracket{' '}
                <select value={deck.bracket ?? ''} onChange={(e) => save({ bracket: (Number(e.target.value) || undefined) as Bracket | undefined })}>
                  <option value="">—</option>
                  {([1, 2, 3, 4, 5] as Bracket[]).map((b) => (
                    <option key={b} value={b}>
                      {b} – {BRACKETS[b].name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {commander ? (
              <div className="row">
                <div style={{ width: 120 }}>
                  <CardImage card={commander.card} size="small" onClick={() => setPreview(commander.card)} />
                </div>
                <div className="stack">
                  <strong>{commander.name}</strong>
                  {commander.missing && <span className="tag warn">not owned</span>}
                  <span className="small muted">
                    Themes: {(deck.themes ?? []).map((t) => THEMES.find((x) => x.id === t)?.label).filter(Boolean).join(', ') || 'auto'}
                  </span>
                </div>
              </div>
            ) : (
              <p className="muted">No commander yet.</p>
            )}
            <CardSearch filter="is:commander" placeholder={commander ? 'Change commander…' : 'Choose a commander…'} onPick={(c) => addCard(c, 'commander')} />
          </section>

          <section className="panel">
            <h3>Add cards</h3>
            <input type="search" placeholder="From your collection…" value={localQ} onChange={(e) => setLocalQ(e.target.value)} />
            {localMatches.length > 0 && (
              <ul className="list">
                {localMatches.map((o) => (
                  <li key={o.card.id} className="row spread">
                    <span>
                      {o.card.name} <ManaCost cost={o.card.mana_cost} />
                    </span>
                    <button className="small" onClick={() => addCard(o.card)}>
                      Add
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <CardSearch placeholder="Any card (marked as not owned)…" onPick={(c) => addCard(c)} />
          </section>

          {[...groups].sort(([a], [b]) => (a === 'Lands' ? 1 : b === 'Lands' ? -1 : a.localeCompare(b))).map(([g, cards]) => (
            <section key={g} className="panel deck-group">
              <h4>
                {g} <span className="muted">({cards.reduce((t, c) => t + c.quantity, 0)})</span>
              </h4>
              <ul>
                {cards
                  .sort((a, b) => a.card.cmc - b.card.cmc || a.name.localeCompare(b.name))
                  .map((c) => {
                    const dc = deck.cards.find((x) => x.cardId === c.cardId && x.board === c.board && x.name === c.name)!;
                    return (
                      <li key={c.cardId + c.name} className="deck-line">
                        <span className="qty-col">{c.quantity}</span>
                        <button className="link" onClick={() => setPreview(c.card)}>
                          {c.name}
                        </button>
                        {c.missing && <span className="tag warn">need</span>}
                        {c.card.game_changer && <span className="tag">GC</span>}
                        <ManaCost cost={c.card.mana_cost} />
                        <span className="line-actions">
                          {/Basic/.test(c.card.type_line) && (
                            <>
                              <button className="ghost small" onClick={() => update(dc, { quantity: dc.quantity + 1 })}>
                                +
                              </button>
                              <button className="ghost small" onClick={() => update(dc, dc.quantity > 1 ? { quantity: dc.quantity - 1 } : null)}>
                                −
                              </button>
                            </>
                          )}
                          <button className="ghost small" title="Move to maybeboard" onClick={() => update(dc, { board: 'maybe' })}>
                            ⤵
                          </button>
                          <button className="ghost small" title="Remove" onClick={() => update(dc, null)}>
                            ✕
                          </button>
                        </span>
                      </li>
                    );
                  })}
              </ul>
            </section>
          ))}

          {maybe.length > 0 && (
            <section className="panel deck-group">
              <h4>Maybeboard ({maybe.length})</h4>
              <ul>
                {maybe.map((c) => {
                  const dc = deck.cards.find((x) => x.cardId === c.cardId && x.board === 'maybe')!;
                  return (
                    <li key={c.cardId} className="deck-line">
                      <button className="link" onClick={() => setPreview(c.card)}>
                        {c.name}
                      </button>
                      <span className="line-actions">
                        <button className="ghost small" onClick={() => update(dc, { board: 'main' })}>
                          ⤴ Main
                        </button>
                        <button className="ghost small" onClick={() => update(dc, null)}>
                          ✕
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        <aside className="stack">
          <section className="panel">
            <h3>Stats</h3>
            <BarChart data={stats.curve} labels={['0', '1', '2', '3', '4', '5', '6', '7+']} />
            <div className="kv">
              <span>Lands</span>
              <strong>{stats.lands}</strong>
              {roleSummary(stats.roles)
                .filter((r) => r.count > 0)
                .map((r) => (
                  <span key={r.role} style={{ display: 'contents' }}>
                    <span>{r.label}</span>
                    <strong>{r.count}</strong>
                  </span>
                ))}
            </div>
            <p className="small">
              <strong>Rules check:</strong> fits bracket {stats.bracket.bracket} ({BRACKETS[stats.bracket.bracket].name}) — {stats.bracket.reasons.join(', ')}.
              {deck.bracket && stats.bracket.bracket > deck.bracket && <span className="warn-text"> Above your target bracket {deck.bracket}.</span>}
            </p>
            {stats.bracket.gameChangers.length > 0 && <p className="small muted">Game Changers: {stats.bracket.gameChangers.join(', ')}</p>}
            {stats.bracket.combos.length > 0 && <p className="small muted">Combos: {stats.bracket.combos.map((c) => c.join(' + ')).join('; ')}</p>}
          </section>

          <section className="panel">
            <div className="row spread">
              <h3>Upgrade picks</h3>
              <button className="ghost small" onClick={loadUpgrades} disabled={upgradeBusy || !commander}>
                {upgradeBusy ? 'Finding…' : deck.upgrades?.length ? '↻ Refresh' : 'Find upgrades'}
              </button>
            </div>
            <p className="muted small">Up to 10 cards you don't own that would improve this deck, each with a suggested cut.</p>
            {upgradeErr && <p className="error small">{upgradeErr}</p>}
            <ol className="upgrades">
              {deck.upgrades?.map((u, i) => (
                <li key={u.add.id}>
                  <div>
                    <button className="link" onClick={() => setPreview(u.add)}>
                      <strong>+ {u.add.name}</strong>
                    </button>
                    {u.add.prices?.usd && <span className="muted small"> ${u.add.prices.usd}</span>}
                    {u.cut && <div className="small">− {u.cut}</div>}
                    <div className="muted small">{u.reason}</div>
                  </div>
                  <button className="small" onClick={() => applySwap(i)}>
                    Swap
                  </button>
                </li>
              ))}
            </ol>
          </section>

          <section className="panel stack">
            <h3>Export</h3>
            <button onClick={exportArchidekt}>Copy for Archidekt (playtest)</button>
            <button onClick={exportMoxfield}>Copy for Moxfield</button>
            <button onClick={exportArena}>Copy for MTG Arena</button>
            {stats.notOnArena.length > 0 && <p className="muted small">Not on Arena: {stats.notOnArena.slice(0, 8).join(', ')}{stats.notOnArena.length > 8 ? '…' : ''}</p>}
            <button onClick={() => shareOrDownload(`${slug(deck.name)}.csv`, deckCsv(resolved), 'text/csv')}>Download CSV</button>
            <Link className="button" to={`/deck/${id}/primer`}>
              Deck primer
            </Link>
            <hr />
            <button
              className="ghost"
              onClick={async () => {
                const copy = { ...deck, id: uid(), name: `${deck.name} (copy)`, createdAt: Date.now(), updatedAt: Date.now() };
                await db.decks.add(copy);
                nav(`/deck/${copy.id}`);
              }}
            >
              Duplicate deck
            </button>
            <button
              className="danger"
              onClick={async () => {
                if (confirm(`Delete "${deck.name}"?`)) {
                  await db.decks.delete(id);
                  nav('/decks');
                }
              }}
            >
              Delete deck
            </button>
          </section>
        </aside>
      </div>

      <Modal open={Boolean(preview)} onClose={() => setPreview(null)} title={preview?.name ?? ''}>
        {preview && (
          <div className="detail">
            <CardImage card={preview} />
            <div className="stack">
              <p className="muted">{preview.type_line}</p>
              <p className="oracle">{preview.oracle_text}</p>
              <p className="small muted">{ownedNames.has(preview.name) ? '✓ In your collection' : 'Not in your collection'}</p>
              <a className="small" href={`https://scryfall.com/search?q=!"${encodeURIComponent(preview.name)}"`} target="_blank" rel="noreferrer">
                View on Scryfall ↗
              </a>
            </div>
          </div>
        )}
      </Modal>
      {toast.node}
    </div>
  );
}
