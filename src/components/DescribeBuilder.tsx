// "Descriptive deck builder": describe a deck in your own words, then build a new deck
// from it or rework an existing deck to match it.

import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { BRACKETS } from '../lib/brackets';
import { THEMES } from '../lib/analysis';
import { fits, parseDescription, pluralType, profileIsUsable, type PlannedChange, type UpdatePlan } from '../lib/describe';
import { applyDeckUpdate, planDeckUpdate, planNewDeck, saveDescribedDeck, type NewDeckPlan } from '../lib/describeService';
import { refreshUpgrades } from '../lib/deckService';
import type { Bracket, Card } from '../lib/types';
import { CardImage, CardSearch, ColorPips } from './ui';
import { CardName } from './HoverPreview';

const EXAMPLES = [
  'High fantasy: only creatures you would find in a fantasy world, like dragons, unicorns, wizards and dwarves',
  'A haunted gothic mansion full of spirits, vampires and zombies — no humans',
  'Pirates and sea monsters on the open ocean, in blue and red',
  'Cute woodland critters that go wide with tokens',
  'A royal court of knights and nobles defending the castle',
];

const COLOR_LABEL: Record<string, string> = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' };

export function DescribeBuilder({ initialDeckId }: { initialDeckId?: string }) {
  const nav = useNavigate();
  const decks = useLiveQuery(() => db.decks.orderBy('updatedAt').reverse().toArray(), []) ?? [];
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'new' | 'update'>(initialDeckId ? 'update' : 'new');
  const [bracket, setBracket] = useState<Bracket>(2);
  const [includeUnowned, setIncludeUnowned] = useState(true);
  const [withUpgrades, setWithUpgrades] = useState(true);
  const [commander, setCommander] = useState<Card | null>(null);
  const [deckId, setDeckId] = useState(initialDeckId ?? '');
  const [maxChanges, setMaxChanges] = useState<number | 'auto'>('auto');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [plan, setPlan] = useState<NewDeckPlan | null>(null);
  const [update, setUpdate] = useState<UpdatePlan | null>(null);
  const [chosen, setChosen] = useState<Set<number>>(new Set());

  const profile = useMemo(() => parseDescription(text), [text]);
  const usable = text.trim().length > 3 && profileIsUsable(profile);
  const targetDeck = decks.find((d) => d.id === deckId);

  useEffect(() => {
    if (!deckId && decks[0] && mode === 'update') setDeckId(decks[0].id);
  }, [decks, deckId, mode]);
  useEffect(() => {
    // Editing the deck's own description: start from it.
    if (targetDeck?.description && !text && mode === 'update') setText(targetDeck.description);
  }, [targetDeck?.id]);

  const run = async (fn: () => Promise<void>) => {
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const build = (cmd?: Card) =>
    run(async () => {
      setBusy('Reading your description…');
      setPlan(null);
      const next = await planNewDeck(profile, { bracket, includeUnowned }, cmd ?? commander ?? undefined, setBusy);
      // Keep the alternatives from the first run when trying another suggested commander.
      setPlan(cmd && plan ? { ...next, picks: plan.picks } : next);
    });

  const save = () =>
    run(async () => {
      if (!plan) return;
      setBusy('Saving deck…');
      const deck = await saveDescribedDeck(plan, profile, bracket);
      if (withUpgrades) {
        setBusy('Finding 10 upgrade cards outside your collection…');
        await refreshUpgrades(deck.id).catch(() => undefined);
      }
      nav(`/deck/${deck.id}`);
    });

  const review = () =>
    run(async () => {
      if (!targetDeck) return;
      setBusy(`Reviewing ${targetDeck.name}…`);
      setUpdate(null);
      const u = await planDeckUpdate(targetDeck, profile, {
        bracket: targetDeck.bracket ?? 2,
        includeUnowned,
        maxChanges: maxChanges === 'auto' ? undefined : maxChanges,
      });
      setUpdate(u);
      setChosen(new Set(u.changes.map((_, i) => i)));
    });

  const apply = () =>
    run(async () => {
      if (!targetDeck || !update) return;
      setBusy('Updating deck…');
      const picked: PlannedChange[] = update.changes.filter((_, i) => chosen.has(i));
      await applyDeckUpdate(targetDeck, picked, profile);
      nav(`/deck/${targetDeck.id}`);
    });

  const groups = new Map<string, NewDeckPlan['build']['cards']>();
  for (const c of plan?.build.cards ?? []) groups.set(c.category ?? 'Other', [...(groups.get(c.category ?? 'Other') ?? []), c]);
  const cardOf = (name: string) => plan?.build.scored.find((s) => s.card.name === name)?.card;
  const count = (plan?.build.cards ?? []).reduce((t, c) => t + c.quantity, 0);

  return (
    <div className="stack">
      <section className="panel stack describe-panel">
        <label className="field">
          Describe your deck
          <textarea
            rows={4}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setPlan(null);
              setUpdate(null);
            }}
            placeholder="e.g. A high fantasy deck where every creature is something from a fantasy world: dragons, unicorns, wizards, dwarves…"
          />
        </label>
        <div className="chips">
          <span className="muted small">Try:</span>
          {EXAMPLES.map((ex) => (
            <button key={ex} className="chip example" onClick={() => setText(ex)}>
              {ex.length > 46 ? `${ex.slice(0, 44)}…` : ex}
            </button>
          ))}
        </div>

        {text.trim().length > 3 && (
          <div className="understood">
            <strong className="small">What the builder understood</strong>
            {!usable && <p className="muted small">Nothing to build from yet. Mention creature types, a setting (fantasy, horror, ocean…), colors or mechanics.</p>}
            <div className="chips">
              {profile.presets.map((x) => (
                <span key={x.id} className="pill soft">
                  🎭 {x.label}
                </span>
              ))}
              {profile.onlyTypes && <span className="pill">Only these creature types</span>}
              {profile.creatureTypes.slice(0, 14).map((t) => (
                <span key={t} className="tag">
                  {pluralType(t)}
                </span>
              ))}
              {profile.creatureTypes.length > 14 && <span className="tag">+{profile.creatureTypes.length - 14} more types</span>}
              {profile.excludedTypes.map((t) => (
                <span key={t} className="tag warn">
                  no {pluralType(t)}
                </span>
              ))}
              {profile.themeIds.map((id) => (
                <span key={id} className="tag ok">
                  {THEMES.find((t) => t.id === id)?.label}
                </span>
              ))}
              {profile.colors.map((c) => (
                <span key={c} className="tag">
                  {profile.exactColors ? 'only ' : ''}
                  {COLOR_LABEL[c]}
                </span>
              ))}
              {profile.words.slice(0, 8).map((w) => (
                <span key={w} className="tag muted-tag">
                  “{w}”
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="segmented">
          <button className={mode === 'new' ? 'active' : ''} onClick={() => setMode('new')}>
            ✨ Create a new deck
          </button>
          <button className={mode === 'update' ? 'active' : ''} onClick={() => setMode('update')} disabled={!decks.length}>
            ✎ Update an existing deck
          </button>
        </div>

        {mode === 'new' ? (
          <div className="stack">
            <div>
              <strong>Bracket</strong>
              <div className="segmented">
                {([1, 2, 3, 4, 5] as Bracket[]).map((b) => (
                  <button key={b} className={b === bracket ? 'active' : ''} onClick={() => setBracket(b)}>
                    {b} · {BRACKETS[b].name}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <strong>Commander</strong>{' '}
              {commander ? (
                <span className="row wrap">
                  <CardName card={commander} /> <button className="ghost small" onClick={() => setCommander(null)}>✕ let the builder choose</button>
                </span>
              ) : (
                <span className="muted small">The builder picks the best fit — or choose one:</span>
              )}
              {!commander && <CardSearch filter="is:commander" placeholder="Search a commander (optional)…" onPick={setCommander} />}
            </div>
          </div>
        ) : (
          <div className="row wrap">
            <label className="tb-field grow">
              <span>Deck</span>
              <select value={deckId} onChange={(e) => (setDeckId(e.target.value), setUpdate(null))}>
                {decks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="tb-field">
              <span>Most changes</span>
              <select value={maxChanges} onChange={(e) => setMaxChanges(e.target.value === 'auto' ? 'auto' : Number(e.target.value))}>
                <option value="auto">Auto</option>
                {[3, 5, 10, 15, 20, 30].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <label className="row">
          <input type="checkbox" checked={includeUnowned} onChange={(e) => setIncludeUnowned(e.target.checked)} />
          Include cards I don't own (marked “need”) when my collection runs short
        </label>
        {mode === 'new' && (
          <label className="row">
            <input type="checkbox" checked={withUpgrades} onChange={(e) => setWithUpgrades(e.target.checked)} />
            Also suggest 10 upgrade cards
          </label>
        )}

        <div className="row">
          {mode === 'new' ? (
            <button className="primary" disabled={!usable || Boolean(busy)} onClick={() => build()}>
              Build from description
            </button>
          ) : (
            <button className="primary" disabled={!usable || !targetDeck || Boolean(busy)} onClick={review}>
              Review changes
            </button>
          )}
        </div>
      </section>

      {busy && <p className="muted">⏳ {busy}</p>}
      {error && <p className="error">{error}</p>}

      {plan && (
        <section className="panel stack">
          <div className="page-head">
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <div style={{ width: 110 }}>
                <CardImage card={plan.build.commander} size="small" />
              </div>
              <div className="stack">
                <h2>{plan.build.commander.name}</h2>
                <span className="muted">
                  {count} cards · <strong>{plan.build.onTheme}</strong> match the description · Bracket {bracket}
                </span>
                <span>
                  <strong>Playstyle:</strong> {plan.build.playstyle.summary}.
                </span>
              </div>
            </div>
            <div className="row">
              <button className="primary" onClick={save} disabled={Boolean(busy)}>
                Save deck
              </button>
              <button className="ghost" onClick={() => setPlan(null)}>
                Discard
              </button>
            </div>
          </div>

          {plan.picks.length > 1 && (
            <div>
              <strong className="small">Other commanders that fit</strong>
              <div className="chips">
                {plan.picks
                  .filter((x) => x.commander.name !== plan.build.commander.name)
                  .map((x) => (
                    <button key={x.commander.id} className="chip" onClick={() => build(x.commander)} disabled={Boolean(busy)}>
                      <CardName card={x.commander} /> <ColorPips colors={x.commander.color_identity} />
                      <span className="muted small">{x.fitting} on-theme cards{x.owned ? ' · owned' : ''}</span>
                    </button>
                  ))}
              </div>
            </div>
          )}

          {plan.build.warnings.length > 0 && (
            <ul className="warnings">
              {plan.build.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          <p className="muted small">✦ = matches your description. On-theme cards were chosen first; the rest are the best supporting cards for the playstyle.</p>
          <div className="deck-columns">
            {[...groups].map(([g, cards]) => (
              <div key={g} className="deck-group">
                <h4>
                  {g} <span className="muted">({cards.reduce((t, c) => t + c.quantity, 0)})</span>
                </h4>
                <ul>
                  {cards.map((c) => {
                    const card = cardOf(c.name);
                    const f = plan.build.fitByName.get(c.name);
                    return (
                      <li key={c.cardId + c.name}>
                        {c.quantity > 1 ? `${c.quantity} ` : ''}
                        {card ? <CardName card={card} /> : c.name}
                        {f && fits(f) && <span className="fit-mark" title={f.reasons.join(', ')}> ✦</span>}
                        {c.missing && <span className="tag warn">need</span>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {update && targetDeck && (
        <section className="panel stack">
          <div className="row spread wrap">
            <div>
              <h2>Proposed changes to {targetDeck.name}</h2>
              <p className="muted small">
                {update.alreadyFitting} cards already match. The least important off-theme cards are replaced first; cards that are the deck's only
                ramp, draw or removal are kept or swapped for on-theme cards that do the same job.
              </p>
            </div>
            <button className="primary" disabled={!chosen.size || Boolean(busy)} onClick={apply}>
              Apply {chosen.size} change{chosen.size === 1 ? '' : 's'}
            </button>
          </div>
          {update.changes.length === 0 && <p>No changes needed — nothing in the deck clashes with the description, or no better on-theme cards were found.</p>}
          <ul className="change-list">
            {update.changes.map((ch, i) => (
              <li key={ch.cut + ch.add.name}>
                <label className="row">
                  <input
                    type="checkbox"
                    checked={chosen.has(i)}
                    onChange={(e) => {
                      const next = new Set(chosen);
                      if (e.target.checked) next.add(i);
                      else next.delete(i);
                      setChosen(next);
                    }}
                  />
                  <span className="change-cut">
                    − <CardName card={ch.cutCard} />
                  </span>
                  <span className="muted">→</span>
                  <span className="change-add">
                    + <CardName card={ch.add} />
                  </span>
                  {!ch.owned && <span className="tag warn">need</span>}
                </label>
                <div className="muted small change-why">{ch.reason}</div>
              </li>
            ))}
          </ul>
          {update.unresolved.length > 0 && (
            <p className="warn-text small">
              No on-theme replacement found for: {update.unresolved.join(', ')}. {includeUnowned ? '' : 'Allowing cards you don\'t own may help.'}
            </p>
          )}
          <p className="muted small">The change is saved in the deck's history, so Undo on the deck page brings the old list back.</p>
        </section>
      )}
    </div>
  );
}
