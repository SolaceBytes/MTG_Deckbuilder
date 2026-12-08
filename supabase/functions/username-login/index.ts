// Edge Function: sign in with USERNAME + password.
//
// Supabase signs users in by email. To support usernames without ever sending
// anyone's email to the browser, this function looks up the email server-side
// (service role), signs in, and returns only the session tokens.
//
// Protections:
//   * Same generic error for "no such user" and "wrong password" (no account probing).
//   * Rate limits: 5 failed attempts per username and 20 per IP address per 15 minutes.
//   * Constant-ish response time on failures.
//   * CORS restricted to ALLOWED_ORIGINS (comma-separated), e.g. https://you.github.io
//
// Deploy: supabase functions deploy username-login
// Secrets: supabase secrets set ALLOWED_ORIGINS=https://solacebytes.github.io

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const ALLOWED = (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);

const WINDOW_MIN = 15;
const MAX_PER_USERNAME = 5;
const MAX_PER_IP = 20;
const GENERIC = 'Incorrect username or password.';

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

function cors(origin: string | null): Record<string, string> {
  const allow = origin && (ALLOWED.length === 0 || ALLOWED.includes(origin)) ? origin : ALLOWED[0] ?? '';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

const reply = (status: number, body: unknown, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.serve(async (req) => {
  const headers = cors(req.headers.get('Origin'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' }, headers);

  const started = Date.now();
  const fail = async (status = 401, error = GENERIC) => {
    // Pad failures to ~600 ms so timing doesn't reveal whether the username exists.
    await sleep(Math.max(0, 600 - (Date.now() - started)));
    return reply(status, { error }, headers);
  };

  let username: unknown, password: unknown;
  try {
    ({ username, password } = await req.json());
  } catch {
    return fail(400, 'Bad request');
  }
  if (typeof username !== 'string' || typeof password !== 'string' || !/^[A-Za-z0-9_]{3,20}$/.test(username) || password.length < 1 || password.length > 200) {
    return fail();
  }
  const name = username.toLowerCase();
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  const since = new Date(Date.now() - WINDOW_MIN * 60_000).toISOString();

  const [{ count: byUser }, { count: byIp }] = await Promise.all([
    admin.from('login_attempts').select('id', { count: 'exact', head: true }).eq('username', name).eq('success', false).gte('at', since),
    admin.from('login_attempts').select('id', { count: 'exact', head: true }).eq('ip', ip).eq('success', false).gte('at', since),
  ]);
  if ((byUser ?? 0) >= MAX_PER_USERNAME || (byIp ?? 0) >= MAX_PER_IP) {
    return fail(429, `Too many attempts. Try again in ${WINDOW_MIN} minutes, or sign in with your email.`);
  }

  const record = (success: boolean) => admin.from('login_attempts').insert({ username: name, ip, success });

  const { data: email } = await admin.rpc('email_for_username', { name });
  if (!email) {
    await record(false);
    return fail();
  }

  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    await record(false);
    // Only reveal "not verified" once the password was correct.
    if (/not confirmed/i.test(body?.msg ?? body?.error_description ?? '')) return fail(403, 'Please verify your email first. Check your inbox for the link.');
    return fail();
  }
  await record(true);
  // Occasionally prune old attempts.
  if (Math.random() < 0.05) await admin.from('login_attempts').delete().lt('at', new Date(Date.now() - 86_400_000).toISOString());
  // Only the session tokens go back; never the email.
  return reply(200, { access_token: body.access_token, refresh_token: body.refresh_token }, headers);
});
