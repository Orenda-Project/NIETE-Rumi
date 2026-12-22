// child-assess-engine/lib — how the child's assessment page (/sa/play.html, the battery engine) is opened on the web lane
// (bd-q8wt5e.41). Shared by every part file in this folder.
//
// THE PAGE. /sa/play.html?s=<session>&form=sa.coach.G3.A.<lang>&block=<block>&lang=<lang> is exactly what the coach
// page's frame opens (portal AssessEngineSlot.tsx). It is served only while app_settings sa_engine is on, and the battery
// (/sa/batteries/<form>.json) carries the content switches the server reads from app_settings (sa-battery-switches.js).
// With no coach sign-in its sync answers 401, so every event stays in the phone's store: events() reads them there.
//
// THE PHONE. phone() launches its OWN Chromium (the runner's page has no microphone): a fake capture device
// (--use-fake-device-for-media-stream) fed from a WAV (fixtures: speech.wav — a voiced, varying tone at speaking level;
// silence.wav; quiet.wav ≈ -40 dBFS; written to the OS temp dir), permission granted, autoplay allowed unless gesture:true asks for an in-app
// browser's rule (a new clip only inside a tap). 360×640 unless a viewport is given.
//
// SWITCHES. withSwitches(ctx, {sa_r28_mcq: true, …}, until, fn): sets the rows, then reads the served battery until
// until(battery) holds (the server holds an ON for up to 60 s after it goes OFF: dashboard/routes/sa-switch.js), runs fn,
// and puts the rows back. Turning a switch OFF therefore costs up to a minute; parts order their scenarios ON-first.
//
// TASKS. open({ only: ['ur.story', 'ur.story_mcq'] }) serves the battery the server built, with its task list cut to the
// tasks named (each task's content, lines and ui flags are the server's own, untouched): the run starts at the part under
// test instead of 20 minutes into a real battery. The cut is the only change and is reported in the evidence.
'use strict';
const fs = require('fs');
const path = require('path');

const FIX = path.join(require('os').tmpdir(), 'niete-e2e-web-sa-mic'); // generated WAVs, never child speech
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function expect(cond, msg, evidence) { if (!cond) { const e = new Error(msg); if (evidence) e.evidence = evidence; throw e; } }

// ── the fixtures: generated on first use (never child speech) ──────────────────────────────────────────────────────
function wav(name, { seconds = 30, rate = 16000, amp = 0, voiced = false } = {}) {
  const p = path.join(FIX, name);
  if (fs.existsSync(p)) return p;
  fs.mkdirSync(FIX, { recursive: true });
  const n = seconds * rate, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    // voiced: a 140-220 Hz glide with harmonics, in syllables (on 250 ms, off 120 ms), like speech to a level meter
    const on = !voiced || (t % 0.37) < 0.25;
    const f = 140 + 80 * Math.sin(2 * Math.PI * 0.7 * t);
    const v = on ? amp * (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(4 * Math.PI * f * t) + 0.25 * Math.sin(6 * Math.PI * f * t)) / 1.75 : 0;
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(v * 32767))), 44 + i * 2);
  }
  fs.writeFileSync(p, buf);
  return p;
}
const MIC = {
  speech: () => wav('speech.wav', { amp: 0.3, voiced: true }),         // ≈ -13 dBFS peaks, in syllables
  quiet: () => wav('quiet.wav', { amp: 0.012, voiced: true }),         // ≈ -40 dBFS peaks: a child answering quietly
  silence: () => wav('silence.wav', { amp: 0 }),
};

// ── the stack: the engine on, once per process ────────────────────────────────────────────────────────────────────
let engineOn = null;
async function ensureEngine(ctx) {
  if (!engineOn) engineOn = (async () => {
    await ctx.sql("insert into app_settings (key, value) values ('sa_engine', 'true'::jsonb) on conflict (key) do update set value = excluded.value");
    for (const until = Date.now() + 90000; ;) {
      const r = await fetch(ctx.baseUrl + '/sa/sa-offline.js').catch(() => null);
      const body = r && r.ok ? await r.text() : '';
      if (body && !/^\s*<!doctype/i.test(body)) return true;
      if (Date.now() > until) throw new Error('the portal still serves no /sa/sa-offline.js 90 s after sa_engine was turned on');
      await sleep(3000);
    }
  })();
  return engineOn;
}

async function battery(ctx, form = 'sa.coach.G3.A.ur') {
  const r = await fetch(ctx.baseUrl + '/sa/batteries/' + form + '.json', { cache: 'no-store' });
  if (!r.ok) throw new Error('GET /sa/batteries/' + form + '.json answered ' + r.status);
  return r.json();
}

async function setRows(ctx, rows) {
  for (const [k, v] of Object.entries(rows)) {
    if (v === undefined || v === null) await ctx.sql('delete from app_settings where key = ' + q(k));
    else await ctx.sql('insert into app_settings (key, value) values (' + q(k) + ', ' + q(JSON.stringify(v)) + '::jsonb) '
      + 'on conflict (key) do update set value = excluded.value, updated_at = now()');
  }
}

