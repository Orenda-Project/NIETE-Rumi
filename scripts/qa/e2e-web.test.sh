#!/usr/bin/env bash
# e2e-web.test.sh — the web lane's wiring, without a browser or a stack (bd-hnhlgn.5).
# The browser run itself is proved by `npm run e2e:web -- portal-login`; these pin what must hold
# on every laptop before that run can be trusted: it never touches the developer's own :4000 portal,
# it runs on made-up data with a per-run database, its row is one the ledger accepts, and every
# scenario in a web .feature has code (and no code drives a scenario the spec does not have).
set -uo pipefail
# Hooks run here must never write the real clone's QA ledger or push its notes (bd-amxdhg).
export QA_NOTES_OFF=1 QA_LEDGER="${TMPDIR:-/tmp}/qa-events.test.$$.jsonl"
# …nor read this machine's live slot claims: a plan must not depend on which runs happen to be up (W24 sets its own).
export E2E_SLOT_LOCK_DIR="${TMPDIR:-/tmp}/e2e-web-test-slots.$$"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SH="$ROOT/scripts/qa/e2e-web.sh"
PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); printf "  ok   %s\n" "$1"; }
no(){ FAIL=$((FAIL+1)); printf "  FAIL %s\n     %s\n" "$1" "${2:-}"; }
chk(){ if [ "$2" = "$3" ]; then ok "$1"; else no "$1" "expected [$3] got [$2]"; fi; }
echo "e2e-web"

[ -f "$SH" ] && ok "W0 scripts/qa/e2e-web.sh exists" || no "W0 scripts/qa/e2e-web.sh exists"

# W1 — a feature with no driver is refused by name, before anything starts.
out=$(bash "$SH" no-such-feature --print-plan 2>&1); rc=$?
chk "W1 unknown feature exits 2" "$rc" "2"
case "$out" in *portal-login*) ok "W1b the refusal lists the features that exist";; *) no "W1b lists known features" "$out";; esac

# W2 — the plan: own ports (never the developer's :4000), demo data, a run dir per run.
plan=$(bash "$SH" portal-login --slot 3 --print-plan 2>&1)
port=$(printf '%s\n' "$plan" | sed -nE 's/^PORTAL_PORT=//p')
chk "W2 slot 3 portal port" "$port" "4103"
[ -n "$port" ] && [ "$port" != 4000 ] && ok "W2b never :4000" || no "W2b never :4000" "$port"
chk "W2c slot 3 mock port follows run-suite's slot rule" "$(printf '%s\n' "$plan" | sed -nE 's/^MOCK_PORT=//p')" "4013"
chk "W2d demo data by default" "$(printf '%s\n' "$plan" | sed -nE 's/^DATA=//p')" "demo"
run_dir=$(printf '%s\n' "$plan" | sed -nE 's/^RUN_DIR=//p')
case "$run_dir" in "$HOME/.cache/niete-e2e-web/"*-portal-login) ok "W2e per-run dir under ~/.cache/niete-e2e-web";;
  *) no "W2e per-run dir" "$run_dir";; esac
chk "W2f DATA=sandbox is honoured when asked" \
    "$(DATA=sandbox bash "$SH" portal-login --print-plan 2>&1 | sed -nE 's/^DATA=//p')" "sandbox"

# W3 — the row the run appends is one ledger.validate_run accepts, with the web lane's identity.
res=$(mktemp); cat >"$res" <<'JSON'
{"feature":"portal-login","duration_ms":4200,"results":[
 {"id":"PL01","status":"PASS"},{"id":"PL02","status":"FAIL","error":"x"},{"id":"PL03","status":"BLOCKED","reason":"y"}]}
