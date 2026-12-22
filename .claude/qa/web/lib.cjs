// lib — what every web-lane driver shares (bd-hnhlgn.5/.8): signing in, reading where a page SETTLES, the app
// switches, the mock WhatsApp, and `visit` — one page checked for health. Drivers live in features/<name>.cjs.
'use strict';

const PASSWORD = 'Demo2026';
// The demo school network (bot/scripts/e2e/portal-demo-seed.js): every account's password is PASSWORD.
const DEMO = { teacher: '03000000911', principal: '03000000902', coach: '03000000901', noPwTeacher: '03000000919' };
// The two app switches that decide which portal a person gets (dashboard/lib/feature-flags.js).
const MODES = {
  classic: { portal_teacher_v2: false, portal_coach_v2: false },
  v2: { portal_teacher_v2: true, portal_coach_v2: true },
  teacherV2: { portal_teacher_v2: true, portal_coach_v2: false },
  coachV2: { portal_teacher_v2: false, portal_coach_v2: true },
};

function expect(cond, msg) { if (!cond) throw new Error(msg); }

// ── the page's own boot reads (bd-q8wt5e.33). A portal page decides where it belongs (a redirect, a switch-gated page
// leaving for its fallback, a signed-out bounce) only once the app has drawn (index.html's [data-app-shell] outline is
// gone) and its GET /api/portal/config and /api/portal/me have answered. On a quiet machine that is under 1.5 s; on a
// loaded one /config took up to 46.7 s, so a fixed settle judged the page before it had decided. track(page) follows
// those two reads for the page's whole life; call it BEFORE page.goto (open, visit and lessons-lib.go do), or a read
// already on its way is not seen and the settle falls back to the address alone.
const BOOT_READ = /^\/api\/portal\/(config|me)$/;
const BOOT_MAX_MS = 60000; // the upper bound on waiting for the app and its boot reads (46.7 s measured, bd-q8wt5e.33)
function track(page) {
  if (page.__boot) return page.__boot;
  const b = { inflight: new Set(), lastEnd: 0 };
  const isBoot = (r) => { try { return BOOT_READ.test(new URL(r.url()).pathname); } catch (_) { return false; } };
  page.on('request', (r) => {
    // a new document: reads of the old one are gone with it (their end events may never come)
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) b.inflight.clear();
    if (isBoot(r)) b.inflight.add(r);
  });
  const end = (r) => { if (b.inflight.delete(r)) b.lastEnd = Date.now(); };
  page.on('requestfinished', end); page.on('requestfailed', end);
  page.__boot = b;
  return b;
}
const pendingReads = (page) => [...((page.__boot && page.__boot.inflight) || [])].map((r) => new URL(r.url()).pathname);
// The app has drawn: index.html's outline is gone (a page that is not the portal app has none, so it counts as drawn).
async function appDrawn(page) {
  return page.evaluate(() => !document.querySelector('[data-app-shell]')).catch(() => false);
}
// Wait (up to ms) until the app has drawn and no boot read is on its way. Returns '' or what it was still waiting for.
async function bootIdle(page, ms = BOOT_MAX_MS) {
  const b = track(page);
  const deadline = Date.now() + ms;
  let drawn = false;
  while (Date.now() < deadline) {
    drawn = drawn || await appDrawn(page);
    if (drawn && !b.inflight.size) return '';
    await page.waitForTimeout(100);
  }
  return !drawn ? 'the app had not drawn after ' + ms + ' ms' : 'its ' + pendingReads(page).join(' and ') + ' read had not answered after ' + ms + ' ms';
}

async function open(page, ctx) {
  track(page);
  await page.goto(ctx.baseUrl + '/portal/login', { waitUntil: 'domcontentloaded' });
  // the sign-in form draws once the app has loaded and read who she is: wait for that, not a fixed 20 s from the load
  const why = await bootIdle(page);
  expect(!why, '/portal/login: ' + why);
  await page.waitForSelector('#phoneNumber', { state: 'visible', timeout: 20000 });
}

async function signIn(page, phone, password) {
  // bd-x7aprz.3: the login opens on the WhatsApp code; the password sign-in is one tap away.
  const toPassword = page.getByRole('button', { name: /use password instead/i });
  if (await toPassword.count()) await toPassword.click();
  await page.fill('#phoneNumber', phone);
  await page.fill('#password', password);
  await page.click('button[type="submit"]');
}

