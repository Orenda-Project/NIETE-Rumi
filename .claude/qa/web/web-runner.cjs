#!/usr/bin/env node
// web-runner — drive one web feature's scenarios in headless Chromium (bd-hnhlgn.5).
// Started by scripts/qa/e2e-web.sh once the local stack is up; reads everything from the environment:
//   WEB_FEATURE   feature module under .claude/qa/web/features/<name>.cjs
//   WEB_BASE_URL  the run's portal, e.g. http://localhost:4105
//   WEB_EVIDENCE  directory for results.json + one PNG per failed scenario
//   WEB_PSQL / WEB_PG_PORT / WEB_DB_NAME   this run's OWN local database, for scenario set-up (ctx.sql)
//   WEB_ONLY      optional comma list of scenario ids
//   WEB_SHARD     optional k/n: run only the k-th of n contiguous slices of the (picked) scenarios, in run order — a long
//                 feature runs as n stacks side by side (e2e-web.sh E2E_WEB_SHARDS, bd-a7upa5)
//   WEB_HEADED=1 / WEB_SLOWMO=<ms>   watch it: a visible browser, every action slowed down
//   WEB_AUDIO=1   let a hidden run play sound (it is muted by default; a headed run always has sound)
//   WEB_RUN_DIR   the run dir: its db/db.env names the run's own database, which ctx.rows / snapshot / dataRules read
//   WEB_MOCK_URL  this run's mock WhatsApp (Graph API stand-in): POST /inject, GET /outbox — WhatsApp → portal scenarios
// Exit 0 when every scenario passed, 1 otherwise; results.json is written either way.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { launchOptions, silenceSpeech } = require('./launch-options.cjs');
const { dataApi } = require('./data-api.cjs');

const ROOT = path.resolve(__dirname, '..', '..', '..');

function loadChromium() {
  for (const dir of [path.join(ROOT, 'portal'), ROOT]) {
    try { return require(require.resolve('playwright-core', { paths: [dir] })).chromium; } catch (_) { /* next */ }
  }
  throw new Error('playwright-core not found — run: npm ci --prefix portal');
}

// The scenarios this run drives: those named by --only (all when none), then the k-th of n contiguous slices of them.
// Contiguous, not every n-th: a feature orders its scenarios so ones needing the same 30 s-cached switch sit together,
// and a slice keeps that grouping (each scenario still sets its own switch, so any slice is correct on its own).
function pick(scenarios, only, shard) {
  const chosen = scenarios.filter((s) => !only.length || only.includes(s.id));
  const m = /^([1-9][0-9]*)\/([1-9][0-9]*)$/.exec(shard || '');
  if (!shard) return chosen;
  if (!m || Number(m[1]) > Number(m[2])) throw new Error('WEB_SHARD must be k/n with 1 <= k <= n, got ' + shard);
  const k = Number(m[1]), n = Number(m[2]);
  return chosen.slice(Math.floor((k - 1) * chosen.length / n), Math.floor(k * chosen.length / n));
}

// A feature's run-wide set-up (module export `before(ctx)`): once per run, before any scenario — a schema patch or a
// seed every scenario may rely on. It must not live inside one scenario: a shard without that scenario never gets it.
async function runBefore(mod, ctx) {
  if (mod && typeof mod.before === 'function') await mod.before(ctx);
}

// Data E2E reads (bd-5b3u70.16): ctx.rows / snapshot / dataRules / dataKeys on this run's own database
// (<WEB_RUN_DIR>/db/db.env), the same calls a mock lane driver gets as api.*. data-api.cjs.
function dataCtx(env) {
  return dataApi({ runDir: env.WEB_RUN_DIR || '', repo: ROOT });
}

// The evidence a driver attached to a thrown error ({ data } from a failed data step): kept on the FAIL row, so the run
// row counts that data check as failed instead of as a scenario with no data part (e2e-web.sh row_from).
function failEvidence(e) {
  return e && e.evidence && typeof e.evidence === 'object' ? e.evidence : null;
}

