// teacher-lessons-own — the hand-written teacher-lessons scenarios for Make my own (bd-snkn32.*: the steps, what the
// lesson is for, the learning-goal start, whole units, the "Made by a teacher" shelf; driver code bd-q8wt5e.6.6).
// Joined to the generated teacher-lessons driver by .claude/qa/web/gen_page_features.py (EXTRA).
//
// Every switch is REAL (app_settings on this run's database) and put back after the scenario (lessons-lib withSettings).
// What the web lane's demo stack cannot give is checked LIVE each run, and reported BLOCKED only after every step that
// does not need it has passed:
//   · a made plan: the worker writes it with a model and the lane's cassette (replay-strict) has no answer → cassetteMiss;
//   · grades 1–5 learning goals: the official outcomes live in assessment_topics, which the demo database does not have,
//     so GET /lp612/own/goals answers no outcomes for any grades 1–5 subject → outcomesOr;
//   · a grades 6–12 subject or a second lesson in a chapter: the demo catalogue carries one lesson per grade (grade 7
//     Computer Science, 8 History, 9 and 10 Biology) → subjectOr.
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lessons-lib.cjs');

const T = (ctx) => L.userId(ctx, L.DEMO.teacher);
const OWN = '/portal/teacher/lessons/own';
// A grades 1–5 own plan starts from the day's stored plan script (bot lp-k5-own-source: niete_lp_asset_sources); the
// demo seed stores one for a few days only, Grade 4 Math chapter 5 day 1 among them (any other day answers 404).
const G4_DAY1 = OWN + '?grade=4&subject=math&chapter=5&seg=grade_4_math_ch5_seg1';
const K5_DAYS = [OWN + '?grade=3&subject=math&chapter=1&seg=grade_3_math_ch1_seg1', OWN + '?grade=3&subject=math&chapter=2&seg=grade_3_math_ch2_seg5',
  OWN + '?grade=5&subject=math&chapter=6&seg=grade_5_math_ch6_seg14', OWN + '?grade=4&subject=math&chapter=5&seg=grade_4_math_ch5_seg3'];
const G9_OWN = OWN + '?grade=9&subject=Biology&chapter=c05&seg=grade_9_biology.c05.p068-068';
const G9_LESSONS = '/portal/teacher/lessons/lessons?grade=9&subject=Biology&chapter=c05';
const G9_SEG = 'grade_9_biology.c05.p068-068';
// The reads a Make my own page draws its content from (bd-q8wt5e.33: judge the content after them, not a fixed wait)
// (each is matched on path + ?query)
const LESSONS_612 = /^\/api\/portal\/lp612\/lessons(\?|$)/; // a 6–12 chapter's lessons ("Which lesson?")
const UNIT_CHAPTERS = /^\/api\/portal\/lp\/own\/unit\/chapters(\?|$)/;
const UNIT_PACES_35 = /^\/api\/portal\/lp\/own\/unit\/paces\?(.*&)?period=35(&|$)/; // the paces for a 35 min period
const UNIT_READ = /^\/api\/portal\/lp\/own\/units\/[^/?]+(\?|$)/; // one saved unit's days
const UNITS_LIST = /^\/api\/portal\/lp\/own\/units(\?|$)/;

async function settings(ctx, extra) {
  const id = await T(ctx);
  const s = { ...L.modeSettings('teacherV2'), portal_lp_make_own: true, portal_lp_own_goal_start: null, portal_lp_own_unit: null,
    portal_lp_own_shelf: null, portal_lp_own_reviewers: null };
  for (const [k, v] of Object.entries(extra || {})) s[k] = v === 'me' ? [id] : v;
  return s;
}
// sign the demo teacher in with the switches, run body(page), put everything back
// The grades 1–5 learning outcomes and the three grades 6–12 chapters the demo seed lacks are put in first (once per run:
// lessons-seed.cjs, the sandbox's own rows).
const asTeacher = (extra, body) => async (page, ctx) => L.withSettings(ctx, await settings(ctx, extra), async () => {
  require('./lessons-seed.cjs').ensure();
  L.watch(page);
  await L.asRole(page, ctx, 'teacher');
  return body(page, ctx);
});

const stepOf = (page) => new URL(page.url()).searchParams.get('step') || 'pages';
const okBtn = (page) => page.locator('main').getByRole('button', { name: /^(OK|Next)$/ }).last();
const makeBtn = (page) => page.locator('main').getByRole('button', { name: /^Make my plan$/ });

// Walk Make my own's steps from where the page is to "Your plan": on each step pick `pick[step]` (text) if given, else
// keep what is picked, else the first choice; then OK. Returns the steps walked.
async function walkToCheck(page, pick = {}) {
  const walked = [];
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(600);
    if (await makeBtn(page).count()) return walked;
    const step = stepOf(page);
    walked.push(step);
    const opts = page.locator('main [role="radio"], main [role="checkbox"]');
    if (pick[step]) {
      await page.locator('main [role="radio"], main [role="checkbox"]').filter({ hasText: pick[step] }).first().click();
    } else if (await opts.count()) {
      const on = await page.locator('main [role="radio"][aria-checked="true"], main [role="checkbox"][aria-checked="true"]').count();
      if (!on) await opts.first().click();
    }
    await page.waitForTimeout(500);
    const ok = okBtn(page);
    L.expect(await ok.count(), 'step ' + step + ' has no OK');
    L.expect(!(await ok.isDisabled()), 'OK is off on step ' + step);
    await ok.click();
  }
  throw new Error('did not reach "Your plan" (walked ' + walked.join(' → ') + ')');
}

// Tap Make my plan; return { body: the POST /lp612/own body, preparing: the Preparing address, refusal: text } once the
// page has gone on or said no.
async function makePlan(page) {
  const posted = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/portal\/lp612\/own$/.test(new URL(r.url()).pathname), { timeout: 20000 });
  await makeBtn(page).click();
  const req = await posted;
  let body = null; try { body = req.postDataJSON(); } catch (_) { body = req.postData(); }
  const res = await req.response();
  await page.waitForTimeout(2000);
  return { body, status: res && res.status(), at: L.pathOf(page), preparing: /\/lessons\/preparing/.test(page.url()) };
}
// After Make my plan: wait for the plan to be made or to fail; a failure the cassette explains is BLOCKED (returned),
// any other failure throws.
async function madeOr(page, ctx, mark, done) {
  const t = await L.waitText(page, /Couldn.t make it|We could not make|Download PDF|Answer key/, 150000);
  if (/Download PDF|Answer key/.test(t)) return null;
  L.expect(/Couldn.t make it|We could not make/.test(t), 'her plan is still preparing after 150 s');
  await page.waitForTimeout(1500);
  const miss = L.cassetteMiss(ctx, mark);
  L.expect(miss, 'her plan failed ("' + (t.match(/Couldn.t make it|We could not make[^\n]*/) || [''])[0] + '") and the worker log shows no cassette miss');
  return { blocked: 'checked: ' + done + '. Not provable here: ' + miss };
}

async function outcomesOr(page, ctx, grade, subject, done) {
  const r = await page.request.get(ctx.baseUrl + '/api/portal/lp612/own/goals?grade=' + grade + '&subject=' + encodeURIComponent(subject));
  const j = await r.json().catch(() => ({}));
  if (r.status() === 200 && j.outcomes && j.outcomes.length) return null;
  return { blocked: (done ? 'checked: ' + done + '. ' : '') + 'the demo database has no grades 1–5 learning outcomes: GET /api/portal/lp612/own/goals?grade='
    + grade + '&subject=' + subject + ' answers ' + r.status() + ' with ' + ((j.outcomes || []).length) + ' outcomes (they are read from '
    + 'assessment_topics, which the demo seed does not create), so no goal can be listed, searched or picked' };
}
async function subjectOr(page, ctx, grade, subject, done) {
  const r = await page.request.get(ctx.baseUrl + '/api/portal/lp612/subjects?grade=' + grade);
  const j = await r.json().catch(() => ({}));
  const have = (j.subjects || []).map((s) => s.subject);
  if (have.includes(subject)) return null;
  return { blocked: (done ? 'checked: ' + done + '. ' : '') + 'the demo grades 6–12 catalogue has no Grade ' + grade + ' ' + subject
    + ' (GET /api/portal/lp612/subjects?grade=' + grade + ' lists ' + JSON.stringify(have) + '; it carries one lesson per grade), so that chapter cannot be opened' };
}

// The demo teacher as a GB teacher for the body (users.source main_rumi_gb: region.service GB_SOURCES), then back.
async function asGb(ctx, body) {
  const id = await T(ctx);
  const prev = await ctx.sql('select coalesce(source, \'\') from users where id = ' + L.q(id));
  try { await ctx.sql("update users set source = 'main_rumi_gb' where id = " + L.q(id)); return await body(); }
  finally { await ctx.sql('update users set source = ' + (prev ? L.q(prev) : 'null') + ' where id = ' + L.q(id)); }
}

async function apiStatus(page, ctx, p) { return (await page.request.get(ctx.baseUrl + '/api/portal' + p)).status(); }

// The grades 1–5 learning-goal scenarios' steps (lessons-goal.cjs), built on this file's own walk (bd-kbo9h0.31.14).
// The grades 6–12 and made-plan scenarios' steps (lessons-own612.cjs), on the same walk (bd-kbo9h0.31.14).
const M = require('./lessons-own612.cjs')({ L, OWN, okBtn, makeBtn, walkToCheck, makePlan, madeOr, stepOf, T });
const GOAL = require('./lessons-goal.cjs')({ L, OWN, okBtn, walkToCheck, makePlan, outcomesOr });

// ── her own finished plan, for the scenarios that start from one (bd-kbo9h0.31.24) ─────────────────────────────────────
// A grades 1–5 plan of hers is made through the product on K5_DAYS[3] with the recorded answers RATE01 uses (the same
// answers again open the plan she already has); a grades 6–12 one on the demo Grade 9 Biology lesson (OWN16's answers).
// Each returns { made, row, blocked } as makeAndWait does, and leaves the page on the plan's viewer, opened from its
// waiting screen. Change rows a scenario adds under it are taken back by dropChanges.
const OWN_K5_DAY = K5_DAYS[3];
async function k5Own(page, ctx, done) { return M.k5Plan(page, ctx, OWN_K5_DAY, {}, null, done); }
async function g612Own(page, ctx, done) {
  await L.go(page, ctx, G9_OWN);
  await page.getByTestId('own-pg-from').waitFor({ timeout: 15000 }).catch(() => {});
  await walkToCheck(page);
  return M.makeAndWait(page, ctx, done);
}
const dropChanges = (ctx, rootId) => ctx.sql('delete from niete_lp612_own_plans where parent_own_id = ' + L.q(rootId));
// her plan's change rows must be none for "2 left": a change another scenario left is taken back first
async function freshOwn(page, ctx, make, done) {
  const r = await make(page, ctx, done);
  if (r.blocked || !r.row) return r;
  const n = Number(await ctx.sql('select count(*) from niete_lp612_own_plans where parent_own_id = ' + L.q(r.row.id)));
  if (n) { await dropChanges(ctx, r.row.id); await L.go(page, ctx, r.made.at); await L.waitText(page, /Download PDF/, 60000); }
  return r;
}
const entry = (page) => page.getByTestId('own-change-entry');
// the change page at 360 px: the parts, the words box and the button, each wholly inside the first screen
async function onFirstScreen(page, sels) {
  return page.evaluate((s) => s.map((sel) => {
    const el = document.querySelector(sel);
    if (!el) return { sel, missing: true };
    const r = el.getBoundingClientRect();
    return { sel, top: Math.round(r.top), bottom: Math.round(r.bottom), in: r.top >= 0 && r.bottom <= window.innerHeight };
  }), sels);
}
const focusedIsBox = (page) => page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-testid') === 'own-change-text');

