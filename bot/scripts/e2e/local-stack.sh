#!/usr/bin/env bash
# local-stack.sh — start the bot FROM ONE COMMIT behind the mock Graph API, for the E2E mock lane.
#
#   bash bot/scripts/e2e/local-stack.sh up   <sha> <run_dir>     # writes <run_dir>/stack.json
#   bash bot/scripts/e2e/local-stack.sh down <run_dir>
#   bash bot/scripts/e2e/local-stack.sh retarget <sha> <run_dir>   # move a running stack to another commit
#
# What `up` guarantees, in order:
#   1. The code under test is a DETACHED GIT WORKTREE at exactly <sha> (<run_dir>/src). The developer's
#      working tree — dirty or not — is never executed. `git status --porcelain` there is asserted empty.
#   2. node_modules is built from <sha>'s OWN lockfile — no silent skew, ever. The main checkout's
#      installed set is symlinked when its lockfile is byte-identical; otherwise the lane provisions a
#      private tree keyed to that lockfile (provision-local-modules.sh, bd-vaee9). It never asks for
#      `npm ci` in the shared clone, which every other worktree and session is mid-flight on.
#   3. The bot's .env is composed from keys/niete-local.env (placeholders, never a real
#      WhatsApp token) plus the run's own values: WHATSAPP_API_BASE → the mock, E2E_COMMIT_SHA=<sha>,
#      E2E_CASSETTE=replay-strict (a vendor miss FAILS, never goes live).
#   4. Four processes: a private redis-server (no persistence), mock-graph-api, the bot, and the
#      queue worker on QUEUE_DRIVER=bullmq — coaching and lesson-plan jobs run through it exactly as
#      on Railway, minus AWS. Readiness is polled; then /health must report commit == <sha> or exit 13.
#
# Exit codes: 10 modules unavailable for this commit · 11 worktree failed · 12 bot not healthy in time · 13 /health sha
# mismatch · 14 keys/niete-local.env missing · 15 mock not healthy · 16 redis-server missing/unhealthy ·
# 19 a port this stack would bind is already in use (another run) — nothing was started ·
# 17 worker not healthy · 18 local database (E2E_LOCAL_DB=1) did not come up.
#
# THE LOCAL LANE IS THE DEFAULT (bd-z3ze4.2): the bot runs on a clean per-run local database (local-db.sh)
# instead of the shared sandbox Supabase; the keys file's SUPABASE_URL/SERVICE_ROLE_KEY are replaced by the
# run's own. E2E_LOCAL_DB=0 opts out: the bot runs on the sandbox database and the sandbox bucket (rumi-sandbox,
# from keys/niete-sandbox.env via sandbox-env.sh; bd-53dnra), never staging's R2.
# It also gets a per-run FILE store (local-r2.js, bd-z3ze4.1) instead of the staging R2 bucket: every upload
# lands in <run_dir>/r2; a file the run did not write is read through from staging, read-only. The staging
# R2 keys go to local-r2.js only; the bot gets dummy local ones.
set -uo pipefail
# A git hook exports GIT_INDEX_FILE (and, from a worktree, GIT_DIR/GIT_WORK_TREE). Inherited, they point every
# `git -C <dir>` below at the COMMITTING checkout: the first refresh from .githooks/post-commit detached the
# committer's branch instead of moving the stack (bd-i56c2u). This script always names its repo with -C.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX GIT_COMMON_DIR GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES
local_db_on() { [ "${E2E_LOCAL_DB:-1}" != 0 ]; }   # default ON; only an explicit 0 means the sandbox
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
. "$HERE/portable.sh"   # port_listening / port_pids: lsof, else ss (Linux has no lsof by default)
CMD="${1:-}"; shift || true

