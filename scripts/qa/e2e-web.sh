#!/usr/bin/env bash
# e2e-web.sh — the web lane: the teacher + coach portal driven in a real (headless) browser, on a local
# stack started at THIS checkout's HEAD (bd-hnhlgn.5). The portal's counterpart to e2e-mock.sh.
#
#   npm run e2e:web -- portal-login                    # every scenario of one feature
#   npm run e2e:web -- portal-login --only PL03,PL06   # some of them
#   npm run e2e:web -- portal-login --keep             # leave the stack up afterwards (URL + logins printed)
#   npm run e2e:web -- portal-login --headed           # watch it: a visible Chrome, each action slowed (WEB_SLOWMO, default 600ms)
#   npm run e2e:web -- portal-login --slot 6           # pick the port slot (default: the first free of 5-9)
#   npm run e2e:web -- portal-login,teacher-lessons,coach-portal --parallel   # several at once (E2E_WEB_PARALLEL, default 4)
#   npm run e2e:web                                    # no feature: portal-smoke (every main page opens)
#   npm run e2e:web -- all                             # every web feature, in parallel   (= /e2e-web all)
#   npm run e2e:web -- web-quiz-child-page             # a SHARDED feature runs as n slices side by side (E2E_WEB_SHARDS)
#   npm run e2e:web -- web-quiz-child-page --shard 2/4 # just one slice of it, in one slot
#   bash scripts/qa/e2e-web.sh portal-login --print-plan   # what it would do; starts nothing
#
# What a run is, in order:
#   1. a port SLOT, by run-suite.sh's rule (MOCK_PORT=4010+n …) plus PORTAL_PORT=4100+n — never the :4000 your
#      own `dev-portal.sh up` uses, so a test run cannot take down (or wipe the database of) the portal you are
#      looking at;
#   2. scripts/dev-portal.sh up into a run dir of its OWN (~/.cache/niete-e2e-web/<run_id>), DATA=demo by default:
#      made-up schools and logins, no Railway access needed. DATA=sandbox copies the sandbox instead;
#   3. the portal SPA rebuilt whenever portal/ differs from the build in dashboard/portal-frontend/dist (a stamp
#      of portal/'s tree) — a run never tests yesterday's bundle;
#   4. .claude/qa/web/web-runner.cjs drives the feature in headless Chromium (playwright-core, already a portal
#      dependency; the browser is installed on first use) — screenshot per failed scenario;
#   5. one row in .claude/qa/ledgers/runs.jsonl (surface web, method browser) — committed on the branch being tested
#      (.claude/qa/engine/bin/commit-ledger-row.sh; not on main/staging/sandbox/develop; E2E_NO_COMMIT=1 turns it off) — evidence in
#      .claude/qa/results/web/niete/<run_id>/ (gitignored);
#   6. the stack is taken down unless --keep.
# Exit: 0 all passed · 1 a scenario failed · 2 usage · 3+ the stack could not start (dev-portal.sh's code + 10).
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
FEATURES_DIR="$REPO/.claude/qa/web/features"
log() { echo "[e2e-web] $*" >&2; }
# The run row is written by the SHARED engine's ledger.py, borrowed through the .claude/qa/engine link. A fresh clone or
# worktree has no link until link-engine.sh runs (npm install does it), and the row step then died on "No module named
# 'ledger'" (bd-q8wt5e.21). Link it first; link-engine.sh never fails a run, and says nothing when there is no engine.
[ -d "$REPO/.claude/qa/engine/bin" ] || (cd "$REPO" && bash scripts/qa/link-engine.sh --quiet) >/dev/null 2>&1 || true
[ -d "$REPO/.claude/qa/engine/bin" ] || log "no QA engine linked at .claude/qa/engine (bash scripts/qa/link-engine.sh) — the run row cannot be written"

known_features() { ls "$FEATURES_DIR" 2>/dev/null | sed -n 's/\.cjs$//p' | tr '\n' ' '; }

# The same slot rule as .claude/qa/engine/bin/run-suite.sh slot_ports(), plus the portal's own port.
slot_ports() { local n=$1
  printf '%s\n' "MOCK_PORT=$((4010+n))" "E2E_BOT_PORT=$((3100+n))" "E2E_REDIS_PORT=$((6390+n))" "E2E_WORKER_HEALTH_PORT=$((3201+n))" \
                 "E2E_SUPABASE_PORT=$((54400+n))" "LOCAL_DB_REST_PORT=$((54500+n))" "LOCAL_R2_PORT=$((54600+n))" \
                 "PORTAL_PORT=$((4100+n))"; }
