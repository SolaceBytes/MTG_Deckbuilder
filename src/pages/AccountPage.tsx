import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  cloudBackupInfo,
  deleteAccount,
  deleteShare,
  myShares,
  passwordProblem,
  resendVerification,
  restoreCloudBackup,
  saveCloudBackup,
  sendPasswordReset,
  setShareVisibility,
  setUsername,
  signIn,
  signInWithProvider,
  signOut,
  signUp,
  updatePassword,
  usernameAvailable,
  usernameProblem,
  MIN_PASSWORD,
  type SharedDeckRow,
} from '../lib/account';
import { shortShareUrl } from '../lib/share';
import { cloudEnabled, oauthProviders, usernameLoginEnabled, type OAuthProvider } from '../lib/supabase';
import { copyText } from '../lib/util';
import { useAuth } from '../components/AuthProvider';
import { useToast } from '../components/ui';

const PROVIDER_LABEL: Record<OAuthProvider, string> = { google: 'Continue with Google', apple: 'Continue with Apple' };

export default function AccountPage() {
  const auth = useAuth();
  if (!cloudEnabled) return <NotConfigured />;
  if (auth.loading) return <div className="page muted">Loading…</div>;
  return (
    <div className="page narrow">
      {auth.notice && (
        <div className="notice">
          {auth.notice}
          <button className="ghost small" onClick={auth.clearNotice}>
            Dismiss
          </button>
        </div>
      )}
      {auth.recovering ? <NewPassword /> : auth.session ? <SignedIn /> : <SignInOrUp />}
    </div>
  );
}

