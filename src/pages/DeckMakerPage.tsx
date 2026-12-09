import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, ownedCards } from '../lib/db';
import { BRACKETS } from '../lib/brackets';
import { suggestCommanders, type BuildResult, type CommanderSuggestion } from '../lib/deckBuilder';
import { generate, refreshUpgrades, saveGenerated } from '../lib/deckService';
import { THEMES } from '../lib/analysis';
import type { Bracket, Card } from '../lib/types';
import { CardImage, CardSearch, ColorPips } from '../components/ui';
import { DescribeBuilder } from '../components/DescribeBuilder';
import { CardName } from '../components/HoverPreview';

export default function DeckMakerPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('mode') === 'describe' ? 'describe' : 'classic';
  return (
    <div className="page">
      <h1>Deck Maker</h1>
      <div className="segmented tabs">
        <button className={tab === 'classic' ? 'active' : ''} onClick={() => setParams({})}>
          🎯 By commander &amp; bracket
        </button>
        <button className={tab === 'describe' ? 'active' : ''} onClick={() => setParams({ mode: 'describe' })}>
          📝 Descriptive deck builder
        </button>
      </div>
      {tab === 'describe' ? (
        <>
          <p className="muted">
            Describe the deck you want in your own words — a setting, a story, creature types, colors. The builder puts cards that match first,
            then works out a playstyle and adds the best supporting cards. Or have it rework one of your decks to fit.
          </p>
          <DescribeBuilder initialDeckId={params.get('deck') ?? undefined} />
        </>
      ) : (
        <ClassicMaker />
      )}
    </div>
  );
}

