// teacher-lessons-fln — the hand-written teacher-lessons scenarios for FLN Reading Hour + Numeracy (bd-t7zk3t.11,
// bd-elc1qz, bd-4tsjcr, bd-s0ccn5; driver code bd-q8wt5e.6.6, plan steps bd-kbo9h0.31.14). Joined to the generated
// teacher-lessons driver by .claude/qa/web/gen_page_features.py (EXTRA).
//
// The FLN pages read a plan corpus the portal loads from FLN_CORPUS_BASE: on the web lane dev-portal.sh points it at the
// run's own file store, which reads the bundle through to the content bucket (bd-kbo9h0.31.14). A machine whose file
// store cannot reach the bundle answers 503: L.flnCorpus checks that live, and each scenario reports BLOCKED with it
// after the steps that need no plan. Switches are set on this run's database and put back (lessons-lib withSettings).
'use strict';
const L = require('./lessons-lib.cjs');
const M = require('../lib.cjs'); // mock WhatsApp (M.mock)

const BAND = /Reading Hour & Numeracy/;
const FLN_ME = /^\/api\/portal\/fln\/me$/; // the band's one read (portal fln/FlnBand.tsx)
const CATALOGUE = /^\/api\/portal\/fln\/catalogue\?/;
// A Reading Hour English Grade 1 plan with a sound grid and four sections (corpus placement: rh-en, level 1, grade 1).
const PLAN = 11156;
const PLAN_PATH = '/portal/fln/p/' + PLAN;
const SUBJECTS = ['rh-en', 'rh-ur', 'num'];
const PHONE_ON_SCREEN = /(?:\+?92|0)3\d{2}[\s-]?\d{7}/;

// No corpus on this stack → { blocked } naming it (after `done`), else null.
async function corpusOr(page, ctx, done) {
  const why = await L.flnCorpus(page, ctx);
  return why ? { blocked: (done ? 'checked: ' + done + '. ' : '') + why } : null;
}
async function apiStatus(page, ctx, p) { return (await page.request.get(ctx.baseUrl + '/api/portal' + p)).status(); }
const sql = (ctx, s) => ctx.sql(s);

// The band's rows: [{ href, text }] (FlnBandBody: section.fln-band > .fln-fl > a.fln-row)
async function bandRows(page) {
  await page.waitForSelector('section.fln-band a.fln-row', { timeout: 20000 });
  return page.$$eval('section.fln-band a.fln-row', (as) => as.map((a) => ({ href: a.getAttribute('href'), text: a.innerText.replace(/\s+/g, ' ').trim() })));
}
async function selectedChip(page) {
  return page.$$eval('section.fln-band .fln-chip[aria-checked="true"]', (els) => els.map((e) => e.innerText.trim()));
}
function rowsLinkTo(rows, grade) {
  const want = SUBJECTS.map((s) => '/portal/fln/list/' + s + '?grade=' + grade);
  return JSON.stringify(rows.map((r) => r.href)) === JSON.stringify(want);
}

// The demo teacher's own class at grade `g` for the body, then back (her one seeded class, Grade 3).
async function withClassGrade(ctx, g, body) {
  const id = await L.userId(ctx, L.DEMO.teacher);
  const prev = await ctx.sql('select id, grade_code from classes where created_by_user_id = ' + L.q(id) + ' order by created_at limit 1');
  L.expect(prev, 'the demo teacher has no class');
  const [cid, code] = prev.split('|');
  try {
    await ctx.sql('update classes set grade_code = ' + L.q('grade_' + g) + ' where id = ' + L.q(cid));
    return await body(cid);
  } finally { await ctx.sql('update classes set grade_code = ' + L.q(code) + ' where id = ' + L.q(cid)); }
}
// A copy of the demo teacher's class, at grade `g`, taught by `userId` (class row + class_teachers + one subject).
// Returns the new class id; dropClass removes all three.
async function addClass(ctx, userId, g) {
  const tid = await L.userId(ctx, L.DEMO.teacher);
  const src = await ctx.sql('select id from classes where created_by_user_id = ' + L.q(tid) + ' order by created_at limit 1');
  const cid = await ctx.sql("insert into classes select (json_populate_record(null::classes, (row_to_json(c)::jsonb || jsonb_build_object("
    + "'id', gen_random_uuid(), 'grade_code', " + L.q('grade_' + g) + ", 'section', (select s.code from sections s where s.code <> coalesce(c.section, '') order by s.code desc limit 1), 'created_by_user_id', " + L.q(userId) + ", 'created_at', now()))::json)).* "
    + 'from classes c where c.id = ' + L.q(src) + ' returning id');
  try {
    const ctid = await ctx.sql('insert into class_teachers (class_id, teacher_user_id, is_class_teacher, is_active) values ('
      + L.q(cid) + ', ' + L.q(userId) + ', true, true) returning id');
    // the subject the demo seed gives her own class (english); the lane's reference `subjects` table is empty, so the
    // row is written the way the demo seed writes its own (portal-demo-seed.js: foreign keys not checked)
    await ctx.sql("set session_replication_role = replica; insert into class_teacher_subjects (class_teacher_id, subject_code, class_id) values ("
      + L.q(ctid) + ", 'english', " + L.q(cid) + '); set session_replication_role = origin;');
  } catch (e) { await dropClass(ctx, cid); throw e; }
  return cid;
}
async function dropClass(ctx, cid) {
  await ctx.sql('delete from class_teacher_subjects where class_id = ' + L.q(cid));
  await ctx.sql('delete from class_teachers where class_id = ' + L.q(cid));
  await ctx.sql('delete from classes where id = ' + L.q(cid));
}

