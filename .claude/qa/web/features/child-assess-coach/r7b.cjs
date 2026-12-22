// child-assess-coach/r7b — any school (sa_any_school) and the results dashboard's read under sa_dash_filters (round 7b):
// CT98 CT99 CT101 CT102 (bd-kbo9h0.31.25; moved here from child-test.feature, ids unchanged).
//
// Any school: the demo coach's own school links (leader_schools) are set aside for CT98 ("I have no schools of my
// own") and put back after; two schools of the scenario's own are added to the run's database, one closed and one a
// probable test school, so "every active school that is not a probable test school" is checked against rows that must
// stay out. The live set is read from the database independently of the app, then compared with the page's list.
// The practice-only coach of CT99 is the demo principal (off the run's pilot list, CHILD_TEST_COACH_IDS), linked to
// a practice school and a live school for the scenario.
//
// Dashboard read: finished sessions written into the run's database (_lib seed), read through the portal's own relay
// (/sa/sessions, as the dashboard page reads it) with sa_dash_filters on.
'use strict';
const X = require('./_lib.cjs');
const { LA, L, q } = X;

const expect = L.expect;
const sorted = (a) => [...a].sort((x, y) => String(x).localeCompare(String(y)));
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

const EXTRA = [
  { name: 'E2E Closed School Tarnol', emis: 'E2E-R7B-CLOSED', region: 'Tarnol', is_active: false, is_probable_test: false },
  { name: 'E2E Practice School Nilore', emis: 'E2E-R7B-PRACTICE', region: 'Nilore', is_active: true, is_probable_test: true },
];
async function addExtra(ctx) {
  const ids = {};
  for (const s of EXTRA) {
    await X.dropSchool(ctx, s.emis);
    ids[s.emis] = await ctx.sql('insert into schools (name, emis, region, is_active, is_probable_test) values (' + q(s.name) + ', ' + q(s.emis) + ', '
      + q(s.region) + ', ' + s.is_active + ', ' + s.is_probable_test + ') returning id');
  }
  return ids;
}
async function dropExtra(ctx) { for (const s of EXTRA) await X.dropSchool(ctx, s.emis); }

// the coach's own links set aside in a table of the run's own database, and put back
const SAVE = 'e2e_r7b_leader_schools';
async function unlinkCoach(ctx, coachUser) {
  await ctx.sql('drop table if exists ' + SAVE);
  await ctx.sql('create table ' + SAVE + ' as select * from leader_schools where leader_user_id = ' + q(coachUser));
  await ctx.sql('delete from leader_schools where leader_user_id = ' + q(coachUser));
}
async function relinkCoach(ctx) {
  const has = await ctx.sql("select to_regclass('" + SAVE + "') is not null");
  if (has !== 't') return;
  await ctx.sql('insert into leader_schools select * from ' + SAVE + ' on conflict do nothing');
  await ctx.sql('drop table ' + SAVE);
}

// the live programme schools, read from the database (not through the app)
async function liveFromDb(ctx) {
  const out = await ctx.sql("select coalesce(string_agg(id || '|' || name || '|' || coalesce(region, '') || '|' || coalesce(emis, ''), E'\\n' order by name), '') from schools where is_active and not coalesce(is_probable_test, false)");
  return out ? out.split('\n').map((l) => { const [id, name, region, emis] = l.split('|'); return { id, name, region, emis }; }) : [];
}

// the school buttons on the page: name and the line under it
async function schoolButtons(page) {
  return page.$$eval('[data-testid^="assess-school-"]', (els) => els.filter((e) => /^assess-school-[0-9a-f-]{36}$/.test(e.dataset.testid)).map((e) => {
    const spans = e.querySelectorAll('span.block');
    return { id: e.dataset.testid.replace('assess-school-', ''), name: (spans[0] || e).innerText.trim(), under: spans[1] ? spans[1].innerText.trim() : null };
  }));
}

// /sa/schools until pred holds (the switch passes through the bot's 30 s cache), up to 90 s
async function schoolsUntil(page, ctx, pred, what) {
  let got = null;
  for (const end = Date.now() + 90000; Date.now() < end;) {
    got = await X.api(page, ctx, '/schools');
    if (got.status === 200 && pred((got.json && got.json.schools) || [])) return got.json.schools;
    await X.sleep(4000);
  }
  throw new Error('/sa/schools never answered ' + what + ' (last: ' + (got && got.status) + ' ' + JSON.stringify(got && got.json).slice(0, 300) + ')');
}
const listAt = (page, ctx, schoolId, grade = 3) => X.api(page, ctx, '/list?schoolId=' + encodeURIComponent(schoolId) + '&grade=' + grade);
const notFound = (r) => r.status === 404 || (r.json && r.json.status === 'not_found');