const OWNCH = [
  { id: 'OWNCH01', title: 'Her own plan shows "Change this plan" first, marked out, above the section cards',
    run: asTeacher({}, async (page, ctx) => {
      const r = await freshOwn(page, ctx, k5Own, 'her plan reaches Preparing');
      if (r.blocked) return { blocked: r.blocked };
      const e = entry(page);
      await e.waitFor({ timeout: 20000 });
      L.expect((await e.innerText()).trim() === 'Change this plan (2 left)', 'the entry reads ' + JSON.stringify(await e.innerText()) + ', not "Change this plan (2 left)"');
      const bg = await e.evaluate((el) => getComputedStyle(el).backgroundColor);
      L.expect(bg === 'rgb(238, 242, 255)', 'the entry is not marked out in indigo (background ' + bg + ')');
      // the section cards: each follows the entry and offers "Change this section (2 left)"
      await page.locator('[data-testid^="own-sec-change-"]').first().waitFor({ timeout: 20000 });
      const secs = await page.$$eval('[data-testid^="own-sec-change-"]', (as) => as.map((a) => a.innerText.trim()));
      L.expect(secs.length >= 3 && secs.every((s) => s === 'Change this section (2 left)'), 'the section cards do not each offer "Change this section (2 left)": ' + JSON.stringify(secs));
      const order = await page.evaluate(() => {
        const en = document.querySelector('[data-testid="own-change-entry"]');
        const cards = [...document.querySelectorAll('[data-testid^="own-sec-"]')].filter((c) => /^own-sec-[a-z_]+$/.test(c.getAttribute('data-testid')));
        const prev = en.previousElementSibling;
        return { cardsAfter: cards.every((c) => en.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING), cards: cards.length,
          prev: prev ? prev.innerText.replace(/\s+/g, ' ').slice(0, 60) : null };
      });
      L.expect(order.cards && order.cardsAfter, 'a section card comes before "Change this plan": ' + JSON.stringify(order));
      L.expect(order.prev === null || !/Change this|own-sec/.test(order.prev), 'something other than the action row is above "Change this plan": ' + JSON.stringify(order.prev));
      return { own: r.row.id, background: bg, sections: secs.length, above: order.prev };
    }) },

  { id: 'OWNCH02', title: 'Her own plan reopened from Recent or a lesson row still offers "Change this plan"',
    run: asTeacher({}, async (page, ctx) => {
      const r = await freshOwn(page, ctx, k5Own, 'her plan reaches Preparing');
      if (r.blocked) return { blocked: r.blocked };
      const root = r.row.id;
      // one change made: a change row under her plan, ready, its file the plan's own (what a made change leaves)
      const child = await ctx.sql('insert into niete_lp612_own_plans (user_id, segment_id, lesson_id, lang, template_version, answers, status, r2_key, '
        + 'parent_own_id, edit_round, edit_request, completed_at) select user_id, segment_id, lesson_id, lang, template_version, answers, \'ready\', r2_key, id, 1, '
        + '\'{"part":"you_do","text":"Let children do You Do in pairs"}\'::jsonb, now() from niete_lp612_own_plans where id = ' + L.q(root) + ' returning id');
      try {
        const title = (await L.bodyText(page)).split('\n').map((x) => x.trim()).find((x) => x && !/^(Home|Lesson Plans|Digital Coaching|Training|More)$/.test(x));
        const seen = {};
        // from Recent Lesson Plans
        await L.go(page, ctx, '/portal/teacher/lessons');
        await L.seeText(page, /Recent Lesson Plans/, 'Lesson Plans');
        const recent = page.locator('main a').filter({ hasText: title }).first();
        L.expect(await recent.count(), 'Recent Lesson Plans does not list her plan "' + title + '"');
        await recent.click();
        await entry(page).waitFor({ timeout: 30000 }).catch(() => {});
        seen.recent = (await entry(page).count()) ? (await entry(page).innerText()).trim() : null;
        L.expect(seen.recent === 'Change this plan (1 left)', 'reopened from Recent, her plan shows ' + JSON.stringify(seen.recent) + ', not "Change this plan (1 left)"');
        // from its lesson's row (the chapter's lesson list: her own plan's row)
        const day = new URL(ctx.baseUrl + OWN_K5_DAY).searchParams;
        await L.go(page, ctx, '/portal/teacher/lessons/lessons?grade=' + day.get('grade') + '&subject=' + day.get('subject') + '&chapter=' + day.get('chapter'));
        const row = page.locator('main a[href*="render="]').first();
        await row.waitFor({ timeout: 15000 });
        await row.click();
        await entry(page).waitFor({ timeout: 30000 }).catch(() => {});
        seen.row = (await entry(page).count()) ? (await entry(page).innerText()).trim() : null;
        L.expect(seen.row === 'Change this plan (1 left)', 'reopened from its lesson row, her plan shows ' + JSON.stringify(seen.row) + ', not "Change this plan (1 left)"');
        // an ordinary ready-made plan opened the same way (from Recent): no "Change this plan"
        await L.go(page, ctx, '/portal/teacher/lessons');
        const ready = page.locator('main a[href*="plan=k5"], main a[href*="plan=g612"]').filter({ hasNotText: title }).first();
        L.expect(await ready.count(), 'Recent Lesson Plans lists no ready-made plan of hers');
        await ready.click();
        await L.viewerWait(page);
        await page.waitForTimeout(1500);
        L.expect(!(await entry(page).count()) && !/Change this plan/.test(await L.bodyText(page)), 'a ready-made plan shows "Change this plan"');
        return { own: root, ...seen };
      } finally { await ctx.sql('delete from niete_lp612_own_plans where id = ' + L.q(child)); }
    }) },

  { id: 'OWNCH03', title: 'In Urdu, Make my own is named «اپنا لیسن پلان بنائیں»',
    run: asTeacher({}, async (page, ctx) => {
      const NAME = 'اپنا لیسن پلان بنائیں';
      const p = L.q(L.e164(L.DEMO.teacher));
      const prev = await ctx.sql("select coalesce(preferred_language, '') from users where phone_number = " + p);
      try {
        await ctx.sql("update users set preferred_language = 'ur' where phone_number = " + p);
        await L.go(page, ctx, '/portal/teacher/lessons');
        const t = await L.seeText(page, new RegExp(NAME), 'Lesson Plans in Urdu', 20000);
        const card = page.locator('main a').filter({ hasText: NAME }).first();
        L.expect(await card.count(), 'the Make my own card does not read «' + NAME + '»: ' + JSON.stringify(t.slice(0, 200)));
        await card.click();
        await page.waitForURL(/pick=own|\/lessons\/own/, { timeout: 15000 });
        await page.waitForTimeout(1500);
        // the screen's heading: its name above the title (TeacherPage's crumb) or its title
        const heads = await page.$$eval('[data-testid="page-crumb"], h1, h2', (els) => els.map((e) => e.innerText.trim()).filter(Boolean));
        L.expect(heads.some((h) => h.includes(NAME)), 'Make my own\'s first screen\'s heading is not «' + NAME + '»: ' + JSON.stringify(heads));
        return { at: L.pathOf(page), headings: heads.slice(0, 3) };
      } finally { await ctx.sql('update users set preferred_language = ' + (prev ? L.q(prev) : 'null') + ' where phone_number = ' + p); }
    }) },

  { id: 'OWNCH04', title: 'Opening a plan never gets a "not found" answer from the notices',
    run: asTeacher({}, async (page, ctx) => {
      // The app's "she opened it" call is POST /api/portal/me/notices/lesson:<plan>/opened (teacher/notices tracker.settle),
      // made for a plan the app follows. Each kind of plan is opened in the app first, then that call is made for it under
      // her own session, exactly as the tracker makes it; its answer is the Then. Any call the app makes by itself is kept too.
      const calls = [];
      page.on('response', (res) => { if (/\/api\/portal\/me\/notices\/[^/]+\/opened$/.test(new URL(res.url()).pathname)) calls.push({ by: 'app', id: decodeURIComponent(new URL(res.url()).pathname.split('/')[5]), status: res.status() }); });
      const tell = async (what, ref) => {
        const r = await page.request.post(ctx.baseUrl + '/api/portal/me/notices/' + encodeURIComponent('lesson:' + ref) + '/opened');
        const j = await r.json().catch(() => null);
        calls.push({ by: 'driver', what, id: 'lesson:' + ref, status: r.status(), body: j });
      };
      await L.servePlanFiles(page, ctx);
      // her own plan, from its waiting screen
      const r = await k5Own(page, ctx, 'her plan reaches Preparing');
      if (r.blocked) return { blocked: r.blocked };
      await page.waitForTimeout(1500);
      await tell('her own plan', r.row.id);
      // a ready-made plan the worker already wrote (the second open is served from its cache), and the same plan as one she
      // got on WhatsApp (a WhatsApp delivery row of hers for it, taken back after)
      const g9 = await require('./teacher-lessons-viewer.cjs').openG9(page, ctx);
      const done = () => 'checked: ' + calls.map((c) => c.what || c.id).join(', ') + ' answered ' + JSON.stringify(calls.map((c) => c.status));
      if (g9.blocked) return { blocked: done() + '. Not provable here: ' + g9.blocked };
      await require('./teacher-lessons-viewer.cjs').openG9(page, ctx);
      await tell('a cached ready-made plan', g9.render);
      const id = await T(ctx);
      const del = await ctx.sql("insert into niete_lp612_deliveries (user_id, render_id, segment_id, lang, template_version, surface) select "
        + L.q(id) + ', id, segment_id, lang, template_version, \'whatsapp\' from niete_lp612_renders where id = ' + L.q(g9.render) + ' returning id');
      try {
        await L.go(page, ctx, '/portal/teacher/lessons/preparing?' + new URL(ctx.baseUrl + g9.at).searchParams.toString());
        await L.viewerWait(page);
        await tell('a plan she got on WhatsApp', g9.render);
      } finally { if (del) await ctx.sql('delete from niete_lp612_deliveries where id = ' + L.q(del)); }
      const bad = calls.filter((c) => c.status !== 200 || (c.body && c.body.success === false));
      L.expect(!bad.length, 'the "she opened it" call was not answered yes: ' + JSON.stringify(bad));
      return { calls };
    }) },

  { id: 'OWNCH05', title: 'Change this plan fits above the button and says what is missing',
    run: asTeacher({}, async (page, ctx) => {
      await page.setViewportSize({ width: 360, height: 740 });
      const r = await freshOwn(page, ctx, k5Own, 'her plan reaches Preparing');
      if (r.blocked) return { blocked: r.blocked };
      await entry(page).click();
      await page.getByTestId('own-change').waitFor({ timeout: 15000 });
      await page.waitForTimeout(800);
      const fit = await onFirstScreen(page, ['[data-testid^="own-part-"]', '[data-testid="own-change-text"]', '[data-testid="own-change-send"]']);
      const parts = await page.$$eval('[data-testid^="own-part-"]', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; }));
      L.expect(fit.every((f) => f.in) && parts.length && parts.every(Boolean), 'not all on the first screen at 360 px: ' + JSON.stringify({ fit, parts }));
      const sent = [];
      page.on('request', (q) => { if (q.method() === 'POST' && /\/api\/portal\/lp612\/own\/[^/]+\/change|\/own\/change/.test(q.url())) sent.push(q.url()); });
      await page.getByTestId('own-change-send').click();
      const a = await page.getByRole('alert').innerText({ timeout: 5000 }).catch(() => '');
      L.expect(a.trim() === 'First select the part to change.', 'tapping Change my plan with no part says ' + JSON.stringify(a));
      L.expect(!sent.length, 'a change was sent with no part: ' + JSON.stringify(sent));
      await page.getByTestId('own-part-we_do').click();
      await page.waitForTimeout(500);
      L.expect(await focusedIsBox(page), 'after selecting We do the cursor is not in the box for her words');
      return { fit, own: r.row.id };
    }) },

  { id: 'OWNCH06', title: 'Change this plan with too few words asks for more and sends nothing',
    run: asTeacher({}, async (page, ctx) => {
      await page.setViewportSize({ width: 360, height: 740 });
      const r = await freshOwn(page, ctx, k5Own, 'her plan reaches Preparing');
      if (r.blocked) return { blocked: r.blocked };
      const before = await ctx.sql('select count(*) from niete_lp612_own_plans where parent_own_id = ' + L.q(r.row.id));
      await entry(page).click();
      await page.getByTestId('own-change').waitFor({ timeout: 15000 });
      await page.getByTestId('own-part-we_do').click();
      const sent = [];
      page.on('request', (q) => { if (q.method() === 'POST' && /\/api\/portal\/lp612\/own/.test(q.url())) sent.push(q.url()); });
      await page.getByTestId('own-change-text').fill('more games');
      await page.getByTestId('own-change-send').click();
      const a = await page.getByRole('alert').innerText({ timeout: 5000 }).catch(() => '');
      L.expect(a.trim() === 'Please say a little more about what should change.', 'two words say ' + JSON.stringify(a));
      L.expect(await focusedIsBox(page), 'the cursor is not in the box for her words');
      await page.waitForTimeout(1500);
      L.expect(!sent.length, 'a change was sent: ' + JSON.stringify(sent));
      const after = await ctx.sql('select count(*) from niete_lp612_own_plans where parent_own_id = ' + L.q(r.row.id));
      L.expect(after === before, 'her changes went from ' + before + ' to ' + after);
      // her changes left stay the same: the change page still says 2 left on her plan
      await page.goBack();
      await entry(page).waitFor({ timeout: 20000 });
      L.expect((await entry(page).innerText()).trim() === 'Change this plan (2 left)', 'her plan now reads ' + JSON.stringify(await entry(page).innerText()));
      return { alert: a.trim(), changes: after };
    }) },

  { id: 'OWNCH07', title: 'A grades 6-12 section card opens Change this plan with its part selected and the box on screen',
    run: asTeacher({}, async (page, ctx) => {
      await page.setViewportSize({ width: 360, height: 740 });
      const r = await freshOwn(page, ctx, g612Own, 'her grade 9 plan reaches Preparing');
      if (r.blocked) return { blocked: r.blocked };
      const card = page.getByTestId('own-sec-change-activity');
      await card.waitFor({ timeout: 20000 });
      await card.click();
      await page.getByTestId('own-change').waitFor({ timeout: 15000 });
      await page.waitForTimeout(1000);
      const picked = await page.$$eval('[data-testid^="own-part-"]', (els) => els.filter((e) => e.getAttribute('aria-checked') === 'true' || e.getAttribute('aria-pressed') === 'true').map((e) => e.getAttribute('data-testid')));
      L.expect(JSON.stringify(picked) === '["own-part-activity"]', 'the selected part is ' + JSON.stringify(picked) + ', not Activity');
      const fit = await onFirstScreen(page, ['[data-testid="own-change-text"]', '[data-testid="own-change-send"]']);
      L.expect(fit.every((f) => f.in), 'the box or the button is not on the first screen at 360 px: ' + JSON.stringify(fit));
      return { own: r.row.id, picked, fit };
    }) },
];

