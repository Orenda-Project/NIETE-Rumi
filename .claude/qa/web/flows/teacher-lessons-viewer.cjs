// teacher-lessons-viewer — the hand-written teacher-lessons scenarios for the plan screen (the viewer): Print, Download
// PDF, Send on WhatsApp gone, the reader's own failure, the survey bar and the rating card (bd-m8zwt1.23.2,
// bd-zrdvmi.70, bd-ain69z, bd-96f69c, bd-snkn32.11; driver code bd-q8wt5e.6.6). Joined to the generated teacher-lessons
// driver by .claude/qa/web/gen_page_features.py (EXTRA).
//
// The plan's PDF is in the run's file store (read through to the content bucket). The portal's relay takes only an https
// link to the bucket; for teacher-lessons the store is behind https (store-tls.cjs, e2e-web.sh E2E_WEB_STORE_TLS,
// bd-kbo9h0.31.30), so the portal relays it itself and writes the open it records after that. Where the store is plain
// http the relay answers 502 and lessons-lib servePlanFiles serves that read with the store's bytes (bd-kbo9h0.31.24);
// servePlanFiles lists every plan file read either way. GBS02 makes its read fail on purpose: its subject IS the failed
// read. A grades 6–12 plan is written by the worker from the lane's recorded model answers (fixtures/cassettes).
'use strict';
const L = require('./lessons-lib.cjs');

const K5 = { grade: 4, subject: 'Math', chapter: 1, lesson: 'Place value & reading 5-digit numbers', id: 'grade_4_math_ch1_seg1' };
const K5_ENG6 = { grade: 4, subject: 'English', chapter: 6 };

async function fileOr(page, ctx, lessonId, done) {
  const r = await page.request.get(ctx.baseUrl + '/api/portal/curriculum/lp/' + lessonId + '/file?kind=lesson');
  if (r.status() === 200) return null;
  return { blocked: (done ? 'checked: ' + done + '. ' : '') + 'the demo stack has no PDF for the plan: GET /api/portal/curriculum/lp/'
    + lessonId + '/file answers ' + r.status() + ' (the run\'s file store holds no lp-cache PDF), so the plan\'s pages never draw here' };
}
const teacher = (extra, body) => async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('teacherV2'), ...(extra || {}) }, async () => {
  L.watch(page);
  await L.asRole(page, ctx, 'teacher');
  return body(page, ctx);
});
async function openK5(page, ctx, at) {
  await L.go(page, ctx, '/portal/teacher/lessons/new');
  await L.openReadyPlan(page, ctx, at);
  return L.viewerWait(page);
}
const lessonIdOf = (page) => page.evaluate(() => {
  const a = [...document.querySelectorAll('a[href*="plan="]')].map((x) => x.getAttribute('href')).find(Boolean) || '';
  const m = decodeURIComponent(a).match(/k5:([a-z0-9_]+)/); return m ? m[1] : null;
});

// The plan's pages have drawn in the viewer (pdf.js canvases), or the scenario fails naming what it shows instead.
async function pagesDrawn(page, what) {
  const t0 = Date.now();
  while (Date.now() - t0 < 45000) {
    if (await page.locator('[data-testid="lesson-plan-viewer"] canvas, [data-testid="lesson-plan-image"]').count()) return Date.now() - t0;
    if (/Can.t show it here/.test(await L.bodyText(page))) break;
    await page.waitForTimeout(300);
  }
  throw new Error((what || 'the plan') + '\'s pages did not draw in the viewer within 45 s ('
    + JSON.stringify((await L.bodyText(page)).replace(/\s+/g, ' ').slice(0, 160)) + ')');
}
// Scroll to the end of the plan: the bottom of the page, until it stops growing.
async function toEnd(page) {
  let h = -1;
  for (let i = 0; i < 20; i++) {
    const now = await page.evaluate(() => { window.scrollTo(0, document.documentElement.scrollHeight); return document.documentElement.scrollHeight; });
    if (now === h) break;
    h = now; await page.waitForTimeout(500);
  }
}
// The survey bar (FeedbackBar, data-testid lp-feedback) after the viewer's GET /lp/feedback read for `ref` has answered.
const FEEDBACK_READ = /^\/api\/portal\/lp\/feedback\?/;
async function feedbackBar(page) {
  const bar = page.getByTestId('lp-feedback');
  await bar.waitFor({ timeout: 20000 }).catch(() => {});
  return bar;
}
// Her lp_feedback rows written since `since` (a timestamptz text).
async function feedbackRows(ctx, since) {
  const id = await L.userId(ctx, L.DEMO.teacher);
  const r = await ctx.sql('select useful, coalesce(used_in_class, \'\'), coalesce(trigger_mode, \'\') from lp_feedback where user_id = ' + L.q(id)
    + ' and created_at >= ' + L.q(since) + '::timestamptz order by created_at');
  return r ? r.split('\n') : [];
}
// Her answer to the survey for one plan is taken back after the scenario (the next one finds the plan unanswered).
async function forgetFeedback(ctx, since) {
  const id = await L.userId(ctx, L.DEMO.teacher);
  await ctx.sql('delete from lp_feedback where user_id = ' + L.q(id) + ' and created_at >= ' + L.q(since) + '::timestamptz');
}