JSON
row=$(bash "$SH" --row-from "$res" --run-id 20261013-0000-portal-login --commit abc123 2>&1)
probs=$(printf '%s' "$row" | python3 -c "
import json,sys; sys.path.insert(0,'$ROOT/.claude/qa/engine/bin'); import ledger
r=json.load(sys.stdin); print(';'.join(ledger.validate_run(r)) or 'valid')" 2>&1)
chk "W3 row passes ledger.validate_run" "$probs" "valid"
fields=$(printf '%s' "$row" | python3 -c "
import json,sys; r=json.load(sys.stdin); s=r['summary']
print(r['surface'],r['method'],r['env'],r['status'],s['total'],s['passed'],s['failed'],s['blocked'],r['commit_sha'])" 2>&1)
chk "W3b surface/method/env/status/counts/commit" "$fields" "web browser local CRITICAL 3 1 1 1 abc123"
rm -f "$res"

# W3c — the row carries the run's data checks (data E2E, bd-5b3u70.16), summed by the engine's ledger_row.py the same
#       way as a mock lane row, so the QA dashboard counts portal data checks too. No data part: no `data` field.
res=$(mktemp); cat >"$res" <<'JSON'
{"feature":"teacher-classes","duration_ms":4200,"results":[
 {"id":"TK04","status":"PASS","evidence":{"data":{"ok":true,"data":"checked"}}},
 {"id":"TK06","status":"FAIL","error":"x","evidence":{"data":{"ok":false,"data":"checked"}}},
 {"id":"TK07","status":"PASS","evidence":{"data":{"ok":true,"data":"NOT CHECKED: shared"}}},
 {"id":"TK03","status":"PASS","evidence":{"classId":"c"}}]}
JSON
chk "W3c the row's data summary" \
    "$(bash "$SH" --row-from "$res" --run-id 20261126-0000-teacher-classes --commit abc123 2>&1 | python3 -c "import json,sys; print(json.dumps(json.load(sys.stdin).get('data'), sort_keys=True))")" \
    '{"checked": 1, "error": 0, "failed": 1, "not_checked": 1, "scenarios": 3}'
printf '%s' '{"feature":"portal-login","duration_ms":1,"results":[{"id":"PL01","status":"PASS"}]}' >"$res"
chk "W3d a run with no data part has no data field" \
    "$(bash "$SH" --row-from "$res" --run-id 20261126-0001-portal-login --commit abc123 2>&1 | python3 -c "import json,sys; print('data' in json.load(sys.stdin))")" "False"
rm -f "$res"
# W3e (a failed scenario keeps its data part) is in .claude/qa/web/test_data_api.js.

# W4 — spec ↔ code parity: every scenario ID in the .feature has code, and no code drives an ID the spec lacks.
ids_spec=$(grep -oE '@PL[0-9]+' "$ROOT/tests/features/web/portal-login.feature" 2>/dev/null | tr -d @ | sort -u | tr '\n' ' ')
ids_code=$(node -e "console.log(require('$ROOT/.claude/qa/web/features/portal-login.cjs').scenarios.map(s=>s.id).sort().join(' ')+' ')" 2>/dev/null)
[ -n "$ids_spec" ] && ok "W4 portal-login.feature has tagged scenarios" || no "W4 portal-login.feature has tagged scenarios"
chk "W4b every spec scenario has code and vice versa" "$ids_code" "$ids_spec"

# W6 — the browser opens the portal the way a person does: localhost, not 127.0.0.1 (a different site to the
#      browser — separate cookies — and not the address dev-portal.sh prints).
chk "W6 base URL is localhost on the slot's portal port" \
    "$(printf '%s\n' "$plan" | sed -nE 's/^BASE_URL=//p')" "http://localhost:4103"

# W7 — --headed is for a person watching. A run started by a commit or in CI is ALWAYS headless.
chk "W7 manual --headed opens a window" \
    "$(bash "$SH" portal-login --headed --print-plan 2>&1 | sed -nE 's/^HEADED=//p')" "1"
chk "W7b plain run is headless" \
    "$(bash "$SH" portal-login --print-plan 2>&1 | sed -nE 's/^HEADED=//p')" "0"
chk "W7c a commit-triggered run ignores --headed" \
    "$(E2E_TRIGGER=commit bash "$SH" portal-login --headed --print-plan 2>&1 | sed -nE 's/^HEADED=//p')" "0"
chk "W7d CI ignores --headed" \
    "$(CI=true bash "$SH" portal-login --headed --print-plan 2>&1 | sed -nE 's/^HEADED=//p')" "0"
chk "W7e WEB_HEADED=1 in the environment cannot sneak a window into a commit run" \
    "$(E2E_TRIGGER=commit WEB_HEADED=1 bash "$SH" portal-login --print-plan 2>&1 | sed -nE 's/^HEADED=//p')" "0"

# W8 — the WhatsApp half of a round-trip scenario talks to THIS run's mock WhatsApp, on the slot's mock port.
chk "W8 mock WhatsApp URL is the slot's mock port" \
    "$(printf '%s\n' "$plan" | sed -nE 's/^MOCK_URL=//p')" "http://127.0.0.1:4013"
# W9 — the local bot's links point at THIS stack's portal (dev-portal.sh), not the Vite dev port in local-lane.env.
# The port is the run's own (portal_port: its portal/.env, else PORTAL_PORT) since bd-i56c2u, so a refresh keeps it;
# scripts/dev-portal.test.sh R4b proves the value the bot is actually restarted with.
grep -q 'PORTAL_URL=http://localhost:\$port' "$ROOT/scripts/dev-portal.sh" \
  && ok "W9 dev-portal.sh gives the bot PORTAL_URL=http://localhost:\$PORTAL_PORT" \
  || no "W9 dev-portal.sh gives the bot PORTAL_URL=http://localhost:\$PORTAL_PORT"

# W10 — EVERY web driver has its spec, and the two name the same scenarios (bd-hnhlgn.8).
for drv in "$ROOT"/.claude/qa/web/features/*.cjs; do
  f=$(basename "$drv" .cjs); spec="$ROOT/tests/features/web/$f.feature"
  if [ ! -f "$spec" ]; then no "W10 $f has tests/features/web/$f.feature"; continue; fi
  # every @ID (letters then digits: TL01, LDR07, GOAL20) of the spec (bd-q8wt5e.6.6). The driver must drive every one that is
  # not @obsolete, and may drive an @obsolete one (it is still reported), but nothing the spec does not name.
  s_ids=$(grep -oE '^\s*@[A-Z]+[0-9]+' "$spec" | tr -d ' @' | LC_ALL=C sort -u | tr '\n' ' ')
  live_ids=$(grep -E '^\s*@[A-Z]+[0-9]+' "$spec" | grep -v '@obsolete' | grep -oE '^\s*@[A-Z]+[0-9]+' | tr -d ' @' | LC_ALL=C sort -u | tr '\n' ' ')
  c_ids=$(node -e "console.log(require('$drv').scenarios.map(s=>s.id).sort().join(' ')+' ')" 2>/dev/null)
  extra=$(comm -13 <(tr ' ' '\n' <<<"$s_ids" | LC_ALL=C sort -u) <(tr ' ' '\n' <<<"$c_ids" | LC_ALL=C sort -u) | tr '\n' ' ' | xargs)
  missing=$(comm -23 <(tr ' ' '\n' <<<"$live_ids" | LC_ALL=C sort -u) <(tr ' ' '\n' <<<"$c_ids" | LC_ALL=C sort -u) | tr '\n' ' ' | xargs)
  [ -n "$s_ids" ] && [ -z "$extra" ] && [ -z "$missing" ] && ok "W10 $f: spec and driver name the same scenarios" \
    || no "W10 $f: spec and driver name the same scenarios" "driver runs, spec lacks [$extra] · spec has, driver lacks [$missing]"
done
# W10c — web-quiz-child-page's TABLE is exactly what its table.py makes from the spec: ids in spec order, titles verbatim
#        (a title with double quotes came out single-quoted, and an id behind other tags was missed; bd-kbo9h0.31.27).
wq_tab=$(python3 "$ROOT/.claude/qa/web/features/web-quiz-child-page/table.py" --check 2>&1) && ok "W10c web-quiz-child-page TABLE matches its spec" \
  || no "W10c web-quiz-child-page TABLE matches its spec" "$wq_tab"
# W11 — the portal is covered area by area: at least these drivers exist.
for f in portal-login portal-smoke teacher-home teacher-lessons teacher-coaching teacher-training teacher-classes teacher-assessment coach-portal leader-portal portal-account user-management schools-analytics web-quiz-child-page; do
  [ -f "$ROOT/.claude/qa/web/features/$f.cjs" ] && ok "W11 driver $f" || no "W11 driver $f"
done

# W12 — PARALLEL (bd-hnhlgn.13): several features at once, each in its own slot (own ports, own run dir).
pp=$(bash "$SH" portal-login,teacher-lessons,coach-portal --parallel --print-plan 2>&1)
chk "W12 one plan per feature" "$(printf '%s\n' "$pp" | grep -c '^FEATURE=')" "3"
chk "W12b three different portal ports" "$(printf '%s\n' "$pp" | sed -nE 's/^PORTAL_PORT=//p' | sort -u | wc -l | tr -d ' ')" "3"
chk "W12c three different run dirs" "$(printf '%s\n' "$pp" | sed -nE 's/^RUN_DIR=//p' | sort -u | wc -l | tr -d ' ')" "3"
printf '%s\n' "$pp" | sed -nE 's/^PORTAL_PORT=//p' | grep -qx 4000 && no "W12d never :4000" || ok "W12d never :4000"
chk "W12e at most E2E_WEB_PARALLEL at once" "$(E2E_WEB_PARALLEL=2 bash "$SH" portal-login,teacher-lessons,coach-portal --parallel --print-plan 2>&1 | sed -nE 's/^PARALLEL=//p' | head -1)" "2"
# W13 — per-feature scenarios in one call, the run-suite form: feature=ID,ID;feature=ID
po=$(bash "$SH" portal-login,teacher-lessons --parallel --only "portal-login=PL03,PL06;teacher-lessons=TL02" --print-plan 2>&1)
chk "W13 portal-login gets its own ids" "$(printf '%s\n' "$po" | awk '/^FEATURE=portal-login/{f=1} f&&/^ONLY=/{print;exit}')" "ONLY=PL03,PL06"
chk "W13b teacher-lessons gets its own ids" "$(printf '%s\n' "$po" | awk '/^FEATURE=teacher-lessons/{f=1} f&&/^ONLY=/{print;exit}')" "ONLY=TL02"
# W14 — an unknown feature anywhere in the list is refused before anything starts
bash "$SH" portal-login,nope --parallel --print-plan >/dev/null 2>&1; chk "W14 unknown feature in a list exits 2" "$?" "2"

# W15 — a test stack keeps its portal DB pool small: four parallel stacks at the default 20 exhausted the local
#       Postgres (max_connections 100: "sorry, too many clients already") and failed a scenario's set-up SQL.
chk "W15 test runs cap the portal's DB pool" "$(bash "$SH" portal-login --print-plan 2>&1 | sed -nE 's/^DB_POOL_SIZE=//p')" "5"
grep -q "too many clients" "$ROOT/.claude/qa/web/web-runner.cjs" && ok "W15b set-up SQL retries a full connection table" \
  || no "W15b set-up SQL retries a full connection table"

# W20 — a test stack's portal reads app switches fresh: the dashboard caches each app_settings row 30 s in-process
#       (dashboard/lib/feature-flags.js FLAG_CACHE_TTL_MS), and a driver sets a switch by SQL then acts at once — a
#       cached portal served the previous value (TH03-TH08, PS02, PL10, FB06 failed on it). 0 turns the cache off.
chk "W20 test runs turn the portal's flag cache off" "$(bash "$SH" portal-login --print-plan 2>&1 | sed -nE 's/^FLAG_CACHE_TTL_MS=//p')" "0"
chk "W20b a developer's own FLAG_CACHE_TTL_MS does not leak into a test run" \
    "$(FLAG_CACHE_TTL_MS=30000 bash "$SH" portal-login --print-plan 2>&1 | sed -nE 's/^FLAG_CACHE_TTL_MS=//p')" "0"

# W30 — the test portal's telemetry stays on the laptop and is readable (bd-kbo9h0.31.15): telemetry-capture.cjs is
# preloaded from the run dir and the Axiom ingest lands in <run>/portal-telemetry.ndjson (WQ184 reads it).
plan30=$(bash "$SH" portal-login --print-plan 2>&1); rd30=$(printf '%s\n' "$plan30" | sed -nE 's/^RUN_DIR=//p')
chk "W30 the portal preloads the telemetry shim from its run dir" "$(printf '%s\n' "$plan30" | sed -nE 's/^NODE_OPTIONS=//p')" "--require=$rd30/telemetry-capture.cjs"
chk "W30b its events go to the run's capture file" "$(printf '%s\n' "$plan30" | sed -nE 's/^TELEMETRY_CAPTURE_FILE=//p')" "$rd30/portal-telemetry.ndjson"
[ -f "$ROOT/.claude/qa/web/telemetry-capture.cjs" ] && ok "W30c the shim exists" || no "W30c the shim exists"
# W21 — the login's "Register on WhatsApp" needs this deployment's bot number (app-login.routes.js botNumber: 10+
#       digits); a test stack gets a fictional 555-01xx number, never a real one.
chk "W21 test runs give the portal a fictional bot number" "$(bash "$SH" portal-login --print-plan 2>&1 | sed -nE 's/^WHATSAPP_BOT_NUMBER=//p')" "15550100000"
# W29 — the quiz's own address (web-quiz-canonical.js): the portal as a person opens it (BASE_URL, localhost), so the same
#       server asked as 127.0.0.1 is "the platform's default domain" and its child pages answer 301 (WQ170).
plan29=$(bash "$SH" portal-login --slot 7 --print-plan 2>&1)
chk "W29 the portal's canonical quiz address is its own localhost URL" "$(printf '%s\n' "$plan29" | sed -nE 's/^WEB_QUIZ_BASE_URL=//p')" "$(printf '%s\n' "$plan29" | sed -nE 's/^BASE_URL=//p')"

# W13 — /e2e-web, the portal's /e2e-mock: no feature runs the fallback, `all` runs every web feature at once.
chk "W13 no feature → portal-smoke (the fallback)" \
    "$(bash "$SH" --print-plan 2>&1 | sed -nE 's/^FEATURE=//p')" "portal-smoke"
nfeat=$(ls "$ROOT/.claude/qa/web/features/"*.cjs | wc -l | tr -d ' ')
pa=$(bash "$SH" all --print-plan 2>&1)
chk "W13b all → every web feature planned" "$(printf '%s\n' "$pa" | sed -nE 's/^FEATURE=//p' | sort -u | grep -c .)" "$nfeat"
chk "W13c all runs in parallel" "$(printf '%s\n' "$pa" | grep -c '^PARALLEL=')" "1"
chk "W13d all keeps --only per feature" \
    "$(bash "$SH" all --only 'portal-login=PL01' --print-plan 2>&1 | sed -nE 's/^ONLY=(.+)$/\1/p')" "PL01"
CMD="$ROOT/.claude/commands/e2e-web.md"
grep -q 'bash scripts/qa/e2e-web.sh \$ARGUMENTS' "$CMD" 2>/dev/null && ok "W13e /e2e-web command runs e2e-web.sh with its arguments" \
  || no "W13e /e2e-web command" "missing or not wired: $CMD"

# W16 — the row a run appends is COMMITTED on the branch being tested (operator, 15 Oct: "you need to commit that file
# as well automatically"): only runs.jsonl, never on main/staging/sandbox/develop or a detached HEAD, never pushed,
# other changes left alone, and E2E_NO_COMMIT=1 turns it off. .claude/qa/engine/bin/commit-ledger-row.sh does it.
CLR="$ROOT/.claude/qa/engine/bin/commit-ledger-row.sh"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkrepo(){ local d="$T/$1"; mkdir -p "$d/.claude/qa/ledgers"; git -C "$d" init -q -b "$2"; git -C "$d" config user.email t@t; git -C "$d" config user.name t
  echo '{"run_id":"old"}' > "$d/.claude/qa/ledgers/runs.jsonl"; echo a > "$d/other.txt"; git -C "$d" add -A; git -C "$d" commit -q -m base; echo "$d"; }
R=$(mkrepo feat bd-x1-123); echo '{"run_id":"new"}' >> "$R/.claude/qa/ledgers/runs.jsonl"; echo b >> "$R/other.txt"; git -C "$R" add other.txt
out=$(bash "$CLR" "$R" "teacher-coaching HEALTHY 4/4 (run-1)" 2>&1); rc=$?
chk "W16 a feature branch: the row is committed" "$rc" "0"
chk "W16b the commit holds ONLY runs.jsonl" "$(git -C "$R" show --name-only --format= HEAD)" ".claude/qa/ledgers/runs.jsonl"
case "$(git -C "$R" log -1 --format=%s)" in *teacher-coaching*HEALTHY*4/4*) ok "W16c the message names feature, status, count";; *) no "W16c message" "$(git -C "$R" log -1 --format=%s)";; esac
chk "W16d the other staged change is left staged" "$(git -C "$R" diff --cached --name-only)" "other.txt"
R=$(mkrepo shared sandbox); echo '{"run_id":"new"}' >> "$R/.claude/qa/ledgers/runs.jsonl"
out=$(bash "$CLR" "$R" "x" 2>&1)
chk "W16e sandbox: nothing committed" "$(git -C "$R" rev-list --count HEAD)" "1"
case "$out" in *sandbox*) ok "W16f says why it did not commit";; *) no "W16f says why" "$out";; esac
R=$(mkrepo off bd-x2-1); echo '{"run_id":"new"}' >> "$R/.claude/qa/ledgers/runs.jsonl"
E2E_NO_COMMIT=1 bash "$CLR" "$R" "x" >/dev/null 2>&1
chk "W16g E2E_NO_COMMIT=1: nothing committed" "$(git -C "$R" rev-list --count HEAD)" "1"
R=$(mkrepo clean bd-x3-1)
bash "$CLR" "$R" "x" >/dev/null 2>&1
chk "W16h no new row: no empty commit" "$(git -C "$R" rev-list --count HEAD)" "1"
grep -q 'commit-ledger-row.sh' "$SH" && ok "W16i e2e-web.sh calls it after the row is appended" || no "W16i e2e-web.sh calls commit-ledger-row.sh"

# W17 — a PARALLEL run is ONE run: one ledger commit for every feature's row (not one per child), and one run id
# shared by its rows — the mock lane's rule (run-suite.sh: children commit-off, the parent commits once).
pp=$(bash "$SH" portal-login,teacher-lessons,coach-portal --parallel --print-plan 2>&1)
chk "W17 every parallel child has its own ledger commit OFF" "$(printf '%s\n' "$pp" | grep -c '^LEDGER_COMMIT=off$')" "3"
chk "W17b the parent commits the rows once" "$(printf '%s\n' "$pp" | grep -c '^PARALLEL_LEDGER_COMMIT=once$')" "1"
prefixes=$(printf '%s\n' "$pp" | sed -nE 's#^RUN_DIR=.*/(.*)-(portal-login|teacher-lessons|coach-portal)$#\1#p' | sort -u)
chk "W17c one run id shared by the children" "$(printf '%s\n' "$prefixes" | grep -c .)" "1"
case "$prefixes" in parallel-*) ok "W17d the shared id names the parallel run";; *) no "W17d shared id" "$prefixes";; esac
chk "W17e a single run still commits its own row" "$(bash "$SH" portal-login --print-plan 2>&1 | sed -nE 's/^LEDGER_COMMIT=//p')" "on"
chk "W17f --run-id is honoured" "$(bash "$SH" portal-login --run-id my-run-portal-login --print-plan 2>&1 | sed -nE 's#^RUN_DIR=.*/##p')" "my-run-portal-login"
# the real (non-plan) path: the same child flags as the plan, and exactly one parent commit after the wait loop
grep -qE '^ +E2E_NO_COMMIT=1 (E2E_SLOT_CLAIMED=1 )?bash "\$0" "\$f" --slot "\$s" --run-id' "$SH" && ok "W17g real children start commit-off with the shared run id" \
  || no "W17g real child launch" "$(grep -n 'bash "\$0" "\$f" --slot "\$s"' "$SH")"
