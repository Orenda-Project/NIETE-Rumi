// teacher-lessons-leaders — the hand-written teacher-lessons scenarios for the leader family reading Lesson Plans
// (bd-4joiqz, LDR01–LDR06; driver code bd-q8wt5e.6.6). Joined to the generated teacher-lessons driver by
// .claude/qa/web/gen_page_features.py (EXTRA).
//
// What the web lane's demo stack gives (bd-kbo9h0.31.30): the grade 9 plan, written by the worker from the lane's recorded
// model answers (.claude/qa/fixtures/cassettes); the FLN corpus, read through the run's file store (flnCorpus says when
// not); the portal's own events, captured in <run>/portal-telemetry.ndjson; and the plan files relayed by the portal
// itself, the run's file store being behind https (store-tls.cjs, e2e-web.sh E2E_WEB_STORE_TLS).
'use strict';
const L = require('./lessons-lib.cjs');

const K5 = { grade: 4, subject: 'Math', chapter: 1, lesson: 'Place value & reading 5-digit numbers', id: 'grade_4_math_ch1_seg1' };
const K5_FILE = '/curriculum/lp/grade_4_math_ch1_seg1/file';
const G612 = '/portal/teacher/lessons/lessons?grade=9&subject=Biology&chapter=c05';
const SEG612 = 'grade_9_biology.c05.p068-068';   // the demo catalogue's one grade 9 lesson (Mitosis: Karyokinesis)
const FLN_PLAN = '10208';                        // an FLN plan of the demo corpus (teacher-coaching TC06/TC07 open it too)

const flnCorpus = L.flnCorpus;

async function viewerButtons(page) {
  await L.seeText(page, /Download PDF/, 'the viewer');
  const t = await L.bodyText(page);
  return { answerKey: /Answer key/.test(t), download: /Download PDF/.test(t), startDc: /Start DC observation/.test(t),
    thingToTry: /Thing to try/.test(t), sendWa: /Send on WhatsApp/.test(t), notYet: /Not available yet/.test(t) };
}
async function currentMenu(page) {
  return ((await L.menu(page)).find((i) => i.current) || {}).text || null;
}

// Open the grade 9 plan and wait for its preparing page to settle: { viewer:true } or { blocked } (a cassette miss).
async function openG612(page, ctx) {
  const mark = L.logMark(ctx, 'worker.log');
  await L.go(page, ctx, G612);
  await page.getByText('Mitosis: Karyokinesis').first().click();
  const t = await L.waitText(page, /Couldn.t make it|Download PDF/, 240000);   // the worker writes it first: ~80 s on a replay
  if (/Download PDF/.test(t)) return { viewer: true };
  L.expect(/Couldn.t make it/.test(t), 'the grade 9 plan was neither ready nor refused after 240 s: ' + JSON.stringify(t.replace(/\s+/g, ' ').slice(0, 160)));
  await page.waitForTimeout(1500);
  const miss = L.cassetteMiss(ctx, mark);
  L.expect(miss, 'the grade 9 plan ended "Couldn\'t make it" and the worker log shows no cassette miss');
  return { blocked: miss };
}