// Where she ENDS UP. Pages redirect onward (login → /portal/dashboard → /portal/leader → /portal/teacher), so the
// first URL is not the answer: wait until the path has not changed for SETTLE_MS, then compare. Reading the first
// stop passed headless by winning a race and failed the moment the browser was slowed down (--headed).
// withQuery: settle on path + ?query, so a page that rewrites or drops its query is still moving (visit uses it).
// bd-q8wt5e.33: "unchanged for SETTLE_MS" counts only once the app has drawn and no /config or /me read is on its way,
// and runs from the LAST of: the last move, the last boot read's answer (the app acts on that answer). So a redirect
// that waits on a slow /config is waited for, up to BOOT_MAX_MS; with nothing in flight the old 20 s bound holds.
// What it was still waiting for at the bound is kept on page.__settleWhy, for the caller's message.
const SETTLE_MS = 1500;
async function settledPath(page, notOn, withQuery) {
  const b = track(page);
  const at = () => { const u = new URL(page.url()); return withQuery ? u.pathname + u.search : u.pathname; };
  const t0 = Date.now();
  let last = at(), since = Date.now(), drawn = false, busy = true;
  page.__settleWhy = '';
  for (;;) {
    await page.waitForTimeout(100);
    const now = at();
    if (now !== last) { last = now; since = Date.now(); drawn = false; continue; }
    drawn = drawn || await appDrawn(page);
    busy = !drawn || b.inflight.size > 0;
    if (now !== notOn && !busy && Date.now() - Math.max(since, b.lastEnd) >= SETTLE_MS) break;
    const spent = Date.now() - t0;
    if (spent >= BOOT_MAX_MS || (!busy && spent >= 20000)) break;
  }
  if (busy) page.__settleWhy = !drawn ? ' (the app had not drawn after ' + BOOT_MAX_MS / 1000 + ' s)'
    : ' (its ' + pendingReads(page).join(' and ') + ' read had not answered after ' + BOOT_MAX_MS / 1000 + ' s)';
  return last;
}
// a sign-in token in the path never reaches a log or results.json
const redact = (p) => p.replace(/\/go\/.+/, '/go/<token>');
async function landsOn(page, path) {
  const last = await settledPath(page, '/portal/login');
  expect(last.startsWith(path), 'expected to settle on ' + path + ', settled on ' + redact(last) + (page.__settleWhy || ''));
  return last;
}

// App switches live in app_settings; a scenario sets the ones it depends on, on THIS run's own database, so it never
// rides on whatever the seed copied. The portal caches each switch in-process (dashboard/lib/feature-flags.js,
// FLAG_CACHE_TTL_MS, 30 s by default): scripts/qa/e2e-web.sh starts the test portal with FLAG_CACHE_TTL_MS=0, so a
// switch set here is what the very next request reads. (The bot's own switch cache is 1 s on the mock lane.)
async function setSetting(ctx, key, json) {
  await ctx.sql("insert into app_settings (key, value) values ('" + key + "', '" + json + "'::jsonb) "
    + "on conflict (key) do update set value = excluded.value, updated_at = now()");
}
async function setFlags(ctx, flags) {
  for (const [key, on] of Object.entries(flags)) await setSetting(ctx, key, on ? 'true' : 'false');
}

// Sign `role` in under `mode` and wait until she has landed (anywhere but the login page).
async function asRole(page, ctx, role, mode) {
  if (mode) await setFlags(ctx, MODES[mode]);
  await open(page, ctx);
  await signIn(page, DEMO[role], PASSWORD);
  const home = await settledPath(page, '/portal/login');
  expect(home !== '/portal/login', role + ' could not sign in (still on /portal/login)');
  return home;
}

// Watch a page for the two failures a screenshot misses: an uncaught error in the app, and a 5xx from the API.
function watch(page) {
  if (page.__watch) return page.__watch;
  const w = { errors: [], fivexx: [] };
  page.on('pageerror', (e) => w.errors.push(String(e.message).split('\n')[0].slice(0, 160)));
  page.on('response', (r) => { if (r.status() >= 500) w.fivexx.push(r.status() + ' ' + new URL(r.url()).pathname); });
  page.__watch = w;
  return w;
}

// Did a page settle where it was sent? The path must match exactly; every query parameter the expectation names must
// still be there with its value (a dropped ?recording=whatsapp is a failure), and a parameter the page adds on its own
// (a default ?period=week) is allowed. An expectation with no query compares the path only.
function sameStop(got, want) {
  const g = new URL(got, 'http://x'), w = new URL(want, 'http://x');
  if (g.pathname !== w.pathname) return false;
  for (const [k, v] of w.searchParams) if (!g.searchParams.getAll(k).includes(v)) return false;
  return true;
}

