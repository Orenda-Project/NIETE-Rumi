#!/usr/bin/env bash
# local-db.sh — test stacks must not exhaust the SHARED local Postgres (bd-q8wt5e.34).
# Incident 2026-11-30 (run parallel-20261130-105649): every stack's PostgREST had db-pool = 10; with ~9 stacks
# up the cluster (max_connections 100) answered "sorry, too many clients already" 89 times — 82 of 88 backends
# were idle PostgREST connections. The portal's /config took 46.7 s, a teacher could not sign in, and a stack
# whose PostgREST could not connect still came "up" (its root answered 503, which wait_http counted as alive).
#
# Hermetic: its own cluster on throwaway ports and a throwaway LOCAL_DB_HOME, a one-table fixture schema.
#   AC1  a test stack's PostgREST pool is 3 by default; LOCAL_DB_POOL overrides it.
#   AC2  measured: a stack's PostgREST holds at most pool + 1 (its LISTEN channel) connections, at idle and
#        under 40 concurrent requests.
#   AC3  a cluster without room for one more stack makes `up` fail at once (exit 11) and say why — no run
#        database is cloned, no PostgREST is left running.
# Needs: Postgres 17 (brew install postgresql@17 pgvector), postgrest.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LDB="$HERE/local-db.sh"
fails=0
t() { if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FAIL $1: want [$3] got [$2]"; fails=$((fails+1)); fi; }
le() { if [ "$2" -le "$3" ] 2>/dev/null; then echo "  ok  $1 ($2 <= $3)"; else echo "  FAIL $1: want <= $3 got [$2]"; fails=$((fails+1)); fi; }
has() { case "$2" in *"$3"*) t "$1" yes yes;; *) t "$1" "no: $(printf '%s' "$2" | tail -2 | tr '\n' ' ')" yes;; esac; }

tmp_root="$(mktemp -d)"; tmp="$tmp_root/path with spaces"; mkdir -p "$tmp"
export LOCAL_DB_HOME="$tmp/home" LOCAL_DB_PG_PORT=55632 LOCAL_DB_REST_PORT=55633 E2E_SUPABASE_PORT=55634
export LOCAL_DB_SCHEMA="$tmp/schema.sql" LOCAL_DB_SEED="$tmp/seed.sql" LOCAL_DB_ALLOW_NO_SEED=1
export LOCAL_DB_SEED_TABLES="$tmp/seed-tables.txt" LOCAL_DB_SEED_FILES="$tmp/seed-files.txt"
export LOCAL_DB_SEED_OVERRIDES="$tmp/seed-overrides.sql" LOCAL_DB_SEED_RELEASE="$tmp/no-release-pointer.txt"
export LOCAL_DB_SCHEMA_MIGRATIONS="$tmp/none.txt" LOCAL_DB_MIGRATION_DIRS="no-such-dir"
: > "$LOCAL_DB_SEED_OVERRIDES"; : > "$LOCAL_DB_SEED_TABLES"; : > "$LOCAL_DB_SEED_FILES"
cat > "$LOCAL_DB_SCHEMA" <<'SQL'
create table public.items (id serial primary key, label text not null);
grant all on public.items to service_role;
create function public.slow_count() returns integer language sql stable as $$ select count(*)::int from public.items, pg_sleep(0.3) $$;
grant execute on function public.slow_count() to service_role;
SQL
echo "insert into public.items(label) values ('seeded');" > "$LOCAL_DB_SEED"
PSQL17="$(ls -d /opt/homebrew/opt/postgresql@17/bin /usr/local/opt/postgresql@17/bin /usr/lib/postgresql/17/bin 2>/dev/null | head -1)/psql"
q() { "$PSQL17" -X -At -h 127.0.0.1 -p "$LOCAL_DB_PG_PORT" -U postgres -d postgres -c "$1" 2>/dev/null; }
rest_conns() { q "select count(*) from pg_stat_activity where datname='$1' and usename='authenticator'"; }
conf_pool() { sed -nE 's/^db-pool *= *([0-9]+).*/\1/p' "$1/postgrest.conf" 2>/dev/null; }
cleanup() { jobs -p | xargs kill 2>/dev/null; bash "$LDB" down "$tmp/run1" >/dev/null 2>&1; bash "$LDB" down "$tmp/run2" >/dev/null 2>&1
  bash "$LDB" down "$tmp/full" >/dev/null 2>&1; bash "$LDB" stop >/dev/null 2>&1; rm -rf "$tmp_root"; }