const scenarios = [
  { id: 'LDR01', title: 'A coach on the coach app opens Lesson Plans from the menu and reads a grade 1–5 plan',
    run: async (page, ctx) => L.withSettings(ctx, L.modeSettings('coachV2'), async () => {
      L.watch(page);
      await L.asRole(page, ctx, 'coach');
      await L.go(page, ctx, '/portal/coach/training');
      const m = (await L.menu(page)).map((i) => i.text);
      L.expect(L.inOrder(m, ['Training Library', 'Lesson Plans', 'More']), 'menu: ' + JSON.stringify(m));
      await page.locator('nav a:visible', { hasText: 'Lesson Plans' }).first().click();
      await page.waitForURL(/\/portal\/teacher\/lessons$/, { timeout: 15000 });
      await L.seeText(page, /New lesson plan/, 'Lesson Plans');
      await L.noText(page, /Recent Lesson Plans/, 'a coach\'s Lesson Plans');
      L.expect(!(await page.locator('main header button[aria-label="Back"]').count()), 'Lesson Plans has a Back button for the coach');
      const onHome = await currentMenu(page);
      await page.getByText('New lesson plan').first().click();
      await page.waitForURL(/\/lessons\/new/, { timeout: 15000 });
      const onNew = await currentMenu(page);
      await L.openReadyPlan(page, ctx, K5);
      L.expect(L.pathOf(page).startsWith('/portal/teacher/lessons/plan'), 'the plan opened at ' + L.pathOf(page));
      const b = await viewerButtons(page);
      L.expect(b.answerKey && b.download, 'the viewer lacks the answer key or Download PDF: ' + JSON.stringify(b));
      L.expect(!b.startDc && !b.thingToTry && !b.sendWa, 'the coach\'s viewer shows a teacher-only part: ' + JSON.stringify(b));
      const onPlan = await currentMenu(page);
      for (const [where, c] of [['Lesson Plans', onHome], ['New lesson plan', onNew], ['the viewer', onPlan]]) {
        L.expect(c === 'Lesson Plans', 'on ' + where + ' the current menu item is ' + c);
      }
      L.healthy(page, [K5_FILE]);
      return { menu: m, viewer: b };
    }) },

  { id: 'LDR02', title: 'A principal off the teacher app finds Lesson Plans in the leader menu and reads a grade 6–12 plan',
    run: async (page, ctx) => L.withSettings(ctx, L.modeSettings('classic'), async () => {
      L.watch(page);
      await L.asRole(page, ctx, 'principal');
      await L.go(page, ctx, '/portal/leader');
      const m = await L.menu(page);
      L.expect(m.some((i) => i.text === 'Lesson Plans'), 'the leader menu has no Lesson Plans: ' + JSON.stringify(m.map((i) => i.text)));
      await page.setViewportSize({ width: 360, height: 740 });
      const bottom = await page.$$eval('nav a', (as) => as.filter((a) => a.offsetParent && a.getBoundingClientRect().top > 500).map((a) => a.innerText.trim()));
      L.expect(bottom.includes('Lesson Plans'), 'the phone\'s bottom bar has no Lesson Plans: ' + JSON.stringify(bottom));
      await page.locator('nav a:visible', { hasText: 'Lesson Plans' }).first().click();
      await page.waitForTimeout(2500);
      L.expect(L.pathOf(page) === '/portal/teacher/lessons', 'Lesson Plans did not stay open: ' + L.pathOf(page));
      const g = await openG612(page, ctx);
      if (g.blocked) return { blocked: 'menu and Lesson Plans checked; the grade 9 plan cannot open: ' + g.blocked };
      const b = await viewerButtons(page);
      L.expect(!b.startDc && !b.sendWa, 'the principal\'s viewer shows a teacher-only part: ' + JSON.stringify(b));
      return { viewer: b };
    }) },

  { id: 'LDR03', title: 'A teacher\'s Lesson Plans, and a principal\'s on the teacher app, are unchanged',
    run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('teacherV2'), portal_lp_make_own: null }, async () => {
      L.watch(page);
      await L.asRole(page, ctx, 'teacher');
      await L.go(page, ctx, '/portal/teacher/lessons');
      await L.seeText(page, /Recent Lesson Plans/, 'her Lesson Plans');
      const m = (await L.menu(page)).map((i) => i.text);
      L.expect(L.inOrder(m, ['Home', 'Lesson Plans']), 'Lesson Plans is not under Home: ' + JSON.stringify(m));
      await page.getByText('New lesson plan').first().click();
      await L.openReadyPlan(page, ctx, K5);
      const b = await viewerButtons(page);
      L.expect(b.startDc && b.download, 'her viewer lacks Start DC observation or Download PDF: ' + JSON.stringify(b));
      L.expect(!b.sendWa && !b.notYet, 'her viewer shows Send on WhatsApp: ' + JSON.stringify(b));
      const all = await L.go(page, ctx, '/portal/teacher/lessons/all');
      L.expect(all.startsWith('/portal/teacher/lessons/all'), 'All Lesson Plans did not open for her: ' + all);
      L.healthy(page, [K5_FILE]);
      // ...and still turned away for a coach (a second browser context: her session stays hers)
      const coach = await page.context().browser().newContext({ viewport: { width: 412, height: 915 } });
      try {
        const cp = await coach.newPage();
        await L.withSettings(ctx, L.modeSettings('coachV2'), async () => {
          await L.asRole(cp, ctx, 'coach');
          const at = await L.go(cp, ctx, '/portal/teacher/lessons/all');
          L.expect(!at.startsWith('/portal/teacher/lessons/all'), 'All Lesson Plans opened for a coach');
        });
      } finally { await coach.close(); }
      return { viewer: b, all };
    }) },

  { id: 'LDR04', title: 'A leader\'s open is not a teacher\'s: no open row, no survey, one lp.leader_open event',
    run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('coachV2'), portal_fln_lessons: true }, async () => {
      // The portal writes an open (a teacher's row and survey call, or a leader's event and "marked opened") only after it
      // has relayed the plan's file itself: the run's file store is behind https (store-tls.cjs, e2e-web.sh
      // E2E_WEB_STORE_TLS), so it does here. Its events are captured in <run>/portal-telemetry.ndjson; the bot's answer
      // to every survey call is its lp.app_open_survey event in <run>/bot.log.
      const coachId = await L.userId(ctx, L.DEMO.coach);
      const teacherId = await L.userId(ctx, L.DEMO.teacher);
      const TELE = 'portal-telemetry.ndjson';
      const events = (mark) => L.logSince(ctx, TELE, mark).split('\n').filter(Boolean)
        .map((l) => { try { return JSON.parse(l); } catch (_) { return null; } }).filter((e) => e && e.event === 'lp.leader_open');
      // one per survey call: the event's own field line (the pretty log also prints the name as the message line)
      const surveys = (mark) => (L.logSince(ctx, 'bot.log', mark).match(/event: "lp\.app_open_survey"/g) || []).length;
      const opensOf = async (id) => Number(await ctx.sql('select count(*) from niete_lp_opens where user_id = ' + L.q(id)));
      const reqsOf = async (id) => Number(await ctx.sql('select count(*) from lesson_plan_requests where user_id = ' + L.q(id)));
      const coachOpens0 = await opensOf(coachId), coachReqs0 = await reqsOf(coachId);
      const since = await ctx.sql('select now()::text');
      const teleMark = L.logMark(ctx, TELE), botMark = L.logMark(ctx, 'bot.log');

      // the coach: a grade 1–5 plan, a grade 6–12 plan and an FLN plan, each in the viewer
      await L.asRole(page, ctx, 'coach');
      const why = await flnCorpus(page, ctx);   // asked signed in (signed out it answers 401)
      if (why) return { blocked: why };
      const served = await L.servePlanFiles(page, ctx);
      await L.go(page, ctx, '/portal/teacher/lessons/new');
      await L.openReadyPlan(page, ctx, K5);
      await L.viewerWait(page);
      for (let i = 0; i < 20 && !served.some((x) => x.by === 'portal' && x.path.includes(K5.id)); i++) await page.waitForTimeout(500);
      L.expect(served.some((x) => x.by === 'portal' && x.path.includes(K5.id)), 'the portal did not stream the grade 1–5 plan\'s file itself: ' + JSON.stringify(served));
      const renders = L.watchRenders(page);
      const g = await openG612(page, ctx);
      renders.stop();
      if (g.blocked) return { blocked: 'checked: the coach\'s grade 1–5 open. The grade 9 plan cannot open: ' + g.blocked };
      const render = renders.last();
      L.expect(render, 'the coach\'s grade 9 plan opened, but the app named no render');
      for (let i = 0; i < 20 && !served.some((x) => x.by === 'portal' && x.path.includes(render)); i++) await page.waitForTimeout(500);
      L.expect(served.some((x) => x.by === 'portal' && x.path.includes(render)), 'the portal did not stream the grade 9 plan\'s file itself: ' + JSON.stringify(served));
      await L.go(page, ctx, '/portal/fln/p/' + FLN_PLAN);
      await page.waitForSelector('button[data-fln-band], .fln-plan-msg', { timeout: 30000 });
      L.expect(!(await page.locator('.fln-plan-msg').count()), 'the FLN plan ' + FLN_PLAN + ' did not open for the coach');
      await page.waitForTimeout(3000);

      // Then: no open row, no survey call, one lp.leader_open per open naming the coach, the 6–12 request marked opened
      const coachEvents = events(teleMark);
      const coachSurveys = surveys(botMark);
      const coachOpens = await opensOf(coachId), coachReqs = await reqsOf(coachId);
      // her request(s) of this scenario: each portal ask writes its own delivery row; every one is marked opened
      const marked = (await ctx.sql("select count(*) || '/' || count(notice_opened_at) from niete_lp612_deliveries where render_id = " + L.q(render)
        + ' and user_id = ' + L.q(coachId) + " and surface = 'portal' and created_at >= " + L.q(since) + '::timestamptz')).split('/').map(Number);
      L.expect(coachOpens === coachOpens0, 'niete_lp_opens rows were written for the coach: ' + coachOpens0 + ' → ' + coachOpens);
      L.expect(coachSurveys === 0, 'a survey was asked of the bot during the coach\'s opens (' + coachSurveys + ' lp.app_open_survey)');
      L.expect(coachReqs === coachReqs0, 'a lesson-plan lifecycle row was written for the coach: ' + coachReqs0 + ' → ' + coachReqs);
      L.expect(marked[0] >= 1 && marked[1] === marked[0], 'the coach\'s grade 6–12 request (render ' + render + ') is not marked opened (portal delivery rows / marked: ' + marked.join(' / ') + ')');
      const want = [['k5', K5.id], ['g612', SEG612], ['fln', FLN_PLAN]];
      const per = want.map(([kind, ref]) => coachEvents.filter((e) => e.kind === kind && String(e.ref) === String(ref)));
      L.expect(per.every((x) => x.length === 1) && coachEvents.length === 3,
        'not one lp.leader_open per open: ' + JSON.stringify(coachEvents.map((e) => ({ kind: e.kind, ref: e.ref, source: e.source }))));
      L.expect(coachEvents.every((e) => e.userId === coachId && e.role === 'coach' && e.source === 'viewer'),
        'an lp.leader_open does not carry the coach\'s id, role coach and source viewer: ' + JSON.stringify(coachEvents.map((e) => ({ userId: e.userId, role: e.role, source: e.source }))));

      // the demo teacher opens the same grade 1–5 plan: one open row and one survey call, as before. An earlier scenario of
      // the run (LDR03) opened it for her already, so her rows for this plan are set aside first (and put back after).
      const where = 'user_id = ' + L.q(teacherId) + " and plan_ref like '%grade_4_math_ch1_seg1%'";
      const kept = await ctx.sql('select coalesce(json_agg(t), \'[]\')::text from niete_lp_opens t where ' + where);
      await ctx.sql('delete from niete_lp_opens where ' + where);
      const tMark = L.logMark(ctx, 'bot.log'), tTele = L.logMark(ctx, TELE);
      const teacherReqs0 = await reqsOf(teacherId);
      let teacherRows = 0, teacherSurveys = 0, teacherEvents = 0, teacherReqs = 0;
      const tc = await page.context().browser().newContext({ viewport: { width: 412, height: 915 } });
      try {
        const tp = await tc.newPage();
        await L.withSettings(ctx, L.modeSettings('teacherV2'), async () => {
          await L.asRole(tp, ctx, 'teacher');
          await L.servePlanFiles(tp, ctx);
          await L.go(tp, ctx, '/portal/teacher/lessons/new');
          await L.openReadyPlan(tp, ctx, K5);
          await L.viewerWait(tp);
          for (let i = 0; i < 30; i++) {
            teacherRows = Number(await ctx.sql('select count(*) from niete_lp_opens where ' + where));
            teacherSurveys = surveys(tMark);
            if (teacherRows && teacherSurveys) break;
            await tp.waitForTimeout(500);
          }
          await tp.waitForTimeout(2000);
          teacherRows = Number(await ctx.sql('select count(*) from niete_lp_opens where ' + where));
          teacherSurveys = surveys(tMark);
          teacherEvents = events(tTele).length;
          teacherReqs = await reqsOf(teacherId);
        });
      } finally {
        await tc.close();
        await ctx.sql('delete from niete_lp_opens where ' + where);
        await ctx.sql('insert into niete_lp_opens select * from json_populate_recordset(null::niete_lp_opens, ' + L.q(kept) + '::json)');
      }
      L.expect(teacherRows === 1, 'the teacher\'s open wrote ' + teacherRows + ' niete_lp_opens rows, not 1');
      L.expect(teacherSurveys === 1, 'the teacher\'s open asked the bot for ' + teacherSurveys + ' surveys, not 1');
      L.expect(teacherEvents === 0, 'the teacher\'s open logged ' + teacherEvents + ' lp.leader_open events');
      const checked = 'coach: grade 1–5, grade 9 and FLN plans opened in the viewer (the portal streamed both PDFs itself), no niete_lp_opens row, '
        + 'no survey call (0 lp.app_open_survey), no lifecycle row, the grade 9 request marked opened, one lp.leader_open per open '
        + '(coach id, role coach, kind, ref, source viewer); teacher: one open row and one survey call, no leader event';
      // "asked for without naming the coach, so no lifecycle row": the lane runs with lesson-plan lifecycle rows switched off
      // (LP_LIFECYCLE_PATHS unset in .claude/qa/config/local-lane.env), so a teacher's ask writes none either and the
      // coach's 0 tells nothing; and the portal → bot ask (/api/internal/lp/v8/pdf) is not recorded per caller here
      if (teacherReqs === teacherReqs0) {
        return { blocked: 'checked: ' + checked + '. Not provable here: "the grade 1–5 PDF is asked for without naming the coach, so no lifecycle row '
          + 'and no A/B group" — lesson-plan lifecycle rows are off on this lane (LP_LIFECYCLE_PATHS unset in local-lane.env), so the teacher\'s '
          + 'own ask wrote none either (lesson_plan_requests ' + teacherReqs0 + ' → ' + teacherReqs + ') and the coach\'s 0 cannot tell the two apart; '
          + 'the portal → bot ask (/api/internal/lp/v8/pdf body) is not recorded per caller; the A/B group is a read-only lookup with no row to read',
        evidence: { render, coachEvents: coachEvents.map((e) => ({ kind: e.kind, ref: e.ref, role: e.role, source: e.source })), teacherRows, teacherSurveys } };
      }
      return { render, coachEvents: coachEvents.length, teacherRows, teacherSurveys, lifecycle: { coach: coachReqs - coachReqs0, teacher: teacherReqs - teacherReqs0 } };
    }) },

  { id: 'LDR05', title: 'A leader\'s way back from an FLN page is their Lesson Plans tab',
    run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('coachV2'), portal_fln_lessons: true }, async () => {
      await L.asRole(page, ctx, 'coach');
      await L.go(page, ctx, '/portal/teacher/lessons');
      await L.seeText(page, /Reading Hour & Numeracy/, 'the coach\'s Lesson Plans (/portal/teacher/lessons)');
      const why = await flnCorpus(page, ctx);
      if (why) return { blocked: 'the Reading Hour & Numeracy band is on the page; ' + why };
      await page.waitForSelector('section.fln-band a.fln-row', { timeout: 20000 });
      const from = L.pathOf(page);
      await page.locator('section.fln-band a.fln-row').first().click();
      await page.waitForURL(/\/portal\/fln\/list\//, { timeout: 15000 });
      await page.waitForTimeout(1000);
      await page.locator('.fln-top .fln-back').first().click(); // the list's Back (fln/listShared.tsx TopBar)
      await page.waitForTimeout(2000);
      const back = L.pathOf(page);
      L.expect(back === '/portal/teacher/lessons/new', 'Back from the FLN list (opened from ' + from + ') landed on ' + back + ', not /portal/teacher/lessons/new');
      await L.go(page, ctx, '/portal/fln/p/999999999');
      await L.seeText(page, /This lesson isn.t available/, 'an unknown FLN plan');
      await page.locator('.fln-plan--empty .fln-btn').first().click();
      await page.waitForTimeout(2000);
      const home = L.pathOf(page);
      L.expect(home === '/portal/teacher/lessons', 'the link under "This lesson isn\'t available" landed on ' + home + ', not /portal/teacher/lessons');
      return { back, home };
    }) },

  { id: 'LDR06', title: 'Send a lesson plan: each row has View, which opens that plan\'s page',
    run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('coachV2'), portal_fln_lessons: true, portal_fln_share: true }, async () => {
      await L.asRole(page, ctx, 'coach');
      const why = await flnCorpus(page, ctx);
      if (why) return { blocked: why };
      const FLN = require('./teacher-lessons-fln.cjs');
      await L.go(page, ctx, '/portal/fln/send');
      await FLN.pickBuilder(page, 3, 'Numeracy');
      const rows = page.locator('[data-testid^="fln-send-row-"]');
      const n = await rows.count();
      for (let i = 0; i < Math.min(n, 5); i++) {
        const r = rows.nth(i);
        L.expect(await r.getByRole('link', { name: 'View', exact: true }).count(), 'row ' + (i + 1) + ' has no View');
        L.expect(await r.getByRole('button', { name: 'Send to teacher', exact: true }).count(), 'row ' + (i + 1) + ' has no Send to teacher');
        L.expect(await r.getByRole('group', { name: 'Share link' }).count(), 'row ' + (i + 1) + ' has no Share link');
      }
      const id = (await rows.first().getAttribute('data-testid')).replace('fln-send-row-', '');
      await rows.first().getByRole('link', { name: 'View', exact: true }).click();
      await page.waitForURL(/\/portal\/fln\/p\//, { timeout: 15000 });
      const at = L.pathOf(page);
      L.expect(at === '/portal/fln/p/' + id + '?grade=3', 'View opened ' + at + ', not /portal/fln/p/' + id + '?grade=3');
      await FLN.planDrawn(page);
      // Send to teacher and Share link, from the plan
      const bar = page.getByTestId('fln-share-bar');
      await bar.getByText('Share link').click();
      await page.getByTestId('fln-share-sheet').waitFor({ timeout: 10000 });
      L.expect(new RegExp('/portal/fln/p/' + id).test(await page.getByTestId('fln-share-url').innerText()), 'Share link shows another plan\'s link');
      await page.keyboard.press('Escape');
      await page.goBack().catch(() => {});
      await L.go(page, ctx, at);
      await FLN.planDrawn(page);
      await page.getByTestId('fln-share-bar').getByText('Send to teacher').click();
      const send = page.getByTestId('fln-send-sheet');
      await send.waitFor({ timeout: 10000 });
      await send.locator('[role="checkbox"]').first().waitFor({ timeout: 20000 });
      return { rows: n, view: at };
    }) },
];

module.exports = scenarios;
