// Account actions (sign up / in / out, username, cloud backup, shared links).
// All authorization is enforced by the database (RLS); this file only calls the API.

import type { Session } from '@supabase/supabase-js';
import { exportBackup, importBackup, type Backup } from './db';
import { appBase, toShareData, type ShareData } from './share';
import { requireCloud, supabase, type OAuthProvider } from './supabase';
import type { Deck } from './types';

export const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
export const MIN_PASSWORD = 10;

export interface Profile {
  id: string;
  username: string | null;
}

/** Plain-language password check (length matters most). Returns an error or null. */
export function passwordProblem(pw: string, username = '', email = ''): string | null {
  if (pw.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (pw.length > 72) return 'Use at most 72 characters.';
  const lower = pw.toLowerCase();
  if (username && lower.includes(username.toLowerCase())) return "Don't include your username in your password.";
  const local = email.split('@')[0]?.toLowerCase();
  if (local && local.length >= 3 && lower.includes(local)) return "Don't include your email in your password.";
  if (/^(.)\1+$/.test(pw) || /^(password|123456|qwerty)/i.test(pw)) return 'That password is too easy to guess.';
  return null;
}

export function usernameProblem(name: string): string | null {
  if (!USERNAME_RE.test(name)) return 'Usernames are 3–20 characters: letters, numbers and _ only.';
  return null;
}

/** Turns Supabase/API errors into plain sentences without leaking details. */
function friendly(e: unknown): Error {
  const msg = (e as { message?: string })?.message ?? String(e);
  if (/rate limit|too many/i.test(msg)) return new Error('Too many attempts. Please wait a few minutes and try again.');
  if (/invalid login credentials/i.test(msg)) return new Error('Incorrect email or password.');
  if (/email not confirmed/i.test(msg)) return new Error('Please verify your email first. Check your inbox for the link.');
  if (/weak|pwned|leaked/i.test(msg)) return new Error('That password has appeared in a data breach or is too weak. Choose another.');
  if (/failed to fetch|network/i.test(msg)) return new Error("Couldn't reach the account server. Check your connection.");
  return new Error(msg);
}

const redirectTo = () => appBase(); // back to the app (no #/ route; PKCE ?code= is handled on load)

export async function usernameAvailable(name: string): Promise<boolean> {
  const { data, error } = await requireCloud().rpc('username_available', { name });
  if (error) throw friendly(error);
  return Boolean(data);
}

export async function signUp(username: string, email: string, password: string): Promise<void> {
  const sb = requireCloud();
  const bad = usernameProblem(username) ?? passwordProblem(password, username, email);
  if (bad) throw new Error(bad);
  if (!(await usernameAvailable(username))) throw new Error('That username is taken.');
  const { error } = await sb.auth.signUp({
    email: email.trim(),
    password,
    options: { data: { username: username.toLowerCase() }, emailRedirectTo: redirectTo() },
  });
  if (error) throw friendly(error);
  // Supabase deliberately doesn't say whether the email was already registered,
  // so the app always shows the same "check your inbox" message.
}

/** Sign in with an email address or a username. */
export async function signIn(identifier: string, password: string): Promise<void> {
  const sb = requireCloud();
  const id = identifier.trim();
  if (id.includes('@')) {
    const { error } = await sb.auth.signInWithPassword({ email: id, password });
    if (error) throw friendly(error);
    return;
  }
  if (!USERNAME_RE.test(id)) throw new Error('Incorrect username or password.');
  // Username → server-side function looks up the email privately and returns a session.
  const { data, error } = await sb.functions.invoke('username-login', { body: { username: id, password } });
  if (error) {
    const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(body?.error ?? 'Username sign-in is unavailable right now. Sign in with your email instead.');
  }
  const { error: setErr } = await sb.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
  if (setErr) throw friendly(setErr);
}

export async function signInWithProvider(provider: OAuthProvider): Promise<void> {
  const { error } = await requireCloud().auth.signInWithOAuth({ provider, options: { redirectTo: redirectTo() } });
  if (error) throw friendly(error);
}

export async function signOut(): Promise<void> {
  await supabase?.auth.signOut();
}

export async function sendPasswordReset(email: string): Promise<void> {
  const { error } = await requireCloud().auth.resetPasswordForEmail(email.trim(), { redirectTo: redirectTo() });
  if (error) throw friendly(error);
}

export async function updatePassword(password: string): Promise<void> {
  const bad = passwordProblem(password);
  if (bad) throw new Error(bad);
  const { error } = await requireCloud().auth.updateUser({ password });
  if (error) throw friendly(error);
}

export async function resendVerification(email: string): Promise<void> {
  const { error } = await requireCloud().auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: redirectTo() } });
  if (error) throw friendly(error);
}

