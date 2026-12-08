#!/usr/bin/env node
'use strict';
/**
 * page-get — one GET against the portal's signed-link pages (/v clip player, /cr report page), served in this process
 * by the portal's OWN routers, against the local stack's database.
 *
 *   node bot/scripts/e2e/page-get.js url <url-or-path> <outFile>        GET that path (a /v/<token> link the bot sent)
 *   node bot/scripts/e2e/page-get.js cr  <coachingSessionId> <outFile>  sign the session's /cr link, then GET it
 *   … [KEY=VAL ...] after the outFile: env overrides read at call time (VIDEO_RECO_ENABLED, VIDEO_RECO_CR_CARD)
 *
 * The mock lane runs the bot and the worker, not the portal (dashboard/index.js). The pages a WhatsApp button opens
 * are the dashboard's createVideoRecoRouter and createCoachingReportRouter, which sign nobody in: the token in the
 * link is the credential. This mounts those two routers on a bare express app on an ephemeral port and fetches the
 * page, so a scenario reads the page the teacher would open. Writes {"ok","status","path","html"} to outFile.
 * Run from the stack's source checkout (RUN_DIR/src); refuses the production project. Mock lane only.
 */
const path = require('path');
const fs = require('fs');
const root = process.cwd();
const envFile = fs.existsSync(path.join(root, '.env')) ? path.join(root, '.env') : path.join(root, 'bot', '.env');
require(path.join(root, 'bot', 'node_modules', 'dotenv')).config({ path: envFile });
const [mode, arg, outFile, ...kv] = process.argv.slice(2);
for (const pair of kv) { const i = pair.indexOf('='); if (i > 0) process.env[pair.slice(0, i)] = pair.slice(i + 1); }
if (String(process.env.SUPABASE_URL || '').includes('ihzciabopbttygxxgrkm')) { console.error('page-get: refusing the NIETE production project'); process.exit(3); }
if (!['url', 'cr'].includes(mode) || !arg || !outFile) { console.error('usage: page-get.js url <url-or-path> | cr <sessionId>  <outFile> [KEY=VAL ...]'); process.exit(2); }
const emit = (o) => fs.writeFileSync(outFile, JSON.stringify(o));
// The portal's packages (express-rate-limit, @supabase/supabase-js) may be installed only under bot/ on a lane clone:
// let dashboard/ resolve them there too, as a fallback after its own lookup.
process.env.NODE_PATH = [process.env.NODE_PATH, path.join(root, 'node_modules'), path.join(root, 'bot', 'node_modules')].filter(Boolean).join(path.delimiter);
require('module').Module._initPaths();
(async () => {
  const express = require('express');
  let target;
  if (mode === 'url') {
    target = /^https?:/i.test(arg) ? new URL(arg).pathname : arg;
  } else {
    const supabase = require(path.join(root, 'bot', 'shared', 'config', 'supabase'));
    const { data: s, error } = await supabase.from('coaching_sessions').select('id, user_id').eq('id', arg).single();
    if (error || !s) { emit({ ok: false, err: 'session not found: ' + (error && error.message) }); process.exit(1); }
    const { signReportLink, REPORT_PATH } = require(path.join(root, 'bot', 'shared', 'services', 'coaching', 'report-link-token'));
    const token = signReportLink({ sessionId: s.id, userId: s.user_id });
    if (!token) { emit({ ok: false, err: 'no /cr token (INTERNAL_API_KEY or SUPABASE_URL missing in the stack env)' }); process.exit(1); }
    target = `${REPORT_PATH}/${token}`;
  }
  const app = express();
  app.use(require(path.join(root, 'dashboard', 'routes', 'coaching-report.routes')).createCoachingReportRouter());
  app.use(require(path.join(root, 'dashboard', 'routes', 'video-reco.routes')).createVideoRecoRouter());
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const port = server.address().port;
  // a phone's in-app browser, not a link-preview crawler (the /v route serves crawlers a page without the media)
  const res = await fetch(`http://127.0.0.1:${port}${target}`, { headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 WhatsApp/2.24' }, redirect: 'manual' });
  const html = await res.text();
  server.close();
  emit({ ok: true, status: res.status, path: target, location: res.headers.get('location'), html });
  process.exit(0);
})().catch((e) => { emit({ ok: false, err: String(e && e.message || e).slice(0, 400) }); process.exit(1); });
