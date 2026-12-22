#!/usr/bin/env bash
# local-stack.sh down stops only what THIS run started — never "whatever listens on this run's ports" (bd-q8wt5e.36).
# Incident 2026-11-30: a mock run's `up` found slot 6 already served by a web run's stack (its own redis could not
# bind :6396; /health on :3106 answered with the web run's commit) -> "refusing to drive" -> down(). down's
# "belt and braces" port sweep then SIGTERMed every listener on the slot's ports: the web run's redis, bot, mock,
# worker and file store died mid-run (bd-d2zge: a run must not kill another run's ports).
# Stand-in listeners play "the other run"; small node processes play this run's own.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fails=0
t() { if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FAIL $1: want [$3] got [$2]"; fails=$((fails+1)); fi; }

# stdout/stderr to /dev/null: inside $( ) a child holding the pipe would block the substitution forever.
listen() { node -e "require('http').createServer((q,s)=>s.end('x')).listen($1,'127.0.0.1')" >/dev/null 2>&1 & echo $!; }
alive_port() { curl -sf -m 2 "http://127.0.0.1:$1/" >/dev/null 2>&1 && echo alive || echo dead; }
alive_pid() { kill -0 "$1" 2>/dev/null && echo alive || echo dead; }
wait_up() { local i; for i in $(seq 1 25); do [ "$(alive_port "$1")" = alive ] && return; sleep 0.2; done; }
tmp="$(mktemp -d)/run dir"; mkdir -p "$tmp"
trap 'jobs -p | xargs kill 2>/dev/null; pkill -f "e2e-down-test-$$" 2>/dev/null; rm -rf "$(dirname "$tmp")"' EXIT

# ---- 1. the incident: this run refused to drive; its ports are held by ANOTHER run's processes.
# Its own redis died at once (could not bind) — the recorded pid is gone; its bot is still alive but never got the port.
P_BOT=55813 P_REDIS=55896 P_MOCK=55713 P_WORKER=55913
foreign_bot=$(listen $P_BOT); foreign_redis=$(listen $P_REDIS); wait_up $P_BOT; wait_up $P_REDIS
own_bot=$(node -e "setInterval(()=>{},1e6) // e2e-down-test-$$" >/dev/null 2>&1 & echo $!)
dead=$(sh -c 'echo $$'); # a pid that has exited: what a redis that could not bind leaves behind
echo "$P_MOCK $P_BOT $P_REDIS $P_WORKER" > "$tmp/ports"
echo "$own_bot" > "$tmp/bot.pid"; echo "$dead" > "$tmp/redis.pid"
bash "$HERE/local-stack.sh" down "$tmp" >/dev/null 2>&1
t "AC1 the other run's bot (listening on this run's bot port) survives down" "$(alive_port $P_BOT)" "alive"
t "AC1 the other run's redis (listening on this run's redis port) survives down" "$(alive_port $P_REDIS)" "alive"
sleep 0.3
t "AC2 this run's own bot process is stopped" "$(alive_pid "$own_bot")" "dead"
t "AC2 the pid files are cleared" "$(ls "$tmp"/*.pid 2>/dev/null | wc -l | tr -d ' ')" "0"
kill "$foreign_bot" "$foreign_redis" 2>/dev/null

# ---- 2. what the sweep was for: a recorded process's CHILD still holding the port is this run's, and goes.
P_OWN=55814
own_parent=$(bash -c "node -e \"require('http').createServer((q,s)=>s.end('x')).listen($P_OWN,'127.0.0.1') // e2e-down-test-$$\" & wait" >/dev/null 2>&1 & echo $!)
wait_up $P_OWN
echo "$P_OWN" > "$tmp/ports"; echo "$own_parent" > "$tmp/bot.pid"
bash "$HERE/local-stack.sh" down "$tmp" >/dev/null 2>&1
for i in $(seq 1 15); do [ "$(alive_port $P_OWN)" = dead ] && break; sleep 0.2; done
t "AC3 a listener this run started (child of a recorded pid) is stopped" "$(alive_port $P_OWN)" "dead"

echo; if [ "$fails" -eq 0 ]; then echo "local-stack-down: all passed"; else echo "local-stack-down: $fails failed"; fi
exit $([ "$fails" -eq 0 ] && echo 0 || echo 1)