chk "W17h commit-ledger-row.sh is called twice in all: the single-run record + the parallel parent" \
    "$(grep -c 'bash "\$REPO/.claude/qa/engine/bin/commit-ledger-row.sh"' "$SH")" "2"

# W18 — SHARDS (bd-a7upa5): a long feature runs as several children side by side, each a contiguous slice of its
# scenarios in run order. web-quiz-child-page (261 scenarios) took 3h59m of a 4h03m `all` in ONE slot; E2E_WEB_SHARDS
# (default web-quiz-child-page=4) splits it. A shard is its own stack: own slot, ports, run dir and database.
chk "W18 --shard k/n reaches the run" "$(bash "$SH" portal-login --shard 2/4 --print-plan 2>&1 | sed -nE 's/^SHARD=//p')" "2/4"
bash "$SH" portal-login --shard 5/4 --print-plan >/dev/null 2>&1; chk "W18b a shard past n is refused" "$?" "2"
bash "$SH" portal-login --shard x --print-plan >/dev/null 2>&1; chk "W18c a malformed shard is refused" "$?" "2"
chk "W18d all: web-quiz-child-page runs as 4 shards" \
    "$(printf '%s\n' "$pa" | awk '/^FEATURE=/{f=$0} /^SHARD=/{if (f=="FEATURE=web-quiz-child-page") print $0}' | tr '\n' ' ')" \
    "SHARD=1/4 SHARD=2/4 SHARD=3/4 SHARD=4/4 "