# Slots are CLAIMED machine-wide, in the lock dir and with the rule of .claude/qa/engine/bin/run-suite.sh (bd-9157r.3.2):
# both lanes map slot n to the same ports, and a stack listens on nothing for its first minutes. Probing ports alone, a
# mock run took slot 6 while a web shard was still booting there, met the web bot on :3106 ("refusing to drive"), and
# its `down` killed every listener on the slot's ports — the web stack's bot, worker, mock, file store and Redis
# (parallel-20261130-100850-web-quiz-child-page-3of4; bd-q8wt5e.21). A claim is a directory holding the claimant's
# pid; a dead pid, or no pid after 60 s, is stale.
SLOT_LOCKS="${E2E_SLOT_LOCK_DIR:-${TMPDIR:-/tmp}/e2e-mock-slots}"; SLOT_LOCKS="${SLOT_LOCKS%/}"
# A path's mtime in epoch seconds, from either dialect of stat (bd-heepj1; the engine's hooks/lib/mtime.sh, bd-e0bdtk.2).
# GNU stat (Linux) reads -f as --file-system: `stat -f %m d` prints a block about the file system and then fails, so the
# old `stat -f %m d || stat -c %Y d` appended the fallback's number to that block, and a claim with no pid ended the run
# under set -u ("File: unbound variable"). Ask the GNU form first (BSD stat fails -c with nothing on stdout), then the
# BSD form, each on its own, and believe only a bare number.
file_mtime() { local m
  m=$(stat -c %Y "$1" 2>/dev/null) && case "$m" in ''|*[!0-9]*) ;; *) echo "$m"; return 0 ;; esac
  m=$(stat -f %m "$1" 2>/dev/null) && case "$m" in ''|*[!0-9]*) ;; *) echo "$m"; return 0 ;; esac
  return 1; }
slot_held() { local d="$SLOT_LOCKS/slot-$1" p age
  [ -d "$d" ] || return 1
  p=$(cat "$d/pid" 2>/dev/null)
  if [ -n "$p" ]; then kill -0 "$p" 2>/dev/null; return $?; fi
  age=$(( $(date +%s) - $(file_mtime "$d" || echo 0) )); [ "$age" -lt 60 ]; }
slot_claim() {   # $1 slot [$2 pid, default this shell; "" = claim with no pid yet (held 60 s)]
  slot_held "$1" && return 1; rm -rf "$SLOT_LOCKS/slot-$1" 2>/dev/null; mkdir -p "$SLOT_LOCKS" 2>/dev/null
  mkdir "$SLOT_LOCKS/slot-$1" 2>/dev/null || return 1
  [ "${2-$$}" = "" ] || echo "${2-$$}" > "$SLOT_LOCKS/slot-$1/pid"; }
slot_free() { local p; for p in $(slot_ports "$1" | sed 's/^[A-Z0-9_]*=//'); do
  (exec 3<>"/dev/tcp/127.0.0.1/$p") 2>/dev/null && return 1; done; return 0; }

pg_bin() { local d
  for d in "${LOCAL_DB_PG_BIN:-}" /opt/homebrew/opt/postgresql@17/bin /usr/local/opt/postgresql@17/bin /usr/lib/postgresql/17/bin; do
    [ -n "$d" ] && [ -x "$d/psql" ] && { echo "$d"; return 0; }; done
  d="$(dirname "$(command -v psql 2>/dev/null || echo /nonexistent/x)")"; [ -x "$d/psql" ] && echo "$d"; }