// Another demo account signed in with the demo teacher's password lent to it for the body, then taken back.
async function asBorrowed(page, ctx, phone, body) {
  const { open, signIn, PASSWORD, settledPath } = require('../lib.cjs');
  const had = await ctx.sql('select coalesce(portal_password_hash, \'\') from users where phone_number = ' + L.q(phone));
  await ctx.sql('update users set portal_password_hash = (select portal_password_hash from users where phone_number = '
    + L.q(L.e164(L.DEMO.teacher)) + ') where phone_number = ' + L.q(phone));
  try {
    await open(page, ctx);
    await signIn(page, '0' + phone.slice(2), PASSWORD);
    await settledPath(page, '/portal/login');
    return await body();
  } finally {
    await ctx.sql('update users set portal_password_hash = ' + (had ? L.q(had) : 'null') + ' where phone_number = ' + L.q(phone));
  }
}
const ghostTeacher = (ctx) => ctx.sql("select u.phone_number from users u join schools s on s.id = u.school_id where s.emis = 'DEMO-004' and u.role = 'teacher' limit 1");

// The plan page has drawn its sections (or said why not).
async function planDrawn(page) {
  await page.waitForSelector('button[data-fln-band], .fln-plan-msg', { timeout: 30000 });
  const msg = await page.locator('.fln-plan-msg').count();
  L.expect(!msg, 'the plan page shows "' + (msg ? await page.locator('.fln-plan-msg').first().innerText() : '') + '" instead of the plan');
}
async function planTitle(page) { return (await page.locator('.fln-plan h1, .fln-plan-header h1, .fln-plan [class*="title"]').first().innerText().catch(() => '')).trim(); }
const shareBar = (page) => page.getByTestId('fln-share-bar');
// "Send a lesson plan" (fln/send/SendPage.tsx): the Grade group's chip, then the subject's, then its rows
async function pickBuilder(page, grade, subject) {
  await page.getByRole('group', { name: 'Grade', exact: true }).getByRole('button', { name: String(grade), exact: true }).click();
  await page.getByRole('button', { name: subject, exact: true }).click();
  await page.waitForSelector('[data-testid^="fln-send-row-"]', { timeout: 20000 });
}

const FLN_ON = { portal_fln_lessons: true };
const SHARE_ON = { portal_fln_lessons: true, portal_fln_share: true };

