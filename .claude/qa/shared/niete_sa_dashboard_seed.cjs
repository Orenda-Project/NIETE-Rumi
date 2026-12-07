// niete_sa_dashboard_seed — the web lane's results-dashboard and Gilgit-Baltistan rows, put on ONE run's own database
// for one scenario and taken back after (bd-kbo9h0.31.16). Used by .claude/qa/web/flows/leader-assess.cjs.
//
// The rows are REAL: niete_sa_dashboard_sessions.json holds self-administered sessions, their draws and task rows and
// one Gilgit-Baltistan school, copied read-only from the sandbox by niete_sa_dashboard_fixture.py (no names, people,
// transcripts, recordings or anything a child said). Here they are re-pointed at the demo network
// (bot/scripts/e2e/portal-demo-seed.js): the fixture's coach "a" becomes the demo coach, coach "b" a second demo coach
// added for the scenario (phone 923000000903, the demo block), each session one demo school (the three in turn) and one
// of that school's enrolled demo children (never the same child twice, as uq_child_test_draws_student requires).
//
// Every write goes through ctx.sql — the web runner's psql on the run's OWN local database (web-runner.cjs refuses
// without one) — and seed() first takes back any rows a crashed earlier call left, so it can run twice.
// Guard test: test_niete_sa_dashboard_seed.js.
'use strict';
const fs = require('fs');
const path = require('path');

const FIXTURE = path.join(__dirname, 'niete_sa_dashboard_sessions.json');
// a fixed id, so the run's bot can name this coach on CHILD_TEST_COACH_IDS (the child test's pilot list) before it exists
const COACH_B = { id: 'b5a1d3e0-7c2f-4e6a-9d1b-0a3c5e7f9b21', phone: '9230000009' + '03', name: 'Demo Coach Sadia Malik' };
const DEMO_SCHOOLS = ['DEMO-001', 'DEMO-002', 'DEMO-003'];
// a fixture draw's rank sits far above any frame the lane draws itself (uq_child_test_draws_rank: cycle, class, rank)
const RANK_BASE = 9000;
const BLOCK_CHUNK = 40;

const q = (s) => (s === null || s === undefined ? 'null' : "'" + String(s).replace(/'/g, "''") + "'");
const pktDay = (iso) => new Date(Date.parse(iso) + 5 * 3600e3).toISOString().slice(0, 10);
const load = () => JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));

// insert rows (objects) into a table through jsonb_populate_recordset, naming only the columns the rows carry
function insertSql(table, rows) {
  if (!rows.length) return '';
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const json = JSON.stringify(rows).replace(/\$fx\$/g, '');
  return 'insert into ' + table + ' (' + cols.join(', ') + ') select ' + cols.join(', ')
    + ' from jsonb_populate_recordset(null::' + table + ', $fx$' + json + '$fx$::jsonb);';
}

/** The ids the seed writes, from the fixture alone (what cleanup deletes). */
function idsOf(fx = load()) {
  return { sessions: fx.sessions.map((s) => s.id), draws: fx.draws.map((d) => d.id), gbSchool: fx.gbSchool.id };
}

/**
 * Re-point the fixture at the demo network. `demo` = { coachA, coachB, places: [{ schoolId, classId, studentId }, …] }
 * where places are enrolled demo children, listed school by school. Pure: returns { sessions, draws, blocks }.
 */
function remap(fx, demo) {
  const bySchool = new Map();
  for (const p of demo.places) {
    if (!bySchool.has(p.schoolId)) bySchool.set(p.schoolId, []);
    bySchool.get(p.schoolId).push(p);
  }
  const schools = [...bySchool.keys()];
  if (!schools.length) throw new Error('no enrolled demo child to seat the dashboard sessions on');
  const drawOf = new Map(fx.draws.map((d) => [d.id, d]));
  const sessions = []; const draws = [];
  fx.sessions.forEach((s, i) => {
    const schoolId = schools[i % schools.length];
    const place = bySchool.get(schoolId).shift();
    if (!place) throw new Error('the demo school ' + schoolId + ' has too few enrolled children for the dashboard sessions');
    const d = drawOf.get(s.draw_id);
    if (!d) throw new Error('fixture session ' + s.id + ' has no draw');
    const { coach, ...row } = s;
    const coachId = coach === 'a' ? demo.coachA : coach === 'b' ? demo.coachB : null;
    if (!coachId) throw new Error('fixture session ' + s.id + ' names no coach a/b');
    sessions.push({ ...row, coach_user_id: coachId, school_id: place.schoolId, class_id: place.classId, student_id: place.studentId,
      // a session must name its visit (child_test_sessions_name_visit): the coach's day key at that school, on the
      // session's own Pakistan day, as the app writes it (draw/visit-key: day:<coach>:<school>:<YYYY-MM-DD>)
      visit_id: null, visit_key: 'day:' + coachId + ':' + place.schoolId + ':' + pktDay(s.started_at), client_session_id: null });
    draws.push({ ...d, school_id: place.schoolId, class_id: place.classId, student_id: place.studentId, draw_rank: RANK_BASE + i,
      history: [], visit_key: null, last_listed_visit_id: null, source_draw_id: null });
  });
  return { sessions, draws, blocks: fx.blocks };
}