# --- the run-log row, from the runner's results.json --------------------------------------------------------
row_from() {   # $1 results.json  $2 run_id  $3 commit  [$4 evidence_dir]
  python3 - "$1" "$2" "$3" "${4:-}" "$REPO" <<'PY'
import json, os, subprocess, sys, datetime
res_path, run_id, commit, evidence, repo = sys.argv[1:6]
sys.path.insert(0, os.path.join(repo, ".claude/qa/engine/bin"))
import ledger
res = json.load(open(res_path))
rs = res.get("results") or []
n = lambda st: sum(1 for r in rs if r.get("status") == st)
passed, failed, blocked = n("PASS"), n("FAIL"), n("BLOCKED")
feature = res["feature"]
spec_ids = []
try:
    sys.path.insert(0, os.path.join(repo, ".claude/qa/web"))
    out = subprocess.run(["node", "-e", "console.log(JSON.stringify(require(process.argv[1]).scenarios.map(s=>s.id)))",
                          os.path.join(repo, ".claude/qa/web/features", feature + ".cjs")], capture_output=True, text=True)
    spec_ids = json.loads(out.stdout or "[]")
except Exception:
    spec_ids = []
total_spec = max(len(spec_ids), len(rs))
def git(*a):
    p = subprocess.run(["git", "-C", repo] + list(a), capture_output=True, text=True)
    return p.stdout.strip() if p.returncode == 0 else ""
# The tree's cleanliness minus what a run writes itself (its ledger row, results, pending markers) — otherwise, in a
# parallel run, the first child's row makes every later row "dirty" and promote-auto refuses the run (bd-kbo9h0.18.3.2).
# Same exclusions as the engine's ledger_row.py.
dirty = [l for l in git("status", "--porcelain", "--", ".", ":(exclude).claude/qa/ledgers", ":(exclude).claude/qa/results",
                        ":(exclude).claude/.e2e-pending").splitlines() if l.strip()]
row = {
    "run_id": run_id,
    "ts": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "surface": "web", "tenant": "niete", "env": "local", "method": "browser", "feature": feature,
    "status": ledger.verdict(passed, failed, blocked),
    "summary": {"total": len(rs), "passed": passed, "failed": failed, "blocked": blocked, "skipped": 0},
    "duration_ms": int(res.get("duration_ms") or 0), "drift_count": 0, "discovery_count": 0,
    "coverage": {"scenarios": total_spec, "surface_observed": len(rs), "uncovered": total_spec - len(rs)},
    "evidence_dir": evidence or (".claude/qa/results/web/niete/%s/" % run_id),
    "trigger": os.environ.get("E2E_TRIGGER", "manual"),
    "commit_sha": commit, "branch": git("rev-parse", "--abbrev-ref", "HEAD"),
    "dirty": bool(dirty), "dirty_files": len(dirty),
    "scenarios": [{k: r[k] for k in ("id", "status", "error", "screenshot") if k in r} for r in rs],
}
# the run's data checks (data E2E, bd-5b3u70.16), summed the way a mock lane row sums them; an engine before 2.5.0 has none
try:
    import ledger_row
    data = ledger_row.data_summary(rs) if hasattr(ledger_row, "data_summary") else None
except Exception:
    data = None
if data:
    row["data"] = data
print(json.dumps(row))
PY
}

# --- a failed run's server logs (bd-q8wt5e.21): teardown removes the run dir, and with it the only record of what the
# portal, bot and worker said while a scenario failed. On a failure their logs (never the run's .env or keys) go into
# the evidence dir first, as server-logs/. A passing run keeps none.
save_logs() {   # $1 run dir  $2 evidence dir  $3 the run's exit code
  [ "$3" = 0 ] && return 0
  [ -d "$1" ] || return 0
  local f rel n=0
  while IFS= read -r f; do
    rel="${f#"$1"/}"; mkdir -p "$2/server-logs/$(dirname "$rel")" && cp "$f" "$2/server-logs/$rel" && n=$((n + 1))
  done < <(find "$1" -maxdepth 2 -type f -name '*.log' ! -path "$1/src/*" ! -path "$1/portal/*" 2>/dev/null)
  [ "$n" -gt 0 ] && log "kept $n server log(s) of the failed run: $2/server-logs/"
  return 0
}

# --- args ------------------------------------------------------------------------------------------------------
FEATURE="" SLOT="" ONLY="" REQ_HEADED="" KEEP="" PLAN="" ROW_FROM="" RUN_ID="" COMMIT="" PARALLEL="" SHARD=""
while [ $# -gt 0 ]; do case "$1" in
  --slot) SLOT="$2"; shift 2;; --only) ONLY="$2"; shift 2;; --keep) KEEP=1; shift;;
  --headed) REQ_HEADED=1; shift;;
  --print-plan) PLAN=1; shift;;
  --parallel) PARALLEL=1; shift;;
  --shard) SHARD="$2"; shift 2;;
  --row-from) ROW_FROM="$2"; shift 2;;
  --run-id) RUN_ID="$2"; shift 2;; --commit) COMMIT="$2"; shift 2;;
  --save-logs) save_logs "${2:-}" "${3:-}" "${4:-1}"; exit $?;;   # <run dir> <evidence dir> <rc> (the teardown's step)
  -h|--help) sed -n '2,30p' "$0"; exit 0;;
  -*) log "unknown option $1"; exit 2;;
  *) FEATURE="$1"; shift;;
esac; done

if [ -n "$ROW_FROM" ]; then row_from "$ROW_FROM" "${RUN_ID:-manual}" "${COMMIT:-$(git -C "$REPO" rev-parse HEAD)}"; exit $?; fi

# /e2e-web, like /e2e-mock: no feature → the fallback (portal-smoke: every main page opens healthy);
# `all` → every web feature with a driver, side by side.
[ -z "$FEATURE" ] && FEATURE="portal-smoke"
if [ "$FEATURE" = all ]; then FEATURE="$(known_features | xargs | tr ' ' ',')"; PARALLEL=1; fi