function ClassicMaker() {
  const nav = useNavigate();
  const folders = useLiveQuery(() => db.folders.orderBy('createdAt').toArray(), []) ?? [];
  const [bracket, setBracket] = useState<Bracket>(2);
  const [mode, setMode] = useState<'suggest' | 'pick'>('suggest');
  const [folderIds, setFolderIds] = useState<string[]>([]);
  const [assumeBasics, setAssumeBasics] = useState(true);
  const [withUpgrades, setWithUpgrades] = useState(true);
  const [themeIds, setThemeIds] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<CommanderSuggestion[] | null>(null);
  const [ownedCommanders, setOwnedCommanders] = useState<Card[]>([]);
  const [preview, setPreview] = useState<BuildResult | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const scope = folderIds.length ? folderIds : undefined;

  useEffect(() => {
    ownedCards(scope).then((pool) => {
      const seen = new Set<string>();
      setOwnedCommanders(
        pool
          .map((p) => p.card)
          .filter((c) => /Legendary/.test(c.type_line) && /Creature/.test(c.type_line.split('//')[0]) && c.legal_commander)
          .filter((c) => !seen.has(c.name) && seen.add(c.name))
          .sort((a, b) => a.name.localeCompare(b.name)),
      );
    });
  }, [folderIds.join()]);

  const runSuggest = async () => {
    setError('');
    setBusy('Ranking commanders in your collection…');
    setPreview(null);
    try {
      const pool = await ownedCards(scope);
      const s = suggestCommanders(pool, bracket);
      setSuggestions(s);
      if (!s.length) setError('No legendary creatures found in the selected folders. Scan a few, or pick any commander instead.');
    } finally {
      setBusy('');
    }
  };

  const build = async (commander: Card) => {
    setError('');
    setBusy(`Building a ${commander.name} deck…`);
    try {
      setPreview(await generate(commander, scope, { bracket, assumeBasics, themeIds }));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const save = async () => {
    if (!preview) return;
    setBusy('Saving deck…');
    const deck = await saveGenerated(preview, bracket);
    if (withUpgrades) {
      setBusy('Finding 10 upgrade cards outside your collection…');
      try {
        await refreshUpgrades(deck.id);
      } catch {
        /* offline: user can retry from the deck page */
      }
    }
    setBusy('');
    nav(`/deck/${deck.id}`);
  };

  const groups = new Map<string, BuildResult['cards']>();
  for (const c of preview?.cards ?? []) groups.set(c.category ?? 'Other', [...(groups.get(c.category ?? 'Other') ?? []), c]);
  const count = (preview?.cards ?? []).reduce((t, c) => t + c.quantity, 0);

  return (
    <div className="stack">
      <p className="muted">Build a 100-card Commander deck from the cards you own, at the power level you want.</p>

      <section className="panel stack">
        <label>
          <strong>Bracket</strong>
          <div className="segmented">
            {([1, 2, 3, 4, 5] as Bracket[]).map((b) => (
              <button key={b} className={b === bracket ? 'active' : ''} onClick={() => setBracket(b)}>
                {b} · {BRACKETS[b].name}
              </button>
            ))}
          </div>
          <span className="muted small">{BRACKETS[bracket].summary}</span>
        </label>

        <div>
          <strong>Commander</strong>
          <div className="segmented">
            <button className={mode === 'suggest' ? 'active' : ''} onClick={() => setMode('suggest')}>
              Suggest from my collection
            </button>
            <button className={mode === 'pick' ? 'active' : ''} onClick={() => setMode('pick')}>
              I'll choose
            </button>
          </div>
        </div>

        {mode === 'pick' && (
          <div className="stack">
            {ownedCommanders.length > 0 && (
              <select defaultValue="" onChange={(e) => e.target.value && build(ownedCommanders.find((c) => c.id === e.target.value)!)}>
                <option value="">Commanders you own ({ownedCommanders.length})…</option>
                {ownedCommanders.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <CardSearch filter="is:commander" placeholder="…or search any commander (built from your cards)" onPick={build} />
          </div>
        )}

        <details>
          <summary>More options</summary>
          <div className="stack">
            <div>
              <strong>Use cards from</strong>{' '}
              <span className="muted small">{folderIds.length ? '' : '(all folders)'}</span>
              <div className="chips">
                {folders.map((f) => (
                  <label key={f.id} className="chip">
                    <input
                      type="checkbox"
                      checked={folderIds.includes(f.id)}
                      onChange={(e) => setFolderIds(e.target.checked ? [...folderIds, f.id] : folderIds.filter((x) => x !== f.id))}
                    />
                    {f.name}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <strong>Themes</strong> <span className="muted small">(leave empty to detect from the commander)</span>
              <div className="chips">
                {THEMES.map((t) => (
                  <label key={t.id} className="chip">
                    <input
                      type="checkbox"
                      checked={themeIds.includes(t.id)}
                      onChange={(e) => setThemeIds(e.target.checked ? [...themeIds, t.id] : themeIds.filter((x) => x !== t.id))}
                    />
                    {t.label}
                  </label>
                ))}
              </div>
            </div>
            <label className="row">
              <input type="checkbox" checked={assumeBasics} onChange={(e) => setAssumeBasics(e.target.checked)} />I have plenty of basic lands
              (don't require them to be scanned)
            </label>
            <label className="row">
              <input type="checkbox" checked={withUpgrades} onChange={(e) => setWithUpgrades(e.target.checked)} />
              Suggest 10 cards from outside my collection to upgrade the deck
            </label>
          </div>
        </details>

        {mode === 'suggest' && (
          <button className="primary" onClick={runSuggest} disabled={Boolean(busy)}>
            Suggest decks
          </button>
        )}
      </section>

      {busy && <p className="muted">⏳ {busy}</p>}
      {error && <p className="error">{error}</p>}

      {preview && (
        <section className="panel">
          <div className="page-head">
            <div>
              <h2>{preview.commander.name}</h2>
              <p className="muted">
                {count} cards · {preview.themes.map((t) => t.label).join(', ') || 'Good stuff'}
                {preview.tribe ? ` · ${preview.tribe} tribal` : ''} · Bracket {bracket}
              </p>
            </div>
            <div className="row">
              <button className="primary" onClick={save} disabled={Boolean(busy)}>
                Save deck
              </button>
              <button className="ghost" onClick={() => setPreview(null)}>
                Discard
              </button>
            </div>
          </div>
          {preview.warnings.length > 0 && (
            <ul className="warnings">
              {preview.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          <div className="deck-columns">
            {[...groups].map(([g, cards]) => (
              <div key={g} className="deck-group">
                <h4>
                  {g} <span className="muted">({cards.reduce((t, c) => t + c.quantity, 0)})</span>
                </h4>
                <ul>
                  {cards.map((c) => (
                    <li key={c.cardId + c.name}>
                      {c.quantity > 1 ? `${c.quantity} ` : ''}
                      {preview.scored.find((s) => s.card.name === c.name) ? <CardName card={preview.scored.find((s) => s.card.name === c.name)!.card} /> : c.name}
                      {c.missing && <span className="tag warn">not owned</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {mode === 'suggest' && suggestions && suggestions.length > 0 && (
        <section>
          <h2>Commanders you can build</h2>
          <div className="grid suggestions-grid">
            {suggestions.map((s) => (
              <div key={s.commander.id} className="panel suggestion">
                <CardImage card={s.commander} size="small" />
                <div className="stack">
                  <strong>{s.commander.name}</strong>
                  <ColorPips colors={s.commander.color_identity} />
                  <span className="small">{s.themes.map((t) => t.label).join(' · ') || 'Good stuff'}{s.tribe ? ` · ${s.tribe}` : ''}</span>
                  <span className="muted small">
                    {s.eligible} playable cards · {s.synergy} on-theme
                  </span>
                  <button onClick={() => build(s.commander)} disabled={Boolean(busy)}>
                    Build this deck
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