chk "W18e all: no other feature is sharded" \
    "$(printf '%s\n' "$pa" | awk '/^FEATURE=/{f=$0} /^SHARD=./{if (f!="FEATURE=web-quiz-child-page") print f}' | grep -c .)" "0"
chk "W18f all: the shards start first (longest work first)" \
    "$(printf '%s\n' "$pa" | sed -nE 's/^FEATURE=//p' | head -4 | sort -u)" "web-quiz-child-page"
chk "W18g all: every shard has its own run dir" \
    "$(printf '%s\n' "$pa" | sed -nE 's#^RUN_DIR=.*/(.*)$#\1#p' | sort -u | grep -c .)" "$((nfeat + 3))"
chk "W18h E2E_WEB_SHARDS=web-quiz-child-page=1 turns sharding off" \
    "$(E2E_WEB_SHARDS='web-quiz-child-page=1' bash "$SH" all --print-plan 2>&1 | grep -c '^FEATURE=web-quiz-child-page$')" "1"
chk "W18i E2E_WEB_SHARDS shards any feature" \
    "$(E2E_WEB_SHARDS='portal-login=2' bash "$SH" portal-login,teacher-lessons --print-plan 2>&1 | grep -c '^FEATURE=')" "3"
chk "W18j a sharded feature on its own runs its shards in parallel" \
    "$(bash "$SH" web-quiz-child-page --print-plan 2>&1 | sed -nE 's/^SHARD=(.+)$/\1/p' | tr '\n' ' ')" "1/4 2/4 3/4 4/4 "
