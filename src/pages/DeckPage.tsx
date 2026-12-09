import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, ownedCards, uid } from '../lib/db';
import { BRACKETS } from '../lib/brackets';
import { ROLE_LABEL, THEMES, detectThemes, detectTribe, primaryRole } from '../lib/analysis';
import { deckHistory, saveDeck, undoLast } from '../lib/history';
import type { SwapContext, SwapOption } from '../lib/swaps';
import { CardMenu, type MenuItem } from '../components/CardMenu';
import { SwapModal } from '../components/SwapModal';
import { HistoryModal } from '../components/HistoryModal';
import { ShareModal } from '../components/ShareModal';
import { deckStats, ownKey, roleSummary, type ResolvedCard } from '../lib/stats';
import { deckArchidektText, deckArenaText, deckCsv, deckMoxfieldText } from '../lib/exporters';
import { playtestOnArchidekt } from '../lib/playtest';
import { refreshUpgrades } from '../lib/deckService';
import * as scryfall from '../lib/scryfall';
import { sameCardName } from '../lib/scryfall';
import { artCrop, parseQuickAdd, type ViewItem } from '../lib/cardView';
import { BrowserToolbar, CardBrowser, usePrefs } from '../components/CardBrowser';
import { CardName } from '../components/HoverPreview';
import { copyText, money, resolveDeck, shareOrDownload, slug } from '../lib/util';
import type { Board, Bracket, Card, Deck, DeckCard, DeckVersion } from '../lib/types';
import { BarChart, CardImage, CardSearch, Modal, useToast } from '../components/ui';