# --- SHARDS (bd-a7upa5): a long feature runs as n children side by side, each a contiguous slice of its scenarios
# (web-runner.cjs WEB_SHARD=k/n). web-quiz-child-page — 261 scenarios — took 3h59m of a 4h03m `all` in one slot.
# E2E_WEB_SHARDS="feature=n;feature=n" (default web-quiz-child-page=4; =1 turns a feature's sharding off). A run given
# --only (a short run), --slot (one pinned stack) or --shard (already one slice) is never split again.
case "$SHARD" in
  '') ;;
  */*) k="${SHARD%/*}"; n="${SHARD#*/}"
       case "$k$n" in *[!0-9]*) log "--shard must be k/n (e.g. 2/4), got $SHARD"; exit 2;; esac
       { [ "$k" -ge 1 ] && [ "$n" -ge 1 ] && [ "$k" -le "$n" ]; } 2>/dev/null || { log "--shard must be k/n with 1 <= k <= n, got $SHARD"; exit 2; };;
  *) log "--shard must be k/n (e.g. 2/4), got $SHARD"; exit 2;;
esac
shards_for() {   # $1 feature → how many slices it runs as (1 = not sharded)
  local n; n="$(printf '%s' "${E2E_WEB_SHARDS-web-quiz-child-page=4}" | tr ';,' '\n\n' | sed -n "s/^ *$1 *= *//p" | tail -1)"
  case "$n" in ''|*[!0-9]*|0) echo 1;; *) echo "$n";; esac
}
if [ -z "$PARALLEL" ] && [ -z "$ONLY$SLOT$SHARD" ] && [ "$(shards_for "$FEATURE")" -gt 1 ]; then PARALLEL=1; fi