chk "W18k --only is a short run: not sharded" \
    "$(bash "$SH" web-quiz-child-page --only WQ01,WQ02 --print-plan 2>&1 | grep -c '^FEATURE=')" "1"
chk "W18l --slot pins one run: not sharded" \
    "$(bash "$SH" web-quiz-child-page --slot 6 --print-plan 2>&1 | grep -c '^FEATURE=')" "1"
# the runner's own slice: the shards cover every scenario exactly once, in run order, sizes within one of each other
cover=$(cd "$ROOT" && node -e "
const { pick } = require('./.claude/qa/web/web-runner.cjs');
const all = require('./.claude/qa/web/features/web-quiz-child-page.cjs').scenarios;
const parts = [1,2,3,4].map((k) => pick(all, [], k + '/4'));
const ids = parts.flat().map((s) => s.id), sizes = parts.map((p) => p.length);
const inOrder = ids.join() === all.map((s) => s.id).join();
console.log(inOrder && Math.max(...sizes) - Math.min(...sizes) <= 1 ? 'covered' : 'bad ' + sizes);
" 2>&1)
chk "W18m the 4 shards cover every scenario once, in order, evenly" "$cover" "covered"
chk "W18n --only then --shard: the slice is of the picked ids" \
    "$(cd "$ROOT" && node -e "const {pick}=require('./.claude/qa/web/web-runner.cjs');const a=['A','B','C','D','E'].map(id=>({id}));console.log(pick(a,['B','C','D'],'2/2').map(s=>s.id).join())" 2>&1)" "C,D"

# W19 — a run-wide set-up belongs to the RUN, not to one scenario (bd-a7upa5): a shard is its own database, so a
# schema patch applied inside the first scenario that needs it never reaches a shard without that scenario. The
# challenge runs' provenance columns were patched in WQ1xx only; shards 3 and 4 then served /c/ and /ch/ as 503
# (WQ207, WQ223, WQ227). A feature exports before(ctx); the runner calls it once, before any scenario.
chk "W19 the runner calls a feature's before(ctx) once, before the scenarios" \
    "$(cd "$ROOT" && node -e "
const { runBefore } = require('./.claude/qa/web/web-runner.cjs');
const seen = []; const mod = { before: async (ctx) => { seen.push(ctx.tag); } };
runBefore(mod, { tag: 'run' }).then(() => runBefore({}, { tag: 'none' })).then(() => console.log(seen.join(',')));
" 2>&1)" "run"
chk "W19b web-quiz-child-page's before(ctx) adds the challenge runs' provenance columns" \
    "$(cd "$ROOT" && node -e "
const mod = require('./.claude/qa/web/features/web-quiz-child-page.cjs');
const sqls = []; const ctx = { sql: async (t) => { sqls.push(t); return ''; } };
Promise.resolve(typeof mod.before === 'function' && mod.before(ctx)).then(() =>
  console.log(sqls.some((t) => /ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS/.test(t)) ? 'patched' : 'not patched'));
" 2>&1)" "patched"

# W22 — a failed run keeps its stack's server logs (bd-q8wt5e.21.1): teardown rm -rf'd the run dir, so a scenario that hit a
#       portal 500 under load left only the browser's status code (TH03, parallel-20261127-122650). On a failure the logs
#       (portal.log, bot.log, worker.log, the db/ logs …) are copied into the evidence dir first; a passing run keeps none.
LR=$(mktemp -d); mkdir -p "$LR/run/db" "$LR/run/portal"
echo "portal says 500" > "$LR/run/portal.log"; echo bot > "$LR/run/bot.log"; echo worker > "$LR/run/worker.log"
echo rest > "$LR/run/db/postgrest.log"; echo SECRET=1 > "$LR/run/portal/.env"; echo key > "$LR/run/internal-key"
bash "$SH" --save-logs "$LR/run" "$LR/ev-fail" 1 >/dev/null 2>&1
chk "W22 a failed run keeps portal.log in its evidence" "$(cat "$LR/ev-fail/server-logs/portal.log" 2>/dev/null)" "portal says 500"
chk "W22b and the bot, worker and db logs" \
    "$(cd "$LR/ev-fail/server-logs" 2>/dev/null && ls bot.log worker.log db/postgrest.log 2>/dev/null | tr '\n' ' ')" "bot.log db/postgrest.log worker.log "
chk "W22c never the run's secrets (portal/.env, internal-key)" \
    "$(ls "$LR/ev-fail/server-logs/portal/.env" "$LR/ev-fail/server-logs/internal-key" 2>/dev/null | grep -c .)" "0"
bash "$SH" --save-logs "$LR/run" "$LR/ev-pass" 0 >/dev/null 2>&1
chk "W22d a passing run keeps no server logs" "$([ -d "$LR/ev-pass/server-logs" ] && echo kept || echo none)" "none"
rm -rf "$LR"
# the real teardown saves the logs BEFORE it removes the run dir
chk "W22e teardown saves the logs before rm -rf of the run dir" \
    "$(awk '/^# --- down/{d=1} d&&/save_logs /{s=NR} d&&/rm -rf "\$RUN_DIR"/{r=NR} END{print (s && r && s<r) ? "before" : "missing"}' "$SH")" "before"

# W23 — a parallel run builds the portal ONCE (bd-q8wt5e.21.2): with portal/ dirty each child's freshness stamp was
#       "dirty-<now>", never the parent's, so every child rebuilt at once and npm ci in one portal/node_modules clashed
#       (ENOTEMPTY, then "vite: command not found": parallel-20261127-141022). The parent hands its stamp down; a child
#       given it never rebuilds.
pp=$(bash "$SH" portal-login,teacher-lessons,coach-portal --parallel --print-plan 2>&1)
chk "W23 no parallel child rebuilds the portal" "$(printf '%s\n' "$pp" | grep -c '^PORTAL_REBUILD=0$')" "3"
chk "W23b a child handed the parent's build stamp does not rebuild" \
    "$(E2E_WEB_PORTAL_TREE=dirty-1 bash "$SH" portal-login --print-plan 2>&1 | sed -nE 's/^PORTAL_REBUILD=//p')" "0"
chk "W23c a single run on its own still checks freshness" \
    "$(bash "$SH" portal-login --print-plan 2>&1 | grep -c '^PORTAL_REBUILD=[01]$')" "1"

# W24 — a web slot is CLAIMED machine-wide, in the lock dir the mock lane uses (bd-q8wt5e.21.3). The two lanes share one
#       slot -> port rule, but the web lane only probed ports, and a stack listens on nothing for its first ~3 min. A mock
#       run (run-suite.sh --parallel) took slot 6 while a web shard was booting there, found the web bot on :3106
#       ("refusing to drive"), and its `down` killed every listener on the slot's ports: the web stack's bot, worker,
#       mock, file store and Redis (parallel-20261130-100850-web-quiz-child-page-3of4: portal 502s from then on).
SL=$(mktemp -d); sleep 600 </dev/null >/dev/null 2>&1 & HOLDER=$!
mkdir -p "$SL/slot-5"; echo "$HOLDER" > "$SL/slot-5/pid"
out=$(E2E_SLOT_LOCK_DIR="$SL" bash "$SH" portal-login --slot 5 --print-plan 2>&1); rc=$?
chk "W24 a slot another live run has claimed is refused" "$rc" "2"
case "$out" in *"claimed"*"$HOLDER"*) ok "W24b the refusal names the holder";; *) no "W24b names the holder" "$out";; esac
mkdir -p "$SL/slot-6"; echo 999999 > "$SL/slot-6/pid"
chk "W24c a stale claim (dead pid) does not block" \
    "$(E2E_SLOT_LOCK_DIR="$SL" bash "$SH" portal-login --slot 6 --print-plan 2>&1 | sed -nE 's/^PORTAL_PORT=//p')" "4106"
