#!/usr/bin/env bash
# Runs the database security tests against a throwaway PostgreSQL.
#   scripts/test-db.sh                       # uses $DATABASE_URL, or postgres on localhost
# The database must be empty: the script creates a Supabase stand-in, applies the
# migrations, then runs supabase/tests/*_test.sql.
set -eo pipefail
cd "$(dirname "$0")/.."
URL="${DATABASE_URL:-postgresql://postgres:postgres@localhost:5432/postgres}"
psql "$URL" -q -v ON_ERROR_STOP=1 -f supabase/tests/00_supabase_stub.sql
for f in supabase/migrations/*.sql; do psql "$URL" -q -v ON_ERROR_STOP=1 -f "$f"; done
for f in supabase/tests/*_test.sql; do psql "$URL" -q -v ON_ERROR_STOP=1 -o /dev/null -f "$f" 2>&1 | sed -E "s/^psql:[^ ]+ (NOTICE: +)?//"; done