// bd-ehz254.22 / .26 — the board gate on a model-written grades 1–5 plan: the plan's OWN words name a board (the book's
// "ہدایتی بورڈ" sign board, a shop's price board) she did not tick, and the OWN_NEEDS_BOARD check must let it through,
// while "write it on the board" is still refused. On this lane the plan's words are the cassette's recorded answer to the
// lane's own request: the driver cannot choose them, and recording one gives whatever the model writes that day, so
// neither the "names a board, still made" nor the "says write on the board, refused" outcome can be set up on purpose.
const boardGate = (what) => asTeacher({}, async () => ({ blocked: 'needs a grades 1–5 own plan whose model-written text names '
  + what + ' (and a second that says to write on the board), then the OWN_NEEDS_BOARD gate on those words. The plan\'s words here are the '
  + 'lane\'s recorded model answer, which the driver cannot steer to either outcome. Unit proof: tests/lp612/bd-ehz254-22-urdu-sign-board.test.js, '
  + 'tests/lp612/bd-ehz254-26-price-board.test.js' }));
OWNCH.push(
  { id: 'OWN18', title: 'A grades 1-5 own plan about road signs is not refused as a board use', run: boardGate('road signs ("ہدایتی بورڈ" from the book)') },
  { id: 'OWN19', title: 'A grades 1-5 own plan that reads a price board in the book picture is not refused as a board use', run: boardGate('a shop\'s price board in the book picture') },
);

// RATE02 (moved here from teacher-lessons-viewer.cjs: its shelf plan is made with this file's walk).
const K5 = { grade: 4, subject: 'Math', chapter: 1, lesson: 'Place value & reading 5-digit numbers', id: 'grade_4_math_ch1_seg1' };
async function openK5(page, ctx) {
  await L.go(page, ctx, '/portal/teacher/lessons/new');
  await L.openReadyPlan(page, ctx, K5);
  return L.viewerWait(page);
}
OWNCH.push({ id: 'RATE02', title: 'A shelf plan or a ready-made plan has no rating card',
  run: asTeacher({}, async (page, ctx) => {
    const served = await L.servePlanFiles(page, ctx);
    await openK5(page, ctx);
    await page.waitForTimeout(2500);
    // the portal's own relay (store behind https) is listed once its whole PDF has come through: waited for, up to 20 s
    for (let i = 0; i < 40 && !served.length; i++) await page.waitForTimeout(500);
    L.expect(served.length, 'the ready-made plan\'s file was never read');
    L.expect(!(await page.getByTestId('own-rate').count()) && !/How good was this plan\?/.test(await L.bodyText(page)), 'a ready-made plan shows "How good was this plan?"');
    // another teacher's plan from the shelf: the demo teacher's AI-passed plan, opened by the reviewer teacher
    const plan = await M.passedPlan(page, ctx, M.SHF_DAY);
    if (plan.blocked) return { blocked: 'checked: a ready-made plan has no rating card. ' + plan.blocked };
    return L.withSettings(ctx, { portal_lp_own_shelf: true, lp_own_library_rule: null }, () => M.asOther(page, ctx, M.REVIEWER, async (p) => {
      await L.servePlanFiles(p, ctx);
      await L.go(p, ctx, M.SHF_CHAPTER);
      const row = p.locator('[data-testid="own-shelf"] a[href*="render=' + plan.id + '"]');
      await row.waitFor({ timeout: 15000 });
      await row.click();
      await L.waitText(p, /Download PDF/, 60000);
      await p.waitForTimeout(2500);
      L.expect(!(await p.getByTestId('own-rate').count()) && !/How good was this plan\?/.test(await L.bodyText(p)), 'a shelf plan shows "How good was this plan?"');
      return { readyMade: K5.id, shelf: plan.id };
    }));
  }) });