// Set the switches, wait until the served battery shows them (until(battery) → true), run fn, put the rows back.
async function withSwitches(ctx, rows, until, fn, { form = 'sa.coach.G3.A.ur', ms = 100000 } = {}) {
  await ensureEngine(ctx);
  const prev = {};
  for (const k of Object.keys(rows)) prev[k] = await ctx.sql('select value::text from app_settings where key = ' + q(k));
  try {
    await setRows(ctx, rows);
    if (until) {
      let b = null;
      for (const end = Date.now() + ms; ;) {
        b = await battery(ctx, form).catch(() => null);
        if (b && until(b)) break;
        if (Date.now() > end) throw new Error('the served battery ' + form + ' did not follow the switches ' + JSON.stringify(rows) + ' within ' + Math.round(ms / 1000) + ' s'
          + '; last served: ' + (b ? JSON.stringify({ ui: b.ui || null, r28: b.tasks.filter((t) => t.r28).map((t) => t.id), base_n: b.tasks.filter((t) => 'base_n' in t).map((t) => t.id) }) : 'none (the GET failed)'));
        await sleep(3000);
      }
    }
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v) await ctx.sql('insert into app_settings (key, value) values (' + q(k) + ', ' + q(v) + '::jsonb) on conflict (key) do update set value = excluded.value');
      else await ctx.sql('delete from app_settings where key = ' + q(k));
    }
  }
}

