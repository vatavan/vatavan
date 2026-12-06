#!/usr/bin/env bash
# Tests supabase/move/move_family.sql: a made-up family in a database built like a family's own site (the
# one-family schema: the first 50 migrations, as a self-hosted copy such as pbvrfamily.com has them) is moved into a
# shared database built from every migration. Made-up people only.
# Usage: tests/move/run_move_test.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
DIR=$(mktemp -d)
PORT=${PORT:-54331}
AS=()
if [ "$(id -u)" = 0 ]; then
  id pgrunner >/dev/null 2>&1 || useradd -M -r pgrunner
  chown pgrunner "$DIR"; chmod 755 "$DIR"; AS=(runuser -u pgrunner --)
fi
"${AS[@]}" "$BIN/initdb" -D "$DIR/db" -U postgres -A trust >/dev/null
"${AS[@]}" "$BIN/pg_ctl" -D "$DIR/db" -o "-p $PORT -k $DIR" -l "$DIR/log" -w start >/dev/null
trap '"${AS[@]}" "$BIN/pg_ctl" -D "$DIR/db" stop -m fast >/dev/null; rm -rf "$DIR"' EXIT
Q=(psql -h "$DIR" -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q -o /dev/null)

# the family's own database
"${Q[@]}" -d postgres -c 'create database src'
"${Q[@]}" -d src -f tests/supabase_stubs.sql
"${Q[@]}" -d src -f tests/move/stubs_extra.sql
for f in $(ls supabase/migrations/*.sql | head -50); do "${Q[@]}" -d src -f "$f"; done
"${Q[@]}" -d src -f tests/move/source_family.sql

# the shared database
grep -v '^create role' tests/supabase_stubs.sql | "${Q[@]}" -d postgres   # roles belong to the whole server, made once
"${Q[@]}" -d postgres -f tests/move/stubs_extra.sql
for f in supabase/migrations/*.sql; do "${Q[@]}" -d postgres -f "$f"; done
"${Q[@]}" -d postgres -c 'create extension dblink'
"${Q[@]}" -d postgres -c "create schema vault; create view vault.decrypted_secrets as select 'family_db'::text as name, 'host=$DIR port=$PORT dbname=src user=postgres'::text as decrypted_secret;"
"${Q[@]}" -d postgres -f supabase/move/move_family.sql
psql -h "$DIR" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -o /dev/null -f tests/move/check_move.sql 2>&1 | sed -E "s/^psql:[^ ]+ (NOTICE|ERROR):  /  /"
