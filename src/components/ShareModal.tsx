import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { publishDeck } from '../lib/account';
import { encodeShare, inlineShareUrl, shortShareUrl, toShareData } from '../lib/share';
import { cloudEnabled } from '../lib/supabase';
import { copyText } from '../lib/util';
import type { Deck } from '../lib/types';
import { useAuth } from './AuthProvider';
import { Modal } from './ui';

async function shareOrCopy(url: string, title: string): Promise<'shared' | 'copied'> {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ url, title });
      return 'shared';
    } catch {
      /* cancelled → copy instead */
    }
  }
  await copyText(url);
  return 'copied';
}

export function ShareModal({ deck, open, onClose }: { deck: Deck; open: boolean; onClose: () => void }) {
  const auth = useAuth();
  const [inline, setInline] = useState('');
  const [short, setShort] = useState('');
  const [visibility, setVisibility] = useState<'unlisted' | 'public'>('unlisted');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setMsg('');
    setShort('');
    encodeShare(toShareData(deck)).then((e) => setInline(inlineShareUrl(e)));
  }, [open, deck]);

  const publish = async () => {
    setBusy(true);
    setMsg('');
    try {
      setShort(shortShareUrl(await publishDeck(deck, visibility)));
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Share "${deck.name}"`}>
      <div className="stack">
        <section className="share-option">
          <h4>🔗 Link with the deck inside</h4>
          <p className="muted small">
            Works for anyone, no account needed. The deck list is stored in the link itself, so later edits won't show up; share again after changing the deck.
          </p>
          <div className="row">
            <input readOnly value={inline} onFocus={(e) => e.target.select()} />
            <button className="primary" disabled={!inline} onClick={() => shareOrCopy(inline, deck.name).then((r) => setMsg(r === 'copied' ? 'Link copied!' : ''))}>
              Copy
            </button>
          </div>
        </section>

        <section className="share-option">
          <h4>✨ Short link</h4>
          {!cloudEnabled ? (
            <p className="muted small">Short links need accounts, which aren't switched on for this site yet.</p>
          ) : !auth.session || !auth.profile?.username ? (
            <p className="muted small">
              <Link to="/account" onClick={onClose}>
                Sign in or create an account
              </Link>{' '}
              to get a short link that always shows your latest version, under your username.
            </p>
          ) : (
            <>
              <p className="muted small">
                Shared as <strong>@{auth.profile.username}</strong>. Press "Update link" after editing the deck. Manage or delete links on your Account page.
              </p>
              <label className="small">
                Who can see it{' '}
                <select value={visibility} onChange={(e) => setVisibility(e.target.value as 'unlisted' | 'public')}>
                  <option value="unlisted">Only people with the link</option>
                  <option value="public">Public</option>
                </select>
              </label>
              {short ? (
                <div className="row">
                  <input readOnly value={short} onFocus={(e) => e.target.select()} />
                  <button className="primary" onClick={() => shareOrCopy(short, deck.name).then((r) => setMsg(r === 'copied' ? 'Link copied!' : ''))}>
                    Copy
                  </button>
                </div>
              ) : null}
              <button onClick={publish} disabled={busy}>
                {busy ? 'Publishing…' : short ? 'Update link' : 'Create short link'}
              </button>
            </>
          )}
        </section>
        {msg && <p className="small accent">{msg}</p>}
      </div>
    </Modal>
  );
}
