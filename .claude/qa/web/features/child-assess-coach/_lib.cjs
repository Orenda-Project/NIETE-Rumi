// child-assess-coach/_lib — shared set-up for this folder's parts (bd-q8wt5e.41.5). Exports no `runs`.
//
// The run's own stack is made ready by flows/leader-assess.cjs ready() (the bot restarted with the child test on, the
// child-test migrations, sa_engine on). On top of it:
//   · coach(page, ctx, rows, body)  the demo coach signed in on /portal/leader/assess with BASE + rows set (and put back);
//   · settle()                      the bot reads its Learning assessment switches through a 30 s cache, behind the
//                                   settings snapshot's 15 s: a switch flipped in the table is live within ~46 s, and
//                                   a list drawn before that is kept at the old size, so a scenario waits that long;
//   · api(page, ctx, path)          the portal's own relay (/api/portal/leader/child-test/sa/…), as the page calls it;
//   · seed(ctx, …)                  finished self-administered sessions written into the run's own database: one
//                                   child_test_draws row (cycle 'ESEED-2000-Q1'), one child_test_sessions row marked
//                                   'sa-battery' and its child_test_blocks rows in the shape the phone's sync and the
//                                   scorer leave (responses [{kind:'result', …}], response_mode, ai_marks, ai_status);
//   · gbSchool(ctx, …)              a Gilgit-Baltistan school linked to the demo coach, with an optional roster.
'use strict';
const LA = require('../../flows/leader-assess.cjs');
const L = require('../../flows/lessons-lib.cjs');

const q = L.q;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SETTLE_MS = 47000;
const settle = () => sleep(SETTLE_MS);
const CTS = '/api/portal/leader/child-test/sa';
const SEED_CYCLE = 'ESEED-2000-Q1'; // a past cycle of its own (the check wants AAA-YYYY-Qn), never the real draw's

async function setRows(ctx, rows) {
  for (const [k, v] of Object.entries(rows)) {
    if (v === undefined || v === null) await ctx.sql('delete from app_settings where key = ' + q(k));
    else await ctx.sql('insert into app_settings (key, value) values (' + q(k) + ', ' + q(JSON.stringify(v)) + '::jsonb) '
      + 'on conflict (key) do update set value = excluded.value, updated_at = now()');
  }
}

// The demo coach on the Learning assessment (English), with the switches set for the body and put back after it.
async function coach(page, ctx, rows, body, { clear = true } = {}) {
  await LA.ready(ctx);
  if (clear) await clearAll(ctx);
  return L.withSettings(ctx, { ...L.modeSettings('coachV2'), ...LA.BASE, ...(rows || {}) }, async () => {
    L.watch(page);
    await L.asRole(page, ctx, 'coach');
    await openAssess(page, ctx);
    return body();
  });
}

// LA.clearDay leaves the term's frame rows (child_test_draws with no visit key, status pending) and deletes the
// listed ones, so each scenario's frame is smaller than the last and a class runs dry after a few. This clears the
// coach's day as clearDay does, then every draw of the demo coach's schools that no other coach's session holds:
// the next list is drawn from a whole frame, as on the first visit of a term.
async function clearAll(ctx) {
  await LA.clearDay(ctx);
  const coachUser = await coachId(ctx);
  await ctx.sql('delete from child_test_draws d where d.school_id in (select school_id from leader_schools where leader_user_id = ' + q(coachUser) + ') '
    + 'and not exists (select 1 from child_test_sessions s where s.draw_id = d.id)');
}

// /portal/leader/assess until "Which school?" shows (the page's switches pass through the bot's 30 s cache).
async function openAssess(page, ctx, ms = 75000) {
  for (const end = Date.now() + ms; ;) {
    await L.go(page, ctx, '/portal/leader/assess');
    await page.getByText('English', { exact: true }).first().click({ timeout: 8000 }).catch(() => {});
    if (/Which school\?/.test(await L.waitText(page, /Which school\?/, 8000))) return;
    if (Date.now() > end) await L.seeText(page, /Which school\?/, 'the Learning assessment', 1000);
    await sleep(5000);
  }
}

// LA.openList, except that the pre-flight's Ready shows only the first time on a page: tap it when it comes.
async function openList(page, school, grade) {
  await page.getByText(school, { exact: true }).last().click();
  await page.getByText('Grade ' + grade, { exact: true }).first().click();
  const ready = page.getByRole('button', { name: /^Ready/ });
  const landed = page.getByText(/Test these children|This school has no class list|Every child in this grade has been tested/).first();
  await ready.or(landed).first().waitFor({ timeout: 30000 });
  if (await ready.isVisible().catch(() => false)) await ready.click();
}

async function api(page, ctx, path, { method = 'GET', body } = {}) {
  const r = method === 'GET' ? await page.request.get(ctx.baseUrl + CTS + path) : await page.request.post(ctx.baseUrl + CTS + path, { data: body });
  let json = null;
  try { json = await r.json(); } catch (_) { /* not json */ }
  return { status: r.status(), json };
}

