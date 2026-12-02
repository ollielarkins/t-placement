#!/usr/bin/env bash
# Rebuilds a throwaway database from the migrations and runs the database tests.
# Needs a local Postgres 15+ and Node 20+. Set DATABASE_ADMIN_URL to a superuser connection
# (default: postgres://postgres@localhost:54322/postgres).
set -euo pipefail
cd "$(dirname "$0")/.."

ADMIN_URL="${DATABASE_ADMIN_URL:-postgres://postgres@localhost:54322/postgres}"
DB_NAME="${TEST_DB_NAME:-tplacement_test}"
TEST_URL="${ADMIN_URL%/*}/${DB_NAME}"

psql "$ADMIN_URL" -q -v ON_ERROR_STOP=1 -c "drop database if exists ${DB_NAME} with (force)" -c "create database ${DB_NAME}"
psql "$TEST_URL" -q -v ON_ERROR_STOP=1 -f tests/db/supabase-stub.sql
for migration in supabase/migrations/*.sql; do
  echo "Applying ${migration}"
  psql "$TEST_URL" -q -v ON_ERROR_STOP=1 -f "$migration"
done

DATABASE_URL="$TEST_URL" node --test tests/db/*.test.mjs