function NotConfigured() {
  return (
    <div className="page narrow">
      <div className="hero-card">
        <h1>Accounts</h1>
        <p>Accounts and short share links aren't switched on for this site yet. Everything else works without an account, and your data stays on this device.</p>
        <p className="muted small">
          Site owner: see <strong>docs/ACCOUNTS.md</strong> in the repository to connect a free Supabase project. Until then you can still share any deck with a
          link that carries the deck inside it (Deck → Share).
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function SignInOrUp() {
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>('in');
  return (
    <div className="auth-card">
      <div className="auth-head">
        <img src="./icon.svg" alt="" />
        <h1>{mode === 'up' ? 'Create your account' : mode === 'reset' ? 'Reset password' : 'Welcome back'}</h1>
        <p className="muted small">Sync your collection between devices and share decks with short links.</p>
      </div>
      {oauthProviders.length > 0 && mode !== 'reset' && (
        <>
          <div className="stack">
            {oauthProviders.map((p) => (
              <button key={p} className={`sso sso-${p}`} onClick={() => signInWithProvider(p).catch((e) => alert(e.message))}>
                <span className="sso-logo" aria-hidden>
                  {p === 'google' ? 'G' : ''}
                </span>
                {PROVIDER_LABEL[p]}
              </button>
            ))}
          </div>
          <div className="divider">
            <span>or</span>
          </div>
        </>
      )}
      {mode === 'in' && <SignInForm onForgot={() => setMode('reset')} />}
      {mode === 'up' && <SignUpForm />}
      {mode === 'reset' && <ResetForm />}
      <p className="center small">
        {mode === 'in' ? (
          <>
            New here? <button className="link accent" onClick={() => setMode('up')}>Create an account</button>
          </>
        ) : (
          <>
            Have an account? <button className="link accent" onClick={() => setMode('in')}>Sign in</button>
          </>
        )}
      </p>
    </div>
  );
}

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (e: FormEvent, fn: () => Promise<void>) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function SignInForm({ onForgot }: { onForgot: () => void }) {
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const { busy, error, run } = useSubmit();
  return (
    <form className="stack" onSubmit={(e) => run(e, () => signIn(id, pw))}>
      <label className="field">
        {usernameLoginEnabled ? 'Username or email' : 'Email'}
        <input value={id} onChange={(e) => setId(e.target.value)} autoComplete="username" required autoCapitalize="none" spellCheck={false} />
      </label>
      <label className="field">
        Password
        <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" required />
      </label>
      {error && <p className="error small">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
      <button type="button" className="link small muted" onClick={onForgot}>
        Forgot your password?
      </button>
    </form>
  );
}

function SignUpForm() {
  const [username, setU] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [avail, setAvail] = useState<boolean | null>(null);
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useSubmit();

  useEffect(() => {
    setAvail(null);
    if (usernameProblem(username)) return;
    const t = setTimeout(() => usernameAvailable(username).then(setAvail).catch(() => undefined), 400);
    return () => clearTimeout(t);
  }, [username]);

  if (sent)
    return (
      <div className="stack center">
        <div className="big-emoji">📬</div>
        <h3>Check your inbox</h3>
        <p>
          If <strong>{email}</strong> can be used, we've sent it a link to verify your account. Open it on this device to finish signing up.
        </p>
        <button className="ghost small" onClick={() => resendVerification(email).then(() => alert('Sent again.')).catch((e) => alert(e.message))}>
          Resend the email
        </button>
      </div>
    );

  const uProblem = username ? usernameProblem(username) : null;
  const pProblem = pw ? passwordProblem(pw, username, email) : null;
  return (
    <form
      className="stack"
      onSubmit={(e) =>
        run(e, async () => {
          if (pw !== pw2) throw new Error("The passwords don't match.");
          await signUp(username, email, pw);
          setSent(true);
        })
      }
    >
      <label className="field">
        Username <span className="muted small">(shown on decks you share)</span>
        <input value={username} onChange={(e) => setU(e.target.value)} autoComplete="username" required autoCapitalize="none" spellCheck={false} maxLength={20} />
        {uProblem ? <span className="hint error">{uProblem}</span> : avail === false ? <span className="hint error">That username is taken.</span> : avail ? <span className="hint ok">✓ Available</span> : null}
      </label>
      <label className="field">
        Email <span className="muted small">(private: never shown to anyone)</span>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
      </label>
      <label className="field">
        Password <span className="muted small">(at least {MIN_PASSWORD} characters)</span>
        <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" required />
        {pProblem && <span className="hint error">{pProblem}</span>}
      </label>
      <label className="field">
        Confirm password
        <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" required />
      </label>
      {error && <p className="error small">{error}</p>}
      <button className="primary" disabled={busy || Boolean(uProblem || pProblem) || avail === false}>
        {busy ? 'Creating…' : 'Create account'}
      </button>
    </form>
  );
}

function ResetForm() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useSubmit();
  if (sent) return <p className="center">If that email has an account, a reset link is on its way. Open it on this device.</p>;
  return (
    <form className="stack" onSubmit={(e) => run(e, async () => (await sendPasswordReset(email), setSent(true)))}>
      <label className="field">
        Your account email
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
      </label>
      {error && <p className="error small">{error}</p>}
      <button className="primary" disabled={busy}>
        Send reset link
      </button>
    </form>
  );
}

function NewPassword() {
  const auth = useAuth();
  const [pw, setPw] = useState('');
  const { busy, error, run } = useSubmit();
  return (
    <div className="auth-card">
      <h1>Choose a new password</h1>
      <form className="stack" onSubmit={(e) => run(e, async () => (await updatePassword(pw), auth.finishRecovery()))}>
        <label className="field">
          New password
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" required />
        </label>
        {error && <p className="error small">{error}</p>}
        <button className="primary" disabled={busy}>
          Save password
        </button>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------------------

function SignedIn() {
  const auth = useAuth();
  const toast = useToast();
  const [shares, setShares] = useState<SharedDeckRow[] | null>(null);
  const [backupAt, setBackupAt] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState('');

  const loadShares = () => myShares().then(setShares).catch(() => setShares([]));
  useEffect(() => {
    loadShares();
    cloudBackupInfo()
      .then((b) => setBackupAt(b?.updated_at ?? null))
      .catch(() => setBackupAt(null));
  }, []);

  if (!auth.profile?.username) return <ChooseUsername />;

  const act = async (label: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(label);
    try {
      await fn();
      toast.show(done);
    } catch (e) {
      toast.show((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <div className="hero-card account-hero">
        <div className="avatar" aria-hidden>
          {auth.profile.username.slice(0, 1).toUpperCase()}
        </div>
        <div>
          <h1>@{auth.profile.username}</h1>
          <p className="muted small">Signed in{auth.session?.user.app_metadata?.provider && auth.session.user.app_metadata.provider !== 'email' ? ` with ${auth.session.user.app_metadata.provider}` : ''}. Your email is private and never shown.</p>
        </div>
        <button className="ghost" onClick={() => signOut()}>
          Sign out
        </button>
      </div>

      <section className="panel stack">
        <h2>☁️ Cloud backup</h2>
        <p className="muted small">
          Save your collection, folders and decks to your account, then restore them on another device (for example, scan on your phone and build on your
          computer). {backupAt ? `Last saved ${new Date(backupAt).toLocaleString()}.` : backupAt === null ? 'Nothing saved yet.' : ''}
        </p>
        <div className="row wrap">
          <button
            className="primary"
            disabled={Boolean(busy)}
            onClick={() =>
              act('save', async () => {
                await saveCloudBackup();
                setBackupAt(new Date().toISOString());
              }, 'Saved to your account')
            }
          >
            {busy === 'save' ? 'Saving…' : 'Save this device to my account'}
          </button>
          <button
            disabled={Boolean(busy) || !backupAt}
            onClick={() => {
              const replace = confirm('Restore from your account backup.\n\nOK = replace everything on this device\nCancel = merge with what is here');
              act('restore', () => restoreCloudBackup(replace ? 'replace' : 'merge'), 'Restored from your account');
            }}
          >
            {busy === 'restore' ? 'Restoring…' : 'Restore from my account'}
          </button>
        </div>
      </section>

      <section className="panel stack">
        <h2>🔗 My share links</h2>
        {shares === null ? (
          <p className="muted">Loading…</p>
        ) : shares.length === 0 ? (
          <p className="muted small">
            No short links yet. Open a deck and choose <strong>Share</strong>.
          </p>
        ) : (
          <ul className="share-list">
            {shares.map((s) => (
              <li key={s.id}>
                <div className="stack" style={{ gap: 2 }}>
                  <Link to={`/s/${s.slug}`}>
                    <strong>{s.name}</strong>
                  </Link>
                  <span className="muted small">
                    {s.visibility === 'public' ? 'Public' : 'Anyone with the link'} · updated {new Date(s.updated_at).toLocaleDateString()}
                  </span>
                </div>
                <div className="row wrap">
                  <button className="small" onClick={() => copyText(shortShareUrl(s.slug)).then(() => toast.show('Link copied'))}>
                    Copy link
                  </button>
                  <select
                    className="small"
                    value={s.visibility}
                    onChange={(e) => act('vis', () => setShareVisibility(s.id, e.target.value as 'unlisted' | 'public').then(loadShares), 'Updated')}
                  >
                    <option value="unlisted">Anyone with the link</option>
                    <option value="public">Public</option>
                  </select>
                  <button
                    className="ghost small danger-text"
                    onClick={() => confirm(`Delete the link for "${s.name}"? People with the link will no longer be able to open it.`) && act('del', () => deleteShare(s.id).then(loadShares), 'Link deleted')}
                  >
                    Delete link
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel stack">
        <h2>Settings</h2>
        <ChooseUsername compact />
        {auth.session?.user.app_metadata?.provider === 'email' && <ChangePassword />}
        <details>
          <summary className="danger-text">Delete my account</summary>
          <p className="small">
            This permanently deletes your account, your cloud backup and all your share links. Cards and decks stored on this device are kept.
          </p>
          <button
            className="danger"
            onClick={() => {
              const typed = prompt(`Type your username (${auth.profile!.username}) to delete your account:`);
              if (typed?.toLowerCase() === auth.profile!.username) act('delete', deleteAccount, 'Account deleted');
            }}
          >
            Delete account permanently
          </button>
        </details>
      </section>
      {toast.node}
    </>
  );
}

function ChooseUsername({ compact = false }: { compact?: boolean }) {
  const auth = useAuth();
  const [name, setName] = useState(auth.profile?.username ?? '');
  const { busy, error, run } = useSubmit();
  const [saved, setSaved] = useState(false);
  const form = (
    <form
      className="row wrap"
      onSubmit={(e) =>
        run(e, async () => {
          await setUsername(auth.session!.user.id, name);
          await auth.refreshProfile();
          setSaved(true);
        })
      }
    >
      <input value={name} onChange={(e) => (setName(e.target.value), setSaved(false))} maxLength={20} placeholder="username" autoCapitalize="none" spellCheck={false} />
      <button className="primary" disabled={busy || name.toLowerCase() === auth.profile?.username}>
        {compact ? 'Change username' : 'Save username'}
      </button>
      {saved && <span className="hint ok">✓ Saved</span>}
      {error && <span className="error small">{error}</span>}
    </form>
  );
  if (compact) return form;
  return (
    <div className="auth-card">
      <h1>Pick a username</h1>
      <p className="muted small">This is how you'll appear on decks you share. 3–20 letters, numbers or _.</p>
      {form}
      <button className="link small muted" onClick={() => signOut()}>
        Sign out
      </button>
    </div>
  );
}

function ChangePassword() {
  const [pw, setPw] = useState('');
  const [done, setDone] = useState(false);
  const { busy, error, run } = useSubmit();
  return (
    <form className="row wrap" onSubmit={(e) => run(e, async () => (await updatePassword(pw), setPw(''), setDone(true)))}>
      <input type="password" value={pw} onChange={(e) => (setPw(e.target.value), setDone(false))} placeholder="New password" autoComplete="new-password" />
      <button disabled={busy || !pw}>Change password</button>
      {done && <span className="hint ok">✓ Password changed</span>}
      {error && <span className="error small">{error}</span>}
    </form>
  );
}