async function rows(ctx, sql) {
  const out = await ctx.sql(sql);
  return out ? out.split('\n').map((l) => l.split('|')) : [];
}

/** Take back everything seed() writes (safe when nothing was written). */
async function cleanup(ctx, fx = load()) {
  const ids = idsOf(fx);
  const list = (a) => a.map(q).join(', ');
  await ctx.sql('delete from child_test_blocks where session_id in (' + list(ids.sessions) + ')');
  await ctx.sql('delete from child_test_sessions where id in (' + list(ids.sessions) + ')');
  await ctx.sql('delete from child_test_draws where id in (' + list(ids.draws) + ')');
  await ctx.sql('delete from users where phone_number = ' + q(COACH_B.phone));
}

/**
 * Put the dashboard's sessions on the run's database: coach "a" → `coachA` (the demo coach's users.id). Adds the second
 * coach. Answers { coachA, coachB, sessions: n, stopOnly: [...ids] } — stopOnly being the sessions with no task row.
 */
async function seed(ctx, coachA) {
  const fx = load();
  await cleanup(ctx, fx);
  const coachB = await ctx.sql('insert into users (id, phone_number, name, role, school_id, country, region, organization, source, preferred_language, '
    + 'registration_completed, registration_state, registered_at, registration_completed_at, portal_activated, portal_password_hash, is_test_user) '
    + 'select ' + q(COACH_B.id) + ', ' + q(COACH_B.phone) + ', ' + q(COACH_B.name) + ", 'coach', null, country, region, organization, source, preferred_language, "
    + 'true, registration_state, registered_at, registration_completed_at, true, portal_password_hash, false from users where id = ' + q(coachA)
    + ' returning id');
  if (!coachB) throw new Error('could not add the second demo coach');
  const places = (await rows(ctx, 'select c.school_id, c.id, e.student_id from class_enrollments e join classes c on c.id = e.class_id '
    + 'join schools s on s.id = c.school_id where e.is_active and s.emis in (' + DEMO_SCHOOLS.map(q).join(', ') + ') '
    + 'order by s.emis, c.grade_code, e.roll_number, c.id'))
    .map(([schoolId, classId, studentId]) => ({ schoolId, classId, studentId }));
  const m = remap(fx, { coachA, coachB, places });
  await ctx.sql(insertSql('child_test_draws', m.draws));
  await ctx.sql(insertSql('child_test_sessions', m.sessions));
  for (let i = 0; i < m.blocks.length; i += BLOCK_CHUNK) await ctx.sql(insertSql('child_test_blocks', m.blocks.slice(i, i + BLOCK_CHUNK)));
  const withTask = new Set(m.blocks.filter((b) => /^[a-z]{2}\.[a-z0-9_]{1,40}$/.test(b.block)).map((b) => b.session_id));
  return { coachA, coachB, sessions: m.sessions.length, stopOnly: m.sessions.filter((s) => !withTask.has(s.id)).map((s) => s.id) };
}

/**
 * The real Gilgit-Baltistan school, linked to `coachId` (leader_schools, as the demo seed links the coach's schools).
 * Answers { schoolId, name, linkId }; takeGb() removes the link and the school again (and any child-test rows on it).
 */
async function seedGb(ctx, coachId) {
  const fx = load();
  const s = fx.gbSchool;
  await takeGb(ctx, fx);
  await ctx.sql(insertSql('schools', [s]));
  const linkId = await ctx.sql('insert into leader_schools (leader_user_id, source, school_ext_id, school_name, emis, school_id, name_match_quality) values ('
    + q(coachId) + ", 'niete_ict', " + q('niete:' + s.emis) + ', ' + q(s.name) + ', ' + q(s.emis) + ', ' + q(s.id) + ", 'exact') returning id");
  return { schoolId: s.id, name: s.name, emis: s.emis, linkId };
}
async function takeGb(ctx, fx = load()) {
  const id = q(fx.gbSchool.id);
  await ctx.sql('delete from child_test_blocks where session_id in (select id from child_test_sessions where school_id = ' + id + ')');
  await ctx.sql('delete from child_test_sessions where school_id = ' + id);
  await ctx.sql('delete from child_test_draws where school_id = ' + id);
  await ctx.sql('delete from class_enrollments where class_id in (select id from classes where school_id = ' + id + ')');
  await ctx.sql('delete from students where school_id = ' + id);
  await ctx.sql('delete from classes where school_id = ' + id);
  await ctx.sql('delete from leader_schools where school_id = ' + id);
  await ctx.sql('delete from schools where id = ' + id);
}

module.exports = { FIXTURE, COACH_B, load, idsOf, remap, insertSql, seed, cleanup, seedGb, takeGb };