# --- PARALLEL (bd-hnhlgn.13): several features at once, each a child run of THIS script in its own slot ----------------
#   e2e-web.sh portal-login,teacher-lessons,coach-portal --parallel [--only "portal-login=PL01,PL02;teacher-lessons=TL02"]
# Every child already has its own ports, run dir and database; what they share is the built portal, so the parent
# builds it ONCE before fanning out (four children rebuilding one dist/ at once would overwrite each other). At most
# E2E_WEB_PARALLEL (default 4) run at once: each is a whole stack — database, bot, worker, portal and a browser.
# --only takes the run-suite form (feature=ID,ID;feature=ID); a bare id list applies to a single feature.
case "$FEATURE" in *,*) PARALLEL=1;; esac
if [ -n "$PARALLEL" ]; then
  IFS=',' read -r -a FEATS <<< "$FEATURE"
  for f in "${FEATS[@]}"; do
    [ -f "$FEATURES_DIR/$f.cjs" ] || { log "no web feature '$f'. Known: $(known_features)"; exit 2; }
  done
  NPAR="${E2E_WEB_PARALLEL:-4}"; case "$NPAR" in ''|*[!0-9]*|0) NPAR=4;; esac
  only_for() {   # $1 feature → its ids from --only, "" = every scenario
    case "$ONLY" in
      *=*) printf '%s' "$ONLY" | tr ';' '\n' | sed -n "s/^$1=//p" | head -1;;
      *) [ "${#FEATS[@]}" -eq 1 ] && printf '%s' "$ONLY";;
    esac
  }
  child_args() { local ids; ids="$(only_for "$1")"; printf '%s' "${ids:+--only $ids}"; }
  # the children to start: one per feature, or one per shard of a sharded feature — shards first, since they are the
  # longest work and a slot that frees up late would otherwise leave one shard running alone at the end
  UF=(); UK=(); UN=(); RF=(); RK=(); RN=()
  for f in "${FEATS[@]}"; do
    n="$(shards_for "$f")"; [ -n "$(only_for "$f")" ] && n=1
    if [ "$n" -gt 1 ]; then
      for k in $(seq 1 "$n"); do UF+=("$f"); UK+=("$k/$n"); UN+=("$f-${k}of$n"); done
    else RF+=("$f"); RK+=(""); RN+=("$f"); fi
  done
  UF+=(${RF[@]+"${RF[@]}"}); UK+=(${RK[@]+"${RK[@]}"}); UN+=(${RN[@]+"${RN[@]}"})
  passthru=""; [ -n "$REQ_HEADED" ] && passthru="--headed"; [ -n "$KEEP" ] && passthru="$passthru --keep"
  # ONE run: its children share one run id (<this>-<feature>, like run-suite.sh's BASE_ID-<feature>) and commit
  # nothing themselves (E2E_NO_COMMIT=1) — the parent commits every row once, after the last child finishes.
  # A caller's --run-id names the run (commit-e2e: <stamp>-web, so promote-auto finds its results — bd-kbo9h0.18.3.1).
  PRUN="${RUN_ID:-parallel-$(date +%Y%m%d-%H%M%S)}"
  # The build stamp is handed to every child (bd-q8wt5e.21): with portal/ dirty a child's own stamp is "dirty-<now>",
  # never the one the parent built, so every child rebuilt at once and their npm ci in one portal/node_modules clashed
  # (ENOTEMPTY, then "vite: command not found" — parallel-20261127-141022). A child given the stamp never rebuilds.
  DIST="$REPO/dashboard/portal-frontend/dist"
  want="$(git -C "$REPO" rev-parse HEAD:portal 2>/dev/null)"
  [ -n "$(git -C "$REPO" status --porcelain -- portal 2>/dev/null)" ] && want="dirty-$(date +%s)"
  export E2E_WEB_PORTAL_TREE="$want"

  if [ -n "$PLAN" ]; then
    echo "PARALLEL=$NPAR"
    echo "PARALLEL_LEDGER_COMMIT=once"
    i=0
    for u in "${!UF[@]}"; do
      f="${UF[$u]}"
      # shellcheck disable=SC2046
      E2E_NO_COMMIT=1 E2E_SLOT_CLAIMED=1 bash "$0" "$f" --slot $((5 + i)) --run-id "$PRUN-${UN[$u]}" $(child_args "$f") ${UK[$u]:+--shard ${UK[$u]}} $passthru --print-plan
      i=$((i + 1))
    done
    exit 0
  fi

  # the browser + ONE build for every child (the same steps a single run takes, done here once)
  [ -d "$REPO/portal/node_modules/playwright-core" ] || { log "installing portal dependencies…"; npm ci --prefix "$REPO/portal" --no-audit --no-fund >&2 || exit 6; }
  if ! (cd "$REPO/portal" && node -e "require('fs').accessSync(require('playwright-core').chromium.executablePath())") 2>/dev/null; then
    log "installing headless Chromium (once per machine)…"
    (cd "$REPO/portal" && npx --no-install playwright-core install chromium >&2) || { log "Chromium install failed"; exit 6; }
  fi
  if [ "$(cat "$DIST/.portal-tree" 2>/dev/null)" != "$want" ]; then
    log "building the portal SPA once for ${#FEATS[@]} parallel runs…"
    (cd "$REPO" && npm ci --prefix portal --no-audit --no-fund >&2 && npm run build --prefix portal >&2 \
      && rm -rf dashboard/portal-frontend/dist && cp -r portal/dist dashboard/portal-frontend/dist) || { log "portal build failed"; exit 6; }
    printf '%s' "$want" > "$DIST/.portal-tree"
  fi
  [ -d "$REPO/dashboard/node_modules" ] || { (cd "$REPO/dashboard" && npm ci --no-audit --no-fund >&2) || exit 6; }

  LOGDIR="$HOME/.cache/niete-e2e-web/$PRUN"; mkdir -p "$LOGDIR"
  PIDS=(); NAMES=(); SLOTS=(); started=$(date +%s)
  # a slot is busy while the child given it is still running (a finished child tore its stack down: reusable)
  slot_busy() { local i=0 x; for x in ${SLOTS[@]+"${SLOTS[@]}"}; do
    [ "$x" = "$1" ] && kill -0 "${PIDS[$i]}" 2>/dev/null && return 0; i=$((i + 1)); done; return 1; }
  running() { local n=0 pid; for pid in ${PIDS[@]+"${PIDS[@]}"}; do kill -0 "$pid" 2>/dev/null && n=$((n + 1)); done; echo "$n"; }
  log "${#FEATS[@]} features as ${#UF[@]} runs, up to $NPAR at once"
  for u in "${!UF[@]}"; do
    f="${UF[$u]}"; name="${UN[$u]}"
    while [ "$(running)" -ge "$NPAR" ]; do sleep 1; done
    s=""; for n in 5 6 7 8 9 10 11 12 13 14 15 16; do
      slot_busy "$n" && continue
      slot_free "$n" && slot_claim "$n" "" && { s=$n; break; }
    done
    [ -n "$s" ] || { log "no free port slot for $name"; continue; }
    # shellcheck disable=SC2046
    E2E_NO_COMMIT=1 E2E_SLOT_CLAIMED=1 bash "$0" "$f" --slot "$s" --run-id "$PRUN-$name" $(child_args "$f") ${UK[$u]:+--shard ${UK[$u]}} $passthru >"$LOGDIR/$name.log" 2>&1 &
    echo "$!" > "$SLOT_LOCKS/slot-$s/pid"   # the claim is the child's from here: it lapses when the child ends
    PIDS+=($!); NAMES+=("$name"); SLOTS+=("$s")
    log "  started $name (slot $s, portal :$((4100 + s)))"
    sleep 2   # stagger stack start-ups: each one clones a database from the same template
  done
  rc=0; i=0
  for pid in "${PIDS[@]}"; do
    wait "$pid"; frc=$?; [ "$frc" -ne 0 ] && rc=1
    f="${NAMES[$i]}"
    echo "── $f (slot ${SLOTS[$i]}, exit $frc)"
    grep -E '^  (ok|FAIL|BLOCK) |^ {7}|row appended|did not start|NOT' "$LOGDIR/$f.log" | sed 's/^\[e2e-web\] //'
    i=$((i + 1))
  done
  log "parallel run done in $(( $(date +%s) - started ))s — per-feature logs: $LOGDIR"
  # every child appended its row with committing off: ONE commit carries them all (the mock lane's rule)
  sum=$(cat "$LOGDIR"/*.log 2>/dev/null | sed -nE 's/.*row appended .*\([A-Z]+ ([0-9]+) \/ ([0-9]+)\).*/\1 \2/p' \
        | awk '{p+=$1; t+=$2} END {print p+0 "/" t+0}')
  bash "$REPO/.claude/qa/engine/bin/commit-ledger-row.sh" "$REPO" "${#FEATS[@]} features $sum ($PRUN)"
  exit $rc
fi

if [ -z "$FEATURE" ] || [ ! -f "$FEATURES_DIR/$FEATURE.cjs" ]; then
  log "no web feature '${FEATURE}'. Known: $(known_features)"; exit 2; fi

if [ -z "$SLOT" ]; then
  SLOT=5; for n in 5 6 7 8 9; do slot_held "$n" && continue; slot_free "$n" && { SLOT=$n; break; }; done
fi
case "$SLOT" in ''|*[!0-9]*) log "--slot must be a number"; exit 2;; esac
# slot 35's mock is :4045, a port fetch() blocks ("fetch failed", cause "bad port"): every mock-WhatsApp scenario fails
[ "$SLOT" = 35 ] && { log "slot 35 puts the mock WhatsApp on :4045, which fetch() refuses (bad port) — pick another --slot"; exit 2; }
# a slot another live run has claimed (a mock run, or a web run still starting) is never shared; a parallel parent
# claimed this child's slot for it (E2E_SLOT_CLAIMED)
if [ -z "${E2E_SLOT_CLAIMED:-}" ] && slot_held "$SLOT"; then
  log "slot $SLOT is claimed by another run (pid $(cat "$SLOT_LOCKS/slot-$SLOT/pid" 2>/dev/null || echo '?')) — pick another --slot, or leave --slot off"; exit 2; fi