// A grades 9 ready-made plan (the demo catalogue's Grade 9 Biology chapter 5 lesson), opened from its lesson row: the
// worker writes it with a model on first ask, answered from the lane's cassette. { at, render } on its plan screen, or
// { blocked } naming the cassette miss.
const G9_LESSONS = '/portal/teacher/lessons/lessons?grade=9&subject=Biology&chapter=c05';
// `render` is read off the app's own lp612 calls (lessons-lib watchRenders): the plan screen's address carries no
// ?render=. `at` is the Preparing address the lesson row opened (with its query), for a scenario that opens it again.
async function openG9(page, ctx) {
  const mark = L.logMark(ctx, 'worker.log');
  const renders = L.watchRenders(page);
  const stops = [];
  const nav = (f) => { if (f === page.mainFrame() && /\/lessons\/preparing\?/.test(f.url())) stops.push(L.pathOf(page)); };
  page.on('framenavigated', nav);
  try {
    await L.go(page, ctx, G9_LESSONS);
    await page.locator('main a, main button').filter({ hasText: /Mitosis|p\.\s?68/ }).first().click();
    await page.waitForURL(/\/lessons\/(plan|preparing)/, { timeout: 30000 });
    if (/\/lessons\/preparing\?/.test(page.url())) stops.push(L.pathOf(page));
    const t = await L.waitText(page, /Download PDF|Couldn.t make it|We could not make/, 240000);
    if (!/Download PDF/.test(t)) {
      const miss = L.cassetteMiss(ctx, mark);
      if (miss) return { blocked: 'the grade 9 plan cannot open: ' + miss };
      throw new Error('the grade 9 plan did not open: ' + JSON.stringify(t.replace(/\s+/g, ' ').slice(0, 160)));
    }
    const render = renders.last() || new URL(page.url()).searchParams.get('render');
    L.expect(render, 'the grade 9 plan opened, but the app named no render in its lp612 calls');
    // no Preparing stop seen (the lesson row went straight to the plan): the address the row links to, with this render
    const at = stops[stops.length - 1] || '/portal/teacher/lessons/preparing?grade=9&subject=Biology&chapter=c05&lesson=grade_9_biology.c05.p068-068&render=' + render;
    return { at, render };
  } finally { renders.stop(); page.off('framenavigated', nav); }
}

// The survey bar's scenarios open the grades 1–5 plan K5 with the bar on and her answer taken back after.
const barTeacher = (body) => teacher({ portal_lp_feedback_bar: true }, async (page, ctx) => {
  const since = await ctx.sql('select now()::text');
  try {
    const pre = await (await page.request.get(ctx.baseUrl + '/api/portal/lp/feedback?kind=k5&ref=' + K5.id)).json().catch(() => ({}));
    L.expect(pre && pre.success && pre.feedback === null, 'the plan ' + K5.id + ' is already answered before the scenario: ' + JSON.stringify(pre).slice(0, 120));
    return await body(page, ctx, since);
  } finally { await forgetFeedback(ctx, since); }
});
async function openK5ToEnd(page, ctx) {
  const served = await L.servePlanFiles(page, ctx);
  await openK5(page, ctx, K5);
  await pagesDrawn(page, 'the grade 4 Math plan');
  await toEnd(page);
  return served;
}

const OWN_PLAN = () => require('./teacher-lessons-own.cjs').own;

// ── the new Lesson Plans page (portal_new_ui: /portal/curriculum is newui/lessons) ─────────────────────────────────────
// bd-zrdvmi.108 — a Grade 6-12 lesson page offers the same plan in Urdu (portal_lp612_urdu_open). The lesson page is
// /portal/curriculum?view=lesson&…; Open and اردو each POST /api/portal/lp612/request { segment_id, lang }.
const classicNewUi = (extra, body) => async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('classic'), portal_new_ui: true, ...(extra || {}) }, async () => {
  L.watch(page);
  await L.asRole(page, ctx, 'teacher');
  return body(page, ctx, await L.userId(ctx, L.DEMO.teacher));
});
async function lessonPage(page, ctx, grade) {
  // the first lesson of the grade's first subject and chapter, as the catalogue lists them (the walk the page makes)
  const api = async (p) => (await page.request.get(ctx.baseUrl + '/api/portal' + p)).json();
  let at;
  if (grade >= 6) {
    const subj = ((await api('/lp612/subjects?grade=' + grade)).subjects || [])[0];
    L.expect(subj, 'the demo catalogue has no Grade ' + grade + ' subject');
    const key = subj.key || subj.subject;
    const ch = ((await api('/lp612/chapters?grade=' + grade + '&subject=' + encodeURIComponent(key))).chapters || [])[0];
    L.expect(ch, 'Grade ' + grade + ' ' + key + ' has no chapter');
    const chKey = ch.key || ch.chapter_key || ch.chapterKey;
    const ls = ((await api('/lp612/lessons?grade=' + grade + '&subject=' + encodeURIComponent(key) + '&chapter_key=' + encodeURIComponent(chKey))).lessons || [])[0];
    L.expect(ls, JSON.stringify({ subj, ch }).slice(0, 300) + ': Grade ' + grade + ' ' + key + ' ' + chKey + ' has no lesson');
    at = { grade, subject: key, chapter: chKey, lesson: ls.id || ls.segment_id };
  } else {
    at = { grade, subject: 'math', chapter: '1', lesson: 'grade_4_math_ch1_seg1' };
  }
  const q = new URLSearchParams({ view: 'lesson', grade: String(at.grade), subject: at.subject, chapter: at.chapter, lesson: at.lesson });
  await L.go(page, ctx, '/portal/curriculum?' + q.toString());
  await page.getByTestId('lp-open').waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  return at;
}
async function asked(page, button) {
  const req = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/portal\/lp612\/request$/.test(new URL(r.url()).pathname), { timeout: 20000 });
  await button.click();
  const r = await req;
  return r.postDataJSON();
}
const LPU = [
  { id: 'LPU01', title: 'With portal_lp612_urdu_open on, a Grade 6-12 lesson page opens the same plan in Urdu',
    run: async (page, ctx) => {
      const id = await L.userId(ctx, L.DEMO.teacher);
      return classicNewUi({ portal_lp612_urdu_open: [id] }, async () => {
        const at = await lessonPage(page, ctx, 9);
        const ur = page.getByTestId('lp-open-ur');
        L.expect(await ur.count() && (await ur.innerText()).trim() === 'اردو', 'beside Open there is no "اردو" button');
        const body = await asked(page, ur);
        L.expect(body.segment_id === at.lesson && body.lang === 'ur', 'اردو asked for ' + JSON.stringify(body) + ', not ' + at.lesson + ' in "ur"');
        await page.waitForTimeout(2500);
        const u = new URL(page.url());
        const t = await L.bodyText(page);
        L.expect(u.searchParams.get('view') === 'preparing' || u.searchParams.get('view') === 'plan' || /Download PDF|Preparing|being (made|prepared)/i.test(t),
          'neither the plan nor the Preparing page opened (' + L.pathOf(page) + ')');
        return { lesson: at.lesson, asked: body, at: L.pathOf(page) };
      })(page, ctx);
    } },

  { id: 'LPU02', title: 'Without portal_lp612_urdu_open, or on a Grade 1-5 lesson, there is no Urdu button',
    run: classicNewUi({ portal_lp612_urdu_open: null }, async (page, ctx, id) => {
      const at = await lessonPage(page, ctx, 9);
      L.expect(!(await page.getByTestId('lp-open-ur').count()), 'a Grade 9 lesson shows "اردو" with the switch off');
      const body = await asked(page, page.getByTestId('lp-open'));
      L.expect(body.segment_id === at.lesson && body.lang === 'en', 'Open asked for ' + JSON.stringify(body) + ', not ' + at.lesson + ' in "en"');
      return L.withSettings(ctx, { portal_lp612_urdu_open: [id] }, async () => {
        const g4 = await lessonPage(page, ctx, 4);
        L.expect(!(await page.getByTestId('lp-open-ur').count()), 'a Grade 4 lesson shows "اردو" with the switch on');
        // the switch is on: the same Grade 9 lesson page now has it (so its absence on Grade 4 is the grade's)
        await lessonPage(page, ctx, 9);
        L.expect(await page.getByTestId('lp-open-ur').count(), 'with the switch on, the Grade 9 lesson has no "اردو" either');
        return { g9: body, g4: g4.lesson };
      });
    }) },
];