trap cleanup EXIT

# ---- AC1 + AC2: the default pool, measured
r1="$tmp/run1"
bash "$LDB" up "$r1" >"$tmp/up1.log" 2>&1; rc=$?
t "up exits 0" "$rc" "0"
[ "$rc" -eq 0 ] || tail -8 "$tmp/up1.log" | sed 's/^/      /'
t "AC1 a test stack's PostgREST pool is 3 by default" "$(conf_pool "$r1")" "3"
db1=$(cat "$r1/db.name" 2>/dev/null)
. "$r1/db.env" 2>/dev/null
key="${SUPABASE_SERVICE_ROLE_KEY:-}"
for i in $(seq 1 5); do curl -s -o /dev/null -H "apikey: $key" -H "authorization: Bearer $key" "http://127.0.0.1:$E2E_SUPABASE_PORT/rest/v1/items?select=id"; done
idle=$(rest_conns "$db1")
le "AC2 at idle the stack holds at most pool+1 connections" "${idle:-999}" 4
# 40 concurrent slow RPCs: PostgREST opens up to its pool, never more.
peak=0
for i in $(seq 1 40); do curl -s -o /dev/null -X POST -H "apikey: $key" -H "authorization: Bearer $key" -H 'content-type: application/json' -d '{}' \
  "http://127.0.0.1:$E2E_SUPABASE_PORT/rest/v1/rpc/slow_count" & done
for i in $(seq 1 15); do n=$(rest_conns "$db1"); [ "${n:-0}" -gt "$peak" ] && peak=$n; sleep 0.2; done
wait 2>/dev/null
le "AC2 under 40 concurrent requests the stack holds at most pool+1 connections" "$peak" 4
echo "      measured (pool 3): idle=$idle peak=$peak authenticator connections"
bash "$LDB" down "$r1" >/dev/null 2>&1

r2="$tmp/run2"
LOCAL_DB_POOL=7 bash "$LDB" up "$r2" >"$tmp/up2.log" 2>&1
t "AC1 LOCAL_DB_POOL overrides the pool" "$(conf_pool "$r2")" "7"
bash "$LDB" down "$r2" >/dev/null 2>&1

# ---- AC3: a cluster with no room left. Shrink it to 12 and hold 6 connections open.
q "alter system set max_connections = 12" >/dev/null
PGB="$(dirname "$PSQL17")"; "$PGB/pg_ctl" -D "$LOCAL_DB_HOME/pg17" restart -m fast -w >/dev/null 2>&1
# in a subshell: they end with the cluster (stop -m fast) or after 60 s, and leave no job-control noise
( for i in $(seq 1 6); do "$PSQL17" -X -At -h 127.0.0.1 -p "$LOCAL_DB_PG_PORT" -U postgres -d postgres -c "select pg_sleep(60)" >/dev/null 2>&1 & done )
for i in $(seq 1 25); do [ "$(q "select count(*) from pg_stat_activity where query like 'select pg_sleep(60)%'")" -ge 6 ] 2>/dev/null && break; sleep 0.2; done
before=$(q "select count(*) from pg_database where datname like 'run\_%'")
s0=$SECONDS
out=$(bash "$LDB" up "$tmp/full" 2>&1); rc=$?
t "AC3 up on a cluster with no room for a stack fails (exit 11)" "$rc" "11"
le "AC3 …at once, not after a hang (seconds)" "$((SECONDS - s0))" 10
has "AC3 …and says the shared cluster is out of connections" "$out" "free connections"
t "AC3 …no run database was cloned" "$(q "select count(*) from pg_database where datname like 'run\_%'")" "$before"
t "AC3 …no PostgREST left running" "$([ -f "$tmp/full/postgrest.pid" ] && kill -0 "$(cat "$tmp/full/postgrest.pid")" 2>/dev/null && echo running || echo none)" "none"

echo; if [ "$fails" -eq 0 ]; then echo "local-db-pool: all passed"; else echo "local-db-pool: $fails failed"; fi
exit $([ "$fails" -eq 0 ] && echo 0 || echo 1)