const ERROR_SCREEN = /something went wrong|couldn.t load|error loading|unexpected error|page not found/i;

// visit(page, ctx, path, { settle, heading }) — open `path` and require that it is HEALTHY:
//   · it settles on `settle` (default `path`) — a redirect to /portal/login means the session or a guard broke;
//   · no uncaught page error and no 5xx API response while it loaded;
//   · no error screen in the body;
//   · `heading` (a RegExp) matches one of its h1/h2 — the page rendered its own content, not a shell.
async function visit(page, ctx, path, opts) {
  const o = opts || {};
  const w = watch(page);
  w.errors.length = 0; w.fivexx.length = 0;
  track(page);
  await page.goto(ctx.baseUrl + path, { waitUntil: 'domcontentloaded' });
  const want = o.settle || path;
  const got = await settledPath(page, '__never__', true);
  expect(sameStop(got, want), path + ': expected to settle on ' + want + ', settled on ' + redact(got) + (page.__settleWhy || ''));
  let headings = [];
  if (o.heading) {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      headings = await page.$$eval('h1, h2', (els) => els.map((e) => e.innerText.trim()).filter(Boolean));
      if (headings.some((h) => o.heading.test(h))) break;
      await page.waitForTimeout(250);
    }
    expect(headings.some((h) => o.heading.test(h)), path + ': no heading matching ' + o.heading + ' (saw: ' + JSON.stringify(headings.slice(0, 4)) + ')');
  }
  const body = await page.evaluate(() => document.body.innerText);
  expect(!ERROR_SCREEN.test(body), path + ': the page shows an error screen');
  expect(!w.errors.length, path + ': uncaught page error — ' + w.errors[0]);
  expect(!w.fivexx.length, path + ': API returned ' + [...new Set(w.fivexx)].join(', '));
  return { path, settled: got, heading: (headings.find((h) => !o.heading || o.heading.test(h)) || '').split('\n')[0] };
}

// A scenario that signs one role in and visits a list of pages — the shape most page features take.
function pagesScenario(id, title, role, mode, pages) {
  return { id, title, run: async (page, ctx) => {
    if (role) await asRole(page, ctx, role, mode);
    const seen = [];
    for (const p of pages) seen.push(await visit(page, ctx, p.path, p));
    return { role, mode, pages: seen };
  } };
}

// ── the mock WhatsApp (bot/scripts/e2e/mock-graph-api.js): POST /inject a message FROM a phone, GET /outbox the
// bot's replies TO it. The WhatsApp half of a WhatsApp → portal scenario; ctx.mockUrl is this run's mock.
async function mock(ctx, method, p, body) {
  expect(ctx.mockUrl, 'no mock WhatsApp for this run (WEB_MOCK_URL)');
  const r = await fetch(ctx.mockUrl + p, { method, headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined });
  return r.json();
}
// Send `text` from `phone` and wait for a reply whose text or button URL matches `re`. The bot caches its app
// switches (app-redirect.service.js FLAG_TTL_MS: 30 s, 1 s on the mock lane's APP_SETTINGS_FLAG_TTL_MS), so a switch
// just set may not be seen yet: re-send until it is, for up to `forMs`. Returns { url, item, tries }.
async function sendUntilLink(ctx, phone, text, re, forMs) {
  const deadline = Date.now() + forMs;
  let tries = 0;
  while (Date.now() < deadline) {
    const { last } = await mock(ctx, 'GET', '/outbox?to=' + phone);
    tries += 1;
    await mock(ctx, 'POST', '/inject', { kind: 'text', from: phone, text });
    const until = Date.now() + 8000;
    while (Date.now() < until) {
      const { items } = await mock(ctx, 'GET', '/outbox?to=' + phone + '&after=' + last);
      for (const it of items || []) {
        const m = (((it.cta && it.cta.url) || '') + ' ' + (it.txt || '')).match(re);
        if (m) return { url: m[0], item: it, tries };
      }
      await new Promise((r) => setTimeout(r, 400));
    }
    await new Promise((r) => setTimeout(r, 4000));
  }
  throw new Error('no reply matching ' + re + ' to "' + text + '" from ' + phone + ' within ' + forMs + ' ms (' + tries + ' tries)');
}

module.exports = { PASSWORD, DEMO, MODES, expect, open, signIn, settledPath, landsOn, track, bootIdle, BOOT_MAX_MS, setSetting, setFlags,
  asRole, watch, visit, pagesScenario, mock, sendUntilLink };
