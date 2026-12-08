-- Security tests for the accounts & sharing migration.
-- Run: scripts/test-db.sh (uses a throwaway local PostgreSQL). Any failure aborts.
\set ON_ERROR_STOP 1
\set QUIET 1

-- Helpers (owned by the superuser; used only by this test file) --------------
create schema test;
grant usage on schema test to anon, authenticated, service_role;
create function test.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', msg; end if;
  raise notice 'ok - %', msg;
end $$;
grant execute on function test.ok(boolean, text) to anon, authenticated, service_role;

-- Users ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'alice@example.com', '{"username":"Alice"}'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@example.com',   '{"username":"alice"}'),     -- taken (case-insensitive)
  ('00000000-0000-0000-0000-00000000000c', 'carol@example.com', '{"username":"admin"}'),     -- reserved
  ('00000000-0000-0000-0000-00000000000d', 'dave@example.com',  '{"username":"bad name!"}'), -- invalid
  ('00000000-0000-0000-0000-00000000000e', 'erin@example.com',  '{}');                       -- Google/Apple sign-up

select test.ok((select username from profiles where id = '00000000-0000-0000-0000-00000000000a') = 'alice', 'sign-up stores lowercase username');
select test.ok((select count(*) from profiles where username is null) = 4, 'taken/reserved/invalid/missing usernames are left empty');
select test.ok(not exists (
  select 1 from information_schema.columns
  where table_schema = 'public' and (column_name ilike '%email%' or column_name ilike '%password%')
), 'no public table has an email or password column');

-- Anonymous visitor ---------------------------------------------------------
begin;
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
do $$ begin perform 1 from auth.users; raise exception 'FAIL: anon can read auth.users';
exception when insufficient_privilege then raise notice 'ok - anon cannot read auth.users'; end $$;
do $$ begin perform public.email_for_username('alice'); raise exception 'FAIL: anon can look up emails';
exception when insufficient_privilege then raise notice 'ok - anon cannot look up email by username'; end $$;
do $$ begin perform 1 from public.login_attempts; raise exception 'FAIL: anon can read login attempts';
exception when insufficient_privilege then raise notice 'ok - anon cannot read login attempts'; end $$;
do $$ begin perform 1 from public.backups; raise exception 'FAIL: anon can read backups';
exception when insufficient_privilege then raise notice 'ok - anon cannot read backups'; end $$;
do $$ begin perform public.delete_my_account(); raise exception 'FAIL: anon can call delete_my_account';
exception when insufficient_privilege then raise notice 'ok - anon cannot call delete_my_account'; end $$;
do $$ begin insert into public.shared_decks (name, data) values ('x', '{}'); raise exception 'FAIL: anon can share decks';
exception when insufficient_privilege then raise notice 'ok - anon cannot create shared decks'; end $$;
do $$ begin update public.profiles set username = 'hacked'; raise exception 'FAIL: anon can update profiles';
exception when insufficient_privilege then raise notice 'ok - anon cannot update profiles'; end $$;
select test.ok((select count(*) from public.profiles) = 5, 'anon can read public usernames');
select test.ok(public.username_available('newname') and not public.username_available('ALICE') and not public.username_available('admin') and not public.username_available('no'), 'username_available');
commit;