export default function DeckPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const deck = useLiveQuery(() => db.decks.get(id), [id]);
  const [resolved, setResolved] = useState<ResolvedCard[]>([]);
  const [preview, setPreview] = useState<Card | null>(null);
  const [filter, setFilter] = useState('');
  const [prefs, setPrefs] = usePrefs('deck', { view: 'stacks', group: 'category', sort: 'cmc' });
  const [upgradeBusy, setUpgradeBusy] = useState(false);
  const [upgradeErr, setUpgradeErr] = useState('');
  const [swapCtx, setSwapCtx] = useState<SwapContext | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const history = useLiveQuery(() => deckHistory(id), [id]) ?? [];

  // Live: updates whenever cards are added to or removed from the collection.
  const ownedLive = useLiveQuery(() => ownedCards(), []);
  const owned = useMemo(() => ownedLive ?? [], [ownedLive]);
  const ownedSet = useMemo(() => (ownedLive ? new Set(ownedLive.map((o) => ownKey(o.card.name))) : undefined), [ownedLive]);

  useEffect(() => {
    if (deck && ownedSet) resolveDeck(deck, ownedSet).then(setResolved);
  }, [deck, ownedSet]);

  const stats = useMemo(() => deckStats(resolved), [resolved]);
  const ownedNames = useMemo(() => new Set(owned.map((o) => o.card.name)), [owned]);

  if (deck === undefined) return <div className="page muted">Loading…</div>;
  if (deck === null) return <div className="page">Deck not found.</div>;

  const commander = resolved.find((c) => c.board === 'commander');
  const identity = commander?.card.color_identity;

  // Every change to the card list is logged in the deck history (see lib/history.ts).
  const save = (patch: Partial<Deck>, summary?: string) => saveDeck(deck, patch, summary);
  const setCards = (cards: DeckCard[], summary?: string) => save({ cards }, summary);

  // Adds a card (or one more copy of a basic land). Uses your own printing when you have one.
  const withCard = (cards: DeckCard[], card: Card, board: Board, quantity = 1): DeckCard[] => {
    const existing = cards.find((c) => c.name === card.name && c.board === board);
    if (existing) return cards.map((c) => (c === existing ? { ...c, quantity: /Basic/.test(card.type_line) ? c.quantity + quantity : c.quantity } : c));
    const role = primaryRole(card);
    return [
      ...(board === 'commander' ? cards.filter((c) => c.board !== 'commander') : cards),
      {
        cardId: card.id,
        name: card.name,
        quantity: /Basic/.test(card.type_line) ? quantity : 1,
        board,
        category: board === 'commander' ? 'Commander' : role ? ROLE_LABEL[role] : 'Synergy & Value',
        missing: ownedNames.has(card.name) ? undefined : true,
      },
    ];
  };

  const addCard = async (picked: Card, board: Board = 'main') => {
    const card = owned.find((o) => o.card.name === picked.name)?.card ?? picked;
    await db.cards.put(card);
    const existing = deck.cards.find((c) => c.name === card.name && c.board === board);
    if (existing && !/Basic/.test(card.type_line)) return toast.show(`${card.name} is already in the deck`);
    if (identity && board !== 'commander' && !card.color_identity.every((c) => identity.includes(c))) {
      toast.show(`Warning: ${card.name} is outside the commander's colors`);
    }
    await setCards(withCard(deck.cards, card, board), board === 'commander' ? `Commander → ${card.name}` : `Added ${card.name}`);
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
    if (c.board === 'main')
      items.push({
        icon: '🏷',
        label: `Change category (${dc.category ?? 'none'})`,
        onSelect: () => {
          const category = prompt(`Category for ${dc.name}`, dc.category ?? '')?.trim();
          if (category) update(dc, { category }, `Moved ${dc.name} to ${category}`);
        },
      });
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

  const items: ViewItem[] = resolved
    .filter((c) => c.board !== 'maybe')
    .map((c) => ({
      key: `${c.board}:${c.cardId}:${c.name}`,
      card: c.card,
      quantity: c.quantity,
      category: c.category,
      missing: c.missing,
      pinned: c.board === 'commander' ? 'Commander' : undefined,
    }));
  const maybeItems: ViewItem[] = resolved
    .filter((c) => c.board === 'maybe')
    .map((c) => ({ key: `maybe:${c.cardId}:${c.name}`, card: c.card, quantity: c.quantity, category: 'Maybeboard', missing: c.missing }));
  const lookup = (i: ViewItem) => {
    const c = resolved.find((r) => `${r.board}:${r.cardId}:${r.name}` === i.key)!;
    const dc = deck.cards.find((x) => x.cardId === c.cardId && x.board === c.board && x.name === c.name)!;
    return { c, dc };
  };
  const actionsFor = (i: ViewItem) => {
    const { c, dc } = lookup(i);
    return c && dc ? <CardMenu items={menuFor(c, dc)} /> : null;
  };
  const badgesFor = (i: ViewItem) => (
    <>
      {i.missing && <span className="tag warn">need</span>}
      {i.card.game_changer && <span className="tag">GC</span>}
    </>
  );

  const quickAdd = async (text: string) => {
    const added: string[] = [];
    const failed: string[] = [];
    let cards = deck.cards;
    for (const { quantity, name } of parseQuickAdd(text)) {
      try {
        const own = owned.find((o) => sameCardName(o.card.name, name));
        const card = own?.card ?? (await scryfall.cardByName(name));
        await db.cards.put(card);
        cards = withCard(cards, card, 'main', quantity);
        added.push(quantity > 1 ? `${quantity}× ${card.name}` : card.name);
      } catch {
        failed.push(name);
      }
    }
    if (added.length) await setCards(cards, `Added ${added.join(', ')}`);
    toast.show([added.length ? `Added ${added.join(', ')}` : '', failed.length ? `Couldn't find: ${failed.join(', ')}` : ''].filter(Boolean).join(' · '));
  };

  const sizeOk = stats.total === 100;
  const art = artCrop(commander?.card);
  const notOwned = resolved.filter((c) => c.missing && c.board !== 'maybe').length;

  return (
    <div className="page wide deck-page">
      <div className="deck-hero" style={art ? { backgroundImage: `url("${art}")` } : undefined}>
        <div className="deck-hero-inner">
          <Link to="/decks" className="hero-back small">
            ← Decks
          </Link>
          <h1
            className="editable"
            title="Rename"
            onClick={() => {
              const name = prompt('Deck name', deck.name);
              if (name) save({ name });
            }}
          >
            {deck.name} <span className="edit-mark">✎</span>
          </h1>
          <div className="hero-chips">
            <span className="hero-chip">Commander</span>
            <span className="hero-chip">
              Bracket: <strong>{deck.bracket ? `${BRACKETS[deck.bracket].name} (${deck.bracket})` : `≈ ${stats.bracket.bracket}`}</strong>
            </span>
            <span className={`hero-chip ${sizeOk ? '' : 'warn'}`}>
              Size: <strong>{stats.total}</strong>
            </span>
            {stats.price > 0 && (
              <span className="hero-chip">
                Est cost: <strong>{money(stats.price)}</strong>
              </span>
            )}
            <span className="hero-chip">
              Avg MV: <strong>{stats.avgCmc}</strong>
            </span>
            {notOwned > 0 && (
              <span className="hero-chip warn">
                Not owned: <strong>{notOwned}</strong>
              </span>
            )}
          </div>
          {deck.description && <p className="hero-desc">“{deck.description}”</p>}
          <div className="row wrap hero-actions">
            <button className="primary" onClick={playtest}>
              ▶ Playtester
            </button>
            <Link className="button" to={`/deck/${id}/primer`}>
              📄 Primer
            </Link>
            <button onClick={() => setShareOpen(true)}>🔗 Share</button>
            <Link className="button" to={`/maker?mode=describe&deck=${id}`}>
              ✎ Update from description
            </Link>
            <button onClick={undo} disabled={!history.length} title={history[0] ? `Undo: ${history[0].summary}` : 'Nothing to undo'}>
              ↶ Undo
            </button>
            <button onClick={() => setHistoryOpen(true)}>🕘 History ({history.length})</button>
          </div>
        </div>
      </div>

      <BrowserToolbar
        prefs={prefs}
        onPrefs={setPrefs}
        groups={['category', 'type', 'cmc', 'color', 'rarity', 'none']}
        filter={filter}
        onFilter={setFilter}
        addPlaceholder="Add any card (marked “need” if you don't own it)…"
        onAdd={(c) => addCard(c)}
        onQuickAdd={quickAdd}
      />

      <div className="deck-layout">
        <div className="stack">
          <CardBrowser
            items={items}
            prefs={prefs}
            filter={filter}
            onOpen={(i) => setPreview(i.card)}
            actions={actionsFor}
            badges={badgesFor}
            showCategory
            empty="This deck is empty. Choose a commander, then add cards with the search or quick add above."
          />
          {maybeItems.length > 0 && (
            <section className="panel">
              <h3>Maybeboard ({maybeItems.reduce((t, i) => t + i.quantity, 0)})</h3>
              <CardBrowser items={maybeItems} prefs={{ ...prefs, group: 'none' }} filter={filter} onOpen={(i) => setPreview(i.card)} actions={actionsFor} badges={badgesFor} />
            </section>
          )}
        </div>

        <aside className="stack">
          <section className="panel stack">
            <h3>Deck settings</h3>
            <label className="small">
              Target bracket{' '}
              <select value={deck.bracket ?? ''} onChange={(e) => save({ bracket: (Number(e.target.value) || undefined) as Bracket | undefined })}>
                <option value="">—</option>
                {([1, 2, 3, 4, 5] as Bracket[]).map((b) => (
                  <option key={b} value={b}>
                    {b} – {BRACKETS[b].name}
                  </option>
                ))}
              </select>
            </label>
            {commander ? (
              <div className="small">
                Commander: <CardName card={commander.card} onClick={() => setPreview(commander.card)} />
                {commander.missing && <span className="tag warn">not owned</span>}
              </div>
            ) : (
              <p className="muted small">No commander yet.</p>
            )}
            <CardSearch filter="is:commander" placeholder={commander ? 'Change commander…' : 'Choose a commander…'} onPick={(c) => addCard(c, 'commander')} />
            <span className="small muted">
              Themes: {(deck.themes ?? []).map((t) => THEMES.find((x) => x.id === t)?.label).filter(Boolean).join(', ') || 'auto'}
            </span>
          </section>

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
                    <CardName card={u.add} onClick={() => setPreview(u.add)}>
                      <strong>+ {u.add.name}</strong>
                    </CardName>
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
