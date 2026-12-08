-- Accounts, deck sharing and cloud backup for MTG Deckbuilder.
--
-- Privacy model
--   * Email addresses and password hashes live only in Supabase's `auth` schema,
--     which the public API never exposes. No table in `public` stores an email.
--   * Every table has Row Level Security on; with no matching policy, access is denied.
--   * The only public profile field is the username.
--   * Unlisted shared decks can only be fetched by their unguessable slug (through a
--     function); they can't be listed or searched.
--   * Functions that need elevated rights are SECURITY DEFINER with an empty
--     search_path, and EXECUTE is granted only to the roles that need them.

-- ---------------------------------------------------------------------------
-- Helpers

-- Reserved names that would be confusing or could impersonate staff.
create or replace function public.is_reserved_username(name text) returns boolean
language sql immutable set search_path = '' as $$
  select lower(name) in ('admin', 'administrator', 'root', 'support', 'help', 'moderator', 'mod', 'staff',
                         'system', 'official', 'deckbuilder', 'null', 'undefined', 'anonymous', 'me', 'settings');
$$;

-- 12 random base62 characters (~71 bits): unguessable share-link ids.
create or replace function public.random_slug() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  bytes bytea := extensions.gen_random_bytes(12);
  out text := '';
begin
  for i in 0..11 loop
    out := out || substr(alphabet, (get_byte(bytes, i) % 62) + 1, 1);
  end loop;
  return out;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profiles (one per auth user)

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  -- Lowercase, 3–20 chars: letters, digits, underscore. NULL until chosen (Google/Apple sign-ups).
  username text unique
    check (username ~ '^[a-z0-9_]{3,20}$')
    check (username is null or not public.is_reserved_username(username)),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Usernames are public (they appear on shared decks).
create policy "profiles are readable" on public.profiles for select using (true);
-- Users may change only their own row, and (by the grants below) only the username.
create policy "users update own profile" on public.profiles for update
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

revoke all on public.profiles from anon, authenticated;
grant select (id, username, created_at) on public.profiles to anon, authenticated;
grant update (username) on public.profiles to authenticated;

-- Create the profile when an auth user is created. The username comes from the
-- sign-up form (user metadata). Invalid or taken names are left NULL, so sign-up
-- never fails here, and the app asks the user to pick one.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  wanted text := lower(nullif(trim(new.raw_user_meta_data ->> 'username'), ''));
begin
  if wanted is not null
     and (wanted !~ '^[a-z0-9_]{3,20}$'
          or public.is_reserved_username(wanted)
          or exists (select 1 from public.profiles p where p.username = wanted)) then
    wanted := null;
  end if;
  insert into public.profiles (id, username) values (new.id, wanted);
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Is a username free? (Usernames are public anyway, so this reveals nothing private.)
create or replace function public.username_available(name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select lower(name) ~ '^[a-z0-9_]{3,20}$'
     and not public.is_reserved_username(name)
     and not exists (select 1 from public.profiles where username = lower(name));
$$;

revoke all on function public.username_available(text) from public;
grant execute on function public.username_available(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Shared decks

create table public.shared_decks (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique default public.random_slug(),
  owner uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  commander text check (char_length(commander) <= 200),
  bracket smallint check (bracket between 1 and 5),
  -- unlisted: only people with the link. public: also shown on the owner's profile list.
  visibility text not null default 'unlisted' check (visibility in ('unlisted', 'public')),
  -- Card list only (names, Scryfall ids, quantities, categories): never collection or account data.
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 262144),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index shared_decks_owner_idx on public.shared_decks (owner);

alter table public.shared_decks enable row level security;

-- Direct table reads: your own decks, plus decks marked public. Unlisted decks of
-- other users are NOT readable here; they're fetched by slug via get_shared_deck().
create policy "read own or public decks" on public.shared_decks for select
  using (owner = (select auth.uid()) or visibility = 'public');
create policy "insert own decks" on public.shared_decks for insert to authenticated
  with check (owner = (select auth.uid()));
create policy "update own decks" on public.shared_decks for update to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "delete own decks" on public.shared_decks for delete to authenticated
  using (owner = (select auth.uid()));

revoke all on public.shared_decks from anon, authenticated;
grant select on public.shared_decks to anon, authenticated;
grant insert (name, commander, bracket, visibility, data) on public.shared_decks to authenticated;
grant update (name, commander, bracket, visibility, data, updated_at) on public.shared_decks to authenticated;
grant delete on public.shared_decks to authenticated;

-- A user can share at most 200 decks (stops the table being used as free storage).
create or replace function public.limit_shared_decks() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.shared_decks where owner = new.owner) >= 200 then
    raise exception 'You can share at most 200 decks. Delete some old links first.';
  end if;
  return new;
end;
$$;
revoke all on function public.limit_shared_decks() from public, anon, authenticated;
create trigger shared_decks_limit before insert on public.shared_decks
  for each row execute function public.limit_shared_decks();

-- Fetch one shared deck by its link id (works for unlisted and public decks).
-- Returns only the deck and the owner's username.
create or replace function public.get_shared_deck(link text)
returns table (slug text, name text, commander text, bracket smallint, data jsonb,
               owner_username text, created_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select d.slug, d.name, d.commander, d.bracket, d.data, p.username, d.created_at, d.updated_at
  from public.shared_decks d
  join public.profiles p on p.id = d.owner
  where d.slug = link;
$$;

revoke all on function public.get_shared_deck(text) from public;
grant execute on function public.get_shared_deck(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Cloud backup (private: only the owner can read or write it)

create table public.backups (
  owner uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  data jsonb not null check (pg_column_size(data) < 20971520), -- 20 MB
  updated_at timestamptz not null default now()
);

alter table public.backups enable row level security;

create policy "owner reads backup" on public.backups for select to authenticated
  using (owner = (select auth.uid()));
create policy "owner inserts backup" on public.backups for insert to authenticated
  with check (owner = (select auth.uid()));
create policy "owner updates backup" on public.backups for update to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "owner deletes backup" on public.backups for delete to authenticated
  using (owner = (select auth.uid()));

revoke all on public.backups from anon, authenticated;
grant select, insert, update, delete on public.backups to authenticated;

-- ---------------------------------------------------------------------------
-- Account deletion: removes the auth user; profile, shared decks and backup cascade.

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------------------------------------------------------------------------
-- Username sign-in support (used ONLY by the `username-login` Edge Function,
-- which runs with the service role). Never callable from the browser, so emails
-- can't be looked up by username.

create table public.login_attempts (
  id bigint generated always as identity primary key,
  username text not null,
  ip text,
  at timestamptz not null default now(),
  success boolean not null
);
create index login_attempts_username_idx on public.login_attempts (username, at);
create index login_attempts_ip_idx on public.login_attempts (ip, at);
alter table public.login_attempts enable row level security; -- no policies: no API access
revoke all on public.login_attempts from anon, authenticated;

create or replace function public.email_for_username(name text) returns text
language sql stable security definer set search_path = '' as $$
  select u.email::text
  from auth.users u join public.profiles p on p.id = u.id
  where p.username = lower(name);
$$;

revoke all on function public.email_for_username(text) from public, anon, authenticated;
grant execute on function public.email_for_username(text) to service_role;
