// lessons-lib — what the hand-written Lesson Plans flows share (bd-q8wt5e.6.6): app switches set on THIS run's own
// database and put back, the demo people's ids, reading the page, the menu, and the ready-made plan walk
// (grade → subject → chapter → lesson → viewer). Not a feature: web-runner only loads features/<name>.cjs.
'use strict';
const { DEMO, MODES, expect, asRole, watch } = require('../lib.cjs');

const e164 = (p) => '92' + p.slice(1);
const q = (s) => (s === null || s === undefined ? 'null' : "'" + String(s).replace(/'/g, "''") + "'");

async function userId(ctx, phone) {
  const id = await ctx.sql('select id from users where phone_number = ' + q(e164(phone)));
  expect(id, 'no demo user ' + phone + ' in the run database');
  return id;
}

// Set app_settings keys for the body, then put every one back as it was (a key that had no row is deleted again).
// `undefined` / null as a value deletes the key for the body. Values are JSON (true, ["<id>"], "teachers").
async function withSettings(ctx, settings, body) {
  const prev = {};
  for (const k of Object.keys(settings)) prev[k] = await ctx.sql('select value::text from app_settings where key = ' + q(k));
  try {
    for (const [k, v] of Object.entries(settings)) {
      if (v === undefined || v === null) await ctx.sql('delete from app_settings where key = ' + q(k));
      else await ctx.sql('insert into app_settings (key, value) values (' + q(k) + ', ' + q(JSON.stringify(v)) + '::jsonb) '
        + 'on conflict (key) do update set value = excluded.value, updated_at = now()');
    }
    return await body();
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v) await ctx.sql('insert into app_settings (key, value) values (' + q(k) + ', ' + q(v) + '::jsonb) '
        + 'on conflict (key) do update set value = excluded.value, updated_at = now()');
      else await ctx.sql('delete from app_settings where key = ' + q(k));
    }
  }
}

// The two app switches (lib.MODES) as settings, so withSettings puts them back too.
const modeSettings = (mode) => Object.fromEntries(Object.entries(MODES[mode]).map(([k, v]) => [k, v]));

async function bodyText(page) { return page.evaluate(() => document.body.innerText); }
// Wait (up to ms) until the page's text matches re; returns the text either way.
async function waitText(page, re, ms = 15000) {
  const deadline = Date.now() + ms; let t = '';
  while (Date.now() < deadline) { t = await bodyText(page); if (re.test(t)) return t; await page.waitForTimeout(250); }
  return t;
}
async function seeText(page, re, what, ms) {
  const t = await waitText(page, re, ms);
  expect(re.test(t), (what || 'the page') + ': no ' + re + ' (saw: ' + JSON.stringify(t.replace(/\s+/g, ' ').slice(0, 220)) + ')');
  return t;
}
async function noText(page, re, what) {
  const t = await bodyText(page);
  const m = t.match(re);
  expect(!m, (what || 'the page') + ' shows ' + JSON.stringify(m && m[0]) + ', which it must not');
}

// The menu's links in order (the phone's bottom bar and the wide top bar carry the same items; the first copy is kept).
async function menu(page) {
  const items = await page.$$eval('nav a', (as) => as.map((a) => ({ text: a.innerText.trim(), href: a.getAttribute('href'), current: a.getAttribute('aria-current') === 'page' })));
  const seen = new Set(); const out = [];
  for (const i of items) if (i.text && !seen.has(i.text)) { seen.add(i.text); out.push(i); }
  return out;
}
// expect the named items in this order (other items may sit between them)
function inOrder(have, want) {
  let at = -1;
  for (const w of want) { const i = have.indexOf(w, at + 1); if (i < 0) return false; at = i; }
  return true;
}

// Go to `path` and wait until it SETTLES (lib.settledPath's rule, with the query: the app has drawn and its /config
// and /me have answered, bd-q8wt5e.33).
async function go(page, ctx, path) {
  const { settledPath, track } = require('../lib.cjs');
  track(page);
  await page.goto(ctx.baseUrl + path, { waitUntil: 'domcontentloaded' });
  return settledPath(page, '__never__', true);
}

