import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { getProfile, type Profile } from '../lib/account';
import { supabase } from '../lib/supabase';

interface AuthState {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  /** Set after following a password-reset email link: show "choose a new password". */
  recovering: boolean;
  /** Message to show after returning from an email link (e.g. verified). */
  notice: string | null;
  clearNotice: () => void;
  finishRecovery: () => void;
  refreshProfile: () => Promise<void>;
}

const Ctx = createContext<AuthState>({
  session: null,
  profile: null,
  loading: false,
  recovering: false,
  notice: null,
  clearNotice: () => undefined,
  finishRecovery: () => undefined,
  refreshProfile: async () => undefined,
});

export const useAuth = () => useContext(Ctx);

/** Removes ?code=… / error params from the address bar after an auth redirect. */
function cleanUrl() {
  if (location.search) history.replaceState(null, '', location.pathname + location.hash);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [recovering, setRecovering] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadProfile = async (s: Session | null) => {
    setProfile(s ? await getProfile(s.user.id).catch(() => null) : null);
  };

  useEffect(() => {
    if (!supabase) return;
    const params = new URLSearchParams(location.search);
    const errorDesc = params.get('error_description');
    if (errorDesc) {
      setNotice(/expired|invalid/i.test(errorDesc) ? 'That link has expired. Request a new one.' : 'Sign-in was cancelled or failed. Please try again.');
      cleanUrl();
    }
    const hadCode = params.has('code');

    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await loadProfile(data.session);
      setLoading(false);
      if (hadCode) {
        // Email links opened on a different device can't finish signing in, but the email is verified.
        if (!data.session) setNotice('Your email is verified. Sign in to continue.');
        cleanUrl();
      }
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      // Avoid awaiting Supabase calls inside this callback (can deadlock); defer instead.
      setTimeout(() => loadProfile(s), 0);
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      if (event === 'SIGNED_IN') cleanUrl();
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  return (
    <Ctx.Provider
      value={{
        session,
        profile,
        loading,
        recovering,
        notice,
        clearNotice: () => setNotice(null),
        finishRecovery: () => setRecovering(false),
        refreshProfile: () => loadProfile(session),
      }}
    >
      {children}
    </Ctx.Provider>
  );
}