DATA="${DATA:-demo}"
# A test stack needs a handful of portal DB connections, not the production pool of 20 (dashboard/config/database.js):
# four parallel stacks at 20 exhausted the local Postgres (max_connections 100, "sorry, too many clients already").
export DB_POOL_SIZE="${DB_POOL_SIZE:-5}" DB_POOL_MIN="${DB_POOL_MIN:-1}"
# What the test portal (and only the portal: dev-portal.sh start_portal reads PORTAL_ENV_OVERRIDES) runs with on top of
# its own .env, whatever the caller's shell says:
#   FLAG_CACHE_TTL_MS=0 — the dashboard caches each app_settings switch 30 s in-process (dashboard/lib/feature-flags.js);
#     a driver sets a switch by SQL and acts at once, so a cached portal served the switch's previous value.
#   WHATSAPP_BOT_NUMBER — "Register on WhatsApp" on the login needs this deployment's bot number (app-login.routes.js
#     botNumber, 10+ digits); a test stack has none, so it gets a fictional 555-01xx one that opens nothing real.
#   WEB_QUIZ_BASE_URL — the quiz's own address (web-quiz-canonical.js): this portal as a person opens it, so the same
#     server asked as 127.0.0.1 is "the platform's default domain" and its child pages answer 301 here (WQ170).
export PORTAL_ENV_OVERRIDES="FLAG_CACHE_TTL_MS=0 WHATSAPP_BOT_NUMBER=15550100000 WEB_QUIZ_BASE_URL=http://localhost:$((4100+SLOT))"
# STORE TLS (bd-kbo9h0.31.30): the features in E2E_WEB_STORE_TLS (comma list; default teacher-lessons) get an https front
# on the run's file store (dev-portal.sh DEV_PORTAL_STORE_TLS), so the portal relays a plan's PDF itself and writes the
# open it records after that relay (TL09). E2E_WEB_STORE_TLS= (empty) turns it off for every feature.
case ",${E2E_WEB_STORE_TLS-teacher-lessons}," in *",$FEATURE,"*) export DEV_PORTAL_STORE_TLS=1;; *) unset DEV_PORTAL_STORE_TLS;; esac
RUN_ID="${RUN_ID:-$(date +%Y%m%d-%H%M%S)-$FEATURE}"   # a parallel parent passes <its id>-<feature>
RUN_DIR="$HOME/.cache/niete-e2e-web/$RUN_ID"
EVIDENCE_REL=".claude/qa/results/web/niete/$RUN_ID"
# The portal's semantic events (telemetry.service logEvent: web_quiz.art_edge, the funnel) go to Axiom only and print
# nothing, so a scenario could not read them (WQ184, bd-kbo9h0.31.15). The test portal preloads telemetry-capture.cjs:
# the Axiom ingest is answered locally and written to <run>/portal-telemetry.ndjson — nothing leaves the laptop. The
# shim is copied into the run dir (a path without the spaces a checkout path may have: the overrides are space-split).
TELEMETRY_SHIM="$RUN_DIR/telemetry-capture.cjs"
case "$RUN_DIR" in *' '*) ;; *) PORTAL_ENV_OVERRIDES="$PORTAL_ENV_OVERRIDES NODE_OPTIONS=--require=$TELEMETRY_SHIM AXIOM_DATASET=lane-local AXIOM_TOKEN=lane-local TELEMETRY_CAPTURE_FILE=$RUN_DIR/portal-telemetry.ndjson";; esac
export PORTAL_ENV_OVERRIDES
BASE_URL="http://localhost:$((4100+SLOT))"   # the address a person opens (and dev-portal.sh prints) — not 127.0.0.1,
                                             # which the browser treats as a different site with its own cookies