-- Signed in as Alice ---------------------------------------------------------
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
do $$ begin perform public.email_for_username('bob'); raise exception 'FAIL: users can look up emails';
exception when insufficient_privilege then raise notice 'ok - signed-in users cannot look up emails'; end $$;
do $$ begin perform 1 from auth.users; raise exception 'FAIL: users can read auth.users';
exception when insufficient_privilege then raise notice 'ok - signed-in users cannot read auth.users'; end $$;
update public.profiles set username = 'alice2' where id = '00000000-0000-0000-0000-00000000000a';
select test.ok((select username from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 'alice2', 'user can change own username');
update public.profiles set username = 'stolen' where id = '00000000-0000-0000-0000-00000000000b';
select test.ok((select username from public.profiles where id = '00000000-0000-0000-0000-00000000000b') is null, 'user cannot change someone else''s username');
do $$ begin update public.profiles set id = gen_random_uuid() where id = auth.uid(); raise exception 'FAIL: user can change profile id';
exception when insufficient_privilege then raise notice 'ok - user cannot change profile id'; end $$;
do $$ begin update public.profiles set username = 'admin' where id = auth.uid(); raise exception 'FAIL: reserved name accepted';
exception when check_violation then raise notice 'ok - reserved usernames rejected'; end $$;
do $$ begin update public.profiles set username = 'Bad Name' where id = auth.uid(); raise exception 'FAIL: invalid name accepted';
exception when check_violation then raise notice 'ok - invalid usernames rejected'; end $$;

insert into public.shared_decks (name, commander, bracket, data) values ('Alice unlisted', 'Meren', 2, '{"cards":[]}');
insert into public.shared_decks (name, visibility, data) values ('Alice public', 'public', '{"cards":[]}');
select test.ok((select count(*) from public.shared_decks) = 2, 'owner sees own shared decks');
select test.ok((select bool_and(owner = auth.uid() and slug ~ '^[0-9A-Za-z]{12}$') from public.shared_decks), 'owner is set automatically; slug is 12 random chars');
do $$ begin insert into public.shared_decks (owner, name, data) values ('00000000-0000-0000-0000-00000000000b', 'forged', '{}');
  raise exception 'FAIL: can share a deck as someone else';
exception when insufficient_privilege then raise notice 'ok - cannot set owner of a shared deck'; end $$;
do $$ begin insert into public.shared_decks (name, data) values ('big', jsonb_build_object('x', repeat(md5(random()::text), 20000)));
  raise exception 'FAIL: oversized deck accepted';
exception when check_violation then raise notice 'ok - oversized shared decks rejected'; end $$;
insert into public.backups (data) values ('{"cards":[]}');
commit;

-- Signed in as Bob -----------------------------------------------------------
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select test.ok((select count(*) from public.shared_decks) = 1, 'other users see only public decks in the table');
select test.ok((select count(*) from public.backups) = 0, 'other users cannot read someone''s backup');
update public.shared_decks set name = 'pwned';
delete from public.shared_decks;
delete from public.backups;
commit;
select test.ok((select count(*) from public.shared_decks where name like 'Alice%') = 2, 'other users cannot edit or delete shared decks');
select test.ok((select count(*) from public.backups) = 1, 'other users cannot delete someone''s backup');

-- Anonymous visitor with a link ----------------------------------------------
begin;
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select test.ok((select count(*) from public.shared_decks) = 1, 'anon sees only public decks in the table (unlisted stay hidden)');
select test.ok((select owner_username from public.get_shared_deck((select slug from public.shared_decks where name = 'Alice public'))) = 'alice2', 'link fetch returns the owner''s username');
commit;
-- slug of the unlisted deck, read as superuser, then fetched as anon
select slug as unlisted_slug from public.shared_decks where name = 'Alice unlisted' \gset
begin;
set local role anon;
select test.ok((select name from public.get_shared_deck(:'unlisted_slug')) = 'Alice unlisted', 'anyone with the link can open an unlisted deck');
select test.ok((select count(*) from public.get_shared_deck('wrongslug123')) = 0, 'a wrong link returns nothing');
select test.ok(not exists (
  select 1 from information_schema.routines r join information_schema.parameters p using (specific_schema, specific_name)
  where r.routine_name = 'get_shared_deck' and p.parameter_name ilike '%email%'
), 'link fetch returns no email');
commit;

-- Service role (Edge Function) can look up emails ----------------------------
begin;
set local role service_role;
select test.ok(public.email_for_username('ALICE2') = 'alice@example.com', 'service role can map username to email (server-side only)');
commit;

-- Share limit -------------------------------------------------------------------
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', true);
update public.profiles set username = 'erin' where id = auth.uid();
insert into public.shared_decks (name, data) select 'd' || g, '{}' from generate_series(1, 200) g;
do $$ begin insert into public.shared_decks (name, data) values ('one too many', '{}'); raise exception 'FAIL: share limit not enforced';
exception when raise_exception then raise notice 'ok - at most 200 shared decks per user'; end $$;
commit;

-- Account deletion -------------------------------------------------------------
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select public.delete_my_account();
commit;
select test.ok(not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-00000000000a'), 'delete_my_account removes the auth user');
select test.ok(not exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-00000000000a')
  and not exists (select 1 from public.shared_decks where name like 'Alice%')
  and not exists (select 1 from public.backups), 'profile, shared decks and backup are deleted with the account');
select test.ok(exists (select 1 from auth.users where id = '00000000-0000-0000-0000-00000000000b'), 'other accounts are untouched');

-- Every public table has RLS on --------------------------------------------------
select test.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
), 'row level security is enabled on every public table');

\echo 'ALL SECURITY TESTS PASSED'