async function typeFilter(page, text) {
  const box = page.getByTestId('assess-school-filter');
  await box.fill(text);
  await page.waitForTimeout(500);
  return { shown: await schoolButtons(page), count: (await page.getByTestId('assess-school-count').innerText()).trim() };
}

// ── the dashboard's read ─────────────────────────────────────────────────────────────────────────────────────────
const DASH = { sa_real_dashboard: true, sa_dash_filters: true };
// a recorded part, scored (results.cjs' shape: the phone's grid result, the scorer's marks)
const scored = (block, n = 5) => ({ block, mode: 'record', result: { stop_reason: 'complete' },
  marks: { correct: n - 1, attempted: n, per_minute: n - 1, seconds_used: 60, detail: { kind: 'grid', items: Array.from({ length: n }, (_, i) => ({ i: i + 1 })) } }, status: 'scored' });
const ev = (type, task, by, extra) => ({ type, task_id: task, at: new Date(Date.now() - 40 * 60000).toISOString(), data: { by, ...(extra || {}) } });

// the session's child, draw and the child's name (for "never in the answer")
async function childOf(ctx, sessionId) {
  const r = await ctx.sql('select s.draw_id || \'|\' || s.student_id || \'|\' || coalesce(st.student_name, \'\') from child_test_sessions s left join students st on st.id = s.student_id where s.id = ' + q(sessionId));
  const [drawId, studentId, name] = String(r || '').split('|');
  return { drawId, studentId, name };
}
async function sessionsUntil(page, ctx, pred, what) {
  let got = null;
  for (const end = Date.now() + 90000; Date.now() < end;) {
    got = await X.api(page, ctx, '/sessions');
    if (got.status === 200 && got.json && pred(got.json)) return got.json;
    await X.sleep(4000);
  }
  throw new Error('/sa/sessions never answered ' + what + ' (last: ' + (got && got.status) + ' ' + JSON.stringify(got && got.json).slice(0, 300) + ')');
}

