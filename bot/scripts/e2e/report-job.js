#!/usr/bin/env node
'use strict';
/**
 * report-job — run ONE coaching session's report_generation now, in this process, against the local stack.
 *
 *   node bot/scripts/e2e/report-job.js <coachingSessionId> [KEY=VAL ...]   → {"ok":true,"report":"…","sessionId":"…"}
 *
 * The same call the worker's `report_generation` case makes (CoachingService.generateReport, sqs-worker.js), on the
 * same DB, Redis, mock Graph API and cassette library — only the trigger is ours. KEY=VAL pairs after the session id
 * are env overrides read at call time (the VIDEO_RECO_* switches), so one scenario's switches never reach the stack's
 * own worker. Running it twice for one session is the "report job runs twice" lever (report-piece-once).
 * Run from the stack's source checkout (RUN_DIR/src); refuses the production project. Mock lane only.
 */
const path = require('path');
const fs = require('fs');
const root = process.cwd();
const envFile = fs.existsSync(path.join(root, '.env')) ? path.join(root, '.env') : path.join(root, 'bot', '.env');
require(path.join(root, 'bot', 'node_modules', 'dotenv')).config({ path: envFile });
const [sessionId, ...kv] = process.argv.slice(2);
for (const pair of kv) { const i = pair.indexOf('='); if (i > 0) process.env[pair.slice(0, i)] = pair.slice(i + 1); }
if (String(process.env.SUPABASE_URL || '').includes('ihzciabopbttygxxgrkm')) {
  console.error('report-job: refusing to touch the NIETE production project');
  process.exit(3);
}
if (!sessionId) { console.error('usage: report-job.js <coachingSessionId> [KEY=VAL ...]'); process.exit(2); }
// One line the caller finds by shape; the bot's logger wraps everything else it prints.
const emit = (o) => console.log(JSON.stringify({ reportJob: true, ...o }));
(async () => {
  // report-piece-once claims each piece in Redis and fails OPEN while the client connects; wait for it, briefly,
  // so a second run for the same session meets the first run's claims (as the worker would).
  try {
    const cache = require(path.join(root, 'bot', 'shared', 'services', 'cache', 'railway-redis.service'));
    const t0 = Date.now();
    while (!(cache.isAvailable && cache.isAvailable()) && Date.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 300));
  } catch (_) { /* the report runs without the claim, as it would on a Redis outage */ }
  const CoachingService = require(path.join(root, 'bot', 'shared', 'services', 'coaching-orchestrator.service'));
  await CoachingService.generateReport(sessionId, {});
  // recordReportPath and markSent are not awaited by the report (fire and forget): give them their write before exit
  await new Promise((r) => setTimeout(r, 4000));
  emit({ ok: true, sessionId });
  process.exit(0);
})().catch((e) => { emit({ ok: false, sessionId, err: String(e && e.message || e).slice(0, 400) }); process.exit(1); });
