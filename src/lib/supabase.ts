// Optional cloud features (accounts, short share links, cloud backup) via Supabase.
// Enabled when the site is built with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.
// The anon key is designed to be public: all access is controlled by the database's
// Row Level Security rules (supabase/migrations). The service-role key is NEVER used here.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export type OAuthProvider = 'google' | 'apple';

/** Which "Sign in with …" buttons to show, e.g. VITE_AUTH_PROVIDERS="google,apple". */
export const oauthProviders: OAuthProvider[] = String(import.meta.env.VITE_AUTH_PROVIDERS ?? '')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter((s): s is OAuthProvider => s === 'google' || s === 'apple');

/** Username sign-in needs the `username-login` Edge Function to be deployed. */
export const usernameLoginEnabled = String(import.meta.env.VITE_USERNAME_LOGIN ?? 'true') !== 'false';

export const cloudEnabled = Boolean(url && anonKey);

export const supabase: SupabaseClient | null = cloudEnabled
  ? createClient(url!, anonKey!, {
      auth: {
        // PKCE puts ?code=… in the query string, which doesn't clash with the
        // app's #/hash routes; the session is stored in this browser only.
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function requireCloud(): SupabaseClient {
  if (!supabase) throw new Error('Accounts are not set up on this site yet.');
  return supabase;
}
