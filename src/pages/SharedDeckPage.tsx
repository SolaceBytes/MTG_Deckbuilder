// Read-only view of a shared deck: from a short link (#/s/<slug>) or from a
// link with the deck inside it (#/view?d=…). Anyone can open it, no account needed.

import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { db, ownedCards, uid } from '../lib/db';
import { fetchShare } from '../lib/account';
import { BRACKETS } from '../lib/brackets';
import { THEMES } from '../lib/analysis';
import { decodeShare, parseShareData, shareCardsToDeckCards, type ShareData } from '../lib/share';
import { deckStats, syntheticBasic, type ResolvedCard } from '../lib/stats';
import { deckArchidektText, deckArenaText, deckMoxfieldText } from '../lib/exporters';
import * as scryfall from '../lib/scryfall';
import { playtestOnArchidekt } from '../lib/playtest';
import { cloudEnabled } from '../lib/supabase';
import { copyText, money } from '../lib/util';
import { BarChart, CardImage, ManaCost, Modal, useToast } from '../components/ui';
import type { Card, Deck } from '../lib/types';

export default function SharedDeckPage() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const [share, setShare] = useState<ShareData | null>(null);
  const [author, setAuthor] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [cards, setCards] = useState<ResolvedCard[] | null>(null);
  const [owned, setOwned] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<Card | null>(null);

  // 1. Load and validate the shared data.
  useEffect(() => {
    (async () => {
      try {
        if (slug) {
          if (!cloudEnabled) throw new Error('Short links need accounts, which are not set up on this site.');
          const row = await fetchShare(slug);
          if (!row) throw new Error("This link doesn't exist or was deleted by its owner.");
          setShare(parseShareData(row.data));
          setAuthor(row.owner_username);
        } else {
          const d = params.get('d');
          if (!d) throw new Error('This link is missing the deck.');
          setShare(await decodeShare(d));
        }
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [slug, params]);

  // 2. Look up card details (images, costs) from Scryfall.
  useEffect(() => {
    if (!share) return;
    ownedCards().then((o) => setOwned(new Set(o.map((x) => x.card.name))));
    const ids = share.cards.map((c) => (c.id ? { id: c.id, fallbackName: c.n } : { name: c.n }));
    const needsLookup = share.cards.map((c) => !/^(Plains|Island|Swamp|Mountain|Forest|Wastes)$/.test(c.n) || c.id);
    scryfall
      .lookupMany(ids.filter((_, i) => needsLookup[i]))
      .then(({ cards: found }) => {
        let j = 0;
        const deckCards = shareCardsToDeckCards(share.cards, new Set());
        setCards(
          deckCards.map((dc, i) => {
            const card = needsLookup[i] ? found[j++] : undefined;
            return { ...dc, card: card ?? syntheticBasic(dc.name), cardId: card?.id ?? dc.cardId, missing: undefined };
          }),
        );
      })
      .catch(() => setCards(shareCardsToDeckCards(share.cards, new Set()).map((dc) => ({ ...dc, card: syntheticBasic(dc.name) }))));
  }, [share]);

  const stats = useMemo(() => (cards ? deckStats(cards) : null), [cards]);

  if (error)
    return (
      <div className="page narrow">
        <div className="hero-card">
          <h1>Can't open this deck</h1>
          <p>{error}</p>
          <Link className="button" to="/decks">
            Go to my decks
          </Link>
        </div>
      </div>
    );
  if (!share) return <div className="page muted">Loading shared deck…</div>;

  const commander = cards?.find((c) => c.board === 'commander');
  const main = (cards ?? []).filter((c) => c.board === 'main');
  const groups = new Map<string, ResolvedCard[]>();
  for (const c of main) groups.set(c.category ?? 'Other', [...(groups.get(c.category ?? 'Other') ?? []), c]);
  const youOwn = main.filter((c) => owned.has(c.name)).length;

  const saveCopy = async () => {
    if (!cards) return;
    const real = cards.filter((c) => !c.card.id.startsWith('basic:'));
    await db.cards.bulkPut(real.map((c) => c.card));
    const deck: Deck = {
      id: uid(),
      name: share.name,
      format: 'commander',
      bracket: share.bracket,
      themes: share.themes,
      notes: share.notes,
      cards: cards.map(({ card, ...dc }) => ({ ...dc, cardId: card.id, missing: owned.has(dc.name) || card.id.startsWith('basic:') ? undefined : true })),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await db.decks.add(deck);
    toast.show('Saved to your decks');
    nav(`/deck/${deck.id}`);
  };

  return (
    <div className="page">
      <div className="shared-hero">
        <div className="shared-art">{commander && <CardImage card={commander.card} />}</div>
        <div className="stack">
          <span className="eyebrow">Shared deck{author ? ` by @${author}` : ''}</span>
          <h1 className="display">{share.name}</h1>
          <div className="row wrap">
            {share.bracket && <span className="pill">Bracket {share.bracket} · {BRACKETS[share.bracket].name}</span>}
            {share.themes?.map((t) => (
              <span key={t} className="pill soft">
                {THEMES.find((x) => x.id === t)?.label ?? t}
              </span>
            ))}
          </div>
          {stats && (
            <p className="muted">
              {stats.total} cards · avg mana value {stats.avgCmc}
              {stats.price ? ` · about ${money(stats.price)}` : ''} · you own {youOwn} of {main.length}
            </p>
          )}
          <div className="row wrap">
            <button className="primary" onClick={saveCopy} disabled={!cards}>
              ＋ Save to my decks
            </button>
            <button disabled={!cards} onClick={() => cards && playtestOnArchidekt(cards)}>
              ▶ Playtest on Archidekt
            </button>
            <button disabled={!cards} onClick={() => cards && copyText(deckArchidektText(cards)).then(() => toast.show('Copied for Archidekt'))}>
              Copy for Archidekt
            </button>
            <button disabled={!cards} onClick={() => cards && copyText(deckMoxfieldText(cards)).then(() => toast.show('Copied for Moxfield'))}>
              Moxfield
            </button>
            <button disabled={!cards} onClick={() => cards && copyText(deckArenaText(cards).text).then(() => toast.show('Copied for MTG Arena'))}>
              Arena
            </button>
          </div>
        </div>
      </div>

      {!cards ? (
        <p className="muted">Loading card details…</p>
      ) : (
        <div className="deck-layout">
          <div className="panel deck-columns">
            {[...groups].map(([g, list]) => (
              <div key={g} className="deck-group">
                <h4>
                  {g} <span className="muted">({list.reduce((t, c) => t + c.quantity, 0)})</span>
                </h4>
                <ul>
                  {list.map((c) => (
                    <li key={c.name} className="deck-line">
                      <span className="qty-col">{c.quantity}</span>
                      <button className="link" onClick={() => setPreview(c.card)}>
                        {c.name}
                      </button>
                      {owned.has(c.name) && <span className="tag ok" title="In your collection">✓</span>}
                      <ManaCost cost={c.card.mana_cost} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <aside className="stack">
            {stats && (
              <section className="panel">
                <h3>Mana curve</h3>
                <BarChart data={stats.curve} labels={['0', '1', '2', '3', '4', '5', '6', '7+']} />
                <p className="small muted">
                  Fits bracket {stats.bracket.bracket} ({BRACKETS[stats.bracket.bracket].name}) by the published rules.
                </p>
              </section>
            )}
            {share.notes && (
              <section className="panel">
                <h3>Notes</h3>
                {/* Rendered as plain text (never HTML) because it comes from another person. */}
                <p className="oracle small">{share.notes}</p>
              </section>
            )}
          </aside>
        </div>
      )}

      <Modal open={Boolean(preview)} onClose={() => setPreview(null)} title={preview?.name ?? ''}>
        {preview && (
          <div className="detail">
            <CardImage card={preview} />
            <div className="stack">
              <p className="muted">{preview.type_line}</p>
              <p className="oracle">{preview.oracle_text}</p>
            </div>
          </div>
        )}
      </Modal>
      {toast.node}
    </div>
  );
}