chk "W24d the lock dir is run-suite.sh's" "$(env -u E2E_SLOT_LOCK_DIR TMPDIR=/x bash "$SH" portal-login --slot 6 --print-plan 2>&1 | sed -nE 's/^SLOT_LOCK=//p')" "/x/e2e-mock-slots/slot-6"
kill "$HOLDER" 2>/dev/null; rm -rf "$SL"
grep -qE 'slot_claim "\$SLOT"' "$SH" && ok "W24e a single run claims its slot before the stack starts" || no "W24e single run claims its slot"
grep -qE 'slot_claim "\$n"' "$SH" && grep -qE 'echo "\$!" > "\$SLOT_LOCKS/slot-\$s/pid"' "$SH" \
  && ok "W24f the parallel parent claims each child's slot, then hands it the child's pid" || no "W24f parallel parent claims child slots"

# W28 — a claim with no pid yet is held for its first 60 s and stale after, whichever stat the machine has (bd-heepj1).
#       slot_held read the claim's age as $(stat -f %m d || stat -c %Y d || echo 0). GNU stat (Linux) reads -f as
#       --file-system: it prints a block about the file system and then fails, so the fallback's number was appended to
#       that block and the run died under set -u ("File: unbound variable") at any claim with no pid: a parallel
#       parent's before its child's pid is written, or one left by a parent that died. The engine's copies of the line
#       died the same way (bd-e0bdtk.2). The two stand-ins answer only the forms the old and new code ask, as the
#       engine's tests/stat-dialects.sh does (written here because a linked engine older than 2.11.1 lacks it), so a
#       Mac catches the old form too. "machine" is this machine's own stat.
SD=$(mktemp -d); mkdir -p "$SD/gnu" "$SD/bsd"
cat > "$SD/gnu/stat" <<'GNU'
#!/bin/sh
# GNU coreutils: -c FORMAT; -f is --file-system and takes no format, so '%m' is read as a file that does not exist
case "$1" in
  -c) [ "$2" = %Y ] || exit 2; [ -e "$3" ] || { echo "stat: cannot statx '$3': No such file or directory" >&2; exit 1; }
      exec python3 -c 'import os, sys; print(int(os.lstat(sys.argv[1]).st_mtime))' "$3" ;;
  -f) shift; rc=0
      for f in "$@"; do
        if [ -e "$f" ]; then printf '  File: "%s"\n    ID: 0        Namelen: 255     Type: ext2/ext3\n' "$f"
        else echo "stat: cannot read file system information for '$f': No such file or directory" >&2; rc=1; fi
      done; exit "$rc" ;;
  *) exit 2 ;;
