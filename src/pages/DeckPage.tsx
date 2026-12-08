import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, ownedCards, uid, type OwnedCard } from '../lib/db';
import { BRACKETS } from '../lib/brackets';
import { ROLE_LABEL, THEMES, detectThemes, detectTribe, primaryRole } from '../lib/analysis';
import { deckHistory, saveDeck, undoLast } from '../lib/history';
import type { SwapContext, SwapOption } from '../lib/swaps';
import { CardMenu, type MenuItem } from '../components/CardMenu';
import { SwapModal } from '../components/SwapModal';
import { HistoryModal } from '../components/HistoryModal';
import { ShareModal } from '../components/ShareModal';
import { deckStats, roleSummary, type ResolvedCard } from '../lib/stats';
import { deckArchidektText, deckArenaText, deckCsv, deckMoxfieldText } from '../lib/exporters';
import { playtestOnArchidekt } from '../lib/playtest';
import { refreshUpgrades } from '../lib/deckService';
import { nameMatches } from '../lib/scryfall';
import { copyText, money, resolveDeck, shareOrDownload, slug } from '../lib/util';
import type { Board, Bracket, Card, Deck, DeckCard, DeckVersion } from '../lib/types';
import { BarChart, CardImage, CardSearch, ManaCost, Modal, useToast } from '../components/ui';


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
  const [swapCtx, setSwapCtx] = useState<SwapContext | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const history = useLiveQuery(() => deckHistory(id), [id]) ?? [];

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

  // Every change to the card list is logged in the deck history (see lib/history.ts).
  const save = (patch: Partial<Deck>, summary?: string) => saveDeck(deck, patch, summary);
  const setCards = (cards: DeckCard[], summary?: string) => save({ cards }, summary);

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

  const update = (dc: DeckCard, patch: Partial<DeckCard> | null, summary?: string) =>
    setCards(patch === null ? deck.cards.filter((c) => c !== dc) : deck.cards.map((c) => (c === dc ? { ...c, ...patch } : c)), summary);

  const remove = async (dc: DeckCard) => {
    await update(dc, null, `Removed ${dc.name}`);
    toast.show(`Removed ${dc.name} — use Undo to bring it back`);
  };

  const openSwaps = (c: ResolvedCard) => {
    if (!commander) return toast.show('Choose a commander first');
    const themes = deck.themes?.length ? THEMES.filter((t) => deck.themes!.includes(t.id)) : detectThemes(commander.card);
    setSwapCtx({
      target: c.card,
      commander: commander.card,
      themes,
      tribe: detectTribe(commander.card),
      bracket: deck.bracket ?? 2,
      deckNames: new Set(deck.cards.map((x) => x.name)),
      gameChangers: resolved.filter((x) => x.board !== 'maybe' && x.card.game_changer).length,
    });
  };

  const doSwap = async (o: SwapOption) => {
    if (!swapCtx) return;
    const out = swapCtx.target.name;
    await db.cards.put(o.card);
    const role = primaryRole(o.card);
    const cards = deck.cards.map((c) =>
      c.name === out && c.board === 'main'
        ? { cardId: o.card.id, name: o.card.name, quantity: 1, board: 'main' as const, category: role ? ROLE_LABEL[role] : c.category, missing: o.owned ? undefined : true }
        : c,
    );
    await setCards(cards, `Swapped ${out} → ${o.card.name}`);
    setSwapCtx(null);
    toast.show(`Swapped in ${o.card.name}`);
  };

  const restore = async (v: DeckVersion, label = 'Restored version from') => {
    await setCards(v.cards, `${label} ${new Date(v.at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })} (before "${v.summary}")`);
    toast.show('Deck restored');
  };

  const undo = async () => {
    const summary = await undoLast(deck);
    if (summary) toast.show(`Undid: ${summary}`);
  };

  const copyName = async (name: string) => {
    await copyText(name);
    toast.show(`Copied "${name}"`);
  };
  const scryfallUrl = (name: string) => `https://scryfall.com/search?q=${encodeURIComponent(`!"${name}"`)}`;

  const menuFor = (c: ResolvedCard, dc: DeckCard): MenuItem[] => {
    const basic = /Basic/.test(c.card.type_line);
    const items: MenuItem[] = [
      { icon: '⎘', label: 'Copy card name', onSelect: () => copyName(c.name) },
      { icon: '↗', label: 'View on Scryfall', onSelect: () => window.open(scryfallUrl(c.name), '_blank', 'noopener') },
    ];
    if (c.board === 'main' && !basic) items.push({ icon: '⇄', label: 'Find swaps for this card', onSelect: () => openSwaps(c) });
    if (basic) {
      items.push({ icon: '+', label: 'Add one more', onSelect: () => update(dc, { quantity: dc.quantity + 1 }, `${dc.name} ${dc.quantity} → ${dc.quantity + 1}`) });
      if (dc.quantity > 1) items.push({ icon: '−', label: 'Remove one', onSelect: () => update(dc, { quantity: dc.quantity - 1 }, `${dc.name} ${dc.quantity} → ${dc.quantity - 1}`) });
    }
    items.push(
      c.board === 'maybe'
        ? { icon: '⤴', label: 'Move to main deck', onSelect: () => update(dc, { board: 'main' }, `Moved ${dc.name} to the deck`) }
        : { icon: '⤵', label: 'Move to maybeboard (keep for later)', onSelect: () => update(dc, { board: 'maybe' }, `Moved ${dc.name} to the maybeboard`) },
      { icon: '✕', label: basic && dc.quantity > 1 ? `Remove all ${dc.quantity} from deck` : 'Remove from deck', onSelect: () => remove(dc), danger: true },
    );
    return items;
  };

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
    await save({ cards, upgrades: deck.upgrades!.filter((_, j) => j !== i) }, `Upgrade: swapped ${u.cut ?? 'nothing'} → ${u.add.name}`);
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

  const playtest = async () => {
    const { skipped } = await playtestOnArchidekt(resolved);
    toast.show(skipped.length ? `Opened Archidekt playtest (left out: ${skipped.join(', ')})` : 'Opened in Archidekt playtest');
  };
  const exportArchidekt = async () => {
    await copyText(deckArchidektText(resolved));
    toast.show('Copied for Archidekt (New deck → Import → paste)');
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
          <button onClick={undo} disabled={!history.length} title={history[0] ? `Undo: ${history[0].summary}` : 'Nothing to undo'}>
            ↶ Undo
          </button>
          <button onClick={() => setHistoryOpen(true)}>🕘 History ({history.length})</button>
          <button onClick={() => setShareOpen(true)}>🔗 Share</button>
          <Link className="button" to={`/deck/${id}/primer`}>
            📄 Primer
          </Link>
          <button className="primary" onClick={playtest}>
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
                          <CardMenu items={menuFor(c, dc)} />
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
                        <CardMenu items={menuFor(c, dc)} />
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
            <button onClick={exportArchidekt}>Copy for Archidekt</button>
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
                  await db.history.where('deckId').equals(id).delete();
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
      <ShareModal deck={deck} open={shareOpen} onClose={() => setShareOpen(false)} />
      <SwapModal ctx={swapCtx} pool={owned} ownedNames={ownedNames} onSwap={doSwap} onClose={() => setSwapCtx(null)} />
      <HistoryModal
        deck={deck}
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        onRestore={(v) => restore(v).then(() => setHistoryOpen(false))}
        onCopy={async (cards) => {
          await copyText(cards.map((c) => `${c.quantity} ${c.name}`).join('\n'));
          toast.show('Copied that version of the deck');
        }}
      />
      {toast.node}
    </div>
  );
}