// Do `act` and wait for the API answer the page's content is drawn from (bd-q8wt5e.33): an API path + ?query matching
// `re` (and `method`, default GET), up to lib.BOOT_MAX_MS. Content that waits on a read is judged after that read, not after
// a short fixed wait that a loaded machine outruns. Returns { status, ms }.
async function afterRead(page, re, act, what, method = 'GET') {
  const { BOOT_MAX_MS } = require('../lib.cjs');
  const t0 = Date.now();
  const got = page.waitForResponse((r) => r.request().method() === method && re.test(new URL(r.url()).pathname + new URL(r.url()).search), { timeout: BOOT_MAX_MS })
    .catch(() => null);
  await act();
  const r = await got;
  expect(r, (what || 'the page') + ': no answer to ' + method + ' ' + re + ' within ' + BOOT_MAX_MS / 1000 + ' s');
  return { status: r.status(), ms: Date.now() - t0 };
}
// go() to `path`, then wait for the read its content is drawn from.
async function goFor(page, ctx, path, re, what) {
  let at;
  const read = await afterRead(page, re, async () => { at = await go(page, ctx, path); }, what || path);
  return { at, ...read };
}
const pathOf = (page) => { const u = new URL(page.url()); return u.pathname + u.search; };

// Go to a switch-gated `path` and return where it settles ONLY once the page has had its switches (bd-q8wt5e.32).
// A gated page (own step=goal, unit/new) draws first and leaves for its fallback only when its /config answer says
// "off"; while /config is slow the address does not move, so go()'s settle (1.5 s unchanged) can return the gated
// address before the gate has decided. That made GOAL03/OWN09 FAIL in a loaded full run and PASS alone. Here: wait
// until the page has drawn `drawn` (a selector) AND every /api/portal/config read this load started has answered
// (a page hook may read it again after the app's gate did), then settle.
// Returns { at, configMs, config } (configMs = when the last read answered; config = its features, for `keys`).
async function goGated(page, ctx, path, drawn, keys = []) {
  const t0 = Date.now();
  const isCfg = (r) => new URL(r.url()).pathname === '/api/portal/config';
  let open = 0, done = 0, last = null;
  const onReq = (r) => { if (isCfg(r)) open++; };
  const onEnd = async (r) => {
    if (!isCfg(r)) return;
    const res = await r.response().catch(() => null);
    const j = res ? await res.json().catch(() => null) : null;
    last = { ms: Date.now() - t0, f: (j && j.features) || {} };
    open--; done++;
  };
  const onFail = (r) => { if (isCfg(r)) { open--; done++; } };
  page.on('request', onReq); page.on('requestfinished', onEnd); page.on('requestfailed', onFail);
  try {
    await page.goto(ctx.baseUrl + path, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(drawn, { timeout: 30000 });
    const deadline = Date.now() + 30000;
    while ((open > 0 || !done || !last) && Date.now() < deadline) await page.waitForTimeout(100);
    expect(done && open <= 0 && last, path + ': its /api/portal/config read had not answered after 30 s, so its switches cannot be judged');
    const { settledPath } = require('../lib.cjs');
    const at = await settledPath(page, '__never__', true);
    return { at, configMs: last.ms, config: Object.fromEntries(keys.map((k) => [k, last.f[k]])) };
  } finally {
    page.off('request', onReq); page.off('requestfinished', onEnd); page.off('requestfailed', onFail);
  }
}

// Health: no uncaught page error and no 5xx while the scenario ran, apart from `allow` (paths whose 5xx is the
// scenario's own subject, e.g. the plan file the demo store does not hold).
function healthy(page, allow = []) {
  const w = watch(page);
  const bad = w.fivexx.filter((f) => !allow.some((a) => f.includes(a)));
  expect(!w.errors.length, 'uncaught page error — ' + w.errors[0]);
  expect(!bad.length, 'API returned ' + [...new Set(bad)].join(', '));
}

// The ready-made walk from /portal/teacher/lessons/new: open the picker, pick the grade and subject, then the
// chapter (its number) and the lesson (text). Leaves the page on the viewer.
// The grade is the PICKER's radio (teacher/ui/ClassPicker data-radio-key), never "Grade n" text: the FLN band under the
// picker has its own "Grade n" chips (.fln-chip), and the first match was the band's (bd-kbo9h0.31.14).
const gradeTile = (page, grade) => page.locator('button[role="radio"][data-radio-key="' + grade + '"]').first();
async function pickGradeSubject(page, grade, subject) {
  await page.getByText('Select grade and subject', { exact: true }).first().click();
  await gradeTile(page, grade).click();
  await page.getByText(subject, { exact: true }).first().click();
}
async function openReadyPlan(page, ctx, { grade, subject, chapter = 1, lesson }) {
  await pickGradeSubject(page, grade, subject);
  await page.waitForURL(/\/lessons\/chapters\?/, { timeout: 15000 });
  await page.locator('main').getByText(String(chapter), { exact: true }).first().click();
  await page.waitForURL(/\/lessons\/lessons\?/, { timeout: 15000 });
  if (lesson) await page.getByText(lesson).first().click();
  else await page.locator('main').getByText('1', { exact: true }).first().click();
  await page.waitForURL(/\/lessons\/(plan|preparing)/, { timeout: 30000 });
}

// The run's own service logs (<run dir>/worker.log, bot.log, portal.log): mark where a log ends, read what came after.
const fs = require('fs');
const path = require('path');
function logMark(ctx, file) {
  try { return fs.statSync(path.join(ctx.runDir, file)).size; } catch (_) { return 0; }
}
function logSince(ctx, file, mark) {
  try {
    const buf = fs.readFileSync(path.join(ctx.runDir, file));
    return buf.slice(mark || 0).toString('utf8').replace(/\x1b\[[0-9;]*m/g, '');
  } catch (_) { return ''; }
}
// A plan the worker could not make because the lane's model cassette holds no answer for it (E2E_CASSETTE=replay-strict):
// the reason to report BLOCKED with, or null when the worker log since `mark` shows no such miss.
function cassetteMiss(ctx, mark) {
  const t = logSince(ctx, 'worker.log', mark);
  if (!/E2E_CASSETTE_MISS|replay-strict MISS/.test(t)) return null;
  const stage = (t.match(/E2E_CASSETTE_MISS (\w+)/) || [])[1] || 'llm';
  return 'the plan is made by the worker with a model, and this lane\'s cassette (E2E_CASSETTE=replay-strict) has no recorded '
    + stage + ' answer for it (E2E_CASSETTE_MISS in worker.log): the plan can never be made here';
}

// Is the FLN corpus loaded on this portal? null when it is, else the BLOCKED reason (the catalogue's own answer).
async function flnCorpus(page, ctx) {
  const r = await page.request.get(ctx.baseUrl + '/api/portal/fln/catalogue?grade=1&subject=rh-en');
  if (r.status() === 200) return null;
  // dev-portal.sh points FLN_CORPUS_BASE at the run's file store, which reads the bundle through to the upstream content
  // bucket only when this machine has a keys file (keys/niete-local.env): without one the catalogue still answers 503
  return 'the test portal has no FLN corpus: GET /api/portal/fln/catalogue answers ' + r.status()
    + " (the run's file store could not serve the fln_corpus_version bundle: it reads it through to the content bucket"
    + ' only with keys/niete-local.env on this machine — see <run>/r2.log), so no FLN list or plan can open here';
}
// The viewer has drawn its buttons (Download PDF is on every plan screen, whether or not the file itself shows).
async function viewerWait(page) { return seeText(page, /Download PDF/, 'the viewer', 30000); }

// ── the plan's own file on this lane (bd-kbo9h0.31.24) ─────────────────────────────────────────────────────────────
// The viewer reads a plan's PDF through the portal (GET /api/portal/curriculum/lp/<id>/file, /lp612/file/<render>),
// which relays the link the bot minted ONLY when it is https to the configured bucket (dashboard/lib/lesson-plan-file.js
// isLessonPlanStorageUrl). This lane's file store is plain http on 127.0.0.1, so the relay refuses it by design
// ("refused a non-storage URL", 502) although the store holds the PDF (it reads it through to the content bucket:
// <run>/r2-reads.log). servePlanFiles serves exactly that read with the bytes the run's store holds for the plan the
// portal looked up — the object key the bot's own lookup names (niete_lp_assets / the render or own-plan row) — and
// only when the portal answered 502. Every other answer (200, 404 not published, 409 not ready) is passed through.
// What it cannot give: the open the portal records after a relayed file (niete_lp_opens source 'viewer'); a Then about
// that row is not proved by a scenario that leans on this.
function storeBase(ctx) {
  const ports = fs.readFileSync(path.join(ctx.runDir, 'ports'), 'utf8').trim().split(/\s+/);
  const env = fs.readFileSync(path.join(ctx.runDir, 'src', '.env'), 'utf8');
  const bucket = ((env.match(/^R2_BUCKET_NAME=(.*)$/m) || [])[1] || '').replace(/["'\s]/g, '');
  expect(ports[4] && bucket, 'the run has no file store port or bucket (' + ctx.runDir + '/ports, src/.env)');
  return 'http://127.0.0.1:' + ports[4] + '/' + bucket + '/';
}
// A link the bot presigned against the store's https front (store-tls.cjs), as the driver reads it: the run's http store,
// same path and query (the driver's own fetch does not trust the run's certificate). Any other link is returned as it is.
function storeUrl(ctx, url) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.hostname !== '127.0.0.1') return url;
  const ports = fs.readFileSync(path.join(ctx.runDir, 'ports'), 'utf8').trim().split(/\s+/);
  expect(ports[4], 'the run has no file store port (' + ctx.runDir + '/ports)');
  return 'http://127.0.0.1:' + ports[4] + u.pathname + u.search;
}
// The object key behind one plan-file read, as the bot's lookup names it; null when there is none.
async function planFileKey(ctx, pathname, search) {
  let m = pathname.match(/\/api\/portal\/curriculum\/lp\/([^/]+)\/file$/);
  if (m) {
    const kind = new URLSearchParams(search).get('kind') === 'answer_key' ? 'answer_key' : 'lesson';
    return (await ctx.sql('select r2_key from niete_lp_assets where lesson_id = ' + q(decodeURIComponent(m[1])) + ' and asset_kind = '
      + q(kind) + ' and is_current order by created_at desc limit 1')) || null;
  }
  m = pathname.match(/\/api\/portal\/lp612\/file\/([0-9a-f-]{36})$/);
  if (m) {
    for (const t of ['niete_lp612_own_plans', 'niete_lp612_renders', 'niete_gb_lp_renders']) {
      const k = await ctx.sql('select coalesce(r2_key, \'\') from ' + t + ' where id = ' + q(m[1]));
      if (k) return k;
    }
  }
  return null;
}
// Install on `page` (before the plan opens). Returns the plan file reads that delivered a PDF: [{ path, key, bytes, by }],
// by 'portal' (its own relay answered 200; key null) or 'driver' (the 502 answered with the store's bytes).
async function servePlanFiles(page, ctx) {
  const served = [];
  const base = storeBase(ctx);
  await page.route(/\/api\/portal\/(curriculum\/lp\/[^/]+\/file|lp612\/file\/[^/?]+)(\?|$)/, async (route) => {
    const res = await route.fetch();
    // the portal relayed the file itself (the store behind https, store-tls.cjs): passed through, and listed as a read
    if (res.status() === 200) {
      const body = await res.body().catch(() => null);
      if (body && body.slice(0, 4).toString() === '%PDF') served.push({ path: new URL(route.request().url()).pathname, key: null, bytes: body.length, by: 'portal' });
      return route.fulfill({ response: res });
    }
    if (res.status() !== 502) return route.fulfill({ response: res });
    const u = new URL(route.request().url());
    const key = await planFileKey(ctx, u.pathname, u.search);
    if (!key) return route.fulfill({ response: res });
    const r = await fetch(base + key.split('/').map(encodeURIComponent).join('/'));
    const buf = Buffer.from(await r.arrayBuffer());
    if (r.status !== 200 || buf.slice(0, 4).toString() !== '%PDF') return route.fulfill({ response: res });
    served.push({ path: u.pathname, key, bytes: buf.length, by: 'driver' });
    return route.fulfill({ status: 200, contentType: 'application/pdf', body: buf,
      headers: { 'content-disposition': 'inline', 'cache-control': 'private, no-store' } });
  });
  return served;
}

// The grades 6–12 render a plan screen shows (bd-kbo9h0.31.30): the plan screen's address (/lessons/plan) carries no
// ?render=, so it is read off the app's own lp612 calls, /lp612/status/<id> and /lp612/file/<id>. null for any other URL.
const RENDER_CALL = /\/api\/portal\/lp612\/(?:status|file)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?]|$)/;
function renderIdOf(url) { const m = RENDER_CALL.exec(String(url || '')); return m ? m[1] : null; }
// Watch `page` (before the plan opens): every render id its lp612 calls name, once each, in order.
function watchRenders(page) {
  const seen = [];
  const on = (r) => { const id = renderIdOf(r.url()); if (id && !seen.includes(id)) seen.push(id); };
  page.on('request', on);
  return { seen, last: () => seen[seen.length - 1] || null, stop: () => page.off('request', on) };
}

module.exports = { renderIdOf, watchRenders, storeUrl, servePlanFiles, planFileKey, storeBase, flnCorpus, viewerWait, logMark, logSince, cassetteMiss, DEMO, MODES, expect, asRole, watch, e164, q, userId, withSettings, modeSettings, bodyText, waitText, seeText,
  noText, menu, inOrder, go, afterRead, goFor, goGated, pathOf, healthy, gradeTile, pickGradeSubject, openReadyPlan };