const runs = {
  CT98: async (page, ctx) => {
    await LA.ready(ctx);
    const coachUser = await X.coachId(ctx);
    const visitsToday = Number(await ctx.sql("select count(*) from observation_field_forms where observer_user_id = " + q(coachUser) + " and created_at::date = current_date"));
    expect(visitsToday === 0, 'the demo coach has ' + visitsToday + ' observe visit(s) today: "no schools of my own" would not hold');
    await addExtra(ctx);
    await unlinkCoach(ctx, coachUser);
    try {
      return await X.coach(page, ctx, { sa_any_school: [coachUser] }, async () => {
        const live = await liveFromDb(ctx);
        expect(live.length >= 3, 'the run has only ' + live.length + ' live schools');
        // the server's list follows the switch (30 s cache), then the page
        await schoolsUntil(page, ctx, (s) => s.length === live.length, live.length + ' schools');
        await X.openAssess(page, ctx);
        let shown = await schoolButtons(page);
        for (const end = Date.now() + 30000; shown.length !== live.length && Date.now() < end;) { await X.openAssess(page, ctx); shown = await schoolButtons(page); }
        expect(same(shown.map((s) => s.id), live.map((s) => s.id)), 'the school list is ' + JSON.stringify(shown.map((s) => s.name)) + ', the live schools are ' + JSON.stringify(live.map((s) => s.name)));
        expect(!shown.some((s) => EXTRA.some((e) => e.name === s.name)), 'a closed or probable test school is listed: ' + JSON.stringify(shown.map((s) => s.name)));
        for (const s of live) {
          const b = shown.find((x) => x.id === s.id);
          expect(b.under === [s.region, s.emis].filter(Boolean).join(' · '), s.name + ' reads ' + JSON.stringify(b.under) + ' under its name, not its sector and EMIS (' + s.region + ' · ' + s.emis + ')');
        }
        // the search box: an EMIS, then a sector
        const pickEmis = live[live.length - 1];
        const byEmis = await typeFilter(page, pickEmis.emis);
        expect(byEmis.shown.length === 1 && byEmis.shown[0].id === pickEmis.id, 'EMIS ' + pickEmis.emis + ' leaves ' + JSON.stringify(byEmis.shown.map((s) => s.name)));
        expect(byEmis.count === '1 of ' + live.length, 'the count reads ' + JSON.stringify(byEmis.count) + ' for EMIS ' + pickEmis.emis);
        const sector = live.map((s) => s.region).find((r, i, a) => r && a.indexOf(r) !== a.lastIndexOf(r)) || live[0].region;
        const want = live.filter((s) => s.region === sector);
        const bySector = await typeFilter(page, sector);
        expect(same(bySector.shown.map((s) => s.id), want.map((s) => s.id)), 'sector ' + sector + ' leaves ' + JSON.stringify(bySector.shown.map((s) => s.name)) + ', want ' + JSON.stringify(want.map((s) => s.name)));
        expect(bySector.count === want.length + ' of ' + live.length, 'the count reads ' + JSON.stringify(bySector.count) + ' for sector ' + sector);
        await typeFilter(page, '');
        // a school the coach is not linked to (none are, now): today's children, marked and started
        const linkedNow = Number(await ctx.sql('select count(*) from leader_schools where leader_user_id = ' + q(coachUser)));
        expect(linkedNow === 0, 'the coach is still linked to ' + linkedNow + ' school(s)');
        await X.openList(page, LA.SCHOOL, 3);
        await L.seeText(page, /Test these children/, 'the day\'s list at ' + LA.SCHOOL, 30000);
        const v = await X.listView(page);
        expect(v.kids.length > 0, 'the day\'s list at ' + LA.SCHOOL + ' has no children');
        const first = v.kids[0];
        await page.locator('[data-testid="assess-child-' + first.drawId + '"]').getByRole('button', { name: 'Present', exact: true }).click();
        await page.getByRole('button', { name: /^Start/ }).first().click();
        const frame = page.locator('iframe[src*="/sa/play.html"]').first();
        await frame.waitFor({ timeout: 30000 });
        const session = await ctx.sql('select id from child_test_sessions where draw_id = ' + q(first.drawId) + ' and coach_user_id = ' + q(coachUser));
        expect(session, 'Present and Start made no session for ' + first.name + ' at the unlinked school');
        return { live: live.map((s) => s.name + ' (' + s.region + ' · ' + s.emis + ')'), left_out: EXTRA.map((e) => e.name),
          emis: { typed: pickEmis.emis, count: byEmis.count }, sector: { typed: sector, count: bySector.count, shown: bySector.shown.map((s) => s.name) },
          unlinked_list: { school: LA.SCHOOL, children: v.kids.length, started: first.name, session: !!session } };
      });
    } finally {
      await relinkCoach(ctx);
      await dropExtra(ctx);
      await LA.clearDay(ctx);
    }
  },

  CT99: async (page, ctx) => {
    await LA.ready(ctx);
    const coachUser = await X.coachId(ctx);
    const principal = await L.userId(ctx, L.DEMO.principal);
    const ids = await addExtra(ctx);
    const hill = await ctx.sql("select id from schools where emis = 'DEMO-004'");
    const model = await X.schoolId(ctx, LA.SCHOOL);
    const visit = await ctx.sql("insert into observation_field_forms (observer_user_id, rubric_version, visit_context, answers, photos, evidence_review) values ("
      + q(coachUser) + ", 'e2e', " + q(JSON.stringify({ school_ext_id: 'niete:DEMO-001' })) + "::jsonb, '{}'::jsonb, '[]'::jsonb, '{}'::jsonb) returning id");
    const own = (await ctx.sql('select coalesce(string_agg(school_id::text, \',\'), \'\') from leader_schools where leader_user_id = ' + q(coachUser))).split(',').filter(Boolean);
    try {
      // OFF for this user: a list naming someone else
      const off = await X.coach(page, ctx, { sa_any_school: ['00000000-0000-0000-0000-000000000000'] }, async () => {
        const s = await schoolsUntil(page, ctx, (x) => same(x.map((y) => y.schoolId), [...new Set([...own, model])]), 'only the coach\'s own schools');
        expect(s[0].schoolId === model && s[0].visitToday === true, 'today\'s observe visit (' + LA.SCHOOL + ') is not first and marked: ' + JSON.stringify(s.slice(0, 2)));
        expect(!s.some((x) => x.schoolId === hill), 'with the switch off for me the list holds ' + JSON.stringify(s.map((x) => x.name)));
        await X.openAssess(page, ctx);
        const shown = await schoolButtons(page);
        expect(same(shown.map((x) => x.id), s.map((x) => x.schoolId)), 'the page lists ' + JSON.stringify(shown.map((x) => x.name)));
        const away = await listAt(page, ctx, hill);
        expect(notFound(away), 'a list at a school I am not linked to answered ' + away.status + ' ' + JSON.stringify(away.json).slice(0, 200));
        return { schools: shown.map((x) => x.name), unlinked_list: away.status + ' ' + (away.json && away.json.status) };
      });
      // ON for this user: a probable test school and a closed school are still not found (a live unlinked one is the control)
      await page.context().clearCookies(); // a fresh sign-in (signed in as the coach above)
      const on = await X.coach(page, ctx, { sa_any_school: [coachUser] }, async () => {
        await schoolsUntil(page, ctx, (x) => x.some((y) => y.schoolId === hill), 'the any-school list');
        const control = await listAt(page, ctx, hill);
        expect(!notFound(control), 'with the switch on a list at a live unlinked school is not found (' + control.status + ') — the check below would prove nothing');
        const test = await listAt(page, ctx, ids['E2E-R7B-PRACTICE']);
        const closed = await listAt(page, ctx, ids['E2E-R7B-CLOSED']);
        expect(notFound(test), 'a list at a probable test school answered ' + test.status + ' ' + JSON.stringify(test.json).slice(0, 200));
        expect(notFound(closed), 'a list at a closed school answered ' + closed.status + ' ' + JSON.stringify(closed.json).slice(0, 200));
        // the control passed the school check: 'ok', or the draw's own reason after it (Hill has no class list: invalid no_class_list)
        return { live_unlinked: control.status + ' ' + (control.json && [control.json.status, control.json.reason].filter(Boolean).join(' ')), probable_test: test.status, closed: closed.status };
      });
      // a practice-only coach (the demo principal, off the pilot list), named on sa_any_school too: practice schools only
      const practice = await (async () => {
        await ctx.sql('delete from leader_schools where leader_user_id = ' + q(principal));
        for (const [sid, emis] of [[ids['E2E-R7B-PRACTICE'], 'E2E-R7B-PRACTICE'], [hill, 'DEMO-004']]) {
          await ctx.sql('insert into leader_schools (leader_user_id, source, school_ext_id, school_name, emis, school_id, name_match_quality) values ('
            + q(principal) + ", 'niete_ict', " + q('e2e:' + emis) + ', ' + q(emis) + ', ' + q(emis) + ', ' + q(sid) + ", 'exact')");
        }
        try {
          return await L.withSettings(ctx, { ...L.modeSettings('coachV2'), ...LA.BASE, child_test_practice_only: true, sa_any_school: [coachUser, principal] }, async () => {
            await page.context().clearCookies(); // the principal signs in (the coach was signed in above)
            await L.asRole(page, ctx, 'principal');
            const s = await schoolsUntil(page, ctx, (x) => x.length > 0, 'the practice-only coach\'s schools');
            expect(s.length === 1 && s[0].schoolId === ids['E2E-R7B-PRACTICE'], 'the practice-only coach on sa_any_school sees ' + JSON.stringify(s.map((x) => x.name)) + ', not their practice school alone');
            const live = await listAt(page, ctx, hill);
            expect(notFound(live), 'the practice-only coach opened a list at a live school (' + live.status + ')');
            return { schools: s.map((x) => x.name), live_list: live.status };
          });
        } finally { await ctx.sql('delete from leader_schools where leader_user_id = ' + q(principal)); }
      })();
      return { off, on, practice };
    } finally {
      await ctx.sql('delete from observation_field_forms where id = ' + q(visit));
      await dropExtra(ctx);
      await LA.clearDay(ctx);
    }
  },

  CT101: async (page, ctx) => X.coach(page, ctx, DASH, async () => {
    const coachUser = await X.coachId(ctx);
    const coachName = await ctx.sql('select name from users where id = ' + q(coachUser));
    const specs = [
      { grade: 3, block: 'rdf_manual', blocks: [scored('ur.letter_names5'), scored('ur.words4', 4)], events: [ev('end_section', 'ur.words4', 'coach'), ev('back', 'ur.letter_names5', 'child', { from: 2, to: 1 })] },
      { grade: 3, block: 'rdf_auto', blocks: [scored('en.letter_names5')], events: [ev('silence_repeat', 'en.letter_names5', 'app'), ev('incomplete_move_on', 'en.letter_names5', 'app', { reason: 'time_up' })] },
      { grade: 3, block: 'rdf_auto', status: 'in_progress', blocks: [], events: [ev('end_test', 'ur.letter_names5', 'coach')] },
    ];
    return X.withSeed(ctx, specs, async ([manual, auto, stopOnly]) => {
      const j = await sessionsUntil(page, ctx, (x) => Array.isArray(x.stopSessions) && (x.sessions || []).length >= 2, 'the sa_dash_filters fields');
      const startedOf = async (id) => ctx.sql('select started_at from child_test_sessions where id = ' + q(id));
      // match rows to the seeded sessions by their stops (the answer carries no session id by design)
      const m = j.sessions.find((r) => r.block === 'rdf_manual');
      const a = j.sessions.find((r) => r.block === 'rdf_auto');
      expect(m && m.mode === 'coach_led', 'the RDF manual session reads mode ' + JSON.stringify(m && m.mode));
      expect(a && a.mode === 'auto', 'the RDF auto session reads mode ' + JSON.stringify(a && a.mode));
      for (const r of [m, a]) {
        expect(r.coachId === coachUser && r.coachName === coachName, 'a session names coach ' + JSON.stringify([r.coachId, r.coachName]) + ', want ' + JSON.stringify([coachUser, coachName]));
        expect(r.startedAt, 'a session has no startedAt');
      }
      expect(new Date(m.startedAt).getTime() === new Date(await startedOf(manual)).getTime(), 'startedAt ' + m.startedAt + ' is not the session\'s start');
      expect(JSON.stringify(m.stops.map((s) => [s.type, s.taskId, s.by])) === JSON.stringify([['end_section', 'ur.words4', 'coach'], ['back', 'ur.letter_names5', 'child']]), 'the manual session\'s stops: ' + JSON.stringify(m.stops));
      expect(JSON.stringify(a.stops.map((s) => [s.type, s.by])) === JSON.stringify([['silence_repeat', 'app'], ['incomplete_move_on', 'app']]), 'the auto session\'s stops: ' + JSON.stringify(a.stops));
      // the session with a stop and no task comes back apart
      expect(!j.sessions.some((r) => r.stops.some((s) => s.type === 'end_test')), 'the stop-only session is among the sessions');
      const so = (j.stopSessions || []).find((r) => r.stops.some((s) => s.type === 'end_test'));
      expect(so && so.results && so.results.tasks.length === 0, 'the stop-only session is not in stopSessions: ' + JSON.stringify(j.stopSessions).slice(0, 300));
      // no child's name, student id or draw id anywhere in the answer
      const text = JSON.stringify(j);
      for (const sid of [manual, auto, stopOnly]) {
        const c = await childOf(ctx, sid);
        expect(!text.includes(c.studentId), 'the answer carries a student id');
        expect(!text.includes(c.drawId), 'the answer carries a draw id');
        expect(!c.name || !text.includes(c.name), 'the answer carries a child\'s name');
      }
      return { manual: { mode: m.mode, block: m.block, coach: m.coachName, stops: m.stops.map((s) => s.type + '/' + s.by) },
        auto: { mode: a.mode, block: a.block, stops: a.stops.map((s) => s.type + '/' + s.by) }, stopOnly: so.stops.map((s) => s.type), leaks: 'none' };
    });
  }),

  CT102: async (page, ctx) => X.coach(page, ctx, DASH, async () => {
    const specs = [
      { grade: 3, block: 'rdf_auto', blocks: [scored('ur.letter_names5')], events: [ev('under20_move_on', 'ur.letter_names5', 'app')] },
      // the second child was added on the spot: its draw is the add's (draw/index.js addChild)
      { grade: 3, block: 'rdf_auto', algo: 'ctd-added-on-spot-v1', blocks: [scored('en.letter_names5')], events: [ev('incomplete_move_on', 'en.letter_names5', 'app', { reason: 'stopped_early' })] },
    ];
    return X.withSeed(ctx, specs, async ([drawn, added]) => {
      const j = await sessionsUntil(page, ctx, (x) => (x.sessions || []).length >= 2 && x.sessions.every((r) => 'origin' in r), 'the origin field');
      const d = j.sessions.find((r) => r.stops.some((s) => s.type === 'under20_move_on'));
      const a = j.sessions.find((r) => r.stops.some((s) => s.type === 'incomplete_move_on'));
      expect(d && d.origin === 'drawn', 'the drawn child\'s session reads ' + JSON.stringify(d && d.origin));
      expect(a && a.origin === 'added', 'the added child\'s session reads ' + JSON.stringify(a && a.origin));
      const text = JSON.stringify(j);
      for (const sid of [drawn, added]) {
        const c = await childOf(ctx, sid);
        expect(!text.includes(c.drawId), 'the draw id of a session left the bot');
      }
      return { drawn: d.origin, added: a.origin, stops: { drawn: d.stops.map((s) => s.type), added: a.stops.map((s) => s.type) },
        note: '"read once for all sessions" is the store call getSessionDrawOrigins taking every session id (bot/tests/child-test/sa-sessions-dash-origin.test.js); this lane checks the answer' };
    });
  }),
};

module.exports = { runs, order: { CT101: 4, CT102: 4, CT99: 5, CT98: 6 } };