// ── the phone ──────────────────────────────────────────────────────────────────────────────────────────────────────
// phone(page, ctx, opts, fn): fn({ page, context, open, view, events, results, tap, text }) on its own Chromium.
async function phone(runnerPage, ctx, opts, fn) {
  opts = opts || {};
  await ensureEngine(ctx);
  const type = runnerPage.context().browser().browserType();
  const mic = opts.mic === false ? null : (MIC[opts.mic || 'speech'] || MIC.speech)();
  const args = ['--mute-audio', '--use-fake-ui-for-media-stream'];
  if (mic) args.push('--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + mic);
  args.push('--autoplay-policy=' + (opts.gesture ? 'user-gesture-required' : 'no-user-gesture-required'));
  const browser = await type.launch({ headless: !ctx.headed, args });
  const restore = {};
  try {
    // opts.context: more of the phone's own context (a user agent, serviceWorkers: 'block' for an in-app browser that has none)
    const context = await browser.newContext({ viewport: opts.viewport || { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, ...(opts.context || {}) });
    if (mic) await context.grantPermissions(['microphone'], { origin: ctx.baseUrl });
    if (opts.init) await context.addInitScript(opts.init);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e).split('\n')[0]));
    const api = {
      page, context, errors,
      // open the page: form, block (rdf_auto | rdf_manual | full …), only (task ids to keep), lang, session, reshape(b), qs (more query)
      async open(o) {
        o = o || {};
        const lang = o.lang || 'ur';
        const form = o.form || ('sa.coach.G3.A.' + lang);
        const session = o.session || ('e2e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
        api.session = session;
        if (o.only || o.reshape) {
          await page.route('**/sa/batteries/' + form + '.json', async (route) => {
            const res = await route.fetch();
            const b = await res.json();
            let out = b;
            if (o.only) {
              const keep = new Set(o.only);
              out = { ...b, tasks: b.tasks.filter((t) => keep.has(t.id)) };
              for (const k of ['full', 'rdf', 'rdf_auto', 'rdf_manual', 'tower']) if (Array.isArray(b[k])) out[k] = b[k].filter((id) => keep.has(id));
              if (b.blocks) out.blocks = Object.fromEntries(Object.entries(b.blocks).map(([k, v]) => [k, v.filter((id) => keep.has(id))]));
              const missing = o.only.filter((id) => !b.tasks.some((t) => t.id === id));
              if (missing.length) api.cutMissing = missing;
            }
            if (o.reshape) out = o.reshape(out) || out;
            api.served = out;
            await route.fulfill({ response: res, body: JSON.stringify(out), headers: { ...res.headers(), 'content-type': 'application/json' } });
          });
        }
        const qs = new URLSearchParams({ s: session, form, lang, ...(o.block ? { block: o.block } : {}), ...(o.embed ? { embed: '1' } : {}), ...(o.qs || {}) });
        await page.goto(ctx.baseUrl + '/sa/play.html?' + qs + (o.name ? '#n=' + encodeURIComponent(o.name) : ''));
        await page.waitForFunction(() => window.__sae && window.__sae.runner, null, { timeout: 30000 });
        if (api.cutMissing) throw new Error('the served battery has no task ' + api.cutMissing.join(', ') + ' (tasks: ' + (api.served ? api.served.tasks.map((t) => t.id).join(' ') : '?') + ')');
        return api;
      },
      // the page as the coach page opens it: the coach signs in on this phone, opens the Learning assessment at the demo
      // school's Grade 3, marks the first child Present and taps Start; the engine runs in the page's same-origin frame
      // with a real session id, so its sync reaches the server (child_test_sessions.device). rows: app_settings to set.
      async viaCoach(o) {
        o = o || {};
        const LA = require('../../flows/leader-assess.cjs');
        const LL = require('../../flows/lessons-lib.cjs');
        await LA.ready(ctx);
        await LA.clearDay(ctx);
        const rows = { ...LL.modeSettings('coachV2'), ...LA.BASE, ...(o.rows || {}) };
        for (const k of Object.keys(rows)) if (!(k in restore)) restore[k] = await ctx.sql('select value::text from app_settings where key = ' + q(k));
        await setRows(ctx, rows);
        await LL.asRole(page, ctx, 'coach');
        // the bot reads the Learning assessment's switches through a 30 s cache: open the page until it is there
        for (let end = Date.now() + 75000; ;) {
          await LL.go(page, ctx, '/portal/leader/assess');
          await page.getByText('English', { exact: true }).first().click({ timeout: 8000 }).catch(() => {});
          if (/Which school\?/.test(await LL.waitText(page, /Which school\?/, 8000))) break;
          if (Date.now() > end) await LL.seeText(page, /Which school\?/, 'the Learning assessment', 1000);
          await sleep(5000);
        }
        await LA.openList(page, LA.SCHOOL, o.grade || 3);
        await page.getByText('Present', { exact: true }).first().click();
        await page.getByRole('button', { name: /^Start/ }).first().click();
        const el = page.locator('iframe[src*="/sa/play.html"]').first();
        await el.waitFor({ timeout: 30000 });
        const src = await el.getAttribute('src');
        api.session = new URL(src, ctx.baseUrl).searchParams.get('s');
        const frame = page.frames().find((f) => /\/sa\/play\.html/.test(f.url()));
        api.target = frame;
        await frame.waitForFunction(() => window.__sae && window.__sae.runner, null, { timeout: 30000 });
        return api;
      },
      // the session's events as the server kept them (child_test_sessions.device -> events)
      serverEvents: async () => JSON.parse((await ctx.sql('select coalesce(device->\'events\', \'[]\'::jsonb)::text from child_test_sessions where id::text = ' + q(api.session) + ' or client_session_id::text = ' + q(api.session))) || '[]'),
      view: () => (api.target || page).evaluate(() => JSON.parse(JSON.stringify(window.__sae.runner.view()))),
      results: () => (api.target || page).evaluate(() => JSON.parse(JSON.stringify(window.__sae.runner.results()))),
      // every event the run logged, from the phone's store (the sync cannot send them without the coach's sign-in)
      events: () => (api.target || page).evaluate(async () => { const e = window.__sae; const p = await e.store.pending(e.session_id); return JSON.parse(JSON.stringify(p.events || [])); }),
      phase: () => (api.target || page).evaluate(() => window.__sae.runner.view().phase),
      text: () => (api.target || page).evaluate(() => document.body.innerText),
      // wait until fn(view) is true (polled), returns the view
      async until(pred, what, ms = 30000) {
        const end = Date.now() + ms; let v = null;
        while (Date.now() < end) { v = await api.view(); if (pred(v)) return v; await sleep(250); }
        throw new Error('timed out (' + Math.round(ms / 1000) + ' s) waiting for ' + what + '; phase ' + (v && v.phase) + (v && v.task ? ' task ' + v.task.id : ''));
      },
      // tap the first visible element whose text matches re (button-like elements first)
      async tap(re, ms = 15000) {
        const loc = (api.target || page).locator('button:visible, [role=button]:visible, a:visible').filter({ hasText: re }).first();
        await loc.waitFor({ state: 'visible', timeout: ms });
        await loc.click();
      },
      async shot(name) { if (opts.evidence) await page.screenshot({ path: path.join(opts.evidence, name + '.png') }).catch(() => {}); },
    };
    try {
      return await fn(api);
    } catch (e) {
      // the runner screenshots ITS page, which this lane does not use: keep the phone's own screen beside it
      const dir = process.env.WEB_EVIDENCE;
      if (dir) {
        const shot = path.join(dir, 'phone-' + (api.session || Date.now()) + '.png');
        await page.screenshot({ path: shot }).catch(() => {});
        e.message = e.message + ' [phone screen: ' + path.basename(shot) + ']';
      }
      throw e;
    }
  } finally {
    await browser.close().catch(() => {});
    for (const [k, v] of Object.entries(restore)) {
      if (v) await ctx.sql('insert into app_settings (key, value) values (' + q(k) + ', ' + q(v) + '::jsonb) on conflict (key) do update set value = excluded.value').catch(() => {});
      else await ctx.sql('delete from app_settings where key = ' + q(k)).catch(() => {});
    }
  }
}

// A task of the served battery by id (or by predicate).
function task(b, idOrPred) { return b.tasks.find((t) => (typeof idOrPred === 'function' ? idOrPred(t) : t.id === idOrPred)) || null; }

module.exports = { q, sleep, expect, wav, MIC, ensureEngine, battery, setRows, withSwitches, phone, task, FIX };