esac
GNU
cat > "$SD/bsd/stat" <<'BSD'
#!/bin/sh
# BSD/macOS: -f FORMAT; there is no -c
case "$1" in
  -f) [ "$2" = %m ] || exit 2; [ -e "$3" ] || { echo "stat: $3: stat: No such file or directory" >&2; exit 1; }
      exec python3 -c 'import os, sys; print(int(os.lstat(sys.argv[1]).st_mtime))' "$3" ;;
  -c) echo "stat: illegal option -- c" >&2
      echo "usage: stat [-FLnq] [-f format | -l | -r | -s | -x] [-t timefmt] [file ...]" >&2; exit 1 ;;
  *) exit 2 ;;
esac
BSD
chmod +x "$SD/gnu/stat" "$SD/bsd/stat"
for dialect in machine gnu bsd; do
  P="$PATH"; [ "$dialect" = machine ] || P="$SD/$dialect:$PATH"
  SL=$(mktemp -d); mkdir -p "$SL/slot-5" "$SL/slot-6"; touch -t 202001010000 "$SL/slot-6"
  out=$(PATH="$P" E2E_SLOT_LOCK_DIR="$SL" bash "$SH" portal-login --slot 5 --print-plan 2>&1); rc=$?
  chk "W28 $dialect stat: a claim with no pid, just made, is refused" "$rc" "2"
  case "$out" in *"slot 5 is claimed"*) ok "W28b $dialect stat: the refusal says the slot is claimed";;
    *) no "W28b $dialect stat: the refusal says the slot is claimed" "$(printf '%s' "$out" | tail -2)";; esac
  chk "W28c $dialect stat: a claim with no pid from 2020 does not block" \
      "$(PATH="$P" E2E_SLOT_LOCK_DIR="$SL" bash "$SH" portal-login --slot 6 --print-plan 2>&1 | sed -nE 's/^PORTAL_PORT=//p')" "4106"
  rm -rf "$SL"