# A visible browser is for a person watching (--headed, or WEB_HEADED=1). A run started by a commit hook or in CI is
# ALWAYS headless: no window may pop up on someone's screen in the middle of a commit, and CI has no screen.
HEADED=0
{ [ -n "$REQ_HEADED" ] || [ "${WEB_HEADED:-}" = 1 ]; } && HEADED=1
if [ "$HEADED" = 1 ] && { [ "${E2E_TRIGGER:-manual}" != manual ] || [ -n "${CI:-}" ]; }; then
  HEADED=0; log "headless: --headed is ignored for a ${CI:+CI }${E2E_TRIGGER:-} run"
fi
export WEB_HEADED="$HEADED"
if [ "$HEADED" = 1 ]; then export WEB_SLOWMO="${WEB_SLOWMO:-600}"; else export WEB_SLOWMO=0; fi

# --- build freshness: rebuild when portal/ is not what the bundle was built from ---------------------------------
# A parallel child is handed the stamp its parent just built (E2E_WEB_PORTAL_TREE) and never rebuilds: children building
# at once clash in portal/node_modules.
DIST="$REPO/dashboard/portal-frontend/dist"
REBUILD=0
if [ -n "${E2E_WEB_PORTAL_TREE:-}" ]; then want="$E2E_WEB_PORTAL_TREE"
else
  want="$(git -C "$REPO" rev-parse HEAD:portal 2>/dev/null)"
  [ -n "$(git -C "$REPO" status --porcelain -- portal 2>/dev/null)" ] && want="dirty-$(date +%s)"
  [ "$(cat "$DIST/.portal-tree" 2>/dev/null)" = "$want" ] || REBUILD=1
fi
if [ "$REBUILD" = 1 ]; then export PORTAL_REBUILD=1; else unset PORTAL_REBUILD; fi

if [ -n "$PLAN" ]; then
  slot_ports "$SLOT"; echo "DATA=$DATA"; echo "RUN_DIR=$RUN_DIR"; echo "EVIDENCE=$EVIDENCE_REL"; echo "FEATURE=$FEATURE"; echo "BASE_URL=$BASE_URL"; echo "HEADED=$HEADED"; echo "MOCK_URL=http://127.0.0.1:$((4010+SLOT))"; echo "ONLY=$ONLY"; echo "SHARD=$SHARD"; echo "DB_POOL_SIZE=$DB_POOL_SIZE"; printf '%s\n' $PORTAL_ENV_OVERRIDES; echo "LEDGER_COMMIT=$([ -n "${E2E_NO_COMMIT:-}" ] && echo off || echo on)"; echo "PORTAL_REBUILD=$REBUILD"; echo "SLOT_LOCK=$SLOT_LOCKS/slot-$SLOT"; echo "STORE_TLS=${DEV_PORTAL_STORE_TLS:-0}"
  exit 0
fi

# --- the browser: playwright-core is a portal dependency; Chromium is downloaded once per machine -----------------
[ -d "$REPO/portal/node_modules/playwright-core" ] || { log "installing portal dependencies…"; npm ci --prefix "$REPO/portal" --no-audit --no-fund >&2 || exit 6; }
if ! (cd "$REPO/portal" && node -e "require('fs').accessSync(require('playwright-core').chromium.executablePath())") 2>/dev/null; then
  log "installing headless Chromium (once per machine)…"
  (cd "$REPO/portal" && npx --no-install playwright-core install chromium >&2) || { log "Chromium install failed"; exit 6; }
fi

# --- up ----------------------------------------------------------------------------------------------------------
while IFS= read -r kv; do export "${kv?}"; done < <(slot_ports "$SLOT")
export DATA
if [ -z "${E2E_SLOT_CLAIMED:-}" ]; then
  slot_claim "$SLOT" "$$" || { log "slot $SLOT was claimed by another run just now — run again"; exit 2; }
  # given back when this run ends — unless --keep leaves the stack up (its listening ports then guard it)
  [ -z "$KEEP" ] && trap 'rm -rf "$SLOT_LOCKS/slot-$SLOT" 2>/dev/null' EXIT