const scenarios = [
  { id: 'FLN01', title: 'FLN switch on: the New lesson plan page shows the FLN band; switch off: the page is unchanged',
    run: async (page, ctx) => {
      let rows;
      const blocked = await L.withSettings(ctx, { ...L.modeSettings('teacherV2'), ...FLN_ON }, async () => {
        await L.asRole(page, ctx, 'teacher');
        // the band is drawn from GET /api/portal/fln/me: judged after that answer (bd-q8wt5e.33)
        await L.goFor(page, ctx, '/portal/teacher/lessons/new', FLN_ME, 'the New lesson plan page');
        await L.seeText(page, BAND, 'the New lesson plan page with portal_fln_lessons on');
        const why = await corpusOr(page, ctx, 'the band shows with the switch on');
        if (why) return why;
        rows = await bandRows(page);
        const names = rows.map((r) => r.text);
        L.expect(/Reading Hour · English/.test(names[0] || '') && /Reading Hour · Urdu/.test(names[1] || '') && /Numeracy/.test(names[2] || ''),
          'the band rows are not Reading Hour English, Reading Hour Urdu and Numeracy: ' + JSON.stringify(names));
        for (const r of rows) L.expect(/\d+ lessons · Level \d/.test(r.text), 'a band row shows no "<count> lessons · Level n": ' + JSON.stringify(r.text));
        // the demo teacher's one class is Grade 3: the band opens on it
        L.expect(rowsLinkTo(rows, 3), 'the rows do not link to /portal/fln/list/<subject>?grade=3: ' + JSON.stringify(rows.map((r) => r.href)));
        return null;
      });
      if (blocked) return blocked;
      await L.withSettings(ctx, { ...L.modeSettings('teacherV2'), portal_fln_lessons: null }, async () => {
        // no band is judged only once /fln/me has answered (it said lessons:false), not after a fixed 1.5 s (bd-q8wt5e.33)
        await L.goFor(page, ctx, '/portal/teacher/lessons/new', FLN_ME, 'the New lesson plan page');
        await L.seeText(page, /Select grade and subject/, 'the New lesson plan page');
        await L.noText(page, BAND, 'the New lesson plan page with portal_fln_lessons removed');
        L.expect(!(await page.locator('section.fln-band').count()), 'an FLN band element is on the page with the switch removed');
        const cat = await apiStatus(page, ctx, '/fln/catalogue?grade=1&subject=rh-en');
        L.expect(cat === 404, 'the catalogue answers ' + cat + ' with the switch removed, not 404');
        const me = await (await page.request.get(ctx.baseUrl + '/api/portal/fln/me')).json();
        L.expect(me && me.lessons === false, '/fln/me says ' + JSON.stringify(me));
      });
      return { rows };
    } },

  { id: 'FLN02', title: 'A signed-in teacher opens an FLN plan from a deep link',
    run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('teacherV2'), ...FLN_ON }, async () => {
      const id = await L.userId(ctx, L.DEMO.teacher);
      await L.asRole(page, ctx, 'teacher');
      const why = await corpusOr(page, ctx, '');
      if (why) return why;
      // an open within the service's window is not stored twice (lp-activity INSERT_OPEN_SQL): her earlier rows for
      // this plan are set aside for the count, and put back after
      const where = 'user_id = ' + L.q(id) + " and plan_kind = 'fln' and plan_ref = " + L.q(String(PLAN));
      const kept = await sql(ctx, "select coalesce(json_agg(t), '[]')::text from niete_lp_opens t where " + where);
      await sql(ctx, 'delete from niete_lp_opens where ' + where);
      let opened;
      try {
        const behind = L.pathOf(page);
        const at = await L.go(page, ctx, '/portal/teacher/lessons/open?plan=fln:' + PLAN);
        L.expect(at === PLAN_PATH, 'the deep link settled on ' + at + ', not ' + PLAN_PATH);
        await planDrawn(page);
        await page.waitForTimeout(1500);
        opened = Number(await sql(ctx, 'select count(*) from niete_lp_opens where ' + where));
        const t = await L.bodyText(page);
        const plan = (await (await page.request.get(ctx.baseUrl + '/api/portal/fln/plan/' + PLAN)).json()).plan;
        L.expect(t.includes(plan.title), 'the plan\'s title "' + plan.title + '" is not on the page');
        L.expect(new RegExp('\\b' + plan.minutes.total + ' min').test(t), 'the plan\'s ' + plan.minutes.total + ' minutes are not shown');
        const bands = await page.locator('button[data-fln-band]').count();
        L.expect(bands >= plan.sections.length, 'the page shows ' + bands + ' section bands for ' + plan.sections.length + ' sections');
        L.expect(opened === 1, 'opening the plan recorded ' + opened + ' opens with kind fln, not 1');
        await page.goBack();
        await page.waitForTimeout(1500);
        const back = L.pathOf(page);
        L.expect(!back.startsWith('/portal/teacher/lessons/open'), 'Back returned to the open page ' + back);
        return { at, back, behind, opens: opened };
      } finally {
        await sql(ctx, 'delete from niete_lp_opens where ' + where);
        await sql(ctx, 'insert into niete_lp_opens select * from json_populate_recordset(null::niete_lp_opens, ' + L.q(kept) + '::json)');
      }
    }) },

  { id: 'FLN05', title: 'A sound plays on tap, one at a time; tapping it again stops it, and the next tap plays it from the start',
    run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('teacherV2'), ...FLN_ON }, async () => {
      await L.asRole(page, ctx, 'teacher');
      const why = await corpusOr(page, ctx, '');
      if (why) return why;
      await L.go(page, ctx, PLAN_PATH);
      await planDrawn(page);
      const tiles = page.locator('.fln-snd-grid .fln-snd-tile');
      L.expect(await tiles.count() >= 2, 'the plan has fewer than two sound tiles');
      const states = () => tiles.evaluateAll((els) => els.map((e) => e.getAttribute('data-fln-state')));
      const waitState = async (i, want, ms = 10000) => {
        const end = Date.now() + ms; let s;
        while (Date.now() < end) { s = (await states())[i]; if (want.includes(s)) return s; await page.waitForTimeout(50); }
        return s;
      };
      await tiles.nth(0).click();
      const s0 = await waitState(0, ['playing', 'error', 'failed']);
      L.expect(s0 === 'playing', 'the first sound did not play (its tile reads ' + s0 + ')');
      L.expect(await tiles.nth(0).getAttribute('aria-pressed') === 'true', 'the playing tile does not show it is playing (aria-pressed)');
      await tiles.nth(1).click();
      const s1 = await waitState(1, ['playing', 'error', 'failed']);
      const all1 = await states();
      L.expect(s1 === 'playing', 'the second sound did not play (its tile reads ' + s1 + ')');
      L.expect(all1.filter((x) => x === 'playing').length === 1 && all1[0] !== 'playing', 'more than one sound plays, or the first did not stop: ' + JSON.stringify(all1));
      // a tap on the sound that is playing stops it (FlnPlayer.toggle), and nothing plays
      await tiles.nth(1).click();
      const stopped = await waitState(1, ['idle'], 3000);
      const allStop = await states();
      L.expect(stopped === 'idle' && !allStop.includes('playing'), 'tapping the playing sound did not stop it: ' + JSON.stringify(allStop));
      L.expect(await tiles.nth(1).getAttribute('aria-pressed') !== 'true', 'the stopped tile still shows it is playing');
      // the next tap plays it from the start
      await tiles.nth(1).click();
      const s2 = await waitState(1, ['playing', 'error', 'failed']);
      const all2 = await states();
      const t = await page.evaluate(() => { const a = [...document.querySelectorAll('audio')].find((x) => !x.paused); return a ? a.currentTime : null; });
      L.expect(s2 === 'playing', 'the tap after the stop left the sound ' + s2 + ', not playing');
      L.expect(t != null && t < 2, 'the sound did not play from the start (playing at ' + t + ' s)');
      L.expect(all2.filter((x) => x === 'playing').length === 1, 'after the tap more than one sound plays: ' + JSON.stringify(all2));
      return { states: [s0, all1, allStop, all2], restart_at_s: t };
    }) },

  { id: 'FLN07', title: 'The plan opens with every section closed; a tap opens one in place',
    run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('teacherV2'), ...FLN_ON }, async () => {
      await L.asRole(page, ctx, 'teacher');
      const why = await corpusOr(page, ctx, '');
      if (why) return why;
      await L.go(page, ctx, PLAN_PATH);
      await planDrawn(page);
      L.expect(await page.locator('.fln-snd-grid').isVisible(), 'the sound grid is not visible before any tap');
      const bands = page.locator('.fln-sec button[data-fln-band]');
      const n = await bands.count();
      L.expect(n >= 2, 'the plan has ' + n + ' section bands');
      const expanded = () => bands.evaluateAll((els) => els.map((e) => e.getAttribute('aria-expanded')));
      L.expect((await expanded()).every((x) => x === 'false'), 'a section is open on arrival: ' + JSON.stringify(await expanded()));
      for (let i = 0; i < n; i++) {
        const b = bands.nth(i);
        const title = (await b.locator('.fln-band-title').innerText()).trim();
        const sum = (await b.locator('.fln-sum').innerText().catch(() => '')).trim();
        L.expect(title, 'section band ' + (i + 1) + ' has no title');
        L.expect(sum, 'closed section band "' + title + '" shows no first move');
        if ((await b.getAttribute('data-fln-band')) !== 'homework') L.expect(await b.locator('.fln-band-min').count(), 'section band "' + title + '" shows no minutes');
      }
      const second = bands.nth(1);
      await second.scrollIntoViewIfNeeded();
      const y0 = await page.evaluate(() => window.scrollY);
      const top0 = (await second.boundingBox()).y;
      await second.click();
      await page.waitForTimeout(600);
      const y1 = await page.evaluate(() => window.scrollY);
      const top1 = (await second.boundingBox()).y;
      const ex = await expanded();
      L.expect(ex[1] === 'true', 'the second band does not read expanded after a tap');
      L.expect(ex.filter((x, i) => i !== 1).every((x) => x === 'false'), 'another section opened too: ' + JSON.stringify(ex));
      const panel = page.locator('#' + (await second.getAttribute('aria-controls')));
      L.expect(await panel.isVisible() && (await panel.innerText()).trim().length > 0, 'the opened section shows no moves');
      L.expect(Math.abs(y1 - y0) <= 2 && Math.abs(top1 - top0) <= 2, 'the page scrolled when the section opened (scrollY ' + y0 + ' → ' + y1 + ', band top ' + top0 + ' → ' + top1 + ')');
      await second.click();
      await page.waitForTimeout(400);
      L.expect((await expanded())[1] === 'false', 'a second tap does not close the section');
      return { bands: n };
    }) },

  { id: 'FLN08', title: 'The FLN band offers Grades 1–5 only, and a teacher with no classes lands on Grade 1',
    run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('teacherV2'), ...FLN_ON }, async () => {
      // a teacher with no classes AND no lesson-plan history (history decides when there is no class, FLN09): the demo
      // network's ghost-school teacher (portal-demo-seed.js GHOST: no class, no plans), with the demo teacher's password lent
      L.watch(page);
      const ghost = await ghostTeacher(ctx);
      L.expect(ghost, 'the demo network has no ghost-school teacher');
      return asBorrowed(page, ctx, ghost, async () => {
        await L.go(page, ctx, '/portal/teacher/lessons/new');
        await L.seeText(page, /Foundational reading and maths · Grades 1–5/, 'the band\'s line');
        const band = await page.$$eval('.fln-chips [role="radio"], .fln-chips button', (els) => els.map((e) => e.innerText.trim()));
        L.expect(JSON.stringify([...new Set(band)]) === JSON.stringify(['Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5']),
          'the band\'s grade chips are ' + JSON.stringify(band));
        const sel = await selectedChip(page);
        L.expect(sel.includes('Grade 1'), 'Grade 1 is not the selected chip: ' + JSON.stringify(sel));
        const c8 = await apiStatus(page, ctx, '/fln/catalogue?grade=8&subject=rh-en');
        L.expect(c8 === 400, 'GET /api/portal/fln/catalogue?grade=8&subject=rh-en answers ' + c8 + ', not 400');
        const why = await corpusOr(page, ctx, 'chips Grade 1–5 only, Grade 1 selected, the band line, the catalogue 400 above grade 5');
        if (why) return why;
        const rows = await bandRows(page);
        L.expect(rowsLinkTo(rows, 1), 'the rows do not link to /portal/fln/list/<subject>?grade=1: ' + JSON.stringify(rows.map((r) => r.href)));
        const at = await L.go(page, ctx, '/portal/fln/list/rh-en?grade=8');
        L.expect(at === '/portal/fln/list/rh-en?grade=1', '/portal/fln/list/rh-en?grade=8 settled on ' + at);
        await L.seeText(page, /Grade 1|Level 1/, 'the Grade 1 lesson list');
        L.expect(await page.locator('a[href^="/portal/fln/p/"]').count() > 0, 'the Grade 1 lesson list lists no plans');
        return { chips: band, rows: rows.map((r) => r.href), oldLink: at };
      });
    }) },

  { id: 'FLN09', title: 'A teacher who teaches only Grades 6–12 sees no FLN band; a Grade 3 class or a coach still gets it',
    run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('teacherV2'), ...FLN_ON }, async () => {
      const calls = [];
      page.on('request', (r) => { if (r.url().includes('/api/portal/fln/catalogue')) calls.push(r.url()); });
      await L.asRole(page, ctx, 'teacher');
      const why = await corpusOr(page, ctx, '');
      if (why) return why;
      const tid = await L.userId(ctx, L.DEMO.teacher);
      const out = {};
      await withClassGrade(ctx, 8, async (cid) => {
        await L.goFor(page, ctx, '/portal/teacher/lessons/new', FLN_ME, 'the New lesson plan page');
        await L.seeText(page, /Select grade and subject/, 'the New lesson plan page');
        await page.waitForTimeout(3000);
        await L.noText(page, BAND, 'a Grade 8-only teacher\'s New lesson plan page');
        L.expect(!(await page.locator('section.fln-band, .fln-chips').count()), 'a band element (heading, chips or rows) is on a Grade 8-only teacher\'s page');
        L.expect(!calls.length, 'the catalogue was read for a Grade 8-only teacher: ' + calls[0]);
        const on = (await L.bodyText(page)).trim();
        const hOn = await page.evaluate(() => document.querySelector('main') && document.querySelector('main').scrollHeight);
        await L.withSettings(ctx, { portal_fln_lessons: null }, async () => {
          await L.goFor(page, ctx, '/portal/teacher/lessons/new', FLN_ME, 'the New lesson plan page with FLN off');
          await L.seeText(page, /Select grade and subject/, 'the New lesson plan page with FLN off');
          await page.waitForTimeout(3000);
          const off = (await L.bodyText(page)).trim();
          const hOff = await page.evaluate(() => document.querySelector('main') && document.querySelector('main').scrollHeight);
          L.expect(on === off, 'the Grade 8-only page differs from the page with FLN off: ' + JSON.stringify([on.slice(0, 200), off.slice(0, 200)]));
          L.expect(hOn === hOff, 'the Grade 8-only page is ' + hOn + ' px tall, the FLN-off page ' + hOff + ' px (a gap under the picker)');
        });
        // a plan link a coach sent still opens
        await L.go(page, ctx, PLAN_PATH);
        await planDrawn(page);
        // her classes Grade 7 and Grade 3
        await sql(ctx, 'update classes set grade_code = \'grade_7\' where id = ' + L.q(cid));
        const c3 = await addClass(ctx, tid, 3);
        try {
          await L.goFor(page, ctx, '/portal/teacher/lessons/new', FLN_ME, 'the New lesson plan page (Grades 7 and 3)');
          const gs = await (await page.request.get(ctx.baseUrl + '/api/portal/me/grade-subjects?feature=lessons')).json().catch(() => null);
          await L.seeText(page, BAND, 'a Grade 7 + Grade 3 teacher\'s New lesson plan page (her grade-subjects: ' + JSON.stringify(gs).slice(0, 300) + ')');
          const sel = await selectedChip(page);
          L.expect(JSON.stringify(sel) === '["Grade 3"]', 'Grade 3 is not the selected chip: ' + JSON.stringify(sel));
          const rows = await bandRows(page);
          L.expect(rowsLinkTo(rows, 3), 'the rows do not link to ?grade=3: ' + JSON.stringify(rows.map((r) => r.href)));
          out.g73 = sel;
        } finally { await dropClass(ctx, c3); }
      });
      // no classes, only lesson-plan history of Grade 7: the ghost-school teacher (no class, no plans), given one Grade 7
      // plan open in this run's database
      const ghost = await ghostTeacher(ctx);
      L.expect(ghost, 'the demo network has no ghost-school teacher');
      const gid = await sql(ctx, 'select id from users where phone_number = ' + L.q(ghost));
      const seg = await sql(ctx, "select segment_id from niete_lp612_segments where grade = 7 and is_current order by segment_id limit 1");
      L.expect(seg, 'the run database has no Grade 7 lesson to stand for her history');
      const openId = await sql(ctx, "insert into niete_lp_opens (user_id, plan_kind, plan_ref, lang, source) values (" + L.q(gid) + ", 'g612', " + L.q(seg) + ", 'en', 'viewer') returning id");
      const gctx = await page.context().browser().newContext({ viewport: { width: 412, height: 915 } });
      try {
        const gp = await gctx.newPage();
        await asBorrowed(gp, ctx, ghost, async () => {
          const gs = await (await gp.request.get(ctx.baseUrl + '/api/portal/me/grade-subjects')).json().catch(() => null);
          await L.goFor(gp, ctx, '/portal/teacher/lessons/new', CATALOGUE, 'a history-only teacher\'s New lesson plan page');
          await L.seeText(gp, BAND, 'a teacher with no classes and Grade 7 history');
          const sel = await selectedChip(gp);
          L.expect(JSON.stringify(sel) === '["Grade 1"]', 'with no classes and Grade 7 history the band opens on ' + JSON.stringify(sel) + ', not Grade 1 (grade-subjects: ' + JSON.stringify(gs).slice(0, 200) + ')');
          out.history = sel;
        });
      } finally { await gctx.close(); await sql(ctx, 'delete from niete_lp_opens where id = ' + L.q(openId)); }
      // a coach whose only class is Grade 8
      const coachId = await L.userId(ctx, L.DEMO.coach);
      const c8 = await addClass(ctx, coachId, 8);
      const cc = await page.context().browser().newContext({ viewport: { width: 412, height: 915 } });
      try {
        const cp = await cc.newPage();
        await L.withSettings(ctx, L.modeSettings('coachV2'), async () => {
          await L.asRole(cp, ctx, 'coach');
          await L.goFor(cp, ctx, '/portal/teacher/lessons/new', CATALOGUE, 'the coach\'s New lesson plan page');
          await L.seeText(cp, BAND, 'a Grade 8 coach\'s New lesson plan page');
          const sel = await selectedChip(cp);
          L.expect(JSON.stringify(sel) === '["Grade 1"]', 'a Grade 8 coach\'s band opens on ' + JSON.stringify(sel) + ', not Grade 1');
          out.coach = sel;
        });
      } finally { await cc.close(); await dropClass(ctx, c8); }
      return out;
    }) },

  { id: 'FLN03', title: 'A signed-out teacher opens a shared Reading Hour link, signs in, and lands on that plan',
    run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('teacherV2'), ...FLN_ON }, async () => {
      const { signIn, PASSWORD, settledPath } = require('../lib.cjs');
      const at = await L.go(page, ctx, PLAN_PATH);
      L.expect(at.startsWith('/portal/login'), 'signed out, ' + PLAN_PATH + ' settled on ' + at + ', not the sign-in page');
      // signed out, the catalogue answers 401: the corpus is judged by the public title route the banner reads
      const tr = await page.request.get(ctx.baseUrl + '/api/portal/fln/title/' + PLAN);
      if (tr.status() !== 200) return { blocked: 'checked: signed out, the plan link lands on sign-in. The test portal has no FLN corpus: GET /api/portal/fln/title/' + PLAN + ' answers ' + tr.status() };
      const title = (await tr.json()).title;
      const banner = await L.seeText(page, /Sign in to open/, 'the sign-in page');
      L.expect(title && banner.includes(title), 'the sign-in banner does not show the plan\'s title "' + title + '"');
      L.expect(banner.includes('کھولنے کے لیے سائن اِن کریں'), 'the sign-in banner has no «کھولنے کے لیے سائن اِن کریں»');
      await page.waitForSelector('#phoneNumber', { state: 'visible', timeout: 20000 });
      await signIn(page, L.DEMO.teacher, PASSWORD);
      const landed = await settledPath(page, '/portal/login');
      L.expect(landed === PLAN_PATH, 'after signing in she landed on ' + landed + ', not ' + PLAN_PATH);
      await planDrawn(page);
      await page.goBack();
      await page.waitForTimeout(1500);
      const back = L.pathOf(page);
      L.expect(!back.startsWith('/portal/login'), 'Back from the plan returned to the sign-in page');
      // a next= to another site lands on her home instead
      const other = await page.context().browser().newContext({ viewport: { width: 412, height: 915 } });
      try {
        const op = await other.newPage();
        L.watch(op);
        await op.goto(ctx.baseUrl + '/portal/login?next=' + encodeURIComponent('https://evil.example/portal/fln/p/' + PLAN), { waitUntil: 'domcontentloaded' });
        await op.waitForSelector('#phoneNumber', { state: 'visible', timeout: 20000 });
        await signIn(op, L.DEMO.teacher, PASSWORD);
        const home = await settledPath(op, '/portal/login');
        L.expect(new URL(op.url()).host === new URL(ctx.baseUrl).host, 'a foreign next= left the portal: ' + op.url());
        L.expect(/^\/portal\/(teacher|dashboard)/.test(home) && !home.startsWith('/portal/fln'), 'a foreign next= landed on ' + home + ', not her home');
        return { landed, back, foreignNext: home };
      } finally { await other.close(); }
    }) },

  { id: 'FLN04', title: 'A coach sees Share on a plan and finds a plan in the link builder; a teacher sees neither',
    run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('classic'), ...SHARE_ON, lp_whatsapp_pdf_off: null }, async () => {
      await L.asRole(page, ctx, 'coach');
      const why = await corpusOr(page, ctx, '');
      if (why) return why;
      await L.go(page, ctx, PLAN_PATH);
      await planDrawn(page);
      const bar = shareBar(page);
      await bar.waitFor({ timeout: 15000 });
      const bt = await bar.innerText();
      L.expect(/Send to teacher/.test(bt) && /Share link/.test(bt), 'the Share bar reads ' + JSON.stringify(bt));
      const box = await bar.boundingBox();
      const vh = page.viewportSize().height;
      L.expect(box && Math.abs(box.y + box.height - vh) <= 2, 'the Share bar is not at the bottom of the screen: ' + JSON.stringify(box));
      await bar.getByText('Share link').click();
      const sheet = page.getByTestId('fln-share-sheet');
      await sheet.waitFor({ timeout: 10000 });
      const st = await sheet.innerText();
      L.expect(/Send on WhatsApp/.test(st) && /Copy link/.test(st), 'the sheet does not offer Send on WhatsApp and Copy link: ' + JSON.stringify(st.slice(0, 300)));
      const href = await sheet.locator('a', { hasText: 'Send on WhatsApp' }).getAttribute('href');
      const msg = new URL(href).searchParams.get('text') || '';
      const lines = msg.split('\n');
      const plan = (await (await page.request.get(ctx.baseUrl + '/api/portal/fln/plan/' + PLAN)).json()).plan;
      L.expect(msg.includes(plan.title.slice(0, 20)), 'the message does not name the plan: ' + JSON.stringify(msg));
      L.expect(/Level \d/.test(msg), 'the message does not name the level: ' + JSON.stringify(msg));
      L.expect(!/Grade|جماعت/.test(msg), 'the message names a grade: ' + JSON.stringify(msg));
      L.expect(/^https?:\/\/\S+\/portal\/fln\/p\/11156\S*$/.test(lines[lines.length - 1]), 'the link is not alone on the last line: ' + JSON.stringify(msg));
      // the builder, from My Patch (the leader home)
      await L.go(page, ctx, '/portal/leader');
      await page.getByTestId('fln-send-card').click();
      await page.waitForURL(/\/portal\/fln\/send/, { timeout: 15000 });
      await pickBuilder(page, 1, 'Reading Hour · English');
      const rows = page.locator('[data-testid^="fln-send-row-"]');
      const texts = await rows.allInnerTexts();
      const noPos = texts.filter((t) => !/\d+\/\d+/.test(t)).map((t) => t.split('\n')[0]);
      L.expect(texts.every((t) => /Copy link/.test(t) && /WhatsApp/.test(t)), 'a builder row has no Copy and WhatsApp buttons');
      L.expect(!noPos.length, noPos.length + ' of ' + texts.length + ' builder rows show no position in the level: ' + JSON.stringify(noPos.slice(0, 3)));
      // the teacher: no Share bar, and the builder's API is 404
      const tc = await page.context().browser().newContext({ viewport: { width: 412, height: 915 } });
      try {
        const tp = await tc.newPage();
        await L.asRole(tp, ctx, 'teacher');
        await L.go(tp, ctx, PLAN_PATH);
        await planDrawn(tp);
        await tp.waitForTimeout(1500);
        L.expect(!(await shareBar(tp).count()), 'the teacher\'s plan has a Share bar');
        const links = await apiStatus(tp, ctx, '/fln/links?grade=1&subject=rh-en');
        L.expect(links === 404, 'GET /api/portal/fln/links answers ' + links + ' for the teacher, not 404');
        return { rows: await rows.count(), message: msg, teacherLinks: links };
      } finally { await tc.close(); }
    }) },

  { id: 'FLN10', title: 'With WhatsApp sending off for her programme, the Share sheet keeps Copy link and drops Send on WhatsApp',
    run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('coachV2'), ...SHARE_ON, lp_whatsapp_pdf_off: ['ict'] }, async () => {
      await L.asRole(page, ctx, 'coach');
      const why = await corpusOr(page, ctx, '');
      if (why) return why;
      const cfg = await (await page.request.get(ctx.baseUrl + '/api/portal/config')).json();
      L.expect(cfg.features && cfg.features.lpWhatsappSend === false, 'the coach\'s /config says lpWhatsappSend ' + JSON.stringify(cfg.features && cfg.features.lpWhatsappSend) + ' with lp_whatsapp_pdf_off ["ict"]');
      const sheetText = async () => {
        await L.go(page, ctx, PLAN_PATH);
        await planDrawn(page);
        await shareBar(page).getByText('Share link').click();
        const sheet = page.getByTestId('fln-share-sheet');
        await sheet.waitFor({ timeout: 10000 });
        await page.waitForTimeout(2000); // the sheet reads /config (useLpWhatsappSend)
        return { text: await sheet.innerText(), url: await page.getByTestId('fln-share-url').innerText() };
      };
      const off = await sheetText();
      L.expect(/\/portal\/fln\/p\/11156/.test(off.url) && /Copy link/.test(off.text), 'the sheet lacks the plan\'s link or Copy link: ' + JSON.stringify(off));
      L.expect(!/Send on WhatsApp/.test(off.text), 'the sheet shows Send on WhatsApp with WhatsApp sending off');
      // the settings read fails: as before the switch
      await page.route('**/api/portal/config*', (r) => r.abort());
      try {
        await page.reload({ waitUntil: 'domcontentloaded' });
        const failed = await sheetText();
        L.expect(/Send on WhatsApp/.test(failed.text), 'with the settings read failing the sheet has no Send on WhatsApp');
      } finally { await page.unroute('**/api/portal/config*'); }
      return { off: true };
    }) },

  { id: 'FLN06', title: 'A coach sends a Reading Hour plan to an assigned teacher, and the teacher\'s own link opens it signed in',
    run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('coachV2'), ...SHARE_ON, lp_whatsapp_pdf_off: null }, async () => {
      await L.asRole(page, ctx, 'coach');
      const why = await corpusOr(page, ctx, '');
      if (why) return why;
      const teacherName = await sql(ctx, 'select name from users where phone_number = ' + L.q(L.e164(L.DEMO.teacher)));
      const ghost = await ghostTeacher(ctx);
      const ghostName = ghost && await sql(ctx, 'select name from users where phone_number = ' + L.q(ghost));
      await L.go(page, ctx, PLAN_PATH);
      await planDrawn(page);
      await shareBar(page).getByText('Send to teacher').click();
      const sheet = page.getByTestId('fln-send-sheet');
      await sheet.waitFor({ timeout: 10000 });
      await sheet.locator('[role="checkbox"]').first().waitFor({ timeout: 20000 });
      const st = await sheet.innerText();
      L.expect(st.includes(teacherName), 'the teacher picker does not list the demo teacher "' + teacherName + '": ' + JSON.stringify(st.slice(0, 300)));
      L.expect(!PHONE_ON_SCREEN.test(st), 'a phone number is on screen in the picker: ' + (st.match(PHONE_ON_SCREEN) || [])[0]);
      L.expect(!ghostName || !st.includes(ghostName), 'a teacher outside the coach\'s schools (' + ghostName + ') is in the list');
      const phone = L.e164(L.DEMO.teacher);
      const { last } = await M.mock(ctx, 'GET', '/outbox?to=' + phone);
      await sheet.locator('[role="checkbox"]', { hasText: teacherName }).first().click();
      await sheet.getByRole('button', { name: /^Send$/ }).click();
      await L.seeText(page, /Sent ✓ · 1 teacher/, 'the send sheet after Send', 20000);
      // the bot's message to her, on the run's mock WhatsApp: a button to her own /go link
      // Inside her 24-hour window it is a cta_url button to <portal>/go/<token>; outside it, the utility template
      // fln_plan_open_v1 whose URL button carries the token and whose host is fixed in the template (fln-send.service.js):
      // that button is opened on THIS stack's portal.
      let goUrl = null;
      const end = Date.now() + 30000;
      while (!goUrl && Date.now() < end) {
        const { items } = await M.mock(ctx, 'GET', '/outbox?to=' + phone + '&after=' + last);
        for (const it of items || []) {
          if (it.cta && /\/go\/[^/?#]+/.test(it.cta.url || '')) goUrl = ctx.baseUrl + '/go/' + it.cta.url.match(/\/go\/([^/?#]+)/)[1];
          const btn = it.raw && it.raw.template && (it.raw.template.components || []).find((c) => c.type === 'button' && c.sub_type === 'url');
          if (btn && it.template && /^fln_plan_open/.test(it.template.name)) goUrl = ctx.baseUrl + '/go/' + btn.parameters[0].text;
        }
        if (!goUrl) await page.waitForTimeout(500);
      }
      L.expect(goUrl, 'no WhatsApp message with a /go button reached the demo teacher within 30 s');
      const tc = await page.context().browser().newContext({ viewport: { width: 412, height: 915 } });
      try {
        const tp = await tc.newPage();
        L.watch(tp);
        await tp.goto(goUrl, { waitUntil: 'domcontentloaded' });
        const { settledPath } = require('../lib.cjs');
        const at = await settledPath(tp, '__never__', true);
        L.expect(at.split('?')[0] === PLAN_PATH, 'her /go link opened ' + at + ', not ' + PLAN_PATH);
        await planDrawn(tp);
        const me = await (await tp.request.get(ctx.baseUrl + '/api/portal/fln/me')).json();
        L.expect(me && me.role === 'teacher', 'the /go link did not sign her in as the teacher: ' + JSON.stringify(me));
        await tp.waitForTimeout(1500);
        L.expect(!(await shareBar(tp).count()), 'the teacher\'s plan has a Share bar');
      } finally { await tc.close(); }
      // a key outside the coach's scope: 403, nothing sent
      const { last: last2 } = await M.mock(ctx, 'GET', '/outbox');
      const r = await page.request.post(ctx.baseUrl + '/api/portal/fln/send', { data: { plan: PLAN, teachers: ['0123456789abcdef'] } });
      L.expect(r.status() === 403, 'a send to a key outside the coach\'s scope answers ' + r.status() + ', not 403');
      await page.waitForTimeout(3000);
      const { items: after } = await M.mock(ctx, 'GET', '/outbox?after=' + (last2 || 0));
      L.expect(!(after || []).length, 'the refused send still sent ' + (after || []).length + ' message(s)');
      return { go: goUrl.replace(/[?#].*$/, ''), refused: r.status() };
    }) },

  { id: 'TL03', title: 'FLN plan page: Download PDF saves the plan, and the button is hidden when no PDF exists',
    run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('teacherV2'), ...FLN_ON }, async () => {
      await L.asRole(page, ctx, 'teacher');
      const why = await corpusOr(page, ctx, '');
      if (why) return why;
      // The button shows only when GET /fln/plan/:id/pdf answers an https link (fln/plan/DownloadPdf.tsx linkOf); the
      // portal signs that link against R2_ENDPOINT, which on a local stack is the run's own http file store.
      const r = await page.request.get(ctx.baseUrl + '/api/portal/fln/plan/' + PLAN + '/pdf');
      const body = await r.json().catch(() => ({}));
      await L.go(page, ctx, PLAN_PATH);
      await planDrawn(page);
      await page.waitForTimeout(2500);
      const has = await page.getByText('Download PDF', { exact: true }).count();
      if (!has && r.status() === 200 && /^http:\/\//.test(body.url || '')) {
        return { blocked: 'GET /api/portal/fln/plan/' + PLAN + '/pdf answers a link to the run\'s own file store (http://127.0.0.1…), and the page shows '
          + 'Download PDF only for an https link (DownloadPdf.tsx linkOf), so on a local stack the button never shows and the download cannot be driven' };
      }
      L.expect(has, 'no Download PDF on plan ' + PLAN + ' (its PDF route answered ' + r.status() + ' ' + JSON.stringify(body).slice(0, 120) + ')');
      return { blocked: 'a Download PDF button shows; the download steps have no driver code yet' };
    }) },
];