// ── "New" on the new lesson-plan kinds (portal_lp_new_tags, bd-zrdvmi) ─────────────────────────────────────────────────
// Used = a niete_lp_opens row of hers with plan_kind fln; a niete_lp612_own_plans row of hers not failed
// (dashboard/routes/portal-lp-new-tags.routes.js). Her rows of both are set aside for the scenario (her FLN opens deleted
// and put back; her own plans lent to the demo coach and given back), so she starts as one who has used neither.
async function asNewcomer(ctx, body) {
  const id = await T(ctx);
  const coach = await L.userId(ctx, L.DEMO.coach);
  const opens = await ctx.sql("select coalesce(json_agg(t), '[]')::text from niete_lp_opens t where user_id = " + L.q(id) + " and plan_kind = 'fln'");
  const own = (await ctx.sql('select id from niete_lp612_own_plans where user_id = ' + L.q(id))).split('\n').filter(Boolean);
  await ctx.sql('delete from niete_lp_opens where user_id = ' + L.q(id) + " and plan_kind = 'fln'");
  if (own.length) await ctx.sql('update niete_lp612_own_plans set user_id = ' + L.q(coach) + ' where id in (' + own.map(L.q).join(',') + ')');
  const before = await ctx.sql('select now()::text');
  try { return await body(id); } finally {
    // what the scenario itself made is kept out of the next one too: her new FLN opens and own plans go
    await ctx.sql('delete from niete_lp_opens where user_id = ' + L.q(id) + " and plan_kind = 'fln'");
    await ctx.sql('insert into niete_lp_opens select * from json_populate_recordset(null::niete_lp_opens, ' + L.q(opens) + '::json)');
    if (own.length) await ctx.sql('update niete_lp612_own_plans set user_id = ' + L.q(id) + ' where id in (' + own.map(L.q).join(',') + ')');
    void before;
  }
}
const NEW_TAGS = /^\/api\/portal\/lp\/new-tags$/;
async function bandState(page) {
  await page.waitForSelector('section.fln-band', { timeout: 20000 });
  return page.$eval('section.fln-band', (s) => ({ cls: s.className, tag: !!s.querySelector('.fln-new-tag'), bg: getComputedStyle(s).backgroundColor, border: getComputedStyle(s).borderTopColor }));
}
async function ownCard(page) {
  const card = page.locator('main a').filter({ hasText: /^Make my own/ }).first();
  await card.waitFor({ timeout: 15000 });
  return card.evaluate((a) => ({ isNew: a.getAttribute('data-new') === 'true', chip: /\bNew\b/.test(a.innerText), border: getComputedStyle(a).borderTopColor }));
}
OWNCH.push(
  { id: 'LPN01', title: 'New lesson-plan kinds stay marked "New" until she has used them, then the highlight dims',
    run: asTeacher({ portal_fln_lessons: true, portal_lp_new_tags: 'me', portal_lp_fln_picker: null }, async (page, ctx) => {
      const why = await L.flnCorpus(page, ctx);
      if (why) return { blocked: why };
      return asNewcomer(ctx, async () => {
        await L.goFor(page, ctx, '/portal/teacher/lessons/new', NEW_TAGS, 'the New lesson plan page');
        const b1 = await bandState(page);
        L.expect(/fln-band-new/.test(b1.cls) && b1.tag, 'the FLN band does not have the green "New" look with its "New" tag: ' + JSON.stringify(b1));
        // the Make my own card lives on Lessons home (StartChoice → OwnHomeCard), beside the ready-made card
        await L.goFor(page, ctx, '/portal/teacher/lessons', NEW_TAGS, 'Lessons home');
        const c1 = await ownCard(page);
        L.expect(c1.isNew && c1.chip, 'the Make my own card has no green "New" edge and chip: ' + JSON.stringify(c1));
        // she opens an FLN lesson plan (the deep link, as FLN02)
        await L.go(page, ctx, '/portal/teacher/lessons/open?plan=fln:11156');
        await page.waitForSelector('button[data-fln-band], .fln-plan-msg', { timeout: 30000 });
        await page.waitForTimeout(1500);
        await L.goFor(page, ctx, '/portal/teacher/lessons/new', NEW_TAGS, 'the New lesson plan page again');
        const b2 = await bandState(page);
        L.expect(/fln-band-used/.test(b2.cls) && !b2.tag && b2.bg === 'rgb(255, 255, 255)', 'after an FLN plan the band is not plain white with no "New" tag: ' + JSON.stringify(b2));
        // she makes her own plan and it does not fail
        const r = await k5Own(page, ctx, 'her own plan reaches Preparing');
        if (r.blocked) return { blocked: 'checked: the FLN band is New, then plain once she opened an FLN plan; the Make my own card is New. ' + r.blocked };
        L.expect(r.row && r.row.status === 'ready', 'her own plan did not end ready: ' + JSON.stringify(r.row));
        await L.goFor(page, ctx, '/portal/teacher/lessons', NEW_TAGS, 'Lessons home again');
        const c2 = await ownCard(page);
        L.expect(!c2.isNew && !c2.chip, 'after her own plan the Make my own card still has its "New" chip: ' + JSON.stringify(c2));
        return { band: [b1.cls, b2.cls], ownCard: [c1, c2], own: r.row.id };
      });
    }) },

  { id: 'LPN02', title: 'With portal_lp_new_tags off the lesson plan page looks exactly as before',
    run: asTeacher({ portal_fln_lessons: true, portal_lp_new_tags: null, portal_lp_fln_picker: null }, async (page, ctx) => {
      const why = await L.flnCorpus(page, ctx);
      if (why) return { blocked: why };
      return asNewcomer(ctx, async () => {
        await L.go(page, ctx, '/portal/teacher/lessons/new');
        const b = await bandState(page);
        L.expect(!/fln-band-new|fln-band-used/.test(b.cls) && !b.tag, 'the FLN band shows a New look or tag with the switch off: ' + JSON.stringify(b));
        await L.go(page, ctx, '/portal/teacher/lessons');
        const c = await ownCard(page);
        L.expect(!c.isNew && !c.chip, 'the Make my own card shows "New" with the switch off: ' + JSON.stringify(c));
        const s = (await page.request.get(ctx.baseUrl + '/api/portal/lp/new-tags')).status();
        L.expect(s === 404, 'GET /api/portal/lp/new-tags answers ' + s + ', not 404');
        return { band: b.cls, ownCard: c, newTags: s };
      });
    }) },
);