fi
log "run $RUN_ID · slot $SLOT · portal :$PORTAL_PORT · data $DATA"
mkdir -p "$RUN_DIR"
cp "$REPO/.claude/qa/web/telemetry-capture.cjs" "$TELEMETRY_SHIM" 2>/dev/null || {
  log "could not copy the telemetry shim — portal events stay unreadable this run"   # never preload a missing file
  export PORTAL_ENV_OVERRIDES="${PORTAL_ENV_OVERRIDES%% NODE_OPTIONS=*}"; }
bash "$REPO/scripts/dev-portal.sh" up "$RUN_DIR" >"$RUN_DIR/up.log" 2>&1
up_rc=$?
if [ "$up_rc" -ne 0 ]; then
  log "stack did not start (dev-portal.sh exit $up_rc) — $RUN_DIR/up.log"; tail -5 "$RUN_DIR/up.log" >&2
  bash "$REPO/scripts/dev-portal.sh" down "$RUN_DIR" >/dev/null 2>&1; exit $((10 + up_rc)); fi
printf '%s' "$want" > "$DIST/.portal-tree" 2>/dev/null || true

# --- drive -------------------------------------------------------------------------------------------------------
EVIDENCE="$REPO/$EVIDENCE_REL"; mkdir -p "$EVIDENCE"
PGB="$(pg_bin)"
read -r RUN_MOCK_PORT _rest < "$RUN_DIR/ports" 2>/dev/null || RUN_MOCK_PORT="$MOCK_PORT"
# The bot behind this run and its internal key (dev-portal.sh writes both into the run dir), so a driver can mint the bot's
# own tokens (a hub link, a teacher's preview link, a challenge code) the way the bot does — never a copy of its crypto.
read -r _m RUN_BOT_PORT _rest2 < "$RUN_DIR/ports" 2>/dev/null || RUN_BOT_PORT="$E2E_BOT_PORT"
WEB_MOCK_URL="http://127.0.0.1:$RUN_MOCK_PORT" WEB_BOT_URL="http://127.0.0.1:$RUN_BOT_PORT" WEB_RUN_DIR="$RUN_DIR" \
WEB_INTERNAL_KEY="$(cat "$RUN_DIR/internal-key" 2>/dev/null)" \
WEB_FEATURE="$FEATURE" WEB_BASE_URL="$BASE_URL" WEB_EVIDENCE="$EVIDENCE" WEB_ONLY="$ONLY" WEB_SHARD="$SHARD" \
WEB_PSQL="${PGB:+$PGB/}psql" WEB_PG_PORT="${LOCAL_DB_PG_PORT:-54329}" WEB_DB_NAME="$(cat "$RUN_DIR/db/db.name" 2>/dev/null)" \
  node "$REPO/.claude/qa/web/web-runner.cjs"
rc=$?

# --- record ------------------------------------------------------------------------------------------------------
if [ -f "$EVIDENCE/results.json" ]; then
  row="$(row_from "$EVIDENCE/results.json" "$RUN_ID" "$(git -C "$REPO" rev-parse HEAD)" "$EVIDENCE_REL/")"
  printf '%s' "$row" | python3 -c "
import json,sys; sys.path.insert(0,'$REPO/.claude/qa/engine/bin'); import ledger
ledger.append_run(json.load(sys.stdin), '$REPO/.claude/qa/ledgers/runs.jsonl')" \
    && log "row appended to .claude/qa/ledgers/runs.jsonl ($(printf '%s' "$row" | python3 -c 'import json,sys;r=json.load(sys.stdin);print(r["status"],r["summary"]["passed"],"/",r["summary"]["total"])'))" \
    || log "could not append the run row"
  # The PR's "E2E run recorded" check reads commits: commit the row on the branch being tested (E2E_NO_COMMIT=1: don't).
  bash "$REPO/.claude/qa/engine/bin/commit-ledger-row.sh" "$REPO" \
    "$FEATURE $(printf '%s' "$row" | python3 -c 'import json,sys;r=json.load(sys.stdin);print(r["status"],"%s/%s" % (r["summary"]["passed"],r["summary"]["total"]),"(%s)" % r["run_id"])')"
else
  log "no results.json — the runner did not finish (exit $rc)"
fi

# --- down --------------------------------------------------------------------------------------------------------
if [ -n "$KEEP" ]; then
  log "kept up: http://localhost:$PORTAL_PORT/portal/login · stop with: bash scripts/dev-portal.sh down \"$RUN_DIR\""
else
  bash "$REPO/scripts/dev-portal.sh" down "$RUN_DIR" >/dev/null 2>&1
  save_logs "$RUN_DIR" "$EVIDENCE" "$rc"   # after down, so the logs are complete; before rm -rf, so they survive
  rm -rf "$RUN_DIR"
fi
log "evidence: $EVIDENCE_REL/"
exit $rc