const schoolId = async (ctx, name) => ctx.sql('select id from schools where name = ' + q(name) + ' limit 1');
const coachId = (ctx) => L.userId(ctx, L.DEMO.coach);

// The day's list as the page shows it: the children's names (in list order), the alternates' names, the bar's text.
async function listView(page) {
  await page.locator('[data-testid^="assess-child-"]').first().waitFor({ timeout: 30000 });
  return page.evaluate(() => {
    const name = (li) => (li.querySelector('span.block.font-semibold') || li).innerText.trim();
    const kids = [...document.querySelectorAll('li[data-testid^="assess-child-"]')].map((li) => ({ drawId: li.dataset.testid.replace('assess-child-', ''), name: name(li), text: li.innerText }));
    const alt = document.querySelector('[data-testid="assess-alternates"]');
    const alternates = alt ? [...alt.querySelectorAll('li')].map((li) => li.querySelector('span').innerText.trim()) : [];
    const bar = document.querySelector('[data-testid="assess-visit-bar"]');
    const clock = document.querySelector('[data-testid="assess-visit-clock"]');
    return { kids, alternates, bar: bar ? bar.innerText : null, label: (document.querySelector('[data-testid="assess-visit-time-label"]') || {}).innerText || null,
      clock: clock ? clock.innerText : null, clockRed: clock ? clock.className.includes('text-red-700') : null };
  });
}

// ── finished sessions, written into the run's database ───────────────────────────────────────────────────────────
// a block row: { block, mode, result: {...phone's result}, marks: {...ai_marks} | null, status, reason, at (seconds after start), lang }
function blockSql(sessionId, b, i) {
  const res = { kind: 'result', mode: b.mode, ...(b.result || {}) };
  const marks = b.marks === undefined ? null : b.marks;
  const status = b.status || (marks ? 'scored' : 'pending');
  const lang = b.lang === undefined ? (b.block.startsWith('en.') ? 'en' : 'ur') : b.lang;
  return 'insert into child_test_blocks (session_id, block, responses, response_mode, ai_marks, ai_status, ai_reason, lang, audio_r2_keys, created_at) values ('
    + q(sessionId) + ', ' + q(b.block) + ', ' + q(JSON.stringify([res])) + '::jsonb, ' + q(b.mode) + ', '
    + (marks ? q(JSON.stringify(marks)) + '::jsonb' : 'null') + ', ' + q(status) + ', ' + (b.reason ? q(b.reason) : 'null') + ', '
    + (lang ? q(lang) : 'null') + ', ' + (b.audio ? q(JSON.stringify(b.audio)) + '::jsonb' : 'null') + ', '
    + "now() - interval '1 hour' + interval '" + (b.at != null ? b.at : i * 30) + " seconds')";
}

// One finished self-administered session per spec: { school (name), grade, block ('rdf_auto'), events: [], blocks: [...],
// algo (the draw's algo_version, e.g. 'ctd-added-on-spot-v1' for a child added on the spot; default the seed's own) }.
// The child is one of that school's grade's own students (the n-th, so specs do not share one), on a draw of the
// seed's own cycle, and the session names a visit of its own day (2000-01-01, so it never joins today's list).
// Returns the session ids, in order.
async function seed(ctx, specs) {
  const coachUser = await coachId(ctx);
  const ids = [];
  const used = new Map();
  for (const s of specs) {
    const sch = await schoolId(ctx, s.school || LA.SCHOOL);
    const k = sch + ':' + s.grade;
    const n = used.get(k) || 0; used.set(k, n + 1);
    const kid = (await ctx.sql('select c.id || \'|\' || e.student_id from classes c join class_enrollments e on e.class_id = c.id and e.is_active '
      + 'where c.school_id = ' + q(sch) + " and c.grade_code = 'grade_" + Number(s.grade) + "' and c.is_active order by c.section, e.student_id offset " + n + ' limit 1'));
    if (!kid) throw new Error('seed: no ' + (n + 1) + '-th Grade ' + s.grade + ' child at ' + (s.school || LA.SCHOOL));
    const [classId, studentId] = kid.split('|');
    const draw = await ctx.sql('insert into child_test_draws (cycle_id, region, school_id, class_id, grade, student_id, frame_size, draw_rank, seed_digest, algo_version, form, status, tested_at, list_slot) values ('
      + q(SEED_CYCLE) + ", 'ict', " + q(sch) + ', ' + q(classId) + ', ' + Number(s.grade) + ', ' + q(studentId) + ', 8, ' + (900 + ids.length) + ", 'e2e-seed', " + q(s.algo || 'e2e-seed-v1') + ", 'A', 'tested', now(), 'main') returning id");
    const device = { block: s.block || 'rdf_auto', events: s.events || [] };
    const sid = await ctx.sql('insert into child_test_sessions (draw_id, coach_user_id, school_id, class_id, grade, student_id, form, channel, selection_method, frame_size, item_bank_version, status, started_at, finished_at, device, admin_mode, visit_key) values ('
      + q(draw) + ', ' + q(coachUser) + ', ' + q(sch) + ', ' + q(classId) + ', ' + Number(s.grade) + ', ' + q(studentId) + ", 'A', 'app', 'self', 8, 'sa-battery', "
      + q(s.status || 'completed') + ", now() - interval '1 hour', now() - interval '30 minutes', " + q(JSON.stringify(device)) + "::jsonb, 'self_run', " + q('day:' + coachUser + ':' + sch + ':2000-01-01') + ') returning id');
    for (const [i, b] of (s.blocks || []).entries()) await ctx.sql(blockSql(sid, b, i));
    ids.push(sid);
  }
  return ids;
}
async function unseed(ctx) {
  await ctx.sql('delete from child_test_sessions where draw_id in (select id from child_test_draws where cycle_id = ' + q(SEED_CYCLE) + ')');
  await ctx.sql('delete from child_test_draws where cycle_id = ' + q(SEED_CYCLE));
}
async function withSeed(ctx, specs, fn) {
  await unseed(ctx);
  try { return await fn(await seed(ctx, specs)); } finally { await unseed(ctx); }
}