// ── FLN in the one Grade and subject picker (portal_lp_fln_picker, bd-4b0l9b) ──────────────────────────────────────────
const FLN_NAMES = ['Reading Hour · English', 'Reading Hour · Urdu', 'Numeracy'];
const FLN_ME = /^\/api\/portal\/fln\/me$/;
// the picker's FLN cells for the grade it shows: [{ name, href, isNew }] (teacher/ui/PickerExtraCell: a link with data-new)
async function pickerFln(page) {
  return page.$$eval('[role="dialog"] a[href^="/portal/fln/list/"]', (as) => as.map((a) => ({ name: (a.getAttribute('aria-label') || a.innerText).split(' · New')[0].trim(),
    href: a.getAttribute('href'), isNew: a.getAttribute('data-new') === 'true' && /\bNew\b/.test(a.innerText) })));
}
OWNCH.push(
  { id: 'LPF01', title: 'With portal_lp_fln_picker on, Reading Hour and Numeracy sit inside the one Grade and subject picker',
    run: asTeacher({ portal_fln_lessons: true, portal_lp_fln_picker: 'me', portal_lp_new_tags: 'me' }, async (page, ctx) => {
      const why = await L.flnCorpus(page, ctx);
      if (why) return { blocked: why };
      return asNewcomer(ctx, async () => {
        await L.goFor(page, ctx, '/portal/teacher/lessons/new', FLN_ME, 'the New lesson plan page');
        await L.seeText(page, /Select grade and subject/, 'the New lesson plan page');
        await page.waitForTimeout(1500);
        // bd-zuz9oz (operator, 11 Dec, task 466): the separate Reading Hour & Numeracy box stays under the picker
        await page.locator('section.fln-band').first().waitFor({ timeout: 15000 });
        L.expect(!!(await page.locator('section.fln-band').count()), 'the separate Reading Hour & Numeracy band is missing under the picker');
        await page.getByText('Select grade and subject', { exact: true }).first().click();
        await L.gradeTile(page, 2).click();
        await page.waitForSelector('a[href^="/portal/fln/list/"]', { timeout: 15000 });
        const cells = await pickerFln(page);
        L.expect(JSON.stringify(cells.map((c) => c.name)) === JSON.stringify(FLN_NAMES), 'the picker\'s FLN subjects are ' + JSON.stringify(cells.map((c) => c.name)));
        L.expect(cells.every((c) => c.isNew), 'not every FLN subject is tagged "New": ' + JSON.stringify(cells));
        const usual = await page.$$eval('[role="dialog"] button[data-radio-key], [role="dialog"] button', (bs) => bs.map((b) => b.innerText.trim()).filter((t) => /^[A-Za-z]/.test(t)));
        L.expect(usual.length >= 2, 'the usual Grade 2 subjects are not beside them: ' + JSON.stringify(usual));
        // bd-4b0l9b.5: the FLN subjects come BEFORE the grade's usual subjects
        const seq = await page.$$eval('[role="dialog"] a, [role="dialog"] button:not([role="radio"])', (els) => els
          .map((e) => ({ fln: /^\/portal\/fln\/list\//.test(e.getAttribute('href') || ''), t: e.innerText.trim() }))
          .filter((x) => x.fln || /^(English|Urdu|Math|General Knowledge|GK|Science|Islamiat)/i.test(x.t)));
        const lastFln = seq.map((x) => x.fln).lastIndexOf(true), firstUsual = seq.findIndex((x) => !x.fln);
        L.expect(lastFln >= 0 && (firstUsual < 0 || lastFln < firstUsual), 'the FLN subjects do not come first: ' + JSON.stringify(seq));
        await page.locator('[role="dialog"] a[href^="/portal/fln/list/num"]').first().click();
        await page.waitForURL(/\/portal\/fln\/list\/num\?grade=2/, { timeout: 15000 });
        const t = await L.seeText(page, /Level\s*\d/, 'the Numeracy list for Grade 2', 20000);
        return { cells, at: L.pathOf(page), levels: (t.match(/Level\s*\d/g) || []).length };
      });
    }) },

  // Make my own off: Lessons home then has today's single "New lesson plan" card the spec places the FLN card under
  { id: 'LPF02', title: 'With portal_lp_fln_picker on, Lessons home has a Reading Hour & Numeracy card into the picker',
    run: asTeacher({ portal_fln_lessons: true, portal_lp_fln_picker: 'me', portal_lp_new_tags: 'me', portal_lp_make_own: null }, async (page, ctx) => {
      const why = await L.flnCorpus(page, ctx);
      if (why) return { blocked: why };
      return asNewcomer(ctx, async () => {
        await L.go(page, ctx, '/portal/teacher/lessons');
        const card = page.locator('main a').filter({ hasText: /^Reading Hour & Numeracy/ }).first();
        await card.waitFor({ timeout: 20000 });
        const c = await card.evaluate((a) => ({ isNew: a.getAttribute('data-new') === 'true', chip: /\bNew\b/.test(a.innerText) }));
        L.expect(c.isNew && c.chip, 'the Reading Hour & Numeracy card has no "New" tag: ' + JSON.stringify(c));
        const order = await page.evaluate(() => { const t = document.querySelector('main').innerText; return [t.indexOf('New lesson plan'), t.indexOf('Reading Hour & Numeracy')]; });
        L.expect(order[0] >= 0 && order[1] > order[0], 'the card is not under New lesson plan: ' + JSON.stringify(order));
        await card.click();
        await page.waitForURL(/\/lessons\/new\?open=1/, { timeout: 15000 });
        await page.waitForTimeout(1200);
        const open = await page.locator('[role="dialog"]').count();
        L.expect(open, 'New lesson plan did not open with the Grade and subject picker already open (' + L.pathOf(page) + ')');
        // bd-4b0l9b.5: it opens on her lowest Grade 1–5 (else Grade 1), FLN links ready with no grade tap
        await page.waitForSelector('[role="dialog"] a[href^="/portal/fln/list/"]', { timeout: 15000 });
        const hrefs = await page.$$eval('[role="dialog"] a[href^="/portal/fln/list/"]', (as) => as.map((a) => a.getAttribute('href')));
        const g = Number(((hrefs[0] || '').match(/grade=(\d+)/) || [])[1]);
        L.expect(hrefs.length === 3 && g >= 1 && g <= 5 && hrefs.every((h) => h.endsWith('grade=' + g)), 'the picker did not open on a Grade 1–5 with FLN ready: ' + JSON.stringify(hrefs));
        return { card: c, at: L.pathOf(page), grade: g };
      });
    }) },

  { id: 'LPF03', title: 'With portal_lp_fln_picker off the lesson plan pages look exactly as before',
    run: asTeacher({ portal_fln_lessons: true, portal_lp_fln_picker: null }, async (page, ctx) => {
      const why = await L.flnCorpus(page, ctx);
      if (why) return { blocked: why };
      await L.goFor(page, ctx, '/portal/teacher/lessons/new', FLN_ME, 'the New lesson plan page');
      await L.seeText(page, /Reading Hour & Numeracy/, 'the New lesson plan page with the picker switch off');
      L.expect(await page.locator('section.fln-band').count(), 'no Reading Hour & Numeracy band under the picker');
      await page.getByText('Select grade and subject', { exact: true }).first().click();
      await L.gradeTile(page, 2).click();
      await page.waitForTimeout(1500);
      const cells = await pickerFln(page);
      const inDialog = await page.locator('[role="dialog"] a[href^="/portal/fln/list/"]').count();
      L.expect(!inDialog, 'the picker has FLN subjects with the switch off: ' + JSON.stringify(cells));
      await page.keyboard.press('Escape');
      await L.go(page, ctx, '/portal/teacher/lessons');
      await page.waitForTimeout(1500);
      L.expect(!(await page.locator('main a').filter({ hasText: /^Reading Hour & Numeracy/ }).count()), 'Lessons home has a Reading Hour & Numeracy card with the switch off');
      return { band: true, pickerFln: inDialog };
    }) },
);

const scenarios = [
  { id: 'OWN01', title: 'Make my own for grades 1–5: she sees the day\'s book pages and can add the next day\'s',
    run: asTeacher({}, async (page, ctx) => {
      await L.go(page, ctx, G4_DAY1);
      const from = page.getByTestId('own-pg-from'), to = page.getByTestId('own-pg-to');
      await from.waitFor({ timeout: 15000 });
      const day = await L.bodyText(page);
      const dp = (day.match(/Day 1 · [^\n]*· p\.(\d+)(?:-(\d+))?/) || []);
      L.expect(dp[1], 'the picked day shows no "p.N" pages: ' + JSON.stringify(day.slice(0, 200)));
      const [f0, t0] = [dp[1], dp[2] || dp[1]];
      L.expect(await from.inputValue() === f0 && await to.inputValue() === t0, 'From/To read ' + await from.inputValue() + '/' + await to.inputValue() + ' for a p.' + f0 + '-' + t0 + ' day');
      const nx = (day.match(/Add the next day.s pages \(p\.(\d+)(?:-(\d+))?\)/) || []);
      L.expect(nx[1], 'no "Add the next day\'s pages (p.…)"');
      const last = nx[2] || nx[1];
      await page.getByText(/Add the next day.s pages/).first().click();
      await page.waitForTimeout(600);
      L.expect(await to.inputValue() === last, 'after "Add the next day\'s pages" To page reads ' + await to.inputValue() + ', not ' + last);
      L.expect(!(await okBtn(page).isDisabled()), 'OK is off with pages ' + f0 + '-' + last);
      await to.fill(String(Number(f0) - 1));
      await L.seeText(page, /Check the pages/, 'a To page before the From page');
      L.expect(await okBtn(page).isDisabled(), 'OK is on with To before From');
      await to.fill(last);
      await page.waitForTimeout(500);
      await walkToCheck(page);
      const check = await L.seeText(page, /Your plan/, 'the check screen');
      L.expect(new RegExp('p\\.\\s?' + f0 + '\\s?[-–]\\s?' + last).test(check), 'the check screen does not show her pages p.' + f0 + '-' + last + ': ' + JSON.stringify(check.slice(0, 300)));
      const mark = L.logMark(ctx, 'worker.log');
      const made = await makePlan(page);
      L.expect(made.preparing, 'Make my plan did not open Preparing: ' + made.at + ' (' + made.status + ')');
      const b = await madeOr(page, ctx, mark, 'From/To = the day\'s pages, the next day\'s pages, Check the pages and OK off, the check screen with her pages');
      if (b) return b;
      // the plan she gets names those pages in its header (her PDF's first line: "GRADE 4 · Math · 40 min · p.75-78 · Mine")
      const row = await ctx.sql('select r2_key from niete_lp612_own_plans where user_id = ' + L.q(await T(ctx)) + " and status = 'ready' order by created_at desc limit 1");
      const h = await M.headerNames(ctx, { key: row }, f0, last);
      L.expect(h.ok, 'her plan\'s header does not name her pages p.' + f0 + '-' + last + ': ' + JSON.stringify(h.head));
      return { made: { status: made.status, at: made.at }, header: h.head };
    }) },

  { id: 'OWN02', title: 'The Lesson Plans first screen offers ready-made plans and Make my own as two separate choices',
    run: asTeacher({}, async (page, ctx) => {
      await L.go(page, ctx, '/portal/teacher/lessons');
      await L.seeText(page, /Ready-made lesson plans[\s\S]*Open a plan already written for your chapter/, 'the first screen');
      await L.seeText(page, /Make my own[\s\S]*Make a plan for your own class, in about 1 minute/, 'the first screen');
      await page.getByText('Ready-made lesson plans', { exact: true }).click();
      await page.waitForURL(/\/lessons\/new(\?|$)/, { timeout: 15000 });
      L.expect(!/pick=own/.test(page.url()), 'Ready-made opened ' + L.pathOf(page));
      await L.seeText(page, /Select grade and subject/, 'the ready-made steps');
      await page.goBack();
      await page.getByText('Make my own', { exact: true }).first().click();
      await page.waitForURL(/pick=own/, { timeout: 15000 });
      await L.withSettings(ctx, { portal_lp_make_own: null }, async () => {
        await L.go(page, ctx, '/portal/teacher/lessons');
        await L.seeText(page, /New lesson plan/, 'Lesson Plans with portal_lp_make_own off');
        await L.noText(page, /Make my own|Ready-made lesson plans/, 'Lesson Plans with portal_lp_make_own off');
      });
      const coach = await page.context().browser().newContext({ viewport: { width: 412, height: 915 } });
      try {
        const cp = await coach.newPage();
        await L.withSettings(ctx, L.modeSettings('coachV2'), async () => {
          await L.asRole(cp, ctx, 'coach');
          await L.go(cp, ctx, '/portal/teacher/lessons');
          await L.seeText(cp, /New lesson plan/, 'a coach\'s Lesson Plans');
          await L.noText(cp, /Make my own/, 'a coach\'s Lesson Plans');
        });
      } finally { await coach.close(); }
      L.healthy(page);
      return { ok: true };
    }) },

  { id: 'OWN05', title: 'The learning-goal start shows skills only, never a chapter name, and lets her add her own goal',
    run: asTeacher({ portal_lp_own_goal_start: 'me' }, GOAL.OWN05) },

  { id: 'OWN06', title: 'A Grades 6–12 learning-goal list is one list with no chapter headings',
    run: asTeacher({ portal_lp_own_goal_start: 'me' }, async (page, ctx) => (await subjectOr(page, ctx, 7, 'General Science')) || M.OWN06(page, ctx)) },

  { id: 'OWN03', title: 'A GB teacher gets neither Make my own nor the shelf, even with both switches on for teachers',
    run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('teacherV2'), portal_lp_make_own: 'teachers', portal_lp_own_shelf: 'teachers' }, () => asGb(ctx, async () => {
      L.watch(page);
      await L.asRole(page, ctx, 'teacher');
      await L.go(page, ctx, '/portal/teacher/lessons');
      await L.seeText(page, /New lesson plan/, 'a GB teacher\'s Lesson Plans');
      await L.noText(page, /Make my own|Made by a teacher/, 'a GB teacher\'s Lesson Plans');
      const own = await apiStatus(page, ctx, '/lp612/own/recent');
      const shelf = await apiStatus(page, ctx, '/lp612/shelf?grade=9&subject=Biology&chapter_key=c05');
      L.expect(own === 404 && shelf === 404, 'a GB teacher\'s direct calls answer own ' + own + ', shelf ' + shelf + ', not 404');
      return { own, shelf };
    })) },

  { id: 'MKO01', title: 'A Grade 8 teacher says what the lesson is for, and gets ways for a subject lesson',
    run: asTeacher({}, async (page, ctx) => (await subjectOr(page, ctx, 8, 'General Science')) || M.MKO01(page, ctx)) },
  { id: 'MKO02', title: 'A Grade 10 teacher preparing for the board exam is suggested past-paper practice',
    run: asTeacher({}, async (page, ctx) => (await subjectOr(page, ctx, 10, 'Chemistry')) || M.MKO02(page, ctx)) },
  { id: 'MKO03', title: 'A Grade 10 lesson whose SLOs are mixed asks which outcomes come first; one that is not mixed does not',
    run: asTeacher({}, async (page, ctx) => (await subjectOr(page, ctx, 10, 'Chemistry')) || M.MKO03(page, ctx)) },

  { id: 'MKO04', title: 'A Grade 1–5 teacher says what the lesson is for, from a book day or a learning goal, with no exam practice',
    run: asTeacher({ portal_lp_own_goal_start: 'me' }, async (page, ctx) => {
      await L.go(page, ctx, G4_DAY1);
      await page.getByTestId('own-pg-from').waitFor({ timeout: 15000 });
      await okBtn(page).click();
      await page.waitForURL(/step=purpose/, { timeout: 15000 });
      const t = await L.seeText(page, /What is this lesson for\?/, 'the purpose step');
      L.expect(/Teach new/.test(t) && /Revise/.test(t) && /Re-teach/.test(t), 'the choices are not Teach new, Revise, Re-teach: ' + JSON.stringify(t.slice(0, 300)));
      L.expect(/Practise what they already learned/.test(t), 'Revise does not say "Practise what they already learned"');
      L.expect(!/Board exam/.test(t), 'a grades 1–5 lesson is offered Board exam practice');
      const on = await page.locator('main [role="radio"][aria-checked="true"]').innerText();
      L.expect(/Teach new/.test(on), 'Teach new is not already picked (picked: ' + on + ')');
      const walked = await walkToCheck(page, { purpose: 'Re-teach' });
      L.expect(!walked.includes('focus'), 'a grades 1–5 lesson asked which outcomes first');
      const check = await L.seeText(page, /Your plan/, 'the check screen');
      L.expect(/Lesson for\s*\n?\s*Re-teach/.test(check), '"Your plan" does not show Lesson for: Re-teach');
      L.expect(/Teach at each child.s level|Things → pictures → numbers|Sounds first|Games and movement|Story and talk/.test(check), 'the teaching way is not a grades 1–5 way');
      const made = await makePlan(page);
      L.expect(made.body && made.body.answers && made.body.answers.purpose === 'reteach', 'POST /lp612/own carries purpose ' + JSON.stringify(made.body && made.body.answers && made.body.answers.purpose));
      const gate = await outcomesOr(page, ctx, 3, 'math', 'the book-day path: Teach new/Revise/Re-teach, Teach new picked, no exam practice and no outcomes step, "Lesson for Re-teach", grades 1–5 ways, POST purpose reteach');
      if (gate) return gate;
      await GOAL.MKO04goal(page, ctx); // then from a learning goal on Grade 3 Math: the same three choices
      return { made: { status: made.status, at: made.at } };
    }) },

  { id: 'OWN15', title: 'Make my own offers the next lesson\'s pages, and the plan she asks for covers both lessons',
    run: asTeacher({}, async (page, ctx) => (await subjectOr(page, ctx, 8, 'General Science')) || M.OWN15(page, ctx)) },

  { id: 'OWN16', title: 'On the last lesson of a chapter there is no next lesson to add',
    run: asTeacher({}, async (page, ctx) => M.OWN16(page, ctx, { G9_SEG })) },

  { id: 'OWN04', title: 'Changing the lesson clears the next-lesson choice',
    run: asTeacher({}, async (page, ctx) => (await subjectOr(page, ctx, 8, 'General Science')) || M.OWN04(page, ctx)) },

  { id: 'TL04', title: 'Make my own: after scrolling down Grade and subject, the chapter list opens at chapter 1',
    run: asTeacher({}, async (page, ctx) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await L.go(page, ctx, '/portal/teacher/lessons/new?pick=own&start=book');
      await page.getByText('Select grade and subject', { exact: true }).first().click();
      await L.gradeTile(page, 4).click();
      const subj = page.getByText('Urdu', { exact: true }).last();
      await subj.scrollIntoViewIfNeeded();
      await page.mouse.wheel(0, 400);
      await page.waitForTimeout(400);
      const scrolled = await page.evaluate(() => window.scrollY);
      await subj.click();
      await page.waitForURL(/\/lessons\/chapters\?/, { timeout: 15000 });
      await page.waitForTimeout(1200);
      const y = await page.evaluate(() => window.scrollY);
      const first = page.locator('main a[href*="chapter="]').first();
      const box = await first.boundingBox();
      L.expect(y === 0, 'the chapter list opened scrolled to ' + y + ' px (Grade and subject was at ' + scrolled + ')');
      L.expect(box && box.y >= 0 && box.y < 740, 'chapter 1 is not in view');
      await first.click();
      await page.waitForURL(/\/lessons\/own\?/, { timeout: 15000 });
      await page.locator('main [role="radio"]').first().click().catch(() => {});
      const ys = [];
      for (let i = 0; i < 3; i++) {
        await page.waitForTimeout(700);
        const ok = okBtn(page);
        if (!(await ok.count()) || await ok.isDisabled()) {
          const opts = page.locator('main [role="radio"]'); if (await opts.count()) await opts.first().click();
          await page.waitForTimeout(400);
        }
        if (!(await ok.count()) || await ok.isDisabled()) break;
        await ok.click();
        await page.waitForTimeout(900);
        const h = await page.locator('main h1').first().boundingBox();
        ys.push(h && Math.round(h.y));
        L.expect(h && h.y >= 0 && h.y < 740, 'step ' + stepOf(page) + ' opened with its heading out of view');
      }
      L.healthy(page);
      return { scrolledBefore: scrolled, chapterListY: y, stepHeadingsY: ys };
    }) },

  { id: 'GOAL01', title: 'A listed teacher starts a plan from a learning goal and it is made with no textbook',
    run: asTeacher({ portal_lp_own_goal_start: 'me' }, async (page, ctx) => {
      await L.go(page, ctx, OWN + '?grade=9&subject=Biology&chapter=c05');
      await L.seeText(page, /Start from a learning goal or topic/, 'step 1 of Make my own on a grades 6–12 chapter');
      await page.getByText('Start from a learning goal or topic').first().click();
      await page.waitForTimeout(1200);
      await page.locator('main [role="radio"], main [role="option"], main li button').filter({ hasText: 'Mitosis' }).first().click();
      await page.waitForTimeout(600);
      await okBtn(page).click();
      await walkToCheck(page);
      const made = await makePlan(page);
      const a = made.body || {};
      L.expect(JSON.stringify(a).includes('Mitosis') || (a.goal && a.goal.text), 'her answers carry no goal: ' + JSON.stringify(a).slice(0, 300));
      L.expect(!(a.res || []).includes('textbook') && !a.pg, 'her answers carry the textbook or book pages: ' + JSON.stringify(a).slice(0, 300));
      L.expect(made.preparing && /render=|own=|id=/.test(made.at), 'Preparing did not open on her plan: ' + made.at);
      return { made: { at: made.at, keys: Object.keys(a) } };
    }) },

  { id: 'GOAL02', title: 'A typed topic with no lesson behind it is said plainly',
    run: asTeacher({ portal_lp_own_goal_start: 'me' }, async (page, ctx) => {
      await L.go(page, ctx, OWN + '?grade=9&subject=Biology&chapter=c05');
      await page.getByText('Start from a learning goal or topic').first().click();
      await page.waitForTimeout(1000);
      // the typed topic is "Add my own goal" → "Check my goal" on today's goal step (the spec's "Find")
      await page.getByText('Add my own goal', { exact: true }).click();
      await page.locator('main input:visible, main textarea:visible').last().fill('volcano eruption lava');
      await page.getByRole('button', { name: /Check my goal|^Find$/ }).first().click();
      await L.seeText(page, /Not found in your grade.s lessons\. Try other words, or select a learning goal\./, 'a topic no lesson shares a word with');
      L.expect(await okBtn(page).isDisabled(), 'OK is on after "Not found"');
      return { ok: true };
    }) },

  { id: 'GOAL03', title: 'A teacher not on the list never sees the goal start',
    run: asTeacher({}, async (page, ctx) => {
      // goGated: judged only once her /config has answered (bd-q8wt5e.32: a slow /config left the address unmoved)
      const step1 = await L.goGated(page, ctx, OWN + '?grade=9&subject=Biology&chapter=c05', '[data-testid^="own-"]', ['lpOwnGoalStart']);
      await L.seeText(page, /Mitosis/, 'step 1 of Make my own');
      await L.noText(page, /Start from a learning goal or topic/, 'step 1 for a teacher not on the goal list');
      const gs = await L.goGated(page, ctx, OWN + '?grade=9&subject=Biology&chapter=c05&step=goal&start=goal', '[data-testid^="own-"]', ['lpOwnGoalStart']);
      const at = gs.at;
      L.expect(!/step=goal/.test(at), 'the goal address opened for her: ' + at + ' (her /config said lpOwnGoalStart='
        + gs.config.lpOwnGoalStart + ', answered ' + gs.configMs + ' ms after the load)');
      const g = await apiStatus(page, ctx, '/lp612/own/goals?grade=9&subject=Biology');
      const m = await apiStatus(page, ctx, '/lp612/own/goals/match?grade=9&subject=Biology&q=mitosis');
      L.expect(g === 404 && m === 404, 'the goal reads answer ' + g + ' / ' + m + ', not 404');
      return { goalAddress: at, lpOwnGoalStart: gs.config.lpOwnGoalStart, configMs: [step1.configMs, gs.configMs] };
    }) },

  { id: 'GOAL04', title: 'A listed teacher starts a Grades 1–5 plan from an official learning outcome',
    run: asTeacher({ portal_lp_own_goal_start: 'me' }, GOAL.GOAL04) },

  { id: 'GOAL05', title: 'Make my own opens on two equal starts, and the goal start needs no chapter',
    run: asTeacher({ portal_lp_own_goal_start: 'me' }, async (page, ctx) => {
      await L.go(page, ctx, '/portal/teacher/lessons');
      await page.getByText('Make my own', { exact: true }).first().click();
      await page.waitForURL(/pick=own/, { timeout: 15000 });
      const t = await L.seeText(page, /From a textbook chapter[\s\S]*From a learning goal/, 'Make my own\'s first screen');
      L.expect(!/Select grade and subject/.test(t), 'the class picker shows before a start is picked');
      const a = await page.getByText('From a textbook chapter').first().boundingBox();
      const b = await page.getByText('From a learning goal').first().boundingBox();
      await page.getByText('From a learning goal').first().click();
      await page.getByText('Select grade and subject', { exact: true }).first().click();
      await page.getByText('Grade 3', { exact: true }).first().click();
      await page.getByText('Math', { exact: true }).first().click();
      await page.waitForURL(/step=goal/, { timeout: 15000 });
      L.expect(!/chapter=/.test(page.url()), 'the goal step carries a chapter: ' + L.pathOf(page));
      await L.seeText(page, /Learning goal/, 'the goal step');
      L.healthy(page);
      return { cards: [a && Math.round(a.x), b && Math.round(b.x)], at: L.pathOf(page) };
    }) },

  ...[['GOAL06', 'Grades 1–5 learning goals are skill-sized and grouped by skill'],
    ['GOAL08', 'A misspelt or Roman Urdu topic offers "Did you mean" goals, and nothing is picked until she taps one'],
    ['GOAL09', 'A goal of another grade is named'],
    ['GOAL11', 'A goal plan says it is being checked, and opens with her goal at the top'],
    ['GOAL13', 'A grades 1-5 goal plan the check asks to fix gets its one fix, and ends ready or with the calm refusal'],
    ['GOAL17', 'A Grade 5 English writing goal gets a plan about that goal, not the book day beside it'],
    ['GOAL18', 'A Grade 3 English vowel-sounds goal gets a plan about vowel sounds, not the dictionary day it sits on'],
    ['GOAL19', 'A Grade 3 Maths subtraction goal is not refused over a small tip'],
    ['GOAL20', 'A Grade 4 Urdu goal plan that says the board is not there is not refused for using a board'],
    ['GOAL14', 'Make my own\'s check screen names the subject, not its key'],
  ].map(([id, title]) => ({ id, title, run: asTeacher({ portal_lp_own_goal_start: 'me' }, GOAL[id]) })),

  { id: 'GOAL07', title: 'With the goal switch off, Make my own\'s first screen is unchanged',
    run: asTeacher({}, async (page, ctx) => {
      await L.go(page, ctx, '/portal/teacher/lessons');
      await page.getByText('Make my own', { exact: true }).first().click();
      await page.waitForURL(/pick=own/, { timeout: 15000 });
      await L.seeText(page, /Select grade and subject/, 'Make my own\'s first screen');
      await L.noText(page, /From a learning goal/, 'Make my own\'s first screen with the goal switch off');
      return { ok: true };
    }) },

  { id: 'GOAL10', title: 'A topic off the curriculum, or with a blocked word, is refused',
    run: asTeacher({ portal_lp_own_goal_start: 'me' }, GOAL.GOAL10) },

  { id: 'GOAL12', title: 'A goal plan the check refuses shows a calm refusal, not Try again',
    run: asTeacher({ portal_lp_own_goal_start: 'me' }, GOAL.GOAL12) },

  { id: 'GOAL15', title: 'Try again after her own plan failed takes her back to her own answers',
    run: asTeacher({}, async (page, ctx) => {
      await L.goFor(page, ctx, G9_OWN, LESSONS_612, 'Make my own');
      await L.seeText(page, /Mitosis/, 'Make my own');
      await walkToCheck(page);
      const answers = L.pathOf(page);
      const made = await makePlan(page);
      L.expect(made.preparing, 'Make my plan did not open Preparing: ' + made.at);
      const t = await L.waitText(page, /Couldn.t make it|Download PDF/, 60000);
      if (!/Couldn.t make it/.test(t)) return { blocked: 'her plan was made (the model answered), so there is no failed plan to try again' };
      await page.getByRole('button', { name: /Try again/ }).first().click().catch(async () => page.getByText('Try again').first().click());
      await page.waitForTimeout(2000);
      await L.seeText(page, /Your plan/, 'after Try again');
      const back = L.pathOf(page);
      L.expect(back.startsWith(OWN) && /step=check/.test(back), 'Try again went to ' + back + ', not her answers');
      for (const k of ['seg=grade_9_biology', 'size=', 'way=']) L.expect(back.includes(k), 'her answers lost ' + k + ': ' + back);
      await L.noText(page, /Answer key/, 'after Try again (the ready-made plan of that lesson)');
      return { answers, back };
    }) },

  { id: 'GOAL16', title: 'The daily limit is said where she can see it',
    run: asTeacher({}, async (page, ctx) => {
      const id = await T(ctx);
      const ids = [];
      try {
        for (let i = 0; i < 5; i++) {
          ids.push(await ctx.sql("insert into niete_lp612_own_plans (user_id, template_version, answers, status, lesson_id) values ("
            + L.q(id) + ", 'qa-daily-limit', '{}'::jsonb, 'ready', 'grade_4_math_ch1_seg1') returning id"));
        }
        await L.goFor(page, ctx, G9_OWN, LESSONS_612, 'Make my own');
        await L.seeText(page, /Mitosis/, 'Make my own');
        await walkToCheck(page);
        const made = await makePlan(page);
        if (made.preparing) {
          // the limit is off where the bot runs as a sandbox (lp-own-edit-guard dailyLimit: DEFAULT_REGION *-sandbox → none)
          const env = require('fs').readFileSync(require('path').join(ctx.runDir, 'src', '.env'), 'utf8');
          const region = (env.match(/^DEFAULT_REGION=(.*)$/m) || [])[1] || '';
          if (/-sandbox$/i.test(region)) return { blocked: 'the lane\'s bot runs as DEFAULT_REGION=' + region + ', where Make my own has no daily limit (bot lp-own-edit-guard.js dailyLimit → Infinity for a sandbox): a sixth plan today is made, so the refusal can never show here' };
        }
        L.expect(!made.preparing, 'a sixth plan today opened Preparing');
        const msg = page.getByText(/You.ve made 5 plans today/).first();
        await msg.waitFor({ timeout: 10000 });
        const box = await msg.boundingBox();
        const vh = page.viewportSize().height;
        L.expect(box && box.y >= 0 && box.y + box.height <= vh, 'the daily-limit line is not in view (at ' + JSON.stringify(box) + ')');
        const btn = await makeBtn(page).boundingBox();
        L.expect(!btn || box.y < btn.y, 'the refusal is below Make my plan');
        return { status: made.status };
      } finally {
        if (ids.length) await ctx.sql('delete from niete_lp612_own_plans where id in (' + ids.map(L.q).join(',') + ')');
      }
    }) },

  { id: 'OWN07', title: 'A whole unit: chapters, period and pace give a day-by-day outline she can change and save',
    run: asTeacher({ portal_lp_own_unit: 'me' }, async (page, ctx) => {
      const id = await T(ctx);
      const since = await ctx.sql('select now()::text');
      try {
      await L.goFor(page, ctx, '/portal/teacher/lessons/unit/new?grade=3&subject=math', UNIT_CHAPTERS, 'a new unit');
      await page.getByText('Plus and Minus Mysteries').first().click();
      // the paces are read once both chapters and a period are known (her remembered period may already be 35 min)
      await L.afterRead(page, UNIT_PACES_35, async () => {
        await page.getByText('Multiplication Mountain: Climbing the Numbers').first().click();
        await page.getByText('35 min', { exact: true }).first().click();
      }, 'the paces');
      const t = await L.seeText(page, /Recommended · 21 days/, 'the paces');
      L.expect(/Slower · 25 days/.test(t) && /Faster · 17 days/.test(t), 'the paces read ' + JSON.stringify((t.match(/(Recommended|Slower|Faster) · \d+ days/g) || [])));
      // "Your days" is the page title, drawn before the unit is read: the days are judged once they are on the page
      await L.afterRead(page, UNIT_READ, () => page.getByRole('button', { name: /See the days/ }).click(), 'the outline');
      await page.waitForSelector('[data-testid="unit-days"] [data-testid^="unit-day-"]', { timeout: 15000 });
      const days = await L.seeText(page, /Your days/, 'the outline');
      const n = (days.match(/\bDay \d+\b/g) || []).length;
      L.expect(new Set(days.match(/\bDay \d+\b/g)).size === 21, 'the outline shows ' + n + ' day labels, not 21');
      L.expect(/Review/i.test(days) && /Test|Check/i.test(days), 'no review or test day is marked');
      await page.getByTestId('unit-more-1').click();
      await page.getByText('Join with next day').first().click();
      await L.seeText(page, /Undo/, 'after Join with next day');
      const d20 = await L.bodyText(page);
      L.expect(new Set(d20.match(/\bDay \d+\b/g)).size === 20, 'after joining, ' + new Set(d20.match(/\bDay \d+\b/g)).size + ' days, not 20');
      await page.getByRole('button', { name: /Save unit/ }).click();
      await page.waitForTimeout(2000);
      await L.goFor(page, ctx, '/portal/teacher/lessons/new?pick=own', UNITS_LIST, 'Make my own after saving a unit');
      await L.seeText(page, /My units/, 'Make my own after saving a unit');
      await L.afterRead(page, UNIT_READ, () => page.locator('main a, main button').filter({ hasText: /20 days · 35 min/ }).first().click(), 'the reopened unit');
      const again = await L.seeText(page, /Day 20\b/, 'the reopened unit');
      L.expect(new Set(again.match(/\bDay \d+\b/g)).size === 20, 'the reopened unit shows ' + new Set(again.match(/\bDay \d+\b/g)).size + ' days, not 20');
      await L.goFor(page, ctx, '/portal/teacher/lessons/unit/new?grade=3&subject=math', UNIT_CHAPTERS, 'a new Grade 3 Math unit');
      await L.seeText(page, /How long is your period\?/, 'a new Grade 3 Math unit');
      const picked = await page.locator('[aria-checked="true"], [aria-pressed="true"]').filter({ hasText: /^\s*\d+ min\s*$/ }).allInnerTexts();
      L.expect(picked.map((x) => x.trim()).includes('35 min'), 'a new unit for Grade 3 Math starts with ' + JSON.stringify(picked) + ' chosen, not 35 min');
      L.healthy(page);
      return { days: 20, period: picked };
      } finally {
        await ctx.sql('delete from niete_lp_own_units where user_id = ' + L.q(id) + ' and created_at >= ' + L.q(since) + '::timestamptz');
      }
    }) },

  { id: 'OWN08', title: 'A unit day\'s plan is made only when she opens it; a review day opens the book\'s own day',
    run: asTeacher({ portal_lp_own_unit: 'me' }, async (page, ctx) => {
      const id = await T(ctx);
      const since = await ctx.sql('select now()::text');
      const posts = [];
      // a day's plan is asked for by POST /lp/own/units/<id>/days/<n>/open (or a direct own make): count them, and the rows
      page.on('request', (r) => { if (r.method() === 'POST' && /\/api\/portal\/(lp612\/own$|lp\/own\/units\/[^/]+\/days\/\d+\/open)/.test(new URL(r.url()).pathname)) posts.push(new URL(r.url()).pathname); });
      const rows = async () => Number(await ctx.sql('select count(*) from niete_lp612_own_plans where user_id = ' + L.q(id) + ' and created_at >= ' + L.q(since) + '::timestamptz'));
      try {
        await L.go(page, ctx, '/portal/teacher/lessons/unit/new?grade=3&subject=math');
        const ch = page.getByText('Plus and Minus Mysteries').first();
        await ch.click(); await ch.click();
        await page.getByText('35 min', { exact: true }).first().click();
        await page.getByRole('button', { name: /See the days/ }).click();
        await L.seeText(page, /Your days/, 'her saved unit');
        await page.getByText('Up to 30', { exact: true }).first().click();
        await page.getByText('On track', { exact: true }).first().click();
        await page.waitForTimeout(800);
        L.expect(!posts.length, 'a plan was asked for before she opened a day: ' + posts.join(', '));
        const unitAt = L.pathOf(page);
        // a grades 1–5 day is made from its stored plan script; in the demo seed only chapter 2's day 5
        // (grade_3_math_ch2_seg5, "Subtraction with and without regrouping") has one, so that lesson day is opened
        await page.getByTestId('unit-open-5').click();
        await page.waitForURL(/\/lessons\/preparing/, { timeout: 20000 });
        await page.waitForTimeout(1500);
        L.expect(posts.length === 1, 'opening a lesson day asked for ' + posts.length + ' plans: ' + posts.join(', '));
        L.expect(await rows() === 1, 'opening a lesson day wrote ' + await rows() + ' own-plan rows, not 1');
        await L.go(page, ctx, unitAt);
        await L.seeText(page, /Review/, 'her unit');
        const before = posts.length;
        const review = page.locator('main').getByText(/Chapter Review/).first();
        const row = review.locator('xpath=ancestor::*[.//button[contains(., "Open plan")]][1]');
        await row.getByRole('button', { name: /Open plan/ }).first().click();
        await page.waitForTimeout(3000);
        L.expect(await rows() === 1, 'the review day made a plan (' + await rows() + ' own-plan rows)');
        const at = L.pathOf(page);
        L.expect(/\/lessons\/(plan|open)/.test(at), 'the review day opened ' + at + ', not the book\'s own day');
        await L.seeText(page, /Chapter Review|Download PDF/, 'the review day\'s plan');
        return { lessonDayPosts: 1, reviewDay: at };
      } finally {
        await ctx.sql('delete from niete_lp_own_units where user_id = ' + L.q(id) + ' and created_at >= ' + L.q(since) + '::timestamptz');
      }
    }) },

  { id: 'OWN09', title: 'With the unit switch off, Make my own is unchanged',
    run: asTeacher({ portal_lp_own_goal_start: 'me' }, async (page, ctx) => {
      // goGated: judged only once her /config has answered (bd-q8wt5e.32: a slow /config left the address unmoved)
      const own = await L.goGated(page, ctx, '/portal/teacher/lessons/new?pick=own', '[data-testid="own-start-choice"]', ['lpOwnUnit']);
      await L.seeText(page, /From a textbook chapter/, 'Make my own');
      await L.noText(page, /A whole unit/, 'Make my own with the unit switch off');
      const u = await L.goGated(page, ctx, '/portal/teacher/lessons/unit/new?grade=3&subject=math',
        '[data-testid="own-start-choice"], [data-testid="unit-new"]', ['lpOwnUnit']);
      const at = u.at;
      L.expect(!at.startsWith('/portal/teacher/lessons/unit'), 'the unit address opened: ' + at + ' (her /config said lpOwnUnit='
        + u.config.lpOwnUnit + ', answered ' + u.configMs + ' ms after the load)');
      return { at, lpOwnUnit: u.config.lpOwnUnit, configMs: [own.configMs, u.configMs] };
    }) },

  { id: 'OWN10', title: 'A whole unit from learning goals has no textbook: her goals become days, review and check days included',
    run: asTeacher({ portal_lp_own_unit: 'me', portal_lp_own_goal_start: 'me' }, GOAL.OWN10) },

  { id: 'OWN11', title: 'A goal with a blocked word is refused and a unit needs at least two goals',
    run: asTeacher({ portal_lp_own_unit: 'me', portal_lp_own_goal_start: 'me' }, GOAL.OWN11) },

  { id: 'OWN12', title: 'A book-path note with an everyday lesson word is kept; only a goal start drops a blocked-word note',
    run: asTeacher({}, async (page, ctx) => (await subjectOr(page, ctx, 8, 'General Science')) || M.OWN12(page, ctx)) },

  { id: 'OWN13', title: 'A Grades 1-5 change keeps You Do alone, and a note asking to skip a part or to cram is not used',
    run: asTeacher({}, async (page, ctx) => M.OWN13(page, ctx, { K5_DAYS })) },
  { id: 'OWN14', title: 'A grades 1-5 own plan still refused tells her what to change',
    run: asTeacher({}, async (page, ctx) => {
      // The Then is what the Preparing page says once it LEARNS the refusal (/lp612/status → failed + errorCode): the
      // page's own copy, not the model. The refusal itself (the worker's terminal row) is the Given: her grades 1-5 own
      // plan, made as usual (a recorded answer: ready), is copied into a row of hers the worker ended 'failed' with
      // OWN_NEEDS_BOARD — no Board ticked in its answers — and Preparing is opened on that row. Taken back after.
      const r = await k5Own(page, ctx, 'her plan reaches Preparing');
      if (r.blocked) return { blocked: r.blocked };
      const ans = await ctx.sql("select coalesce(answers::text, '') from niete_lp612_own_plans where id = " + L.q(r.row.id));
      L.expect(!/"board"\s*:\s*true|"resources"\s*:\s*\[[^\]]*"board"/i.test(ans), 'her plan\'s answers tick Board: ' + ans.slice(0, 200));
      const failed = await ctx.sql("insert into niete_lp612_own_plans (user_id, lesson_id, segment_id, lang, template_version, answers, status, error_code, completed_at) "
        + "select user_id, lesson_id, segment_id, lang, template_version, answers, 'failed', 'OWN_NEEDS_BOARD', now() from niete_lp612_own_plans where id = "
        + L.q(r.row.id) + ' returning id');
      const p = L.q(L.e164(L.DEMO.teacher));
      const prev = await ctx.sql("select coalesce(preferred_language, '') from users where phone_number = " + p);
      const copy = fs.readFileSync(path.join(__dirname, '..', '..', '..', '..', 'portal', 'src', 'portal', 'teacher', 'lessons', 'own', 'copy.ts'), 'utf8');
      const lines = [...copy.matchAll(/needs_board:\s*'([^']+)'/g)].map((m) => m[1]);
      L.expect(lines.length === 2, 'portal own/copy.ts does not hold an English and an Urdu needs_board line');
      const [EN, UR] = lines;
      const at = '/portal/teacher/lessons/preparing?' + (() => { const u = new URL(ctx.baseUrl + r.made.at); u.searchParams.set('render', failed); return u.searchParams.toString(); })();
      const why = () => page.getByTestId('own-refused-why');
      const seen = {};
      try {
        await L.go(page, ctx, at);
        await L.seeText(page, /Couldn.t make it/, 'Preparing on her refused plan', 30000);
        await why().waitFor({ timeout: 15000 });
        seen.en = (await why().innerText()).trim();
        L.expect(seen.en === EN, 'the refused plan says ' + JSON.stringify(seen.en) + ', not ' + JSON.stringify(EN));
        L.expect(await page.getByText('Try again', { exact: true }).count(), 'the refused plan offers no Try again');
        await ctx.sql("update users set preferred_language = 'ur' where phone_number = " + p);
        await L.go(page, ctx, at);
        await why().waitFor({ timeout: 20000 });
        seen.ur = (await why().innerText()).trim();
        L.expect(seen.ur === UR, 'in Urdu the refused plan says ' + JSON.stringify(seen.ur) + ', not ' + JSON.stringify(UR));
        await ctx.sql('update users set preferred_language = ' + (prev ? L.q(prev) : 'null') + ' where phone_number = ' + p);
        await ctx.sql("update niete_lp612_own_plans set error_code = 'NOT_ACCEPTED' where id = " + L.q(failed));
        await L.go(page, ctx, at);
        await L.seeText(page, /Couldn.t make it/, 'Preparing on a plan refused for another reason', 30000);
        await page.getByText('Try again', { exact: true }).first().waitFor({ timeout: 15000 });
        await page.waitForTimeout(1500);
        seen.other = await why().count();
        L.expect(!seen.other, 'a failure with another code (NOT_ACCEPTED) shows the what-to-change line');
        return { own: failed, en: seen.en, ur: seen.ur, otherLine: false };
      } finally {
        await ctx.sql('update users set preferred_language = ' + (prev ? L.q(prev) : 'null') + ' where phone_number = ' + p);
        await ctx.sql('delete from niete_lp612_own_plans where id = ' + L.q(failed));
      }
    }) },
  { id: 'RLP01', title: 'A grades 1-5 plan of her own, opened in the app, reopens from Recent Lesson Plans as a grades 1-5 plan',
    run: asTeacher({}, async (page, ctx) => M.RLP01(page, ctx, { K5_DAYS })) },
  { id: 'RATE01', title: 'Her own plan asks how good it was and saves her rating',
    run: asTeacher({}, async (page, ctx) => M.RATE01(page, ctx, { K5_DAYS })) },

  { id: 'OWN17', title: 'Make my own for grades 1–5 works on a day whose ready plan was re-printed for phones',
    run: asTeacher({}, async (page, ctx) => {
      // bd-9ebg86: a re-print becomes the day's current lesson version with no stored plan script of its own; Make my own
      // starts from the newest older version that has one. Made here: on G4_DAY1 (whose seeded version has a script) a
      // new current version is added with none, the old one is marked not current, and both are put back after.
      const day = 'grade_4_math_ch5_seg1';
      const cur = await ctx.sql("select a.id, a.content_hash, a.version_stamp from niete_lp_assets a where a.lesson_id = " + L.q(day)
        + " and a.asset_kind = 'lesson' and a.is_current");
      L.expect(cur, day + ' has no current lesson version in the run database');
      const [curId, curHash, curStamp] = cur.split('|');
      const has = await ctx.sql('select count(*) from niete_lp_asset_sources where lesson_id = ' + L.q(day)
        + ' and content_hash = ' + L.q(curHash) + ' and version_stamp = ' + L.q(curStamp));
      // the seed keeps every lesson version but only some stored scripts (#6503): when the current version already has
      // none and an older one has, the run database IS the Given; only when the current one has a script is a re-print made
      const older = await ctx.sql('select count(*) from niete_lp_asset_sources s join niete_lp_assets a on a.lesson_id = s.lesson_id'
        + ' and a.content_hash = s.content_hash and a.version_stamp = s.version_stamp where s.lesson_id = ' + L.q(day) + ' and not a.is_current');
      const reprint = Number(has) > 0;
      L.expect(reprint || Number(older) > 0, day + ' has no version with a stored plan script in the run database');
      // a day where NO version has a stored script: another day of the same chapter, listed by the catalogue
      const list = await (await page.request.get(ctx.baseUrl + '/api/portal/curriculum/lps?grade=4&subject=math&chapter_number=5')).json().catch(() => ({}));
      const ids = ((list && list.lessons) || []).map((l) => l.lesson_id || l.id).filter((x) => x && x !== day);
      L.expect(ids.length, 'the catalogue lists no other Grade 4 Math chapter 5 day: ' + JSON.stringify(list).slice(0, 200));
      const scripted = (await ctx.sql('select distinct lesson_id from niete_lp_asset_sources where lesson_id in (' + ids.map(L.q).join(',') + ')'))
        .split('\n').filter(Boolean);
      const bare = ids.find((x) => !scripted.includes(x));
      L.expect(bare, 'every other Grade 4 Math chapter 5 day has a stored plan script: ' + JSON.stringify(ids));
      let newId = null;
      try {
        if (reprint) await ctx.sql('update niete_lp_assets set is_current = false where id = ' + L.q(curId));
        if (reprint) newId = await ctx.sql("insert into niete_lp_assets (lesson_id, version_stamp, content_hash, r2_key, bytes, asset_kind, is_current) values ("
          + L.q(day) + ", 'qa-own17-phone-reprint', 'qa-own17-" + Date.now() + "', 'qa/own17/reprint.pdf', 1, 'lesson', true) returning id");
        // the re-printed day: accepted, and Preparing opens (before bd-9ebg86 POST /lp612/own answered 404 here)
        await L.go(page, ctx, G4_DAY1);
        await page.getByTestId('own-pg-from').waitFor({ timeout: 15000 });
        await walkToCheck(page);
        const mark = L.logMark(ctx, 'worker.log');
        const made = await makePlan(page);
        L.expect(made.status >= 200 && made.status < 300 && made.preparing, 'on a re-printed day Make my plan answered ' + made.status
          + ' and settled on ' + made.at + ', not Preparing');
        const plan = await madeOr(page, ctx, mark, 'the re-printed day\'s request is accepted (' + made.status + ') and Preparing opens');
        // a day with no stored script in any version: the could-not-make screen, as before
        await L.go(page, ctx, OWN + '?grade=4&subject=math&chapter=5&seg=' + encodeURIComponent(bare));
        await page.getByTestId('own-pg-from').waitFor({ timeout: 15000 });
        await walkToCheck(page);
        const none = await makePlan(page);
        L.expect(!none.preparing, 'a day with no stored script (' + bare + ') opened Preparing');
        await L.seeText(page, /Couldn.t make it/, 'Make my plan on ' + bare + ' (no stored script)');
        const res = { reprint: made.status, made_reprint: reprint, noScript: { day: bare, status: none.status } };
        if (plan && plan.blocked) return { blocked: plan.blocked + '; and a day with no stored script in any version (' + bare + ') still shows "Couldn\'t make it" (' + none.status + ')', ...res };
        return res;
      } finally {
        if (newId) await ctx.sql('delete from niete_lp_assets where id = ' + L.q(newId));
        if (reprint) await ctx.sql('update niete_lp_assets set is_current = true where id = ' + L.q(curId));
      }
    }) },

  { id: 'SHF03', title: 'Someone not listed cannot reach the check',
    run: asTeacher({ portal_lp_own_shelf: true }, async (page, ctx) => L.withSettings(ctx, { portal_lp_own_reviewers: [await L.userId(ctx, L.DEMO.coach)] }, async () => {
      await L.go(page, ctx, '/portal/teacher/lessons/check');
      await page.waitForURL((u) => !String(u).includes('/lessons/check'), { timeout: 15000 }).catch(() => {});
      const at = L.pathOf(page);
      L.expect(at.startsWith('/portal/teacher/lessons') && !at.startsWith('/portal/teacher/lessons/check'), '/check settled on ' + at);
      const s = await apiStatus(page, ctx, '/lp612/own/review');
      L.expect(s === 404, 'the review API answers ' + s + ', not 404');
      return { at, review: s };
    })) },
  { id: 'SHF04', title: 'An AI-passed plan is listed with no person\'s approval', run: asTeacher({}, M.SHF04) },
  { id: 'SHF01', title: 'A reviewer approves an AI-passed plan, and it appears under "Made by a teacher"', run: asTeacher({}, M.SHF01) },
  { id: 'SHF02', title: 'A rejection needs a reason, and a rejected plan is never listed', run: asTeacher({}, M.SHF02) },
];

scenarios.push(...OWNCH);

module.exports = scenarios;
// her own finished plan, for the plan-screen scenarios in teacher-lessons-viewer.cjs (TL10)
module.exports.own = { k5Own, g612Own, dropChanges };
