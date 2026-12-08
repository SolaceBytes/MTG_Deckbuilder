# Setting up accounts, short share links and cloud backup

The site works without any of this. Until it's set up:

* everything is stored on the visitor's device,
* decks can still be shared with **"Link with the deck inside"**, which needs no server.

Turning on accounts adds:

* username sign-up with email verification,
* sign-in with a username or email (plus Google/Apple if you enable them),
* short share links (`…/#/s/Ab3dE5fG7hJk`) that always show the latest version,
* private cloud backup to move a collection between phone and computer,
* account deletion.

The backend is [Supabase](https://supabase.com) (free tier is enough). It stores the
passwords (hashed), sends the verification emails and handles Google/Apple sign-in.

## How personal data is protected

| What | Where it lives | Who can read it |
|---|---|---|
| Email, password hash, Google/Apple ids | Supabase `auth` schema | Nobody through the API. Only the Supabase dashboard and the server-side sign-in function. |
| Username | `profiles` | Public (it's shown on shared decks). |
| Shared decks | `shared_decks` | Owner, plus anyone with the link (unlisted) or anyone at all (public). Contains only card names, quantities and categories. |
| Cloud backup | `backups` | Only the owner. |
| Sign-in attempts | `login_attempts` | Nobody through the API (used for rate limiting). |

* Every table uses Postgres Row Level Security: anything not explicitly allowed is denied.
* The browser only ever has the public "anon" key. The service-role key is used only inside
  the `username-login` Edge Function.
* Username sign-in never reveals emails. The function looks the email up on the server and
  returns only a session. It gives the same error for "no such user" and "wrong password",
  and it rate-limits by username and by IP address.
* Unlisted share links use 12 random characters (~71 bits), and they can't be listed or searched.
* `supabase/tests/10_security_test.sql` checks all of this (38 checks, including attempts to
  read other people's data, forge an owner or look up emails). CI runs it on every push.

## 1. Create the Supabase project

1. Sign up at https://supabase.com and create a project (any region, free plan).
2. Apply the database schema. Pick one:
   * **Dashboard:** open *SQL Editor*, paste the contents of
     `supabase/migrations/20261208000000_accounts_and_sharing.sql`, and press *Run*.
   * **CLI:** `npx supabase login`, then `npx supabase link --project-ref <ref>`, then
     `npx supabase db push`.

## 2. Configure sign-in (Supabase dashboard → Authentication)

* **URL Configuration**
  * Site URL: `https://solacebytes.github.io/MTG_Deckbuilder/`
  * Redirect URLs: add the same URL. If you use another domain, add that too, and add
    `http://localhost:5173/` for local development.
* **Providers → Email:** keep *Confirm email* **on**. Set the minimum password length to
  **10**. If your plan offers *Leaked password protection*, turn it on.
* **Emails (SMTP) — required for real users.** Supabase's built-in email sender only sends to
  your own team's addresses and is heavily rate-limited. Set up *Custom SMTP* with any email
  provider (for example Resend, Postmark or Brevo; several have free tiers). Until then, only
  you can receive verification emails.
* **Attack protection (optional, recommended):** enable CAPTCHA (Cloudflare Turnstile or
  hCaptcha) to stop bot sign-ups. *(The app doesn't show a CAPTCHA widget yet; ask Claude
  to add one if you turn this on.)*

### Google sign-in (free)

1. In Google Cloud Console, go to *APIs & Services → Credentials → Create credentials → OAuth
   client ID* and choose type *Web application*.
2. Authorized redirect URI: `https://<your-project-ref>.supabase.co/auth/v1/callback`
3. In Supabase, go to *Authentication → Providers → Google*, enable it, and paste the client
   ID and secret.

### Apple sign-in (needs a paid Apple Developer account, $99/year)

Follow Supabase's guide: https://supabase.com/docs/guides/auth/social-login/auth-apple.
You'll create a Services ID, a signing key and a return URL that points at
`https://<your-project-ref>.supabase.co/auth/v1/callback`. Then enable Apple in
*Authentication → Providers*.

Users who sign up with Google or Apple are asked to pick a username the first time.

## 3. Deploy the username sign-in function

```bash
npx supabase functions deploy username-login
npx supabase secrets set ALLOWED_ORIGINS=https://solacebytes.github.io
```

If you skip this step, set the repository variable `USERNAME_LOGIN` to `false` (below).
People will then sign in with their email; usernames still appear on shared decks.

## 4. Connect the website

In GitHub, go to *Settings → Secrets and variables → Actions → **Variables*** and add:

| Variable | Value |
|---|---|
| `SUPABASE_URL` | Project URL, e.g. `https://abcd1234.supabase.co` (Supabase → Project Settings → API) |
| `SUPABASE_ANON_KEY` | The **anon / public** key from the same page. Never the `service_role` key. |
| `AUTH_PROVIDERS` | `google`, `apple`, `google,apple`, or leave empty |
| `USERNAME_LOGIN` | `false` only if you skipped step 3 |

Then re-run the *Test and deploy website* workflow (*Actions* tab → *Run workflow*). The
**Sign in** button appears at the top right of the site.

> The anon key is meant to be public: it's in every Supabase web app's JavaScript. What
> protects the data is Row Level Security, which the security tests verify.

## Running the security tests yourself

```bash
# needs PostgreSQL 15+ running locally, and an empty database
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres scripts/test-db.sh
```