done
rm -rf "$SD"

# W25 — a clone or worktree whose engine is not linked yet still records its run (bd-q8wt5e.21): the row step imports
#       the engine's ledger.py from .claude/qa/engine, and a fresh worktree has no link until link-engine.sh runs —
#       "ModuleNotFoundError: No module named 'ledger'" / "could not append the run row". The lane links it first.
LT=$(mktemp -d); mkdir -p "$LT/c/scripts/qa" "$LT/c/.claude/qa/web/features"
cp "$SH" "$ROOT/scripts/qa/link-engine.sh" "$LT/c/scripts/qa/"; git -C "$LT/c" init -q
printf '%s' '{"feature":"portal-login","duration_ms":1,"results":[{"id":"PL01","status":"PASS"}]}' > "$LT/res.json"
chk "W25 an unlinked clone links the engine and writes its row" \
    "$(E2E_ENGINE="$(cd "$ROOT/.claude/qa/engine" 2>/dev/null && pwd -P)" bash "$LT/c/scripts/qa/e2e-web.sh" --row-from "$LT/res.json" --run-id r1 --commit c1 2>&1 | python3 -c "import json,sys; print(json.load(sys.stdin)['run_id'])" 2>&1 | tail -1)" "r1"
rm -rf "$LT"

# W5 — wired into npm, like e2e:mock.
chk "W5 npm run e2e:web" "$(node -p "require('$ROOT/package.json').scripts['e2e:web']" 2>/dev/null)" "bash scripts/qa/e2e-web.sh"

# W26 — a parallel run given --run-id names its children <id>-<feature> (bd-kbo9h0.18.3.1): commit-e2e names the
# portal run so promote-auto can find its results; without it a parent was always parallel-<time>.
pr=$(bash "$SH" portal-login,teacher-lessons --parallel --run-id MYRUN --print-plan 2>&1 | sed -nE 's|^RUN_DIR=.*/||p' | sort | tr '\n' ' ')
chk "W26 --parallel --run-id names the children" "$pr" "MYRUN-portal-login MYRUN-teacher-lessons "
pn=$(bash "$SH" portal-login,teacher-lessons --parallel --print-plan 2>&1 | sed -nE 's|^RUN_DIR=.*/||p' | grep -c '^parallel-')
chk "W26b no --run-id keeps parallel-<time>" "$pn" "2"

# W27 — what a run writes itself (its ledger row, results, pending markers) never makes the NEXT row "dirty"
# (bd-kbo9h0.18.3.2): in a parallel run the first child's row made every later row dirty, and promote-auto refuses a
# dirty run. Same exclusions as the mock lane's ledger_row.py. Counted before/after, so other edits do not matter.
w27res=$(mktemp); printf '{"feature":"portal-login","duration_ms":1,"results":[{"id":"PL01","status":"PASS"}]}' > "$w27res"
dcount(){ bash "$SH" --row-from "$w27res" --run-id 20261201-0000-portal-login --commit abc123 2>/dev/null | python3 -c "import json,sys; print(json.load(sys.stdin)['dirty_files'])"; }
LED="$ROOT/.claude/qa/ledgers/runs.jsonl"; cp "$LED" "$LED.w27"
d0=$(dcount); echo '{"run_id":"w27"}' >> "$LED"; mkdir -p "$ROOT/.claude/.e2e-pending"; : > "$ROOT/.claude/.e2e-pending/w27.marker"
d1=$(dcount); mv "$LED.w27" "$LED"; rm -f "$ROOT/.claude/.e2e-pending/w27.marker"
[ -n "$d0" ] && chk "W27 the run's own ledger append and markers are not 'dirty'" "$d1" "$d0" || no "W27 could not read dirty_files" "d0=[$d0] d1=[$d1]"; rm -f "$w27res"

echo; echo "  $PASS passed, $FAIL failed"; [ "$FAIL" -eq 0 ]