export async function getProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await requireCloud().from('profiles').select('id, username').eq('id', userId).maybeSingle();
  if (error) throw friendly(error);
  return data;
}

export async function setUsername(userId: string, username: string): Promise<void> {
  const bad = usernameProblem(username);
  if (bad) throw new Error(bad);
  const { error } = await requireCloud().from('profiles').update({ username: username.toLowerCase() }).eq('id', userId);
  if (error) throw error.code === '23505' ? new Error('That username is taken.') : error.code === '23514' ? new Error("That username isn't allowed.") : friendly(error);
}

export async function deleteAccount(): Promise<void> {
  const sb = requireCloud();
  const { error } = await sb.rpc('delete_my_account');
  if (error) throw friendly(error);
  await sb.auth.signOut();
}

// ---------------------------------------------------------------------------
// Cloud backup (private to the account)

export async function saveCloudBackup(): Promise<number> {
  const sb = requireCloud();
  const data = await exportBackup();
  const { error } = await sb.from('backups').upsert({ data, updated_at: new Date().toISOString() });
  if (error) throw friendly(error);
  return data.entries.reduce((t, e) => t + e.quantity, 0);
}

export async function cloudBackupInfo(): Promise<{ updated_at: string } | null> {
  const { data, error } = await requireCloud().from('backups').select('updated_at').maybeSingle();
  if (error) throw friendly(error);
  return data;
}

export async function restoreCloudBackup(mode: 'merge' | 'replace'): Promise<void> {
  const { data, error } = await requireCloud().from('backups').select('data').maybeSingle();
  if (error) throw friendly(error);
  if (!data) throw new Error('No cloud backup yet.');
  await importBackup(data.data as Backup, mode);
}

// ---------------------------------------------------------------------------
// Short share links

export interface SharedDeckRow {
  id: string;
  slug: string;
  name: string;
  visibility: 'unlisted' | 'public';
  updated_at: string;
  data: ShareData & { localId?: string };
}

export async function myShares(): Promise<SharedDeckRow[]> {
  const sb = requireCloud();
  const { data: user } = await sb.auth.getUser();
  if (!user.user) return [];
  const { data, error } = await sb
    .from('shared_decks')
    .select('id, slug, name, visibility, updated_at, data')
    .eq('owner', user.user.id)
    .order('updated_at', { ascending: false });
  if (error) throw friendly(error);
  return data as SharedDeckRow[];
}

/** Creates (or updates, if this deck was shared before) a short link. Returns the slug. */
export async function publishDeck(deck: Deck, visibility: 'unlisted' | 'public' = 'unlisted'): Promise<string> {
  const sb = requireCloud();
  const payload = { ...toShareData(deck), localId: deck.id };
  const commander = deck.cards.find((c) => c.board === 'commander')?.name;
  const existing = (await myShares()).find((s) => s.data?.localId === deck.id);
  const row = { name: payload.name, commander, bracket: deck.bracket ?? null, visibility, data: payload };
  if (existing) {
    const { error } = await sb.from('shared_decks').update({ ...row, updated_at: new Date().toISOString() }).eq('id', existing.id);
    if (error) throw friendly(error);
    return existing.slug;
  }
  const { data, error } = await sb.from('shared_decks').insert(row).select('slug').single();
  if (error) throw friendly(error);
  return data.slug;
}

export async function setShareVisibility(id: string, visibility: 'unlisted' | 'public'): Promise<void> {
  const { error } = await requireCloud().from('shared_decks').update({ visibility }).eq('id', id);
  if (error) throw friendly(error);
}

export async function deleteShare(id: string): Promise<void> {
  const { error } = await requireCloud().from('shared_decks').delete().eq('id', id);
  if (error) throw friendly(error);
}

export interface FetchedShare {
  data: unknown;
  owner_username: string | null;
  updated_at: string;
}

export async function fetchShare(slug: string): Promise<FetchedShare | null> {
  if (!/^[0-9A-Za-z]{12}$/.test(slug)) return null;
  const { data, error } = await requireCloud().rpc('get_shared_deck', { link: slug });
  if (error) throw friendly(error);
  return (data as FetchedShare[])[0] ?? null;
}

export type { Session };