async function main() {
  const env = process.env;
  const feature = env.WEB_FEATURE;
  const evidence = env.WEB_EVIDENCE;
  const mod = require(path.join(__dirname, 'features', feature + '.cjs'));
  const only = (env.WEB_ONLY || '').split(',').map((s) => s.trim()).filter(Boolean);
  const picked = pick(mod.scenarios, only, env.WEB_SHARD);
  fs.mkdirSync(evidence, { recursive: true });

  const sql = async (text) => {
    if (!env.WEB_DB_NAME) throw new Error('no run database (WEB_DB_NAME) — set-up SQL refused');
    // Parallel stacks share one local Postgres; while they start up its connection table can be full for a moment
    // ("sorry, too many clients already"). That is retried — any other SQL error fails the scenario at once.
    for (let attempt = 1; ; attempt++) {
      try {
        // -A -t: unaligned, tuples only — a SELECT comes back as lines of |-separated values, so a driver can read the
        // database it set up (a session's student, a count) as well as write it. Empty for an UPDATE/INSERT/DELETE.
        const out = execFileSync(env.WEB_PSQL || 'psql', ['-h', '127.0.0.1', '-p', env.WEB_PG_PORT, '-U', 'postgres',
          '-d', env.WEB_DB_NAME, '-v', 'ON_ERROR_STOP=1', '-qAtc', text], { stdio: ['ignore', 'pipe', 'pipe'] });
        return String(out || '').trim();
      } catch (e) {
        // keep Postgres's own words — "Command failed" alone says nothing about why
        const why = String((e.stderr && e.stderr.toString()) || e.message).trim().split('\n').slice(-2).join(' | ');
        if (/too many clients/i.test(why) && attempt < 4) { await new Promise((r) => setTimeout(r, 1500 * attempt)); continue; }
        throw new Error('set-up SQL failed on the run database: ' + why);
      }
    }
  };
  const ctx = { baseUrl: env.WEB_BASE_URL.replace(/\/$/, ''), sql,
    mockUrl: (env.WEB_MOCK_URL || '').replace(/\/$/, ''), headed: env.WEB_HEADED === '1',
    // this run's bot, its internal key and its run dir (<run>/src is the bot's detached worktree): for drivers that mint
    // the bot's own tokens or call its internal API exactly as the portal does (x-api-key)
    botUrl: (env.WEB_BOT_URL || '').replace(/\/$/, ''), internalKey: env.WEB_INTERNAL_KEY || '', runDir: env.WEB_RUN_DIR || '',
    ...dataCtx(env) };

  const started = Date.now();
  const results = [];
  // A driver's stray async error (a route handler, a page listener) must fail THAT scenario, never kill the run:
  // 2026-10-16 a TypeError in a route callback ended a 150-scenario run with no results.json.
  const stray = [];
  process.on('uncaughtException', (e) => stray.push(String((e && e.message) || e).split('\n')[0]));
  process.on('unhandledRejection', (e) => stray.push(String((e && e.message) || e).split('\n')[0]));
  // --headed (e2e-web.sh) → a visible window, each action slowed by WEB_SLOWMO ms so a person can follow it.
  // A hidden run is muted (WEB_AUDIO=1 to hear it) — launch-options.cjs.
  await runBefore(mod, ctx);
  const browser = await loadChromium().launch(launchOptions(env));
  const hush = silenceSpeech(env);
  try {
    for (const s of picked) {
      const t0 = Date.now();
      const context = await browser.newContext({ viewport: { width: 412, height: 915 } }); // a phone, like the teachers'
      if (hush) await context.addInitScript(hush);
      const page = await context.newPage();
      const row = { id: s.id, title: s.title };
      try {
        const out = await s.run(page, ctx);
        // BLOCKED: the driver ran and says plainly why this scenario cannot be proved on this lane (a microphone, a
        // live vendor, a WhatsApp token). Not a pass, not a failure; the ledger counts it as blocked (W3 fixture).
        if (out && typeof out.blocked === 'string' && out.blocked) {
          row.status = 'BLOCKED'; row.reason = out.blocked;
          const { blocked, ...rest } = out; if (Object.keys(rest).length) row.evidence = rest;
        } else { row.evidence = out; row.status = 'PASS'; }
      } catch (e) {
        row.status = 'FAIL';
        row.error = String((e && e.message) || e).split('\n')[0];
        // a bare "fetch failed" says nothing: keep its cause (ECONNREFUSED 127.0.0.1:port) and the driver line it came from
        if (e && !e.cause && /has been closed/.test(row.error)) {
          const at = String(e.stack || '').split('\n').find((l) => /qa\/web\/.*\.cjs:\d+/.test(l));
          if (at) row.error += ' (at ' + at.trim().replace(/^at\s+/, '').replace(/.*\/qa\/web\//, '') + ')';
        }
        if (e && e.cause) {
          const at = String(e.stack || '').split('\n').find((l) => /qa\/web\/.*\.cjs:\d+/.test(l));
          row.error += ' (' + String(e.cause.code || e.cause.message || e.cause) + (e.cause.address ? ' ' + e.cause.address + ':' + e.cause.port : '')
            + (at ? '; at ' + at.trim().replace(/^at\s+/, '').replace(/.*\/qa\/web\//, '') : '') + ')';
        }
        const ev = failEvidence(e); if (ev) row.evidence = ev;
        // Playwright's call log (why a click or a wait stalled: not visible, not stable, intercepted): kept, not just line 1
        const log = String((e && e.message) || e).split('\n').slice(1).map((l) => l.replace(/\x1b\[[0-9;]*m/g, '').trim()).filter((l) => /waiting|retrying|not |intercept|stable|visible|enabled|scroll|locator/i.test(l));
        if (log.length) row.detail = [...new Set(log)].slice(0, 6).join(' | ');
        row.url = page.url();
        const shot = path.join(evidence, s.id + '.png');
        await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
        row.screenshot = path.basename(shot);
      }
      if (stray.length && row.status !== 'FAIL') {
        row.status = 'FAIL'; row.error = 'stray error in the driver: ' + stray[0];
        const shot = path.join(evidence, s.id + '.png');
        await page.screenshot({ path: shot, fullPage: true }).catch(() => {}); row.screenshot = path.basename(shot);
      }
      stray.length = 0;
      row.duration_ms = Date.now() - t0;
      await context.close();
      results.push(row);
      console.log((row.status === 'PASS' ? '  ok   ' : row.status === 'BLOCKED' ? '  BLOCK' : '  FAIL ') + ' ' + s.id + '  ' + s.title
        + (row.error ? '\n       ' + row.error : '') + (row.detail ? '\n       ' + row.detail : '') + (row.reason ? '\n       blocked: ' + row.reason : ''));
    }
  } finally {
    await browser.close();
  }
  const out = { feature, duration_ms: Date.now() - started, results };
  fs.writeFileSync(path.join(evidence, 'results.json'), JSON.stringify(out, null, 2));
  // exit 0 = nothing FAILED (a BLOCKED row is reported, never hidden, and the ledger verdict carries it)
  process.exit(results.every((r) => r.status !== 'FAIL') ? 0 : 1);
}

module.exports = { pick, runBefore, dataCtx, failEvidence };
if (require.main === module) main().catch((e) => { console.error('web-runner: ' + ((e && e.stack) || e)); process.exit(2); });