// bd-5rz1v.29 — the classic Lesson Plans page (/portal/curriculum, new UI and teacher app off): Grade · Subject · Chapter ·
// Lesson are four selects. Grade 4 Math chapter 1's first day has no answer key in the demo corpus (niete_lp_assets).
async function pickSelect(page, n, option) {
  await page.getByRole('combobox').nth(n).click();
  const o = page.getByRole('option').filter({ hasText: option }).first();
  await o.waitFor({ timeout: 15000 });
  await o.click();
  await page.waitForTimeout(700);
}
LPU.push({ id: 'CUR01', title: 'Classic portal: an answer key that is not ready says the answer key is not ready',
  run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('classic'), portal_new_ui: null }, async () => {
    L.watch(page);
    await L.asRole(page, ctx, 'teacher');
    const none = await ctx.sql("select count(*) from niete_lp_assets where lesson_id = 'grade_4_math_ch1_seg1' and asset_kind = 'answer_key' and is_current");
    L.expect(none === '0', 'grade_4_math_ch1_seg1 has an answer key in the demo corpus');
    await L.go(page, ctx, '/portal/curriculum');
    await L.seeText(page, /Browse ready-made lesson plans/, 'the classic Lesson Plans page');
    await pickSelect(page, 0, /^Grade 4$/);
    await pickSelect(page, 1, /^Math/);
    await pickSelect(page, 2, /^Ch 1:/);
    await pickSelect(page, 3, /./);
    const chosen = (await page.getByRole('combobox').nth(3).innerText()).trim();
    const read = page.waitForResponse((r) => /\/curriculum\/lp\/[^/]+\/(file|pdf)\?kind=answer_key/.test(r.url()), { timeout: 20000 });
    await page.getByRole('button', { name: 'Answer key' }).click();
    const r = await read;
    L.expect(/grade_4_math_ch1_seg1/.test(r.url()), 'the Answer key asked for another lesson: ' + new URL(r.url()).pathname);
    const toast = await L.seeText(page, /answer key isn.t ready yet/, 'the page after Answer key', 20000);
    L.expect(/Not ready yet/.test(toast), 'the message is not titled "Not ready yet"');
    L.expect(!/has not been published/.test(toast), 'the message says the lesson has not been published');
    await page.waitForTimeout(1000);
    L.expect(!(await page.getByTestId('lesson-plan-viewer').count()), 'the viewer did not close');
    L.expect((await page.getByRole('combobox').nth(3).innerText()).trim() === chosen && await page.getByRole('button', { name: 'Open lesson plan' }).count(),
      'the lesson is no longer chosen');
    return { lesson: chosen, read: r.status() };
  }) });