// ── a Gilgit-Baltistan school ────────────────────────────────────────────────────────────────────────────────────
// gbSchool(ctx, { name, roster: { 5: 12 } }) → { id, name, cleanup() }: a school with region 'Gilgit-Baltistan' (the
// region registry's moawin region), linked to the demo coach, with `roster[g]` children in a Grade g class (A, morning).
async function gbSchool(ctx, { name = 'E2E GB School Skardu', emis = 'E2E-GB-001', region = 'Gilgit-Baltistan', roster = {}, link = true } = {}) {
  const coachUser = await coachId(ctx);
  await dropSchool(ctx, emis);
  const id = await ctx.sql('insert into schools (name, emis, region, is_active, is_probable_test) values (' + q(name) + ', ' + q(emis) + ', ' + q(region) + ', true, false) returning id');
  if (link) {
    await ctx.sql('insert into leader_schools (leader_user_id, source, school_ext_id, school_name, emis, school_id, name_match_quality) values ('
      + q(coachUser) + ", 'niete_ict', " + q('e2e:' + emis) + ', ' + q(name) + ', ' + q(emis) + ', ' + q(id) + ", 'exact')");
  }
  const session = await ctx.sql("select session_code from classes where is_active order by created_at limit 1") || '2026-2027';
  for (const [g, size] of Object.entries(roster)) {
    const cls = await ctx.sql('insert into classes (school_id, grade_code, section, session_code, shift_code, is_active) values (' + q(id) + ", 'grade_" + Number(g) + "', 'A', " + q(session) + ", 'morning', true) returning id");
    for (let r = 1; r <= size; r++) {
      const st = await ctx.sql('insert into students (school_id, student_name, status, is_active, roll_number) values (' + q(id) + ', ' + q('GB Child ' + g + '-' + r) + ", 'active', true, " + r + ') returning id');
      await ctx.sql('insert into class_enrollments (class_id, student_id, is_active) values (' + q(cls) + ', ' + q(st) + ', true)');
    }
  }
  return { id, name, emis, cleanup: () => dropSchool(ctx, emis) };
}
// Everything the scenario (or the app, on its behalf) wrote at that school: sessions, draws, enrolments, students,
// classes, the coach's link and the school itself.
async function dropSchool(ctx, emis) {
  const id = await ctx.sql('select id from schools where emis = ' + q(emis) + ' limit 1');
  if (!id) return;
  const s = q(id);
  await ctx.sql('delete from child_test_sessions where school_id = ' + s);
  await ctx.sql('delete from child_test_draws where school_id = ' + s);
  await ctx.sql('delete from class_enrollments where class_id in (select id from classes where school_id = ' + s + ') or student_id in (select id from students where school_id = ' + s + ')');
  await ctx.sql('delete from classes where school_id = ' + s);
  await ctx.sql('delete from students where school_id = ' + s);
  await ctx.sql('delete from leader_schools where school_id = ' + s);
  await ctx.sql('delete from schools where id = ' + s);
}
// The school's roster, as rows: classes, students, enrolments, draws (for "written / nothing written" checks).
async function rosterOf(ctx, id) {
  const s = q(id);
  const n = async (sql) => Number(await ctx.sql(sql));
  return {
    classes: await ctx.sql("select coalesce(string_agg(grade_code || ':' || coalesce(section, '') || ':' || shift_code, ',' order by grade_code, section), '') from classes where school_id = " + s),
    students: await ctx.sql("select coalesce(string_agg(student_name, ',' order by created_at), '') from students where school_id = " + s),
    enrolments: await n('select count(*) from class_enrollments where class_id in (select id from classes where school_id = ' + s + ')'),
    draws: await n('select count(*) from child_test_draws where school_id = ' + s),
  };
}

module.exports = { openList, clearAll, LA, L, q, sleep, settle, SETTLE_MS, setRows, coach, openAssess, api, schoolId, coachId, listView, seed, unseed, withSeed, gbSchool, dropSchool, rosterOf, SEED_CYCLE };