# The main checkout (where gitignored keys/ and the installed node_modules live), even from a worktree.
main_checkout() {
  local common; common=$(git -C "$REPO" rev-parse --git-common-dir 2>/dev/null) || { echo "$REPO"; return; }
  case "$common" in /*) ;; *) common="$REPO/$common";; esac
  dirname "$common"
}
MAIN="$(main_checkout)"
# Where an ALREADY-INSTALLED dependency set may be borrowed from, when its lockfile matches this commit
# (default: the main checkout). A mismatch is not an error — see provision-local-modules.sh. Point these
# at a tree you installed yourself to skip the cache: E2E_NODE_MODULES_ROOT (root set,
# openai/@anthropic-ai/sdk/express/ioredis) and E2E_BOT_NODE_MODULES_ROOT (bot/node_modules).
NM_ROOT="${E2E_NODE_MODULES_ROOT:-$MAIN}"
NM_BOT="${E2E_BOT_NODE_MODULES_ROOT:-$MAIN}"
KEYS_DIR="$MAIN/keys"; [ -f "$KEYS_DIR/niete-local.env" ] || KEYS_DIR="$(dirname "$MAIN")/keys"
[ -n "${E2E_KEYS_DIR:-}" ] && KEYS_DIR="$E2E_KEYS_DIR"   # explicit override (tests: prove the local lane needs none)   # workspace-level keys/ fallback; check the FILE so a stray shadow keys/ dir cannot mask it

log() { echo "[local-stack] $*" >&2; }

up() {
  local sha="$1" run_dir="$2"
  [ -n "$sha" ] && [ -n "$run_dir" ] || { echo "usage: local-stack.sh up <sha> <run_dir>" >&2; exit 2; }
  # 0. Every port this stack will bind must be FREE, checked before anything starts (bd-d2zge). A port that is
  # already listening belongs to another run: starting anyway made /health answer with THAT run's commit
  # (exit 13), and this run's down then port-killed the other run's bot and worker mid-scenario. Refusing
  # here, before run_dir/ports exists, means down can never touch processes this run did not start.
  local p busy=""
  for p in "${MOCK_PORT:-4010}" "${E2E_BOT_PORT:-3100}" "${E2E_REDIS_PORT:-6390}" "${E2E_WORKER_HEALTH_PORT:-3201}" \
           $(local_db_on && echo "${LOCAL_R2_PORT:-54600}" "${E2E_SUPABASE_PORT:-54321}" "${LOCAL_DB_REST_PORT:-54330}"); do
    port_listening "$p" && busy="$busy $p"
  done
  if [ -n "$busy" ]; then
    log "port(s)${busy} already in use — another run holds them (pid $(port_pids "${busy# }" | head -1)). Refusing; nothing was started."
    exit 19
  fi
  mkdir -p "$run_dir"
  local src="$run_dir/src"
  local full; full=$(git -C "$REPO" rev-parse --verify "${sha}^{commit}" 2>/dev/null) || { log "unknown commit $sha"; exit 11; }

  # 1. detached worktree at the exact commit
  if [ -d "$src" ]; then git -C "$REPO" worktree remove --force "$src" >/dev/null 2>&1 || rm -rf "$src"; fi
  git -C "$REPO" worktree add --detach "$src" "$full" >/dev/null 2>&1 || { log "git worktree add failed for $full"; exit 11; }
  local got; got=$(git -C "$src" rev-parse HEAD)
  [ "$got" = "$full" ] || { log "worktree is at $got, wanted $full"; exit 11; }
  [ -z "$(git -C "$src" status --porcelain)" ] || { log "worktree at $full is not clean"; exit 11; }

  # 2. node_modules built from THIS commit's lockfile: the borrowed set when it matches, else a private
  #    tree keyed to the lockfile. The bot also resolves ROOT deps (openai, @anthropic-ai/sdk, express,
  #    ioredis live in the root package.json, as on Railway where both installs exist) — same rule.
  local prov="$HERE/provision-local-modules.sh"
  local want bot_root root_root
  want=$(git -C "$REPO" rev-parse "$full:bot/package-lock.json" 2>/dev/null || echo none)
  bot_root=$(bash "$prov" --repo "$REPO" --sha "$full" --kind bot --installed-root "$NM_BOT") \
    || { log "no bot modules for $full — see above"; exit 10; }
  ln -s "$bot_root/bot/node_modules" "$src/bot/node_modules"
  root_root=$(bash "$prov" --repo "$REPO" --sha "$full" --kind root --installed-root "$NM_ROOT") \
    || { log "no root modules for $full — see above"; exit 10; }
  ln -s "$root_root/node_modules" "$src/node_modules"

  # 3. env
  # Flow encryption keypair, PER RUN: the bot decrypts data-exchange requests with the private half
  # (FLOW_PRIVATE_KEY_B64), the harness's Flow emulator encrypts with the public half (stack.json).
  # Generated here so no real Meta key is ever needed or stored for the mock lane.
  local flow_keys; flow_keys=$(node -e '
const c=require("crypto"); const {publicKey,privateKey}=c.generateKeyPairSync("rsa",{modulusLength:2048,publicKeyEncoding:{type:"spki",format:"pem"},privateKeyEncoding:{type:"pkcs8",format:"pem"}});
process.stdout.write(Buffer.from(privateKey).toString("base64")+" "+Buffer.from(publicKey).toString("base64"));')
  local flow_priv_b64="${flow_keys% *}" flow_pub_b64="${flow_keys#* }"
  # Cassette mode: replay-strict is the SEALED default — a vendor miss FAILS, never goes live, and the
  # keys file carries no vendor keys. `record` un-seals it for ONE run and needs a SEPARATE keys file
  # WITH real vendor keys (never the default), so a normal run can never call a vendor by accident.
  local cassette_mode="${E2E_CASSETTE_MODE:-replay-strict}"
  case "$cassette_mode" in replay-strict|replay|record) ;; *) log "bad E2E_CASSETTE_MODE '$cassette_mode' (replay-strict|replay|record)"; exit 14;; esac
  # record ALWAYS needs the real-keys file; replay uses it too WHEN present, so a cassette MISS can go
  # live and be recorded (top up the library) while every hit still replays — the ASR stays cached, only
  # the un-recorded LLM calls cost anything. replay-strict never touches it (sealed: a miss FAILS).
  local keys_name="niete-local.env"
  if [ "$cassette_mode" = record ] || { [ "$cassette_mode" = replay ] && [ -f "$KEYS_DIR/niete-record.env" ]; }; then keys_name="niete-record.env"; fi
  local keys="$KEYS_DIR/$keys_name"
  # The local lane (the default) needs NO keys file (bd-z3ze4.5): its settings come from the committed
  # .claude/qa/config/local-lane.env, its database and file store are its own. A keys file, when present, only
  # lets local-r2.js read through to staging for a file the seed snapshot lacks. The sandbox lane and record
  # mode still need it: the sandbox database credential, and real vendor keys.
  local lane_cfg="$REPO/.claude/qa/config/local-lane.env"
  if [ ! -f "$keys" ]; then
    if [ "$cassette_mode" = record ]; then
      log "record mode needs $keys with REAL vendor keys (Soniox/OpenRouter/ElevenLabs, + R2_* to mirror). The default lane never has them — see docs/e2e-mock-lane.md"
      exit 14
    elif ! local_db_on; then
      log "missing $keys (sandbox creds + placeholders — see docs/e2e-mock-lane.md)"
      exit 14
    fi
    keys=""
  fi
  if local_db_on && [ ! -f "$lane_cfg" ]; then log "missing $lane_cfg (the local lane's committed settings)"; exit 14; fi
  # The sandbox lane's settings: the keys file with the SANDBOX bucket's R2 lines in place of staging's (bd-53dnra) —
  # composed here, before anything starts, so a missing or wrong sandbox bucket stops the run (exit 14).
  local sbx_env=""
  if ! local_db_on; then sbx_env=$(bash "$HERE/sandbox-env.sh" "$keys" "$KEYS_DIR/niete-sandbox.env") || exit 14; fi
  local mock_port="${MOCK_PORT:-4010}" bot_port="${E2E_BOT_PORT:-3100}" phone_id="${E2E_PHONE_NUMBER_ID:-e2e-local}"
  local redis_port="${E2E_REDIS_PORT:-6390}" worker_port="${E2E_WORKER_HEALTH_PORT:-3201}"
  command -v redis-server >/dev/null 2>&1 || { log "redis-server not found — the queue worker needs it (brew install redis)"; exit 16; }
  local cassette_dir="${E2E_CASSETTE_DIR:-$REPO/.claude/qa/fixtures/cassettes}"; mkdir -p "$cassette_dir"   # committed fixture: recorded once, replayed by every run/clone
  # The database: the sandbox lines from the keys file, or (E2E_LOCAL_DB=1) this run's own local database.
  # dotenv keeps the FIRST value, so the keys file's SUPABASE_* must be REMOVED, not overridden below it.
  local db_kind=sandbox db_lines r2_port=""
  if local_db_on; then
    bash "$HERE/local-db.sh" up "$run_dir/db" >&2 || { log "local database did not come up — see $run_dir/db/"; exit 18; }
    db_lines=$(grep -E '^SUPABASE_(URL|SERVICE_ROLE_KEY)=' "$run_dir/db/db.env")
    db_kind=local
    r2_port="${LOCAL_R2_PORT:-54600}"
    kv() { [ -n "$keys" ] && sed -nE "s/^$1=(.*)$/\1/p" "$keys" | head -1 | tr -d "\"'"; }   # a keys-file value, if any
    # Files: the run's own, then the per-machine seed snapshot (no credential, no network), then — only when a
    # keys file exists — staging, read-only.
    ( cd "$src" && LOCAL_R2_UPSTREAM_ENDPOINT="$(kv R2_ENDPOINT)" LOCAL_R2_UPSTREAM_BUCKET="$(kv R2_BUCKET_NAME)" \
        LOCAL_R2_UPSTREAM_KEY_ID="$(kv R2_ACCESS_KEY_ID)" LOCAL_R2_UPSTREAM_SECRET="$(kv R2_SECRET_ACCESS_KEY)" \
        LOCAL_R2_BASE_DIR="${LOCAL_DB_HOME:-$HOME/.cache/niete-e2e-db}/seed/files" \
        LOCAL_R2_READ_LOG="$run_dir/r2-reads.log" \
        NODE_PATH="$src/bot/node_modules:$src/node_modules" exec node "$HERE/local-r2.js" "$r2_port" "$run_dir/r2" ) >"$run_dir/r2.log" 2>&1 &
    echo $! >"$run_dir/r2.pid"
    for i in $(seq 1 30); do curl -sf -m 2 "http://127.0.0.1:$r2_port/__health" >/dev/null 2>&1 && break; sleep 0.3; done
    curl -sf -m 2 "http://127.0.0.1:$r2_port/__health" >/dev/null 2>&1 || { log "local file store not healthy on $r2_port (see $run_dir/r2.log)"; down "$run_dir"; exit 18; }
    db_lines="$db_lines"$'\n'"R2_ENDPOINT=http://127.0.0.1:$r2_port"$'\n'"R2_ACCESS_KEY_ID=local"$'\n'"R2_SECRET_ACCESS_KEY=local"
  fi
  {
    if [ "$db_kind" = local ]; then
      # record mode: the lane's settings with the REAL AI vendor keys in place of its placeholders — and nothing
      # else from the keys file. dotenv keeps the LAST of a repeated key, so writing the keys file first let the
      # lane's placeholder win and every AI call 401'd (bd-hnhlgn.18).
      # Whenever the RECORD keys file is the one in use — mode record, or mode replay with the file present, which is
      # what --record-missing is — the real vendor keys go in through record-env.sh. Keyed on the mode alone, the
      # first --record-missing run composed the lane's placeholders and every live call answered "401 Missing
      # Authentication header"; nothing was recorded (bd-xeup1d).
      if [ "$keys_name" = niete-record.env ] && [ -n "$keys" ]; then bash "$HERE/record-env.sh" "$keys" "$lane_cfg"; else cat "$lane_cfg"; fi
      echo; echo "$db_lines"
    else printf '%s\n' "$sbx_env"; fi
    echo
    echo "# --- set by local-stack.sh for run $(basename "$run_dir") ---"
    echo "PORT=$bot_port"
    echo "PHONE_NUMBER_ID=$phone_id"
    echo "WHATSAPP_API_BASE=http://127.0.0.1:$mock_port"
    echo "E2E_COMMIT_SHA=$full"
    echo "E2E_CASSETTE=$cassette_mode"
    echo "E2E_CASSETTE_DIR=$cassette_dir"
    echo "E2E_CASSETTE_MISS_LOG=$run_dir/cassette-misses.jsonl"
    # Each miss's full request, one file per key, so a missing answer can be written by hand (bd-kbo9h0.36).
    echo "E2E_CASSETTE_MISS_DUMP=$run_dir/cassette-miss-requests"
    # Child test: the lane's scorer answers are Form A's, so every quarter reads card set A (lane-term-base.js).
    echo "CHILD_TEST_TERM_SET_BASE=${CHILD_TEST_TERM_SET_BASE:-$(node "$HERE/lane-term-base.js")}"
    # Profiling (bd-5zzbvq): every cassette-mediated vendor call, with replay ms and the recorded live ms.
    echo "E2E_CASSETTE_TRACE_LOG=$run_dir/cassette-trace.jsonl"
    # Feature flags the mock lane tests as SHIPPED, not inherited from whatever is (or isn't) in the
    # local keys file. LP_612_ENABLED: the grade 6-12 Pakistan LP corpus is live (bd-mww73) and the
    # sandbox DB is seeded; without this the bot falls to the Oxbridge fallback and lesson-plan/L03
    # fails. Overridable for a dev testing the flag-off path: LP_612_ENABLED=false bash commit-e2e.sh …
    echo "LP_612_ENABLED=${LP_612_ENABLED:-true}"
    # The region the bot runs as. Every NIETE deployment sets DEFAULT_REGION on Railway (sandbox:
    # niete-sandbox, staging: niete-staging); without it the lane's bot ran as region `default`, so every
    # region-gated feature (child-test /egra: ICT only, CHILD_TEST_REGIONS) was off and the lane did not test
    # the bot as deployed. Mirrors the sandbox; E2E_DEFAULT_REGION overrides it.
    echo "DEFAULT_REGION=${E2E_DEFAULT_REGION:-niete-sandbox}"
    # The lesson/quiz list behind /quiz (transcript-quiz-list + the TRANSCRIPT_QUIZ Flow) is flag-gated
    # at call time; with it unset /quiz falls to the old QuizOrchestrator and training T24 cannot list
    # a lesson-plan quiz. On by default here, like LP_612_ENABLED; no other mock driver sends /quiz.
    echo "TRANSCRIPT_QUIZ_ENABLED=${TRANSCRIPT_QUIZ_ENABLED:-true}"
    # Quizzes from Grades 6-12 lesson plans (quiz-sources.lp612SourceOn, read at call time) — on here so
    # training T71 can list a 6-12 lesson in /quiz; the config-gated T72/T73 flip it per process with
    # `local-stack.sh restart worker|bot <run_dir> QUIZ_LP612_SOURCE=off`.
    echo "QUIZ_LP612_SOURCE=${QUIZ_LP612_SOURCE:-on}"
    # Scripted vendor answers (e2e-cassette _takeFault): a driver writes rules into this file to force
    # "no usable model reply" / "the author never passed the checks" for one generation, then empties it.
    echo "E2E_CASSETTE_FAULTS=$run_dir/cassette-faults.json"
    # The class-quiz join lock is a minute in production; a rejoin scenario idled that long. 5 s here.
    echo "VIDEO_QUIZ_JOIN_LOCK_SECS=${VIDEO_QUIZ_JOIN_LOCK_SECS:-5}"
    # The transcript-quiz offer is a job delayed 240 s in production (transcript-quiz-offer.service.js); the coaching
    # walker waits for it and gave up at exactly 240 s on every completed run — four 240 s stalls per coaching run
    # and COA20/28/29/30 BLOCKED (bd-aqi0ay). 5 s here.
    echo "TRANSCRIPT_QUIZ_OFFER_DELAY_SECS=${E2E_TRANSCRIPT_QUIZ_OFFER_DELAY_SECS:-5}"
    # The WhatsApp send pacer (whatsapp-send-pacer.js) spaces sends to one phone 6 s apart once 8 are in flight —
    # Meta's pair rate limit. The mock Graph API has no such limit, and the driver is ONE phone talking every
    # 3 s, so from the 9th message on every reply waited ~3.3 s for a slot: 527 s of run 20261023-1006-par
    # (bd-k5gjje). Off here; the pacer's own tests (tests/whatsapp/send-pacing.redis.test.js) are its coverage.
    # E2E_WA_PAIR_PACING=on puts it back for a run that wants to see the pacing.
    echo "WA_PAIR_PACING=${E2E_WA_PAIR_PACING:-off}"
    # The per-phone inbound rate limit (whatsapp-bot.js: RATE_LIMIT_MAX per RATE_LIMIT_WINDOW_SECONDS, 30/60 s in
    # production) drops a message and answers "slow down". With the pacer off the driver — ONE phone — talks far
    # faster than any teacher, and training T24/T37 hit the limit on the first fixed run (bd-k5gjje). 1000 here.
    echo "RATE_LIMIT_MAX=${E2E_RATE_LIMIT_MAX:-1000}"
    # The /portal button is a cta_url, which whatsapp.service refuses without an https url; the lane's
    # PORTAL_URL is http://127.0.0.1:5173 (the web lane opens it in a browser). The WhatsApp mock lane never
    # follows the link, so run-suite.sh sets E2E_PORTAL_URL=https://127.0.0.1:5173 and M10/M21 see the button
    # (bd-1r3k2h). dotenv keeps the LAST of a repeated key, so this line wins over the lane file's.
    [ -n "${E2E_PORTAL_URL:-}" ] && echo "PORTAL_URL=${E2E_PORTAL_URL}"
    # The app_settings switch caches (config/app-settings-ttl.js: app-redirect and the six quiz modules that cache
    # the switches the drivers flip) expire in 1 s here instead of 30, so the harness settles 1.5 s after a flip
    # (run-suite E2E_APP_SETTING_SETTLE_MS) instead of 31 — 18 flips, 558 s in run 20261026-1616-par (bd-0vaqcg).
    echo "APP_SETTINGS_FLAG_TTL_MS=${E2E_APP_SETTINGS_FLAG_TTL_MS:-1000}"
    # observe capability gate (observe-gate.js:62) + the visit-picker Flow. keys/niete-local.env already
    # carries both real ids, and dotenv keeps the first value, so these are FALLBACKS for a clone whose
    # keys file lacks them — the ids match the committed flow fixtures (fixtures/flows/*.json + manifest),
    # so the emulator can open the visit Flow. MEWAKA truthy → /observe reaches the role gate (verified
    # safe for menu M14–M19: the "Observe a Teacher" row is canObserve(role)-gated in role-features.js,
    # NOT on this var). Override MEWAKA to empty to exercise the dark-safe OFF fall-through.
    echo "OBSERVE_MEWAKA_FLOW_ID=${OBSERVE_MEWAKA_FLOW_ID:-4360063587540938}"
    echo "OBSERVE_VISIT_FLOW_ID=${OBSERVE_VISIT_FLOW_ID:-2385271438550199}"
    # The visit Flow's behaviour flags, mirrored from the sandbox bot (railway variables, 2026-10-06). The
    # committed fixture IS the scheduling-UI Flow: its SELECT_SCHOOL is a Dropdown fed by data.options. With
    # OBSERVE_SCHEDULING_UI unset the handler took the legacy path (observe-visit-flow.handler.js:39, :735)
    # and answered INIT with the v1 NavigationList's data.items, so the dropdown rendered EMPTY and no
    # school→teacher→brief walk could start — the "seeded school does not surface" blocker. Overridable.
    echo "OBSERVE_SCHEDULING_UI=${OBSERVE_SCHEDULING_UI:-true}"
    echo "OBSERVE_STAGE_SCREENS=${OBSERVE_STAGE_SCREENS:-true}"
    echo "OBSERVE_OBS_ACTION=${OBSERVE_OBS_ACTION:-true}"
    echo "OBSERVE_FRAMEWORK=${OBSERVE_FRAMEWORK:-fico}"
    echo "OBSERVE_FICO_FLOW_HAS_FIDELITY=${OBSERVE_FICO_FLOW_HAS_FIDELITY:-editable}"
    echo "OBSERVE_CAPTURE_GATES_ENABLED=${OBSERVE_CAPTURE_GATES_ENABLED:-true}"
    # The teacher's visit notice (observe-teacher-notice.service.js). Its templates go to the MOCK Graph API
    # here, into the fixture teacher's own outbox, so nothing reaches a real phone.
    echo "OBSERVE_TEACHER_NOTIFY_ENABLED=${OBSERVE_TEACHER_NOTIFY_ENABLED:-true}"
    # The teacher-invite template for a report sent outside the 24h window. Unset, the code defaults to the
    # Tanzanian observation_report_sw in Swahili (observe-send.service.js reportTemplateConfig) — the sandbox
    # bot sets NIETE's own (railway variables, 2026-10-06), so mirror it or OBS11/OBS18 judge the wrong market.
    echo "OBSERVE_REPORT_TEMPLATE=${OBSERVE_REPORT_TEMPLATE:-observation_report_niete_v2}"
    echo "OBSERVE_REPORT_TEMPLATE_LANG=${OBSERVE_REPORT_TEMPLATE_LANG:-en}"
    # The NIETE deployment scores on FICO (NIETE-Rumi/.env: DEFAULT_OBSERVATION_FRAMEWORK=fico); without it the
    # framework-selector falls to oecd and a coaching run here renders the PDFKit report with no fidelity
    # section and no photo reading — coaching COA05/07/19/27/28/29 could never be judged (run 20260930-0649).
    # dotenv keeps the FIRST value, so a keys file that sets it wins; this is the fallback.
    echo "DEFAULT_OBSERVATION_FRAMEWORK=${DEFAULT_OBSERVATION_FRAMEWORK:-fico}"
    echo "NODE_ENV=test"
    echo "QUEUE_DRIVER=bullmq"
    echo "REDIS_URL=redis://127.0.0.1:$redis_port"
    echo "WORKER_QUEUES=main,quiz"
    echo "SQS_WORKER_HEALTH_PORT=$worker_port"
    echo "FLOW_PRIVATE_KEY_B64=$flow_priv_b64"
    echo "FLOW_PUBLIC_KEY_B64=$flow_pub_b64"
  } > "$src/.env"
  printf '%s' "$flow_pub_b64" > "$run_dir/flow-public-key.b64"
  rm -f "$run_dir/cassette-misses.jsonl" "$run_dir/cassette-trace.jsonl"

  # 4. processes
  # `exec` so the recorded pid IS node's, not a wrapper subshell's — killing a wrapper left the
  # real process alive on the port (first live run, 2026-09-07).
  # A PRIVATE redis: its own port, nothing persisted, dies with the run — never the developer's redis.
  ( exec redis-server --port "$redis_port" --save "" --appendonly no --bind 127.0.0.1 --loglevel warning ) >"$run_dir/redis.log" 2>&1 &
  echo $! >"$run_dir/redis.pid"
  ( cd "$src" && PHONE_NUMBER_ID="$phone_id" MOCK_PORT="$mock_port" MOCK_BOT_URL="http://127.0.0.1:$bot_port" \
      MOCK_TRANSCRIPT="$run_dir/transcript.jsonl" \
      exec node bot/scripts/e2e/mock-graph-api.js ) >"$run_dir/mock.log" 2>&1 &
  echo $! >"$run_dir/mock.pid"
  # The machine's router DNS has dropped mid-run for 15+ minutes (four runs, Sept 2026): bot, worker
  # and mock preload a resolver fallback (bot/scripts/e2e/dns-pin.js) that answers from 1.1.1.1 only
  # when the OS lookup fails. NODE_OPTIONS must be in the process env, not .env. E2E_DNS_FALLBACK=off.
  export NODE_OPTIONS="--require \"$src/bot/scripts/e2e/dns-pin.js\""   # quoted: the workspace path has spaces
  ( cd "$src" && exec node bot/whatsapp-bot.js ) >"$run_dir/bot.log" 2>&1 &
  echo $! >"$run_dir/bot.pid"
  ( cd "$src" && exec node bot/workers/sqs-worker.js ) >"$run_dir/worker.log" 2>&1 &
  echo $! >"$run_dir/worker.pid"
  echo "$mock_port $bot_port $redis_port $worker_port${r2_port:+ $r2_port}" >"$run_dir/ports"
  for i in $(seq 1 30); do redis-cli -p "$redis_port" ping 2>/dev/null | grep -q PONG && break; sleep 0.3; done
  redis-cli -p "$redis_port" ping 2>/dev/null | grep -q PONG || { log "redis not answering on $redis_port (see $run_dir/redis.log)"; down "$run_dir"; exit 16; }

  local i health
  for i in $(seq 1 30); do curl -sf -m 2 "http://127.0.0.1:$mock_port/health" >/dev/null 2>&1 && break; sleep 0.5; done
  curl -sf -m 2 "http://127.0.0.1:$mock_port/health" >/dev/null 2>&1 || { log "mock-graph-api not healthy on $mock_port (see $run_dir/mock.log)"; down "$run_dir"; exit 15; }
  for i in $(seq 1 120); do health=$(curl -sf -m 2 "http://127.0.0.1:$bot_port/health" 2>/dev/null) && break; sleep 0.5; done
  [ -n "${health:-}" ] || { log "bot not healthy on $bot_port after 60s (see $run_dir/bot.log)"; down "$run_dir"; exit 12; }
  for i in $(seq 1 120); do curl -sf -m 2 "http://127.0.0.1:$worker_port/health" >/dev/null 2>&1 && break; sleep 0.5; done
  curl -sf -m 2 "http://127.0.0.1:$worker_port/health" >/dev/null 2>&1 || { log "queue worker not healthy on $worker_port after 60s (see $run_dir/worker.log)"; down "$run_dir"; exit 17; }
  local running; running=$(printf '%s' "$health" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("commit") or "")')
  if [ "$running" != "$full" ]; then log "/health reports commit '${running:-null}', wanted $full — refusing to drive"; down "$run_dir"; exit 13; fi

  STACK_CASSETTE_MODE="$cassette_mode" STACK_DB="$db_kind" python3 - "$run_dir/stack.json" "$full" "$src" "$bot_port" "$mock_port" "$phone_id" "$want" "$bot_root/bot/node_modules" "$cassette_dir" "$run_dir/flow-public-key.b64" "$REPO/.claude/qa/fixtures/flows" <<'PY'
import json, sys, datetime, os
p, sha, src, bot, mock, phone, lock, nm, cas, pubkey_file, flows_dir = sys.argv[1:]
json.dump({"commit_sha": sha, "worktree": src, "bot_url": "http://127.0.0.1:%s" % bot, "mock_url": "http://127.0.0.1:%s" % mock, "worker": True, "queue": "bullmq",
           "flow_public_key_file": pubkey_file, "flows_dir": flows_dir, "flows": "emulated",
           "phone_number_id": phone, "lock_blob": lock, "node_modules": nm, "cassette_dir": cas, "cassette_mode": os.environ.get("STACK_CASSETTE_MODE", "replay-strict"), "db": os.environ.get("STACK_DB", "sandbox"), "files": "local" if os.environ.get("STACK_DB") == "local" else "r2:sandbox",
           "started_at": datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")}, open(p, "w"), indent=1)
PY
  log "up: bot $full on :$bot_port ← mock :$mock_port · worker :$worker_port · redis :$redis_port (worktree $src)"
  cat "$run_dir/stack.json"
}

# descendants <pid> → every live descendant of pid, one per line (pgrep -P walks one level; recurse).
descendants() { local c; for c in $(pgrep -P "$1" 2>/dev/null); do echo "$c"; descendants "$c"; done; }

# down stops ONLY what this run started: the pids it recorded in <run_dir>/*.pid and their children — never
# "whatever listens on this run's ports" (bd-q8wt5e.36). When `up` refused to drive (exit 13: another run's stack
# answered on these ports), that listener is the other run's; the old port sweep SIGTERMed a web run's whole
# stack (30 Nov). A recorded pid that already exited is skipped, so a reused pid number is never signalled.
down() {
  local run_dir="$1" f pid port owned=" "
  for f in worker bot mock redis r2; do
    [ -f "$run_dir/$f.pid" ] || continue
    pid=$(cat "$run_dir/$f.pid" 2>/dev/null)
    case "$pid" in ''|*[!0-9]*) ;; *) kill -0 "$pid" 2>/dev/null && owned="$owned$pid $(descendants "$pid" | tr '\n' ' ')";; esac
  done
  # The whole tree is listed BEFORE anything is signalled: a child whose parent dies is re-parented and lost.
  for pid in $owned; do kill "$pid" >/dev/null 2>&1 || true; done
  rm -f "$run_dir"/{worker,bot,mock,redis,r2}.pid
  # Belt and braces, own processes only: a listener on this run's ports that this run started still goes; any
  # other listener is another run's and is left alone.
  if [ -f "$run_dir/ports" ]; then
    for port in $(cat "$run_dir/ports"); do
      for pid in $(port_pids "$port"); do
        case "$owned" in *" $pid "*) kill "$pid" >/dev/null 2>&1 || true;;
          *) log "down: port $port is held by pid $pid, which this run did not start — left alone";; esac
      done
    done
    rm -f "$run_dir/ports"
  fi
  if [ -d "$run_dir/src" ]; then
    rm -f "$run_dir/src/bot/node_modules" "$run_dir/src/node_modules" "$run_dir/src/.env"
    git -C "$REPO" worktree remove --force "$run_dir/src" >/dev/null 2>&1 || rm -rf "$run_dir/src"
  fi
  git -C "$REPO" worktree prune >/dev/null 2>&1 || true
  [ -d "$run_dir/db" ] && bash "$HERE/local-db.sh" down "$run_dir/db" >/dev/null 2>&1
  log "down: $run_dir"
}

# restart <bot|worker> <run_dir> [KEY=VAL ...] — the same process again with env overrides on top of
# the composed .env (a switch flipped on one service and not another: training T72/T73). The new pid
# replaces the old in <run_dir>/<proc>.pid so `down` still owns it.
restart() {
  local proc="$1" run_dir="$2"; shift 2
  local src="$run_dir/src"; [ -d "$src" ] || { log "restart: no $src"; exit 2; }
  local _more   # a local run appends its file-store port; it must not land in worker_port
  read -r mock_port bot_port redis_port worker_port _more <"$run_dir/ports"
  export NODE_OPTIONS="--require \"$src/bot/scripts/e2e/dns-pin.js\""   # quoted: the workspace path has spaces
  if [ -f "$run_dir/$proc.pid" ]; then kill "$(cat "$run_dir/$proc.pid")" >/dev/null 2>&1 || true; fi
  case "$proc" in
    bot)
      for i in $(seq 1 40); do port_listening "$bot_port" || break; sleep 0.25; done
      ( cd "$src" && exec env "$@" node bot/whatsapp-bot.js ) >>"$run_dir/bot.log" 2>&1 &
      echo $! >"$run_dir/bot.pid"
      for i in $(seq 1 120); do curl -sf -m 2 "http://127.0.0.1:$bot_port/health" >/dev/null 2>&1 && break; sleep 0.5; done
      curl -sf -m 2 "http://127.0.0.1:$bot_port/health" >/dev/null 2>&1 || { log "restart: bot not healthy on $bot_port"; exit 12; };;
    worker)
      for i in $(seq 1 40); do port_listening "$worker_port" || break; sleep 0.25; done
      ( cd "$src" && exec env "$@" node bot/workers/sqs-worker.js ) >>"$run_dir/worker.log" 2>&1 &
      echo $! >"$run_dir/worker.pid"
      for i in $(seq 1 120); do curl -sf -m 2 "http://127.0.0.1:$worker_port/health" >/dev/null 2>&1 && break; sleep 0.5; done
      curl -sf -m 2 "http://127.0.0.1:$worker_port/health" >/dev/null 2>&1 || { log "restart: worker not healthy on $worker_port"; exit 13; };;
    *) log "restart: proc must be bot|worker"; exit 2;;
  esac
  log "restart: $proc with ${*:-no overrides}"
}

# retarget <sha> <run_dir> — move a RUNNING stack's code to another commit and keep everything else: the
# database, redis, the mock and the file store (bd-i56c2u: the developer's own portal follows their commits).
# Stops the bot and worker (their code is about to move under them) and leaves starting them to the caller,
# who knows the env overrides they ran with: `restart bot|worker`, then `verify`. The mock keeps the code it
# loaded at `up`. Exit 11 on an unknown commit, with the worktree untouched.
retarget() {
  local sha="$1" run_dir="$2" src="$2/src"
  [ -d "$src" ] && [ -f "$run_dir/stack.json" ] || { log "retarget: no running stack at $run_dir"; exit 2; }
  local full; full=$(git -C "$REPO" rev-parse --verify "${sha}^{commit}" 2>/dev/null) || { log "retarget: unknown commit $sha"; exit 11; }
  local old; old=$(git -C "$src" rev-parse HEAD)
  # Everything that can refuse is checked BEFORE the bot and worker stop, so a refusal leaves them running.
  # node_modules and .env are untracked links/files the lane adds after its own clean check in `up`.
  [ -z "$(git -C "$src" status --porcelain --untracked-files=no)" ] || { log "retarget: $src has local changes — nothing stopped"; exit 11; }
  local f; for f in worker bot; do
    [ -f "$run_dir/$f.pid" ] && { kill "$(cat "$run_dir/$f.pid")" >/dev/null 2>&1 || true; }
  done
  git -C "$src" checkout -q --detach "$full" 2>/dev/null || { log "retarget: checkout of $full failed in $src"; exit 11; }
  [ "$(git -C "$src" rev-parse HEAD)" = "$full" ] || { log "retarget: worktree is not at $full"; exit 11; }
  # A lockfile that changed between the two commits gets its own module tree, exactly as `up` provisions it.
  local prov="$HERE/provision-local-modules.sh" kind lock link tree
  for kind in bot root; do
    if [ "$kind" = bot ]; then lock=bot/package-lock.json; link="$src/bot/node_modules"; else lock=package-lock.json; link="$src/node_modules"; fi
    [ "$(git -C "$REPO" rev-parse -q --verify "$old:$lock")" = "$(git -C "$REPO" rev-parse -q --verify "$full:$lock")" ] && continue
    if [ "$kind" = bot ]; then tree=$(bash "$prov" --repo "$REPO" --sha "$full" --kind bot --installed-root "$NM_BOT") || { log "retarget: no bot modules for $full"; exit 10; }; tree="$tree/bot/node_modules"
    else tree=$(bash "$prov" --repo "$REPO" --sha "$full" --kind root --installed-root "$NM_ROOT") || { log "retarget: no root modules for $full"; exit 10; }; tree="$tree/node_modules"; fi
    rm -f "$link"; ln -s "$tree" "$link"
  done
  python3 - "$src/.env" "$run_dir/stack.json" "$full" <<'PY'
import json, sys
env, stack, sha = sys.argv[1:]
lines = [l for l in open(env).read().splitlines() if not l.startswith("E2E_COMMIT_SHA=")]
open(env, "w").write("\n".join(lines + ["E2E_COMMIT_SHA=" + sha]) + "\n")
d = json.load(open(stack)); d["commit_sha"] = sha; json.dump(d, open(stack, "w"), indent=1)
PY
  log "retarget: ${old:0:9} → ${full:0:9} in $src (database kept)"
}

# verify <run_dir> — the bot's /health must report the commit stack.json names (exit 13 otherwise).
verify() {
  local run_dir="$1" _m bot_port _rest health want running
  read -r _m bot_port _rest <"$run_dir/ports"
  want=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["commit_sha"])' "$run_dir/stack.json")
  health=$(curl -sf -m 3 "http://127.0.0.1:$bot_port/health" 2>/dev/null)
  running=$(printf '%s' "$health" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("commit") or "")' 2>/dev/null)
  [ "$running" = "$want" ] || { log "verify: /health reports '${running:-nothing}', wanted $want"; exit 13; }
}

case "$CMD" in
  up)   up "${1:-}" "${2:-}";;
  down) down "${1:?run_dir}";;
  restart) restart "${1:?bot|worker}" "${2:?run_dir}" "${@:3}";;
  retarget) retarget "${1:?sha}" "${2:?run_dir}";;
  verify) verify "${1:?run_dir}";;
  *) echo "usage: local-stack.sh up <sha> <run_dir> | down <run_dir> | restart bot|worker <run_dir> [KEY=VAL ...] | retarget <sha> <run_dir> | verify <run_dir>" >&2; exit 2;;
esac