const scenarios = [
  { id: 'PRINT01', title: 'A grades 1–5 plan\'s Print opens its A4 paper copy; Download still saves the phone copy',
    run: teacher({}, async (page, ctx) => {
      await page.setViewportSize({ width: 360, height: 740 });
      const served = await L.servePlanFiles(page, ctx);
      // chapter 6, as the spec names it, when the content bucket holds its first day's plan; the demo seed's chapter 6 days
      // name plan versions the bucket no longer has (the store answers 404), and then chapter 1's first day, which has
      // both its phone copy and its A4 copy, is the grade 4 English plan opened
      let chapter = null;
      for (const c of [6, 1]) {
        const key = await ctx.sql("select r2_key from niete_lp_assets where lesson_id = 'grade_4_english_ch" + c + "_seg1' and asset_kind = 'lesson' and is_current limit 1");
        if (key && (await fetch(L.storeBase(ctx) + key, { method: 'HEAD' })).status === 200) { chapter = c; break; }
      }
      L.expect(chapter, 'the run\'s file store holds no grade 4 English chapter 6 or chapter 1 plan');
      await L.go(page, ctx, '/portal/teacher/lessons/new');
      await L.pickGradeSubject(page, K5_ENG6.grade, K5_ENG6.subject);
      await page.waitForURL(/\/lessons\/chapters\?/, { timeout: 15000 });
      await page.locator('main a[href*="chapter=' + chapter + '&"], main a[href$="chapter=' + chapter + '"]').first().click();
      await page.waitForURL(/\/lessons\/lessons\?/, { timeout: 15000 });
      await page.locator('main button, main a').filter({ hasText: /p\.\d/ }).first().click();
      await L.viewerWait(page);
      await pagesDrawn(page, 'the grade 4 English chapter ' + chapter + ' plan');
      // phone-width pages: every page the viewer drew is taller than it is wide, and fits the 360 px screen
      const pages = await page.$$eval('[data-testid="lesson-plan-viewer"] canvas', (cs) => cs.map((c) => { const r = c.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
      L.expect(pages.length && pages.every(([w, h]) => w <= 360 && h > w), 'the viewer does not show phone-width pages: ' + JSON.stringify(pages.slice(0, 3)));
      const print = page.getByTestId('lp-print');
      L.expect(await print.count(), 'the grade 4 English plan has no Print button');
      const t = await L.bodyText(page);
      L.expect(/Print[\s\S]{0,200}Download PDF|Download PDF[\s\S]{0,200}Print/.test(t), 'Print is not beside Download PDF');
      const lessonId = served[0] ? served[0].path.split('/')[5] : null;
      L.expect(lessonId, 'the viewer read no plan file');
      // Print and Download each open the link GET /curriculum/lp/<id>/pdf mints (paper=1 / download=1): the file itself
      const opened = async (button, q) => {
        const pdf = page.waitForResponse((r) => r.url().includes('/curriculum/lp/' + lessonId + '/pdf') && r.url().includes(q), { timeout: 20000 });
        const popup = page.context().waitForEvent('page', { timeout: 20000 }).catch(() => null);
        await button.click();
        const j = await (await pdf).json();
        L.expect(j && j.available && j.url, button + ': the plan\'s ' + q + ' link was not given: ' + JSON.stringify(j).slice(0, 160));
        const p = await popup; if (p) await p.close().catch(() => {});
        const key = decodeURIComponent(new URL(j.url).pathname.split('/').slice(2).join('/'));
        const r = await fetch(L.storeUrl(ctx, j.url));   // an https link to the store's front is read from the store
        const buf = Buffer.from(await r.arrayBuffer());
        L.expect(r.status === 200 && buf.slice(0, 4).toString() === '%PDF', q + ': the link does not open a PDF (' + r.status + ')');
        return { key, buf, popup: !!p };
      };
      const paper = await opened(print, 'paper=1');
      const phone = await opened(page.getByRole('button', { name: /Download PDF/ }).first(), 'download=1');
      const size = (buf) => { const m = buf.toString('latin1').match(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/); return m ? [Number(m[3]) - Number(m[1]), Number(m[4]) - Number(m[2])] : null; };
      const a4 = size(paper.buf), ph = size(phone.buf);
      L.expect(a4 && Math.abs(a4[0] - 595) < 6 && Math.abs(a4[1] - 842) < 6, 'Print did not open A4 pages: its page is ' + JSON.stringify(a4) + ' pt (' + paper.key + ')');
      L.expect(ph && !(Math.abs(ph[0] - 595) < 6 && Math.abs(ph[1] - 842) < 6) && ph[0] < a4[0], 'Download did not save the phone-width plan: its page is ' + JSON.stringify(ph) + ' pt (' + phone.key + ')');
      // the same words: the A4 copy carries the phone copy's words (pdf text, normalised)
      const words = async (buf) => {
        // pdf-parse is a bot dependency: this checkout's bot/node_modules, else the run's own bot (<run>/src/bot)
        const path = require('path');
        const pp = require(require.resolve('pdf-parse', { paths: [path.join(__dirname, '..', '..', '..', '..', 'bot'), path.join(ctx.runDir, 'src', 'bot')] }));
        const text = typeof pp === 'function' ? (await pp(buf)).text : pp.PDFParse ? (await new pp.PDFParse({ data: buf }).getText()).text : (await (pp.default || pp)(buf)).text;
        return new Set(text.toLowerCase().match(/[a-z]{4,}/g) || []);
      };
      const [wa, wp] = [await words(paper.buf), await words(phone.buf)];
      const shared = [...wp].filter((w) => wa.has(w)).length;
      L.expect(wp.size > 30 && shared / wp.size > 0.9, 'the A4 copy does not carry the plan\'s words: ' + shared + ' of ' + wp.size + ' words of the phone copy are in it');
      // a grade 9 plan has no Print (Print is for grades 1–5 only): the grade 9 plan's own screen
      const g9 = await openG9(page, ctx);
      if (g9.blocked) return { blocked: 'checked: phone-width pages, Print beside Download, Print opens the A4 copy (' + a4.join('x') + ' pt, ' + shared + '/' + wp.size
        + ' words shared), Download the phone copy (' + ph.join('x') + ' pt). Not provable here: ' + g9.blocked };
      L.expect(!(await page.getByTestId('lp-print').count()), 'a grade 9 plan has a Print button');
      return { chapter, paper: { key: paper.key, page: a4 }, phone: { key: phone.key, page: ph }, words: shared + '/' + wp.size, g9: g9.at };
    }) },

  { id: 'OFF01', title: 'Download PDF keeps a plan on her phone to open without internet',
    run: teacher({}, async (page, ctx) => {
      await openK5(page, ctx, K5);
      await L.seeText(page, /Download PDF/, 'the plan screen');
      await page.getByText('Answer key', { exact: true }).first().click();
      await page.waitForTimeout(1500);
      await L.seeText(page, /Download PDF/, 'the answer key\'s screen');
      return (await fileOr(page, ctx, K5.id, 'the plan screen and its answer key read "Download PDF"')) || { blocked: 'the PDF is on this stack, but the download steps have no driver code yet' };
    }) },

  { id: 'GBS04', title: 'A GB or ICT teacher\'s plan screen has no Send on WhatsApp, grey or green',
    run: teacher({}, async (page, ctx) => {
      await openK5(page, ctx, K5);
      await L.noText(page, /Send on WhatsApp|Not available yet/, 'an ICT teacher\'s grade 1–5 plan screen');
      // the same demo teacher read as a GB teacher (users.source main_rumi_gb: region.service GB_SOURCES), then back
      const id = await L.userId(ctx, L.DEMO.teacher);
      const prev = await ctx.sql('select coalesce(source, \'\') from users where id = ' + L.q(id));
      try {
        await ctx.sql("update users set source = 'main_rumi_gb' where id = " + L.q(id));
        await L.go(page, ctx, '/portal/teacher/lessons/new');
        await L.pickGradeSubject(page, 1, 'Urdu');
        await page.waitForURL(/\/lessons\/chapters\?/, { timeout: 15000 });
        await page.locator('main a[href*="chapter="]').first().click();
        await page.waitForURL(/\/lessons\/lessons\?/, { timeout: 15000 });
        await page.locator('main button, main a').filter({ hasText: /p\.\d|LP/ }).first().click();
        const t = await L.waitText(page, /Download PDF|Couldn.t make it/, 60000);
        if (!/Download PDF/.test(t)) {
          return { blocked: 'checked: an ICT teacher\'s grade 1–5 plan screen has Download PDF and no Send on WhatsApp. A GB grade 1 Urdu plan opens on the 6–12 lane, whose plan the worker writes with a model: '
            + (L.cassetteMiss(ctx, 0) || 'it did not open (' + JSON.stringify(t.slice(0, 120)) + ')') };
        }
        await L.noText(page, /Send on WhatsApp|Not available yet/, 'a GB teacher\'s plan screen');
        return { ok: true };
      } finally { await ctx.sql('update users set source = ' + (prev ? L.q(prev) : 'null') + ' where id = ' + L.q(id)); }
    }) },

  { id: 'GBS02', title: 'When the reader cannot show a plan, it says which step failed in the logs',
    run: teacher({}, async (page, ctx) => {
      const sent = [];
      page.on('request', (r) => { if (/\/funnel\/lp-viewer-failed/.test(r.url())) sent.push(r); });
      // the Given "the plan's file request fails": the read answers as the portal does when its relay is refused (502).
      // Made here on purpose — with the store behind https (store-tls.cjs) the portal's own relay now succeeds.
      await page.route(new RegExp('/api/portal/curriculum/lp/' + K5.id + '/file(\\?|$)'), (route) => route.fulfill({
        status: 502, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Lesson plan storage refused' }) }));
      await openK5(page, ctx, K5);
      const t = await L.seeText(page, /Can.t show it here/, 'the viewer whose file read failed');
      L.expect(/Open in another app/.test(t), 'no "Open in another app"');
      await page.waitForTimeout(1500);
      L.expect(sent.length === 1, sent.length + ' lp_viewer.failed reports were sent, not 1');
      const body = sent[0].postDataJSON();
      const res = await sent[0].response();
      L.expect(res && res.status() === 204, 'the report was answered ' + (res && res.status()));
      L.expect(body.stage && body.lane, 'the report names no step or lane: ' + JSON.stringify(body));
      L.expect(body.status != null || body.sizeBytes != null, 'the report carries neither the file read\'s status nor its size: ' + JSON.stringify(body));
      const raw = JSON.stringify(body);
      L.expect(!raw.includes('Place value') && !raw.includes(K5.id), 'the report names the plan: ' + raw);
      L.healthy(page, ['/curriculum/lp/' + K5.id + '/file']);
      return { report: body };
    }) },

  { id: 'TL05', title: 'Teacher app v2: with the survey bar on, a grades 1-5 plan ends with "This plan · Useful · Not useful", and Useful asks In class',
    run: barTeacher(async (page, ctx, since) => {
      await openK5ToEnd(page, ctx);
      const bar = await feedbackBar(page);
      L.expect(await bar.count(), 'no survey bar at the end of the plan');
      const b = await bar.innerText();
      L.expect(/This plan/.test(b) && /Useful/.test(b) && /Not useful/.test(b), 'the bar does not read "This plan · Useful · Not useful": ' + JSON.stringify(b));
      // the bar is the plan's end: nothing of the plan's pages comes after it
      const after = await page.evaluate(() => { const bar = document.querySelector('[data-testid="lp-feedback"]'); const v = document.querySelector('[data-testid="lesson-plan-viewer"]');
        return !!(bar && v && (v.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING)); });
      L.expect(after, 'the survey bar is not after the plan\'s pages');
      await bar.getByText('Useful', { exact: true }).click();
      await bar.getByText('In class', { exact: true }).waitFor({ timeout: 10000 });
      const ic = await bar.innerText();
      L.expect(/Taught it today/.test(ic) && /Planning to/.test(ic) && /Not yet/.test(ic), '"In class" does not ask Taught it today · Planning to · Not yet: ' + JSON.stringify(ic));
      L.expect(!(await page.locator('[role="dialog"], [role="alertdialog"]').count()), '"In class" was asked in a pop-up');
      await bar.getByText('Taught it today', { exact: true }).click();
      await bar.getByText('Thanks').waitFor({ timeout: 10000 });
      await page.waitForTimeout(1000);
      const rows = await feedbackRows(ctx, since);
      L.expect(rows.length === 1 && rows[0] === 't|taught|in_app', 'her answer is saved as ' + JSON.stringify(rows) + ', not one row useful · taught · in_app');
      L.healthy(page);
      return { rows };
    }) },

  { id: 'TL06', title: 'Teacher app v2: a plan she already answered, in the app or on WhatsApp, shows no survey bar',
    run: barTeacher(async (page, ctx, since) => {
      // answered in the app: her answer saved the way the bar saves it (POST /lp/feedback), before the plan is opened
      for (const a of [{ useful: true }, { usedInClass: 'taught' }]) {
        const r = await page.request.post(ctx.baseUrl + '/api/portal/lp/feedback', { data: { kind: 'k5', ref: K5.id, ...a } });
        L.expect(r.status() === 200, 'her answer ' + JSON.stringify(a) + ' was not saved: ' + r.status());
      }
      L.expect((await feedbackRows(ctx, since)).length === 1, 'her answer is not one saved row');
      const read = page.waitForResponse((r) => /\/api\/portal\/lp\/feedback\?/.test(r.url()) && r.request().method() === 'GET', { timeout: 60000 });
      await openK5ToEnd(page, ctx);
      const j = await (await read).json();
      L.expect(j && j.feedback && j.feedback.useful === true, 'the viewer did not read her saved answer: ' + JSON.stringify(j));
      await page.waitForTimeout(1500);
      L.expect(!(await page.getByTestId('lp-feedback').count()), 'a survey bar is drawn on a plan she already answered');
      return { saved: j.feedback };
    }) },

  { id: 'TL08', title: 'Teacher app v2: the same plan open in two tabs follows the answer already saved',
    run: barTeacher(async (page, ctx, since) => {
      await openK5ToEnd(page, ctx);
      const tab2 = await page.context().newPage();
      L.watch(tab2);
      await L.servePlanFiles(tab2, ctx);
      await openK5(tab2, ctx, K5);
      await pagesDrawn(tab2, 'the plan in the second tab');
      await toEnd(tab2);
      const [b1, b2] = [await feedbackBar(page), await feedbackBar(tab2)];
      L.expect(await b1.count() && await b2.count(), 'the bar is not on the plan in both tabs');
      await b1.getByText('Useful', { exact: true }).click();
      await b1.getByText('In class', { exact: true }).waitFor({ timeout: 10000 });
      await b2.getByText('Not useful', { exact: true }).click();
      await page.waitForTimeout(2500);
      const t2 = await b2.innerText();
      L.expect(/In class/.test(t2), 'the second tab does not show what is saved ("In class"): ' + JSON.stringify(t2));
      L.expect(!(await tab2.getByTestId('lp-feedback-reason').count()) && !/What was wrong/.test(t2), 'the second tab shows the "What was wrong" box');
      const rows = await feedbackRows(ctx, since);
      L.expect(rows.length === 1 && rows[0].startsWith('t|'), 'the saved answer is ' + JSON.stringify(rows) + ', not her one "Useful"');
      await tab2.close();
      return { second: t2.replace(/\s+/g, ' '), rows };
    }) },
  { id: 'TL07', title: 'Teacher app v2: a GB plan ends with the survey bar, grades 3 or grades 7',
    run: teacher({ portal_lp_feedback_bar: true }, async (page, ctx) => {
      // the demo teacher read as a GB teacher (users.source main_rumi_gb: region.service GB_SOURCES), then back. A GB plan opens
      // on the grades 6–12 lane (bd-m8zwt1.16): the worker writes it with a model, answered from the lane's cassette.
      const id = await L.userId(ctx, L.DEMO.teacher);
      const prev = await ctx.sql('select coalesce(source, \'\') from users where id = ' + L.q(id));
      const since = await ctx.sql('select now()::text');
      await L.servePlanFiles(page, ctx);
      try {
        await ctx.sql("update users set source = 'main_rumi_gb' where id = " + L.q(id));
        const seen = [];
        for (const g of [3, 7]) {
          const mark = L.logMark(ctx, 'worker.log');
          await L.go(page, ctx, '/portal/teacher/lessons/new');
          await page.getByText('Select grade and subject', { exact: true }).first().click();
          await L.gradeTile(page, g).click();
          // the grade's first subject in the picker
          const subj = page.locator('[role="dialog"] button, [role="dialog"] [role="radio"]').filter({ hasNotText: /^\s*\d+\s*$/ });
          await page.waitForTimeout(800);
          await subj.last().click().catch(() => {});
          await page.waitForURL(/\/lessons\/chapters\?/, { timeout: 15000 });
          await page.locator('main a[href*="chapter="]').first().click();
          await page.waitForURL(/\/lessons\/lessons\?/, { timeout: 15000 });
          await page.locator('main button, main a').filter({ hasText: /p\.\d|LP|Lesson/ }).first().click();
          const t = await L.waitText(page, /Download PDF|Couldn.t make it|We could not make/, 240000);
          if (!/Download PDF/.test(t)) {
            const miss = L.cassetteMiss(ctx, mark);
            if (miss) return { blocked: (seen.length ? 'checked: the grades ' + seen.join(' and ') + ' GB plan ends with the survey bar. ' : '') + 'a GB grades ' + g + ' plan cannot open: ' + miss };
            throw new Error('the GB grades ' + g + ' plan did not open: ' + JSON.stringify(t.replace(/\s+/g, ' ').slice(0, 160)));
          }
          await pagesDrawn(page, 'the GB grades ' + g + ' plan');
          await toEnd(page);
          const bar = await feedbackBar(page);
          L.expect(await bar.count(), 'no survey bar at the end of the GB grades ' + g + ' plan');
          const b = await bar.innerText();
          L.expect(/This plan/.test(b) && /Useful/.test(b) && /Not useful/.test(b), 'the GB grades ' + g + ' bar does not read "This plan · Useful · Not useful": ' + JSON.stringify(b));
          seen.push(g);
        }
        return { grades: seen };
      } finally {
        await ctx.sql('update users set source = ' + (prev ? L.q(prev) : 'null') + ' where id = ' + L.q(id));
        await forgetFeedback(ctx, since);
      }
    }) },

  { id: 'TL09', title: 'Teacher app v2: a grades 6-12 plan ends with the survey bar, and no WhatsApp survey follows the open',
    run: teacher({ portal_lp_feedback_bar: true }, async (page, ctx) => {
      // "Her open is recorded as surveyed in the app" is written by the portal only AFTER it has relayed the plan's file
      // itself (portal.routes /lp612/file → LpReader.recordOpen with survey 'in_app' → the bot's open-survey call, skipped
      // as in_app_bar). That relay takes only an https link to the bucket: the run's file store is behind store-tls.cjs
      // (e2e-web.sh E2E_WEB_STORE_TLS), so the portal streams the file here. servePlanFiles is not installed: a 502
      // answered by the driver would write no open row, and this scenario must see the portal's own 200.
      const SEG = 'grade_9_biology.c05.p068-068';
      const id = await L.userId(ctx, L.DEMO.teacher);
      const phone = L.e164(L.DEMO.teacher);
      // her earlier opens of this plan (an earlier scenario of the run) are set aside, and put back after: an open inside
      // the dedupe window is not stored again, and the open checked must be this one
      const where = 'user_id = ' + L.q(id) + " and plan_kind = 'g612' and plan_ref = " + L.q(SEG);
      const kept = await ctx.sql('select coalesce(json_agg(t), \'[]\')::text from niete_lp_opens t where ' + where);
      await ctx.sql('delete from niete_lp_opens where ' + where);
      const fileAnswers = [];
      page.on('response', (r) => { if (/\/api\/portal\/lp612\/file\//.test(r.url())) fileAnswers.push(r.status()); });
      const asked = [];
      page.on('request', (r) => { if (/\/api\/portal\/lp\/feedback\?/.test(r.url())) asked.push(new URL(r.url()).search); });
      try {
        const botMark = L.logMark(ctx, 'bot.log');
        const { last: outboxAt } = ctx.mockUrl ? await (await fetch(ctx.mockUrl + '/outbox?to=' + phone)).json() : { last: null };
        const g9 = await openG9(page, ctx);
        if (g9.blocked) return { blocked: g9.blocked };
        await pagesDrawn(page, 'the grade 9 plan');
        await toEnd(page);
        const bar = await feedbackBar(page);
        L.expect(await bar.count(), 'no survey bar at the end of the grade 9 plan');
        const b = await bar.innerText();
        L.expect(/This plan/.test(b) && /Useful/.test(b) && /Not useful/.test(b), 'the grade 9 bar does not read "This plan · Useful · Not useful": ' + JSON.stringify(b));
        L.expect(asked.some((s) => s.includes('kind=g612') && s.includes('ref=' + g9.render)), 'the bar was not asked for this plan\'s render ' + g9.render + ': ' + JSON.stringify(asked));
        L.expect(fileAnswers.includes(200), 'the portal did not stream the plan\'s file itself (its /lp612/file answers: ' + JSON.stringify(fileAnswers) + ')');
        // the open row, then the bot's answer to the portal's survey call for it: skipped, the app asks (in_app_bar)
        let open = '';
        for (let i = 0; i < 20 && !open; i++) { open = await ctx.sql("select id || '|' || source from niete_lp_opens where " + where + ' order by opened_at desc limit 1'); if (!open) await page.waitForTimeout(500); }
        L.expect(open, 'no niete_lp_opens row was written for her open of the grade 9 plan');
        const [openId, source] = open.split('|');
        L.expect(source === 'viewer', 'her open was stored with source ' + source + ', not viewer');
        let said = '';
        for (let i = 0; i < 30; i++) {
          said = L.logSince(ctx, 'bot.log', botMark);
          if (said.includes(openId) && /lp\.app_open_survey/.test(said)) break;
          await page.waitForTimeout(500);
        }
        const near = said.slice(Math.max(0, said.indexOf(openId) - 600), said.indexOf(openId) + 200);
        L.expect(said.includes(openId) && /in_app_bar/.test(near), 'the bot did not answer her open ' + openId + ' as surveyed in the app (in_app_bar): '
          + JSON.stringify(near.replace(/\s+/g, ' ').slice(-400)));
        // and nothing reaches her WhatsApp for it
        await page.waitForTimeout(8000);
        let sent = [];
        if (ctx.mockUrl) sent = ((await (await fetch(ctx.mockUrl + '/outbox?to=' + phone + '&after=' + outboxAt)).json()).items || []);
        L.expect(ctx.mockUrl, 'no mock WhatsApp for this run (WEB_MOCK_URL): "no WhatsApp survey" cannot be read');
        L.expect(!sent.length, 'her WhatsApp got ' + sent.length + ' message(s) after the open: ' + JSON.stringify(sent.map((x) => x.txt || x.type).slice(0, 3)));
        return { render: g9.render, open: { id: openId, source }, survey: 'in_app_bar', whatsapp: 0, file: fileAnswers };
      } finally {
        await ctx.sql('delete from niete_lp_opens where ' + where);
        await ctx.sql('insert into niete_lp_opens select * from json_populate_recordset(null::niete_lp_opens, ' + L.q(kept) + '::json)');
      }
    }) },

  { id: 'TL10', title: 'Teacher app v2: a grades 6-12 shelf plan or her own made plan shows no survey bar',
    run: teacher({ portal_lp_feedback_bar: true, portal_lp_make_own: true }, async (page, ctx) => {
      // her own grades 6–12 plan: made through Make my own on the demo Grade 9 Biology lesson (the recorded answers OWN16 uses)
      const asked = [];
      page.on('request', (r) => { if (/\/api\/portal\/lp\/feedback/.test(r.url())) asked.push(r.method() + ' ' + new URL(r.url()).search); });
      const served = await L.servePlanFiles(page, ctx);
      const own = await OWN_PLAN().g612Own(page, ctx, 'her own grade 9 plan reaches Preparing');
      if (own.blocked) return { blocked: own.blocked };
      await pagesDrawn(page, 'her own grade 9 plan');
      await toEnd(page);
      await page.waitForTimeout(2000);
      L.expect(!(await page.getByTestId('lp-feedback').count()), 'a survey bar is drawn on her own made plan');
      L.expect(!asked.length, 'her own plan asked the survey: ' + JSON.stringify(asked));
      L.expect(served.length, 'her own plan\'s file was never read');
      return { own: own.row.id, asked };
    }) },

  // bd-83qvad.1 — Answer key only on a plan the lesson list says has one: the chapter's lesson days have none in the demo
  // corpus, its worksheet row (…_seg995) has one.
  { id: 'TL11', title: 'Teacher app v2: a grades 1-5 plan with no answer key shows no Answer key button',
    run: teacher({}, async (page, ctx) => {
      const keyed = await ctx.sql("select lesson_id from niete_lp_assets where lesson_id = 'grade_4_english_ch6_seg995' and asset_kind = 'answer_key' and is_current limit 1");
      L.expect(keyed, 'the demo corpus has no answer key for grade_4_english_ch6_seg995');
      const none = await ctx.sql("select count(*) from niete_lp_assets where lesson_id = " + L.q(K5.id) + " and asset_kind = 'answer_key' and is_current");
      L.expect(none === '0', K5.id + ' has an answer key in the demo corpus');
      await L.servePlanFiles(page, ctx);
      const seen = {};
      for (const [w, h, name] of [[412, 915, 'phone'], [1280, 900, 'wide']]) {
        await page.setViewportSize({ width: w, height: h });
        await openK5(page, ctx, K5);
        await pagesDrawn(page, 'the grade 4 Math plan (' + name + ')');
        L.expect(!(await page.getByRole('button', { name: /^Answer key$/ }).count()) && !/\bAnswer key\b/.test(await L.bodyText(page)),
          'a plan with no answer key shows Answer key (' + name + ' layout)');
        // Thing to try: shown when she has one — its strip is drawn from GET /lp/thing-to-try; with none for her nothing is drawn
        seen[name] = { thingToTry: await page.locator('[data-testid^="thing-to-try"]').count() };
      }
      await page.setViewportSize({ width: 412, height: 915 });
      // a lesson with an answer key: its Worksheet row in chapter 6 (grade_4_english_ch6_seg995; the Revision row has none)
      await L.go(page, ctx, '/portal/teacher/lessons/new');
      await L.pickGradeSubject(page, 4, 'English');
      await page.waitForURL(/\/lessons\/chapters\?/, { timeout: 15000 });
      await page.locator('main a[href*="chapter=6"]').first().click();
      await page.waitForURL(/\/lessons\/lessons\?/, { timeout: 15000 });
      await page.locator('main button, main a').filter({ hasText: /Worksheet/ }).first().click();
      await L.viewerWait(page);
      const key = page.getByRole('button', { name: /^Answer key$/ }).first();
      await key.waitFor({ timeout: 15000 }).catch(() => {});
      L.expect(await key.count(), 'the worksheet with an answer key has no Answer key button');
      const read = page.waitForRequest((r) => /\/curriculum\/lp\/[^/]+\/file\?kind=answer_key/.test(r.url()), { timeout: 20000 });
      await key.click();
      await read;
      await pagesDrawn(page, 'the answer key');
      L.expect(/\/lessons\/plan/.test(page.url()) && await page.getByTestId('lesson-plan-viewer').count(), 'the answer key did not open in the same viewer (' + L.pathOf(page) + ')');
      L.expect(/Answer key/.test(await L.bodyText(page)), 'the viewer does not name the answer key');
      return { layouts: seen, keyed };
    }) },
  ...LPU,
];

module.exports = scenarios;
// the grades 9 ready-made plan's open, for OWNCH04 in teacher-lessons-own.cjs
module.exports.openG9 = openG9;
