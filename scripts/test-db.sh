#!/usr/bin/env bash
# Rebuilds a throwaway database from the migrations and runs the database tests.
# Needs a local Postgres 15+ and Node 20+. Set DATABASE_ADMIN_URL to a superuser connection
# (default: postgres://postgres@localhost:54322/postgres).
#
# Each test file runs in its own copy of the freshly built database, so the files cannot
# trip over each other's data. The built database itself (TEST_DB_NAME, default
# tplacement_test) is left in place afterwards with the migrations applied and no test data.
# Set KEEP_TEST_DBS=1 to keep the per-file copies too (named <TEST_DB_NAME>_<file>).
set -euo pipefail
cd "$(dirname "$0")/.."

ADMIN_URL="${DATABASE_ADMIN_URL:-postgres://postgres@localhost:54322/postgres}"
DB_NAME="${TEST_DB_NAME:-tplacement_test}"
BASE_URL="${ADMIN_URL%/*}"
TEST_URL="${BASE_URL}/${DB_NAME}"

admin() { psql "$ADMIN_URL" -q -v ON_ERROR_STOP=1 "$@"; }

admin -c "drop database if exists ${DB_NAME} with (force)" -c "create database ${DB_NAME}"
psql "$TEST_URL" -q -v ON_ERROR_STOP=1 -f tests/db/supabase-stub.sql
for migration in supabase/migrations/*.sql; do
  echo "Applying ${migration}"
  psql "$TEST_URL" -q -v ON_ERROR_STOP=1 -f "$migration"
done

failed=0
for file in tests/db/*.test.mjs; do
  copy="${DB_NAME}_$(basename "$file" .test.mjs | tr -c 'a-z0-9\n' '_')"
  admin -c "drop database if exists ${copy} with (force)" -c "create database ${copy} template ${DB_NAME}"
  DATABASE_URL="${BASE_URL}/${copy}" node --test "$file" || failed=1
  if [ -z "${KEEP_TEST_DBS:-}" ]; then
    admin -c "drop database if exists ${copy} with (force)"
  fi
done
exit "$failed"