// bd-t7zk3t.36 — the leaders' "Send a lesson plan" builder: a filter is dropped when another grade or subject is picked.
// The list is GET /api/portal/fln/links?grade&subject[&has]: each pick is judged on the read it made and the rows it drew.
async function sendState(page) {
  const sounds = page.getByRole('button', { name: 'Has sounds', exact: true });
  return { sounds: (await sounds.getAttribute('aria-pressed')) === 'true' };
}
async function afterLinks(page, act) {
  const got = page.waitForResponse((r) => /\/api\/portal\/fln\/links\?/.test(r.url()), { timeout: 20000 }).catch(() => null);
  await act();
  const r = await got;
  L.expect(r && r.status() === 200, 'the list was not read (' + (r ? r.status() : 'no read') + ')');
  const q = new URL(r.url()).searchParams;
  const j = await r.json().catch(() => ({}));
  await page.waitForTimeout(600);
  const shown = await page.locator('[data-testid^="fln-send-row-"]').count();
  return { grade: q.get('grade'), subject: q.get('subject'), has: q.getAll('has').join(',') || q.get('has') || '', rows: (j.rows || []).length, shown };
}
scenarios.push({ id: 'LDR09', title: 'Send a lesson plan: picking another grade or subject clears the filters',
  run: async (page, ctx) => L.withSettings(ctx, { ...L.modeSettings('coachV2'), ...SHARE_ON }, async () => {
    await L.asRole(page, ctx, 'coach');
    const why = await corpusOr(page, ctx, '');
    if (why) return why;
    await L.go(page, ctx, '/portal/fln/send');
    await pickBuilder(page, 1, 'Reading Hour · English');
    const steps = {};
    steps.soundsOn = await afterLinks(page, () => page.getByRole('button', { name: 'Has sounds', exact: true }).click());
    L.expect((await sendState(page)).sounds && steps.soundsOn.has, '"Has sounds" did not turn on: ' + JSON.stringify(steps.soundsOn));
    steps.grade3 = await afterLinks(page, () => page.getByRole('group', { name: 'Grade', exact: true }).getByRole('button', { name: '3', exact: true }).click());
    L.expect(!(await sendState(page)).sounds, '"Has sounds" is still on after picking Grade 3');
    L.expect(steps.grade3.grade === '3' && !steps.grade3.has && steps.grade3.shown === steps.grade3.rows && steps.grade3.rows > 0,
      'the list is not Grade 3\'s plans with no filter: ' + JSON.stringify(steps.grade3));
    await afterLinks(page, () => page.getByRole('button', { name: 'Has sounds', exact: true }).click());
    await page.getByRole('group', { name: 'Grade', exact: true }).getByRole('button', { name: '3', exact: true }).click();
    await page.waitForTimeout(1200);
    L.expect((await sendState(page)).sounds, '"Has sounds" went off after tapping Grade 3 again');
    steps.numeracy = await afterLinks(page, () => page.getByRole('button', { name: 'Numeracy', exact: true }).click());
    L.expect(!(await sendState(page)).sounds, '"Has sounds" is still on after picking Numeracy');
    L.expect(steps.numeracy.grade === '3' && steps.numeracy.subject === 'num' && !steps.numeracy.has && steps.numeracy.rows > 0 && steps.numeracy.shown === steps.numeracy.rows,
      'the list is not Grade 3 Numeracy\'s plans with no filter: ' + JSON.stringify(steps.numeracy));
    L.healthy(page);
    return steps;
  }) });

module.exports = scenarios;
module.exports.pickBuilder = pickBuilder;
module.exports.planDrawn = planDrawn;
