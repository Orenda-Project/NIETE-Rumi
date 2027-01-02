'use strict';
/* niete_child_test_score_tick.cjs — one tick of the child test's score recovery (conversation/recovery.js sweepOnce),
 * now, in this process, against the local stack (bd-kbo9h0.31.25, CT18). Run from the run's source checkout (cwd), as
 * bot/scripts/e2e/sweep.js runs the other sweeps: same modules, same database, Redis, mock Graph API and scripted
 * vendor faults (the stack's .env) — only the trigger is ours. KEY=VAL arguments override the env (CHILD_TEST_ENABLED).
 * Runs only on a test database (bot/shared/config/known-test-databases.js). Prints one JSON line: { ok, result } | { ok:false, err }.
 */
const fs = require('fs');
const path = require('path');

const root = process.cwd();
const envFile = fs.existsSync(path.join(root, '.env')) ? path.join(root, '.env') : path.join(root, 'bot', '.env');
require(path.join(root, 'bot', 'node_modules', 'dotenv')).config({ path: envFile });
for (const pair of process.argv.slice(2)) { const i = pair.indexOf('='); if (i > 0) process.env[pair.slice(0, i)] = pair.slice(i + 1); }
const { testDatabase, REFUSAL } = require(path.join(__dirname, '..', '..', '..', 'bot', 'shared', 'config', 'known-test-databases'));
if (!testDatabase(process.env.SUPABASE_URL)) { console.log(JSON.stringify({ ok: false, err: REFUSAL })); process.exit(3); }
(async () => {
  try {
    const cache = require(path.join(root, 'bot', 'shared', 'services', 'cache', 'railway-redis.service'));
    const t0 = Date.now();
    while (!(cache.isAvailable && cache.isAvailable()) && Date.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 300));
  } catch (_) { /* the sweep fails closed on its own */ }
  const recovery = require(path.join(root, 'bot', 'shared', 'services', 'child-test', 'conversation', 'recovery.js'));
  const result = await recovery.sweepOnce();
  console.log(JSON.stringify({ ok: true, result }));
  process.exit(0);
})().catch((e) => { console.log(JSON.stringify({ ok: false, err: String((e && e.message) || e).slice(0, 300) })); process.exit(1); });
