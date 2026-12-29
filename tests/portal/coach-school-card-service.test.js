/**
 * The coach School Card's read side (dashboard/services/coach-school-card.service.js).
 *
 * The database is the boundary: every read the service makes carries a `/* sc:<name> *\/` tag, and the fake
 * below answers each one from in-memory tables with the same filters the SQL applies (the coach's own
 * leader_schools, the roster rule, the window, the status rules). The service is never mocked.
 *
 * Covered: the counting definitions (one function each), the v10 next-step rule (a coach at an A, B or undrawn
 * school never sees the C/D "one thing to try"), the Coaching page (her DC reports and coach visits in ONE list, each
 * with a title only when the report has a real lesson label), no transcript anywhere, and the access rule — another
 * coach's school, a teacher outside her patch and a session of such a teacher are each null (the route's 404).
 */
const Card = require('../../dashboard/services/coach-school-card.service');

const TODAY = '2026-10-28'; // a Wednesday
/** A Pakistan wall-clock time as the UTC instant the database holds. */
const pk = (s) => new Date(Date.parse(`${s.replace(' ', 'T')}:00Z`) - 5 * 3600 * 1000).toISOString();

// Synthetic numbers, built at runtime (the repo holds no phone-shaped literal): 92 000 000000n.
const ph = (n) => '92' + '000' + String(n).padStart(7, '0');
const PHONE = { t1: ph(1), t2: ph(2), p1: ph(3), tt: ph(4), t3: ph(5) };

function scores(pct) {
  return { overall_percentage: pct, overall_marks: pct, overall_max_marks: 100 };
}
function analysis(pct, extra = {}) {
  return {
    scores: scores(pct),
    framework: 'fico',
    grade: 3,
    subject: 'math',
    domains: {
      lesson_plan_fidelity: { domain_score: 6, domain_max: 20, indicators_applicable: 10, assessed: false, indicators: [{ id: 'B1', name: 'Plan B1', score: 1 }] },
      high_leverage_practices: {
        domain_score: 30, domain_max: 48, indicators_applicable: 12,
        indicators: [{ id: 'C2', name: 'Practice C2', score: 2 }, { id: 'C1', name: 'Practice C1', score: 3 }, { id: 'C10', name: 'Practice C10', score: 1 }],
      },
      student_engagement: { domain_score: 21, domain_max: 28, indicators_applicable: 7, indicators: [{ id: 'D1', name: 'Practice D1', score: 3 }] },
      teacher_subject_knowledge: {
        domain_score: 15, domain_max: 20, indicators_applicable: 5,
        indicators: [{ id: 'F1', name: 'Practice F1', score: 3 }, { id: 'F5', name: 'Practice F5', score: null, applicable: false }],
      },
    },
    strengths: [{ title: 'Clear learning goal' }, 'Good examples'],
    lp_fidelity: {
      status: 'ok',
      moves: [
        { move_id: 'm1', phase: 'warm_up', bucket: 'must_happen', verdict: 'executed', text: 'Warm up' },
        { move_id: 'm2', phase: 'exit', bucket: 'must_happen', verdict: 'not_done', text: 'Exit ticket' },
      ],
    },
    ...extra,
  };
}

function baseTables() {
  return {
    leaderSchools: [
      { leader_user_id: 'coach-1', school_id: 's1', school_ext_id: 'niete:901', emis: '901', school_name: 'School One' },
      { leader_user_id: 'coach-2', school_id: 's2', school_ext_id: 'niete:902', emis: '902', school_name: 'School Two' },
    ],
    schools: [
      { id: 's1', name: 'School One (register)', emis: '901' },
      { id: 's2', name: 'School Two (register)', emis: '902' },
    ],
    users: [
      { id: 'u1', phone_number: PHONE.t1, name: 'Teacher One', role: 'teacher', school_id: 's1', is_test_user: false, deleted_at: null, preferred_language: 'en' },
      { id: 'u2', phone_number: PHONE.t2, name: 'Teacher Two', role: 'teacher', school_id: 's1', is_test_user: false, deleted_at: null },
      { id: 'up', phone_number: PHONE.p1, name: 'Principal One', role: 'principal', school_id: 's1', is_test_user: false, deleted_at: null },
      { id: 'ut', phone_number: PHONE.tt, name: 'Test Account', role: 'teacher', school_id: 's1', is_test_user: true, deleted_at: null },
      { id: 'u3', phone_number: PHONE.t3, name: 'Teacher Three', role: 'teacher', school_id: 's2', is_test_user: false, deleted_at: null },
      { id: 'coach-1', phone_number: ph(91), name: 'Coach One', role: 'coach', school_id: null, is_test_user: false },
      { id: 'coach-2', phone_number: ph(92), name: 'Coach Two', role: 'coach', school_id: null, is_test_user: false },
      { id: 'coach-t', phone_number: ph(93), name: 'Test Coach', role: 'coach', school_id: null, is_test_user: true },
    ],
    lessonPlans: [
      // Mon: lesson X twice (a same-day repeat counts once) and lesson Y; an app open that day adds nothing.
      { id: 'l1', user_id: 'u1', created_at: pk('2026-10-26 09:00'), grade: '3', subject: 'math', topic: 'Lesson X', surface: null, lesson_id: 'grade_3_math_ch1_seg1' },
      { id: 'l2', user_id: 'u1', created_at: pk('2026-10-26 09:05'), grade: '3', subject: 'math', topic: 'Lesson X', surface: null, lesson_id: 'grade_3_math_ch1_seg1' },
      { id: 'l3', user_id: 'u1', created_at: pk('2026-10-26 10:00'), grade: '3', subject: 'english', topic: 'Lesson Y', surface: null, lesson_id: 'grade_3_english_ch2_seg1' },
      // Tue: an app-surface row and the open of the same plan are one plan; Tue 23:59:59 PKT is still Tuesday.
      { id: 'l4', user_id: 'u1', created_at: pk('2026-10-27 08:00'), grade: '3', subject: 'math', topic: 'Lesson Z', surface: 'app', lesson_id: 'grade_3_math_ch1_seg3' },
      // Wed 00:00 PKT is Wednesday: lesson X again, a different day, counts again.
      { id: 'l5', user_id: 'u1', created_at: '2026-10-27T19:00:00.000Z', grade: '3', subject: 'math', topic: 'Lesson X', surface: null, lesson_id: 'grade_3_math_ch1_seg1' },
      // Sunday before the week: outside it.
      { id: 'l6', user_id: 'u1', created_at: pk('2026-10-25 22:00'), grade: '3', subject: 'math', topic: 'Old', surface: null, lesson_id: 'grade_3_math_ch1_seg9' },
      // A typed plan (no lesson id) is its own plan.
      { id: 'l7', user_id: 'u2', created_at: pk('2026-10-27 11:00'), grade: null, subject: null, topic: 'Typed topic', surface: null, lesson_id: null },
      // the test account's plan never counts
      { id: 'l8', user_id: 'ut', created_at: pk('2026-10-27 11:00'), grade: '3', subject: 'math', topic: 'T', surface: null, lesson_id: 'grade_3_math_ch1_seg1' },
    ],
    opens: [
      { id: 'o0', user_id: 'u1', opened_at: pk('2026-10-26 11:00'), plan_kind: 'k5', source: 'viewer', plan_ref: 'grade_3_math_ch4_seg1' },
      { id: 'o1', user_id: 'u1', opened_at: pk('2026-10-27 08:01'), plan_kind: 'k5', source: 'viewer', plan_ref: 'grade_3_math_ch1_seg3' },
      { id: 'o2', user_id: 'u1', opened_at: '2026-10-27T18:59:59.000Z', plan_kind: 'k5', source: 'viewer', plan_ref: 'grade_2_urdu_ch5_seg2' },
      { id: 'o3', user_id: 'u1', opened_at: pk('2026-10-27 12:00'), plan_kind: 'k5', source: 'external', plan_ref: 'grade_3_math_ch7_seg1' },
      { id: 'o4', user_id: 'u1', opened_at: pk('2026-10-27 12:00'), plan_kind: 'g612', source: 'external', plan_ref: 'grade_8_geo.c04' },
    ],
    sessions: [
      // DC
      { id: 'd1', user_id: 'u1', created_at: pk('2026-10-26 10:00'), status: 'completed', observation_type: null, analysis_data: analysis(60), prioritized_action: { action: 'ACTION-d1 next class', lesson_label: 'FICO', thing_to_try: { text: 'TRY-d1 the exit ticket', move_id: 'm2' } }, conversation_state: { questions: [{ question: 'What went well?', answer: 'The pairs talked.' }, { question: 'Q2', answer: '' }] }, transcript_text: 'TRANSCRIPT child Ali said' },
      { id: 'd2', user_id: 'u1', created_at: pk('2026-10-27 10:00'), status: 'completed', observation_type: null, duplicate_of_session_id: 'd1', analysis_data: analysis(60) },
      { id: 'd3', user_id: 'u1', created_at: pk('2026-10-27 11:00'), status: 'processing', observation_type: null, analysis_data: analysis(55) },
      { id: 'd4', user_id: 'u1', created_at: pk('2026-10-28 09:00'), status: 'completed', observation_type: null, analysis_data: { grade: 3 } },
      { id: 'd5', user_id: 'u1', created_at: pk('2026-10-28 10:00'), status: 'completed', observation_type: null, analysis_data: analysis(70, { topic: 'Types of Fractions' }), prioritized_action: { action: 'ACTION-d5', lesson_label: 'Fractions · Halves', thing_to_try: { text: '   ' } } },
      { id: 'd0', user_id: 'u1', created_at: pk('2026-10-20 10:00'), status: 'completed', observation_type: null, analysis_data: analysis(50) },
      // coach observations
      { id: 'h1', user_id: 'u1', created_at: pk('2026-10-26 12:00'), status: 'observer_review_complete', observation_type: 'leader_observation', observer_user_id: 'coach-1', analysis_data: analysis(50, { topic: 'Unitary Method' }), prioritized_action: { action: 'STEP-h1 agreed' } },
      { id: 'h2', user_id: 'u1', created_at: pk('2026-10-28 12:00'), status: 'awaiting_observer_review', observation_type: 'leader_observation', observer_user_id: 'coach-2', analysis_data: analysis(65) },
      { id: 'h3', user_id: 'u1', created_at: pk('2026-10-27 12:00'), status: 'failed', observation_type: 'leader_observation', observer_user_id: 'coach-1', analysis_data: analysis(40) },
      { id: 'h4', user_id: 'u1', created_at: pk('2026-10-27 13:00'), status: 'observer_review_complete', observation_type: 'leader_observation', observer_user_id: 'coach-1', analysis_data: analysis(80, { observe2: { rubric: 'fico17' } }) },
      // a visit recorded by a test account: never a coach observation
      { id: 'h6', user_id: 'u1', created_at: pk('2026-10-26 13:00'), status: 'observer_review_complete', observation_type: 'leader_observation', observer_user_id: 'coach-t', analysis_data: analysis(99) },
      { id: 'h5', user_id: 'u1', created_at: pk('2026-10-13 12:00'), status: 'observer_review_complete', observation_type: 'leader_observation', observer_user_id: 'coach-1', analysis_data: analysis(40) },
      // another coach's teacher
      { id: 'x1', user_id: 'u3', created_at: pk('2026-10-26 10:00'), status: 'completed', observation_type: null, analysis_data: analysis(90), prioritized_action: { action: 'ACTION-x1' } },
    ],
    training: [
      { user_id: 'u1', module_id: 11, completed_at: pk('2026-10-26 15:00') },
      { user_id: 'u1', module_id: 11, completed_at: pk('2026-10-27 15:00') },
      { user_id: 'u1', module_id: 12, completed_at: pk('2026-10-28 15:00') },
      { user_id: 'u1', module_id: 10, completed_at: pk('2026-09-01 15:00') },
    ],
    modules: [
      { id: 10, course_id: 100, title: 'Part 1', order_index: 1, is_active: true },
      { id: 11, course_id: 100, title: 'Part 2', order_index: 2, is_active: true },
      { id: 12, course_id: 100, title: 'Part 3', order_index: 3, is_active: true },
      { id: 13, course_id: 101, title: 'Other part', order_index: 1, is_active: true },
    ],
    courses: [{ id: 100, title: 'Course A', order_index: 1 }, { id: 101, title: 'Course B', order_index: 2 }],
    // bd-hl4a4y — the training catalogue and who is assigned what (for each teacher's progress per training).
    trn: {
      assignments: [
        { user_id: 'u1', program_id: 'P1', is_active: true },
        { user_id: 'u1', program_id: 'P2', is_active: true },
        { user_id: 'u1', program_id: 'P0', is_active: false },
      ],
      scopes: [
        { program_id: 'P1', vendor_id: 'vN', level_ids: [1] },
        { program_id: 'P1', vendor_id: 'vS', level_ids: null },
        // several programmes take the union; a bigint[] reaches node as strings
        { program_id: 'P2', vendor_id: 'vN', level_ids: ['2'] },
        // a scope that lists only an inactive level: nothing of it to open, so no training
        { program_id: 'P2', vendor_id: 'vA', level_ids: [20] },
        { program_id: 'P2', vendor_id: 'vX', level_ids: null },
        // all levels of a training that has none yet: it stays, at 0 of 0
        { program_id: 'P2', vendor_id: 'vE', level_ids: [] },
        // an inactive assignment's programme shows nothing
        { program_id: 'P0', vendor_id: 'vZ', level_ids: null },
      ],
      vendors: [
        { id: 'vN', key: 'TALEEMABAD', name: 'NIETE', unlock_logic: 'chain', is_active: true },
        { id: 'vS', key: 'OXBRIDGE', name: 'Smart Schools', unlock_logic: 'all_modules', is_active: true },
        { id: 'vA', key: 'BEACONHOUSE', name: 'AI Pedagogy', unlock_logic: 'all_modules', is_active: true },
        { id: 'vX', key: 'OLD', name: 'Old Training', unlock_logic: 'chain', is_active: false },
        { id: 'vE', key: 'EMPTY', name: 'Empty Training', unlock_logic: 'chain', is_active: true },
        { id: 'vZ', key: 'ZED', name: 'Zed Training', unlock_logic: 'chain', is_active: true },
      ],
      levels: [
        { id: 1, vendor_id: 'vN', order_index: 0, is_active: true },
        { id: 2, vendor_id: 'vN', order_index: 1, is_active: true },
        { id: 3, vendor_id: 'vN', order_index: 2, is_active: false },
        { id: 10, vendor_id: 'vS', order_index: 0, is_active: true },
        { id: 20, vendor_id: 'vA', order_index: 0, is_active: false },
        { id: 30, vendor_id: 'vZ', order_index: 0, is_active: true },
      ],
      courses: [
        { id: 'c1', level_id: 1, is_active: true },
        { id: 'c2', level_id: 2, is_active: true },
        { id: 'c3', level_id: 2, is_active: false },
        { id: 'c10', level_id: 10, is_active: true },
        { id: 'c30', level_id: 30, is_active: true },
      ],
      modules: [
        { id: 1, course_id: 'c1', is_active: true }, { id: 2, course_id: 'c1', is_active: true },
        { id: 3, course_id: 'c2', is_active: true }, { id: 4, course_id: 'c2', is_active: true },
        { id: 5, course_id: 'c3', is_active: true }, { id: 6, course_id: 'c2', is_active: false },
        { id: 10, course_id: 'c10', is_active: true }, { id: 11, course_id: 'c10', is_active: true },
        { id: 30, course_id: 'c30', is_active: true },
      ],
      // UNIQUE (user_id, module_id); a part of an inactive course or an inactive part does not count
      progress: [
        { user_id: 'u1', module_id: 1 }, { user_id: 'u1', module_id: 3 }, { user_id: 'u1', module_id: 5 },
        { user_id: 'u1', module_id: 6 }, { user_id: 'u1', module_id: 10 }, { user_id: 'u1', module_id: 30 },
        { user_id: 'u2', module_id: 1 },
      ],
    },
    requests: [
      { id: 'r1', user_id: 'u1', created_at: pk('2026-10-26 16:00'), grade_code: 'grade_3', subject_code: 'math' },
      { id: 'r2', user_id: 'u1', created_at: pk('2026-10-27 16:00'), grade_code: 'grade_3', subject_code: 'math' },
      { id: 'r3', user_id: 'u1', created_at: pk('2026-10-27 17:00'), grade_code: 'grade_3', subject_code: 'math' },
      { id: 'r4', user_id: 'u1', created_at: pk('2026-10-28 16:00'), grade_code: 'grade_3', subject_code: 'english' },
    ],
    papers: [
      { id: 'p1', request_id: 'r1', attempt: 1, status: 'ready', edited_from: null, question_count: 10, total_marks: 20 },
      { id: 'p2', request_id: 'r2', attempt: 1, status: 'failed', edited_from: null },
      { id: 'p3', request_id: 'r3', attempt: 1, status: 'failed', edited_from: null },
      { id: 'p3e', request_id: 'r3', attempt: 1, status: 'ready', edited_from: 'p3' },
      { id: 'p4', request_id: 'r4', attempt: 1, status: 'failed', edited_from: null },
      { id: 'p4b', request_id: 'r4', attempt: 2, status: 'ready', edited_from: null, question_count: 8, total_marks: 16 },
    ],
    ab: [],
  };
}

// ── the fake database ─────────────────────────────────────────────────────────

const ms = (v) => Date.parse(v instanceof Date ? v.toISOString() : v);
const inWin = (at, lo, hi) => (!lo || ms(at) >= ms(lo)) && (!hi || ms(at) < ms(hi));
const rostered = (u) => !!u && ['teacher', 'principal'].includes(u.role) && u.is_test_user !== true && !u.deleted_at;
const DEAD = ['cancelled', 'abandoned', 'failed', 'test_cleanup'];

function fakeDb(t) {
  const user = (id) => t.users.find((u) => u.id === id);
  const coachSchoolIds = (coach) => {
    const ids = new Set();
    for (const ls of t.leaderSchools.filter((x) => x.leader_user_id === coach)) {
      for (const s of t.schools) if (ls.school_id === s.id || ls.school_ext_id === `niete:${s.emis}`) ids.add(s.id);
    }
    return ids;
  };
  const calls = [];
  const query = async (sql, params = []) => {
    const tag = (String(sql).match(/\/\* sc:([a-z-]+) \*\//) || [])[1];
    calls.push({ tag, sql, params });
    switch (tag) {
      case 'school': {
        const [coach, emis] = params;
        const rows = [];
        for (const ls of t.leaderSchools.filter((x) => x.leader_user_id === coach && (x.emis === emis || (!x.emis && x.school_ext_id === `niete:${emis}`)))) {
          for (const s of t.schools) if (ls.school_id === s.id || ls.school_ext_id === `niete:${s.emis}`) rows.push({ id: s.id, name: s.name, emis: s.emis, region: s.region, school_name: ls.school_name, school_type: s.school_type, source_system: s.source_system, reviewed_at: s.reviewed_at });
        }
        return { rows };
      }
      case 'roster':
        return { rows: t.users.filter((u) => params[0].includes(u.school_id) && rostered(u)) };
      // bd-33wxxi.2 — a principal's own school (users.school_id), and the roster a TEST principal reads (test accounts in).
      case 'principal-school': {
        const me = t.users.find((u) => u.id === params[0] && u.role === 'principal' && !u.deleted_at);
        const sch = me && t.schools.find((x) => x.id === me.school_id);
        // viewer_test as the SQL decides it (pinned by the SQL test below): her own flag, or her school's (bd-0r97p6)
        const viewerTest = me && (me.is_test_user === true || (/\bsch\.is_probable_test IS TRUE\b/.test(sql) && sch && sch.is_probable_test === true));
        return { rows: sch ? [{ id: sch.id, name: sch.name, emis: sch.emis, school_name: null, viewer_test: viewerTest }] : [] };
      }
      case 'roster-with-test':
        return { rows: t.users.filter((u) => params[0].includes(u.school_id) && ['teacher', 'principal'].includes(u.role) && !u.deleted_at) };
      case 'teacher': {
        const [coach, ext] = params;
        const ids = coachSchoolIds(coach);
        const u = t.users.find((x) => x.phone_number === ext && rostered(x) && ids.has(x.school_id));
        if (!u) return { rows: [] };
        const s = t.schools.find((x) => x.id === u.school_id);
        return { rows: [{ ...u, school_name: s.name, emis: s.emis, region: s.region }] };
      }
      case 'teacher-by-id': {
        const [coach, id] = params;
        const ids = coachSchoolIds(coach);
        const u = t.users.find((x) => x.id === id && rostered(x) && ids.has(x.school_id));
        if (!u) return { rows: [] };
        const s = t.schools.find((x) => x.id === u.school_id);
        return { rows: [{ ...u, school_name: s.name, emis: s.emis }] };
      }
      case 'lp': {
        const [ids, lo, hi] = params;
        return { rows: t.lessonPlans.filter((l) => ids.includes(l.user_id) && inWin(l.created_at, lo, hi)).map((l) => ({ ...l, at: l.created_at })) };
      }
      case 'opens': {
        const [ids, lo, hi] = params;
        return { rows: t.opens.filter((o) => ids.includes(o.user_id) && ['k5', 'g612'].includes(o.plan_kind) && o.source === 'viewer' && inWin(o.opened_at, lo, hi)).map((o) => ({ ...o, at: o.opened_at })) };
      }
      case 'sessions': {
        const [ids, lo, hi] = params;
        return {
          rows: t.sessions.filter((c) => ids.includes(c.user_id) && inWin(c.created_at, lo, hi)
            && (c.observation_type == null || c.observation_type === 'leader_observation')).map((c) => {
            const o = c.observer_user_id ? user(c.observer_user_id) : null;
            return {
              id: c.id, user_id: c.user_id, at: c.created_at, updated_at: c.updated_at || c.created_at, status: c.status,
              observation_type: c.observation_type || null, duplicate_of_session_id: c.duplicate_of_session_id || null,
              observer_user_id: c.observer_user_id || null, observer_name: o ? o.name : null, observer_role: o ? o.role : null, observer_test: !!(o && o.is_test_user),
            };
          }),
        };
      }
      case 'scores': {
        const rows = t.sessions.filter((c) => params[0].includes(c.id)).map((c) => {
          const a = c.analysis_data || {};
          const d = a.domains || {};
          const col = (k, f) => (d[k] && d[k][f] != null ? String(d[k][f]) : null);
          const out = { id: c.id, updated_at: c.updated_at || c.created_at, scores: a.scores || null, grade: a.grade == null ? null : String(a.grade), subject: a.subject || null, rubric: (a.observe2 && a.observe2.rubric) || null };
          for (const [k, key] of Object.entries({ b: 'lesson_plan_fidelity', c: 'high_leverage_practices', d: 'student_engagement', f: 'teacher_subject_knowledge' })) {
            out[`${k}_score`] = col(key, 'domain_score');
            out[`${k}_max`] = col(key, 'domain_max');
            out[`${k}_assessed`] = col(key, 'assessed');
          }
          return out;
        });
        return { rows };
      }
      case 'last-visit': {
        const out = new Map();
        for (const c of t.sessions) {
          if (!params[0].includes(c.user_id) || c.observation_type !== 'leader_observation' || DEAD.includes(c.status)) continue;
          if (c.observer_user_id === c.user_id) continue;
          if (/ou\.role IS DISTINCT FROM 'principal'/.test(sql) && (user(c.observer_user_id) || {}).role === 'principal') continue;
          if (!out.has(c.user_id) || ms(c.created_at) > ms(out.get(c.user_id))) out.set(c.user_id, c.created_at);
        }
        return { rows: [...out].map(([user_id, at]) => ({ user_id, at })) };
      }
      case 'training': {
        const [ids, lo, hi] = params;
        const first = new Map();
        for (const r of t.training) {
          if (!ids.includes(r.user_id) || !inWin(r.completed_at, lo, hi)) continue;
          // bd-17v39c.4.13 — modules completed: an active module of an active course only (the SQL joins both).
          const m = t.modules.find((x) => x.id === r.module_id && x.is_active);
          const c = m && t.courses.find((x) => x.id === m.course_id && x.is_active !== false);
          if (!c) continue;
          const k = `${r.user_id}|${r.module_id}`;
          if (!first.has(k) || ms(r.completed_at) < ms(first.get(k).at)) first.set(k, { user_id: r.user_id, module_id: r.module_id, at: r.completed_at });
        }
        return { rows: [...first.values()] };
      }
      case 'courses': {
        const [moduleIds, uid] = params;
        const courseIds = new Set(t.modules.filter((m) => moduleIds.map(Number).includes(m.id)).map((m) => m.course_id));
        return {
          rows: t.modules.filter((m) => courseIds.has(m.course_id) && m.is_active).map((m) => {
            const c = t.courses.find((x) => x.id === m.course_id);
            const done = t.training.filter((r) => r.user_id === uid && r.module_id === m.id).map((r) => r.completed_at).sort()[0] || null;
            return { module_id: m.id, module_title: m.title, module_order: m.order_index, course_id: c.id, course_title: c.title, course_order: c.order_index, done_at: done };
          }),
        };
      }
      case 'training-scopes': {
        const rows = [];
        for (const a of t.trn.assignments) {
          if (!params[0].includes(a.user_id) || !a.is_active) continue;
          for (const s of t.trn.scopes) if (s.program_id === a.program_id) rows.push({ user_id: a.user_id, vendor_id: s.vendor_id, level_ids: s.level_ids });
        }
        return { rows };
      }
      case 'training-levels': {
        const rows = [];
        for (const v of t.trn.vendors) {
          if (!params[0].includes(v.id) || !v.is_active) continue;
          const levels = t.trn.levels.filter((l) => l.vendor_id === v.id && l.is_active);
          const base = { vendor_id: v.id, vendor_key: v.key, vendor_name: v.name, unlock_logic: v.unlock_logic };
          if (!levels.length) rows.push({ ...base, level_id: null, order_index: null, parts: null });
          for (const l of levels) {
            const courses = t.trn.courses.filter((c) => c.level_id === l.id && c.is_active).map((c) => c.id);
            const parts = t.trn.modules.filter((m) => courses.includes(m.course_id) && m.is_active).length;
            // bigint ids reach node as strings
            rows.push({ ...base, level_id: String(l.id), order_index: l.order_index, parts: String(parts) });
          }
        }
        return { rows };
      }
      case 'training-done': {
        const per = new Map();
        for (const p of t.trn.progress) {
          if (!params[0].includes(p.user_id)) continue;
          const m = t.trn.modules.find((x) => x.id === p.module_id && x.is_active);
          const c = m && t.trn.courses.find((x) => x.id === m.course_id && x.is_active);
          if (!c) continue;
          const k = `${p.user_id}|${c.level_id}`;
          per.set(k, { user_id: p.user_id, level_id: String(c.level_id), done: ((per.get(k) || {}).done || 0) + 1 });
        }
        return { rows: [...per.values()] };
      }
      case 'papers': {
        const [ids, lo, hi] = params;
        const rows = [];
        for (const r of t.requests) {
          if (!ids.includes(r.user_id) || !inWin(r.created_at, lo, hi)) continue;
          const roots = t.papers.filter((p) => p.request_id === r.id && p.edited_from == null && p.status === 'ready').sort((a, b) => b.attempt - a.attempt);
          if (!roots.length) continue;
          rows.push({ id: r.id, user_id: r.user_id, at: r.created_at, grade_code: r.grade_code, subject_code: r.subject_code, questions: roots[0].question_count, marks: roots[0].total_marks });
        }
        return { rows };
      }
      case 'group': {
        const row = t.ab.find((x) => x.school_id === params[0]);
        return { rows: row ? [{ ab_group: row.ab_group }] : [] };
      }
      case 'actions':
        return {
          rows: t.sessions.filter((c) => params[0].includes(c.id)).map((c) => {
            const pa = c.prioritized_action || {};
            const a = c.analysis_data || {};
            // The SQL returns the thing to try only for a C or D school ($2), as the real read does.
            const thing = ['C', 'D'].includes(params[1]) && pa.thing_to_try ? pa.thing_to_try.text : null;
            return {
              id: c.id, action: pa.action == null ? null : pa.action, thing_text: thing,
              topic: a.topic == null ? null : a.topic, lesson_label: pa.lesson_label == null ? null : pa.lesson_label, framework: a.framework || null,
              focus_try: (a.focus_area && a.focus_area.try_this_tomorrow) || null,
            };
          }),
        };
      case 'session': {
        // Deliberately the whole row, transcript included: the service must not pass it on.
        const c = t.sessions.find((x) => x.id === params[0]);
        if (!c) return { rows: [] };
        const o = c.observer_user_id ? user(c.observer_user_id) : null;
        return { rows: [{ ...c, observation_type: c.observation_type || null, observer_user_id: c.observer_user_id || null, observer_name: o ? o.name : null, observer_test: !!(o && o.is_test_user) }] };
      }
      case 'domains':
        return {
          rows: t.sessions.filter((c) => params[0].includes(c.id)).map((c) => {
            const a = c.analysis_data || {};
            return { id: c.id, domains: a.domains || null, has_plan: a.scores && a.scores.has_lesson_plan != null ? a.scores.has_lesson_plan : null, lp_fidelity: a.lp_fidelity || null };
          }),
        };
      // principals_visible_regions: the observations principals made of these schools' people, as the SQL narrows them.
      case 'principal-observations': {
        const [schoolIds, lo, hi] = params;
        return {
          rows: t.sessions.filter((c) => {
            const u = user(c.user_id);
            const o = c.observer_user_id && user(c.observer_user_id);
            return c.observation_type === 'leader_observation' && !DEAD.includes(c.status) && rostered(u) && schoolIds.includes(u.school_id)
              && o && o.role === 'principal' && o.is_test_user !== true && o.id !== u.id && inWin(c.created_at, lo, hi);
          }).map((c) => {
            const u = user(c.user_id);
            return { id: c.id, user_id: u.id, at: c.created_at, status: c.status, name: u.name, phone_number: u.phone_number, role: u.role, observer_name: user(c.observer_user_id).name };
          }),
        };
      }
      // Who to coach first: the last DC report of teachers with none in the period (none of these tests has one).
      case 'last-dc':
        return { rows: [] };
      default:
        throw new Error(`untagged or unknown read: ${String(sql).slice(0, 80)}`);
    }
  };
  query.calls = calls;
  return query;
}

let tables;
let db;

/**
 * bd-hl4a4y — Teacher One's trainings, as GET /training/vendors counts them for her: the levels her ACTIVE programmes
 * show (P1 NIETE level 1 + P2 NIETE level 2; Smart Schools all), their active parts and the ones she finished.
 * Not AI Pedagogy (its scope lists only an inactive level), not Old Training (inactive), not Zed (inactive assignment);
 * Empty Training stays at 0 of 0 (all levels, none yet). By name, as that endpoint sorts them.
 */
const U1_TRAININGS = [
  { vendor_key: 'EMPTY', vendor_name: 'Empty Training', module_count: 0, completed_module_count: 0 },
  { vendor_key: 'TALEEMABAD', vendor_name: 'NIETE', module_count: 4, completed_module_count: 2 },
  { vendor_key: 'OXBRIDGE', vendor_name: 'Smart Schools', module_count: 2, completed_module_count: 1 },
];
const opts = (period = 'week') => ({ period, today: TODAY, memo: Card.createMemo() });
beforeEach(() => {
  tables = baseTables();
  db = fakeDb(tables);
});

// ── the counting definitions ─────────────────────────────────────────────────

describe('lesson plans: the RDF lp_use, a same-day repeat of one plan counted once', () => {
  test('per teacher-day: WhatsApp plans deduped by plan; an app plan only on a day with no WhatsApp row', () => {
    const rows = [
      { id: 'a', user_id: 'u', at: pk('2026-10-26 09:00'), surface: null, lesson_id: 'X' },
      { id: 'b', user_id: 'u', at: pk('2026-10-26 09:05'), surface: null, lesson_id: 'X' },
      { id: 'c', user_id: 'u', at: pk('2026-10-26 10:00'), surface: null, lesson_id: null },
      { id: 'd', user_id: 'u', at: pk('2026-10-26 10:00'), surface: null, lesson_id: null },
      { id: 'e', user_id: 'u', at: pk('2026-10-27 08:00'), surface: 'app', lesson_id: 'Z' },
    ];
    const opens = [
      { id: 'o1', user_id: 'u', at: pk('2026-10-26 11:00'), plan_ref: 'W' },
      { id: 'o2', user_id: 'u', at: pk('2026-10-27 08:01'), plan_ref: 'Z' },
      { id: 'o3', user_id: 'u', at: pk('2026-10-27 09:00'), plan_ref: 'Y' },
    ];
    const plans = Card.lessonPlansOf(rows, opens);
    const byDay = plans.reduce((m, p) => ({ ...m, [p.day]: (m[p.day] || 0) + 1 }), {});
    expect(byDay).toEqual({ '2026-10-26': 3, '2026-10-27': 2 });
    expect(plans.find((p) => p.day === '2026-10-27' && p.ref === 'Z').id).toBe('e');
  });

  // A teacher who reads her plan in the app is a teacher who used NIETE, in any grade: a Grade 6-12 viewer open
  // ('g612') counts like a K-5 one, with its grade read from the plan key.
  const GRADE_OPENS = [];
  for (let g = 1; g <= 5; g += 1) {
    GRADE_OPENS.push([g, 'k5', `grade_${g}_math_ch1_seg1`, 'ICT K-5 catalogue id']);
    GRADE_OPENS.push([g, 'k5', `gb_g${g}_english_ch1_seg1`, 'GB K-5 catalogue id']);
  }
  for (let g = 6; g <= 10; g += 1) {
    GRADE_OPENS.push([g, 'g612', `grade_${g}_mathematics.c05.p071-073`, 'ICT 6-12 segment id']);
    GRADE_OPENS.push([g, 'g612', `nbf_snc_grade_${g}_maths.c04.s002`, 'curriculum 6-12 segment id']);
  }
  test.each(GRADE_OPENS)('Grade %i: a %s viewer open of %s (%s) counts once, in its own grade', (grade, kind, ref) => {
    const plans = Card.lessonPlansOf([], [{ id: 'o', user_id: 'u', at: pk('2026-10-27 09:00'), plan_ref: ref, plan_kind: kind }]);
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ userId: 'u', day: '2026-10-27', ref, grade: String(grade) });
  });

  test('an open with no plan_kind is read as K-5, as before; a 6-12 key under k5 is not a plan', () => {
    const k5 = Card.lessonPlansOf([], [{ id: 'a', user_id: 'u', at: pk('2026-10-27 09:00'), plan_ref: 'grade_3_math_ch1_seg1' }]);
    expect(k5).toHaveLength(1);
    expect(k5[0].grade).toBe('3');
    const wrongLane = Card.lessonPlansOf([], [{ id: 'b', user_id: 'u', at: pk('2026-10-27 09:00'), plan_ref: 'grade_8_mathematics.c05.p071-073', plan_kind: 'k5' }]);
    expect(wrongLane[0].grade).toBeNull();
  });

  test('a 6-12 open and a K-5 open on one day are two plans; the same 6-12 plan opened twice that day is one', () => {
    const plans = Card.lessonPlansOf([], [
      { id: '1', user_id: 'u', at: pk('2026-10-27 09:00'), plan_ref: 'grade_8_mathematics.c05.p071-073', plan_kind: 'g612' },
      { id: '2', user_id: 'u', at: pk('2026-10-27 09:30'), plan_ref: 'grade_8_mathematics.c05.p071-073', plan_kind: 'g612' },
      { id: '3', user_id: 'u', at: pk('2026-10-27 10:00'), plan_ref: 'grade_3_math_ch1_seg1', plan_kind: 'k5' },
    ]);
    expect(plans.map((p) => p.grade).sort()).toEqual(['3', '8']);
  });

  // Review of #4906 (bd-17v39c.4.18). On prod about 200 'g612' viewer opens carry a K-5 catalogue id
  // (grade_7_english_ch3_seg2) rather than a segment id: they count, and the grade comes from the id they carry.
  test('a g612 open that carries a K-5 catalogue id counts, in the grade its id names', () => {
    const plans = Card.lessonPlansOf([], [{ id: 'o', user_id: 'u', at: pk('2026-10-27 09:00'), plan_ref: 'grade_7_english_ch3_seg2', plan_kind: 'g612' }]);
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ grade: '7', subject: 'English' });
  });

  // A 6-12 segment id's subject is the corpus slug, medium and all (pak_studies_urdu). The list's grade·subject tile
  // reads a NAME by pattern, so the raw slug drew Pakistan Studies as "Urdu" or "Eng". A g612 open's subject is the
  // dashboard's one subject vocabulary's name for it. K-5 opens keep the catalogue token they always had.
  test.each([
    ['grade_9_pak_studies_urdu.c03.p041-042', '9', 'Pakistan Studies'],
    ['grade_10_pak_studies_english.c01.p001-002', '10', 'Pakistan Studies'],
    ['grade_8_mathematics.c05.p071-073', '8', 'Mathematics'],
    ['grade_7_general_science.c02.p020-021', '7', 'General Science'],
    ['grade_9_10_chemistry_experiment.c01.s001', '9', 'Chemistry Experiment'],
    ['nbf_snc_grade_4_urdu.c09.s001', '4', 'Urdu'],
  ])('a g612 open of %s reads Grade %s, %s', (ref, grade, subject) => {
    const [p] = Card.lessonPlansOf([], [{ id: 'o', user_id: 'u', at: pk('2026-10-27 09:00'), plan_ref: ref, plan_kind: 'g612' }]);
    expect(p).toMatchObject({ grade, subject });
  });

  test('a K-5 open keeps its catalogue subject token, as before', () => {
    const [p] = Card.lessonPlansOf([], [{ id: 'o', user_id: 'u', at: pk('2026-10-27 09:00'), plan_ref: 'grade_4_social_studies_en_ch5_seg2', plan_kind: 'k5' }]);
    expect(p).toMatchObject({ grade: '4', subject: 'social_studies_en' });
  });

  test('the school card counts 6: five for her (2 Mon, 2 Tue, 1 Wed), one typed plan for another; test accounts out', async () => {
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    const lp = out.tiles.find((t) => t.feature === 'lp');
    expect(lp).toMatchObject({ total: 6, makers: 2, perDay: 2, series: [2, 3, 1, 0, 0] });
    const t1 = out.teachers.find((t) => t.teacherExtId === PHONE.t1);
    expect(t1.counts.lp).toBe(5);
  });
});

describe('DC observations: completed, scored, not a repeat send', () => {
  test('isDcObservation', () => {
    expect(Card.isDcObservation({ observation_type: null, status: 'completed', duplicate_of_session_id: null }, 60)).toBe(true);
    expect(Card.isDcObservation({ observation_type: null, status: 'completed', duplicate_of_session_id: 'x' }, 60)).toBe(false);
    expect(Card.isDcObservation({ observation_type: null, status: 'processing' }, 60)).toBe(false);
    expect(Card.isDcObservation({ observation_type: null, status: 'completed' }, null)).toBe(false);
    expect(Card.isDcObservation({ observation_type: 'leader_observation', status: 'completed' }, 60)).toBe(false);
  });

  test('her week: d1 (Mon) and d5 (Wed); the repeat, the unfinished and the unscored are out', async () => {
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.tiles.find((t) => t.feature === 'dc')).toMatchObject({ total: 2, makers: 1, series: [1, 0, 1, 0, 0] });
  });
});

describe('coach observations: a recorded visit, any coach, not failed or cancelled', () => {
  test('isCoachObservation', () => {
    const v = { observation_type: 'leader_observation', status: 'awaiting_observer_review', user_id: 'u', observer_user_id: 'c' };
    expect(Card.isCoachObservation(v)).toBe(true);
    for (const status of ['failed', 'cancelled', 'abandoned', 'test_cleanup']) expect(Card.isCoachObservation({ ...v, status })).toBe(false);
    expect(Card.isCoachObservation({ ...v, observer_user_id: 'u' })).toBe(false);
    expect(Card.isCoachObservation({ ...v, observer_test: true })).toBe(false);
    expect(Card.isCoachObservation({ ...v, observation_type: null })).toBe(false);
  });

  test('3 visits for her; the trend uses only reviewed field-form-free (FICO) visits', async () => {
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.coachObservations.count).toBe(3);
    expect(out.coachObservations.teachers).toEqual([
      { teacherExtId: PHONE.t1, name: 'Teacher One', count: 3, points: [{ date: '2026-10-26', score: 50 }], latest: 50, change: null },
    ]);
  });

  test('change is latest minus first over the period', async () => {
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts('month'));
    const t1 = out.coachObservations.teachers[0];
    expect(t1.points.map((p) => p.score)).toEqual([40, 50]);
    expect(t1).toMatchObject({ latest: 50, change: 10, count: 4 });
  });
});

describe('training parts: distinct modules finished in the period', () => {
  test('module 11 twice is one part, on its first day', async () => {
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.tiles.find((t) => t.feature === 'training')).toMatchObject({ total: 2, makers: 1, series: [1, 0, 1, 0, 0] });
  });
});

describe('papers: requests that reached a ready root paper, a retry once', () => {
  test('r1 and r4 count; a failed request and one whose only ready paper is an edit do not', async () => {
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.tiles.find((t) => t.feature === 'papers')).toMatchObject({ total: 2, makers: 1, series: [1, 0, 1, 0, 0] });
  });
});

describe('contribution % and the star', () => {
  test('her four counts over the school total, rounded; null when she has none', () => {
    expect(Card.contributionPct(11, 12)).toBe(92);
    expect(Card.contributionPct(1, 12)).toBe(8);
    expect(Card.contributionPct(0, 12)).toBeNull();
    expect(Card.contributionPct(0, 0)).toBeNull();
  });

  test('the top two totals above 0 are starred; a tie for second place shares it', () => {
    const t = (total) => ({ total });
    expect(Card.starsOf([t(10), t(8), t(8), t(5), t(0)])).toEqual([true, true, true, false, false]);
    expect(Card.starsOf([t(3), t(0), t(0)])).toEqual([true, false, false]);
    expect(Card.starsOf([t(0), t(0)])).toEqual([false, false]);
  });

  // bd-17v39c.4.15 — the principal is not a teacher row (option A: the header chip instead).
  test('on the card: sorted by total, teachers only', async () => {
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.teachers.map((t) => [t.name, t.total, t.contributionPct, t.star])).toEqual([
      ['Teacher One', 11, 92, true],
      ['Teacher Two', 1, 8, true],
    ]);
    expect(out.teachers[0]).toMatchObject({ counts: { lp: 5, dc: 2, training: 2, papers: 2 }, lastVisitDaysAgo: 0 });
    expect(out.teachers[1].lastVisitDaysAgo).toBeNull();
  });
});

describe('the school card', () => {
  test('one school, its roster (test accounts out), its principal apart, last visit and the period', async () => {
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    // bd-17v39c.4.15 — two teachers; the principal is named apart; Manage's roster is everyone it acts on (3).
    expect(out.school).toEqual({
      emis: '901', name: 'School One', teachers: 2, roster: 3,
      principals: [{ teacherExtId: PHONE.p1, name: 'Principal One' }], lastVisitDaysAgo: 0,
    });
    expect(out.period).toMatchObject({ key: 'week', from: '2026-10-26', to: '2026-10-28', schoolDaysSoFar: 3 });
    expect(out.tiles.map((t) => t.feature)).toEqual(['lp', 'dc', 'training', 'papers']);
  });

  test('ONE school is read: every per-teacher read names only that school\'s teachers', async () => {
    await Card.getSchoolCard(db, 'coach-1', '901', opts());
    for (const c of db.calls.filter((x) => ['lp', 'opens', 'sessions', 'training', 'papers'].includes(x.tag))) {
      expect([...c.params[0]].sort()).toEqual(['u1', 'u2']);
    }
    // the school's last visit is any visit to it, the principal's class too
    for (const c of db.calls.filter((x) => x.tag === 'last-visit')) expect([...c.params[0]].sort()).toEqual(['u1', 'u2', 'up']);
  });

  test('today: totals and makers only, no rate', async () => {
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts('today'));
    expect(out.period.buckets).toEqual([]);
    const lp = out.tiles.find((t) => t.feature === 'lp');
    expect(lp).toMatchObject({ total: 1, makers: 1, perDay: null, series: [] });
  });

  test('another coach\'s school is null (the route answers 404)', async () => {
    expect(await Card.getSchoolCard(db, 'coach-1', '902', opts())).toBeNull();
    expect(await Card.getSchoolCard(db, 'coach-1', 'nope', opts())).toBeNull();
  });
});

describe('the feature grid', () => {
  test('one row per teacher, a School row, sorted by total; zero rows last', async () => {
    const out = await Card.getSchoolFeature(db, 'coach-1', '901', 'lp', opts());
    expect(out.feature).toBe('lp');
    expect(out.rows).toEqual([
      { teacherExtId: PHONE.t1, name: 'Teacher One', cells: [2, 2, 1, 0, 0], total: 5 },
      { teacherExtId: PHONE.t2, name: 'Teacher Two', cells: [0, 1, 0, 0, 0], total: 1 },
    ]);
    expect(out.school).toEqual([2, 3, 1, 0, 0]);
    expect(out.total).toBe(6);
  });

  // bd-hl4a4y (operator, 31 Oct: "show the progress of all the trainings ... instead of parts"): Training by teacher is
  // each teacher's trainings as her own Training page counts them, not parts per day.
  test('training: a row per teacher with each of her trainings, its parts done of its parts; teachers with none last', async () => {
    const out = await Card.getSchoolFeature(db, 'coach-1', '901', 'training', opts());
    // bd-17v39c.4.13 adds the period's modules completed (asserted in its own block below).
    expect(out.feature).toBe('training');
    expect(out.rows.map((r) => ({ teacherExtId: r.teacherExtId, name: r.name, vendors: r.vendors }))).toEqual([
      { teacherExtId: PHONE.t1, name: 'Teacher One', vendors: U1_TRAININGS },
      { teacherExtId: PHONE.t2, name: 'Teacher Two', vendors: [] },
    ]);
  });

  test('an unknown feature or another coach\'s school is null', async () => {
    expect(await Card.getSchoolFeature(db, 'coach-1', '901', 'coach', opts())).toBeNull();
    expect(await Card.getSchoolFeature(db, 'coach-1', '902', 'lp', opts())).toBeNull();
  });
});

describe('the teacher card', () => {
  test('her tiles, days with use, and the Coaching summary and chart (no separate DC, coach or score tiles)', async () => {
    const out = await Card.getTeacherCard(db, 'coach-1', PHONE.t1, opts());
    expect(out.teacher).toEqual({ teacherExtId: PHONE.t1, name: 'Teacher One', school: 'School One (register)', emis: '901', isPrincipal: false, levels: [] });
    expect(out.tiles.lp).toEqual({ count: 5, series: [2, 2, 1, 0, 0] });
    expect(out.tiles.papers).toEqual({ count: 2, series: [1, 0, 1, 0, 0] });
    expect(out.tiles.training).toMatchObject({ parts: 2, courses: 1, series: [1, 0, 1, 0, 0] });
    // the days she used NIETE (the dots), as dates; and which instruments made each day, and days per instrument
    // (bd-dgfkgs.4, operator 30 Oct: "8/21 isn't clear instrument by instrument"). A coach visit is not her use.
    expect(out.tiles.days).toEqual({
      withUse: 3, schoolDays: 3, used: ['2026-10-26', '2026-10-27', '2026-10-28'],
      uses: [
        { day: '2026-10-26', features: ['lp', 'dc', 'training', 'papers'] },
        { day: '2026-10-27', features: ['lp'] },
        { day: '2026-10-28', features: ['lp', 'dc', 'training', 'papers'] },
      ],
      perFeature: { lp: 3, dc: 2, training: 2, papers: 2 },
    });
    expect(Object.keys(out.tiles).sort()).toEqual(['days', 'lp', 'papers', 'training']);
    expect(out.summary).toEqual({
      dc: { count: 2, avg: 65, prevAvg: 50 },
      // h1 reviewed (50), h2 not reviewed yet, h4 on the field form: three visits, one score
      coach: { count: 3, avg: 50, prevAvg: null },
    });
    expect(out.chart).toEqual([
      { kind: 'dc', id: 'd1', date: '2026-10-26', score: 60 },
      { kind: 'coach', id: 'h1', date: '2026-10-26', score: 50 },
      { kind: 'dc', id: 'd5', date: '2026-10-28', score: 70 },
    ]);
  });

  test('a teacher outside her patch, a test account and an unknown number are null', async () => {
    expect(await Card.getTeacherCard(db, 'coach-1', PHONE.t3, opts())).toBeNull();
    expect(await Card.getTeacherCard(db, 'coach-1', PHONE.tt, opts())).toBeNull();
    expect(await Card.getTeacherCard(db, 'coach-1', ph(9999), opts())).toBeNull();
  });
});

describe('her lists', () => {
  test('DC observations and coach visits are not lists of their own any more (they are the Coaching page): null', async () => {
    expect(Card.ITEM_FEATURES).toEqual(['lp', 'papers', 'training']);
    expect(await Card.getTeacherItems(db, 'coach-1', PHONE.t1, 'dc', opts())).toBeNull();
    expect(await Card.getTeacherItems(db, 'coach-1', PHONE.t1, 'coach', opts())).toBeNull();
  });

  test('lp: one row per counted plan, newest first', async () => {
    const out = await Card.getTeacherItems(db, 'coach-1', PHONE.t1, 'lp', opts());
    expect(out.items).toHaveLength(5);
    expect(out.items[0]).toEqual({ id: 'l5', date: '2026-10-28', grade: '3', subject: 'math', title: 'Lesson X' });
    expect(out.items.map((i) => i.id)).toContain('open:o2');
    expect(out.items.find((i) => i.id === 'open:o2')).toMatchObject({ grade: '2', subject: 'urdu', title: null, date: '2026-10-27' });
  });

  test('papers: questions and marks of the ready root paper', async () => {
    const out = await Card.getTeacherItems(db, 'coach-1', PHONE.t1, 'papers', opts());
    // bd-u1laoy (operator 30 Oct: the tile was black with an underscore): the grade as its number and the subject by its
    // printable name, as the lesson plans list sends them, never the raw grade_code / subject_code
    expect(out.items).toEqual([
      { id: 'r4', date: '2026-10-28', grade: '3', subject: 'English', questions: 8, marks: 16 },
      // a code the vocabulary does not know keeps its own word
      { id: 'r1', date: '2026-10-26', grade: '3', subject: 'math', questions: 10, marks: 20 },
    ]);
  });

  test('papers: production codes (grade_5, maths, social_studies) reach the page as a grade and a subject name', async () => {
    const reqs = tables.requests;
    const r4 = reqs.find((r) => r.id === 'r4');
    Object.assign(r4, { grade_code: 'grade_5', subject_code: 'social_studies' });
    const r1 = reqs.find((r) => r.id === 'r1');
    Object.assign(r1, { grade_code: 'grade_2', subject_code: 'maths' });
    const out = await Card.getTeacherItems(db, 'coach-1', PHONE.t1, 'papers', opts());
    expect(out.items.map((p) => [p.grade, p.subject])).toEqual([['5', 'Social Studies'], ['2', 'Maths']]);
  });

  // bd-hl4a4y: her Training page is her trainings, each with the numbers her own Training page shows (the same
  // counts, and the bot's level states for "Level N of M"); no courses, no parts.
  test('training: her trainings and their levels, with the level states the bot gives her own page', async () => {
    const levelStates = jest.fn(async () => [
      { id: 1, state: 'certified', courses_total: 1, courses_completed: 1 },
      { id: 2, state: 'in_progress', courses_total: 1, courses_completed: 0 },
    ]);
    const out = await Card.getTeacherItems(db, 'coach-1', PHONE.t1, 'training', { ...opts(), levelStates });
    expect(levelStates).toHaveBeenCalledWith('u1');
    expect(out.vendors).toEqual(U1_TRAININGS);
    expect(out.levels).toEqual([
      { id: 1, vendor_key: 'TALEEMABAD', order_index: 0, unlock_logic: 'chain', state: 'certified', courses_total: 1, courses_completed: 1 },
      { id: 2, vendor_key: 'TALEEMABAD', order_index: 1, unlock_logic: 'chain', state: 'in_progress', courses_total: 1, courses_completed: 0 },
      // a level the bot does not name reads as not started, as on her own page
      { id: 10, vendor_key: 'OXBRIDGE', order_index: 0, unlock_logic: 'all_modules', state: 'not_started', courses_total: 0, courses_completed: 0 },
    ]);
    expect(out).not.toHaveProperty('courses');
  });

  test('training: when the bot cannot say her levels, her progress still shows and the levels are null', async () => {
    const out = await Card.getTeacherItems(db, 'coach-1', PHONE.t1, 'training', { ...opts(), levelStates: async () => { throw new Error('bot down'); } });
    expect(out.vendors).toEqual(U1_TRAININGS);
    expect(out.levels).toBeNull();
  });

  test('training: a teacher with no programme has no trainings, and the bot is not asked', async () => {
    const levelStates = jest.fn();
    const out = await Card.getTeacherItems(db, 'coach-1', PHONE.t2, 'training', { ...opts(), levelStates });
    expect(out.vendors).toEqual([]);
    expect(out.levels).toEqual([]);
    expect(levelStates).not.toHaveBeenCalled();
  });

  test('an unknown feature, or a teacher outside her patch, is null', async () => {
    expect(await Card.getTeacherItems(db, 'coach-1', PHONE.t1, 'transcript', opts())).toBeNull();
    expect(await Card.getTeacherItems(db, 'coach-1', PHONE.t3, 'lp', opts())).toBeNull();
  });
});

// ── the v10 rule ─────────────────────────────────────────────────────────────

describe('the next step she was shown (v10 A/B)', () => {
  test('C and D: the one thing to try when it has words; otherwise, and for A, B and undrawn, the report action', () => {
    const pa = { action: 'Do the action', thing_to_try: { text: 'Try the move' } };
    expect(Card.nextStepShown(pa, 'C')).toBe('Try the move');
    expect(Card.nextStepShown(pa, 'D')).toBe('Try the move');
    expect(Card.nextStepShown(pa, 'A')).toBe('Do the action');
    expect(Card.nextStepShown(pa, 'B')).toBe('Do the action');
    expect(Card.nextStepShown(pa, null)).toBe('Do the action');
    expect(Card.nextStepShown({ action: 'Do the action', thing_to_try: { text: '  ' } }, 'C')).toBe('Do the action');
    expect(Card.nextStepShown({ action: 'Do the action', thing_to_try: { text: null } }, 'D')).toBe('Do the action');
    expect(Card.nextStepShown({ thing_to_try: { text: 'Try' } }, 'A')).toBeNull();
    expect(Card.nextStepShown(null, 'C')).toBeNull();
  });

  test.each([['A'], ['B'], [null]])('a group %s school: the DC report and her scores never carry the thing to try', async (group) => {
    if (group) tables.ab.push({ school_id: 's1', ab_group: group });
    const scores = await Card.getTeacherScores(db, 'coach-1', PHONE.t1, 'dc', opts());
    const session = await Card.getSession(db, 'coach-1', 'd1', opts());
    expect(session.nextStep).toBe('ACTION-d1 next class');
    expect(JSON.stringify([scores, session])).not.toMatch(/TRY-/);
  });

  // bd-ra8xu.43 (operator 11 Nov ~18:15/18:45): every observation names the rubric it was scored with, from what was
  // stored: framework + version only.
  test('the coach view of a session carries its stored rubric', async () => {
    const session = await Card.getSession(db, 'coach-1', 'd1', opts());
    expect(session.rubric).toMatch(/^FICO V[34]$/);
  });

  test('a group C school: the thing to try where it has words, the action where it has none', async () => {
    tables.ab.push({ school_id: 's1', ab_group: 'C' });
    expect((await Card.getSession(db, 'coach-1', 'd5', opts())).nextStep).toBe('ACTION-d5');
    expect((await Card.getSession(db, 'coach-1', 'd1', opts())).nextStep).toBe('TRY-d1 the exit ticket');
  });

  test('a group read that fails (no table) is an undrawn school: the action, and the failure is logged', async () => {
    tables.ab.push({ school_id: 's1', ab_group: 'C' });
    const failing = async (sql, params) => {
      if (/sc:group/.test(sql)) throw new Error('relation "niete_coaching_ab_assignment" does not exist');
      return db(sql, params);
    };
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const out = await Card.getSession(failing, 'coach-1', 'd1', opts());
      expect(out.nextStep).toBe('ACTION-d1 next class');
      expect(errors).toHaveBeenCalled();
    } finally {
      errors.mockRestore();
    }
  });

  test('the group is read for HER school', async () => {
    tables.ab.push({ school_id: 's2', ab_group: 'D' });
    await Card.getSession(db, 'coach-1', 'd1', opts());
    const g = db.calls.find((c) => c.tag === 'group');
    expect(g.params).toEqual(['s1']);
  });
});

describe('a report\'s title: its topic, else its lesson label unless that is the framework placeholder, else null', () => {
  test('reportTitleOf', () => {
    // analysis_data.topic is on almost every report: it wins
    expect(Card.reportTitleOf('Types of Fractions', 'Fractions · Halves', 'fico')).toBe('Types of Fractions');
    expect(Card.reportTitleOf('  Unitary Method ', 'FICO', 'fico')).toBe('Unitary Method');
    // no topic: the commitment card's lesson label, when the model wrote one
    expect(Card.reportTitleOf(null, 'Fractions · Halves', 'fico')).toBe('Fractions · Halves');
    expect(Card.reportTitleOf('', '  ریاضی · کسور ', 'fico')).toBe('ریاضی · کسور');
    // its fallback paths write the framework's name, upper-cased: no title
    expect(Card.reportTitleOf(null, 'FICO', 'fico')).toBeNull();
    expect(Card.reportTitleOf(null, 'fico', null)).toBeNull();
    expect(Card.reportTitleOf(null, 'FICO_V3', 'fico_v3')).toBeNull();
    expect(Card.reportTitleOf('FICO', null, 'fico')).toBeNull();
    expect(Card.reportTitleOf('   ', '   ', 'fico')).toBeNull();
    expect(Card.reportTitleOf(undefined, undefined, undefined)).toBeNull();
  });
});

describe('option A is dropped: no Coaching list endpoint', () => {
  test('getTeacherCoaching and her coaching reports are gone', () => {
    expect(Card.getTeacherCoaching).toBeUndefined();
    expect(Card.getTeacherReports).toBeUndefined();
    expect(Card.SQL.strengths).toBeUndefined();
  });
});

// ── the DC report ────────────────────────────────────────────────────────────

describe('the DC report, coach view', () => {
  test('stored scores, every practice in framework order with the session\'s own scale, plan steps, her reflection', async () => {
    const out = await Card.getSession(db, 'coach-1', 'd1', opts());
    expect(out).toMatchObject({
      teacher: { teacherExtId: PHONE.t1, name: 'Teacher One' },
      date: '2026-10-26', grade: '3', subject: 'math', overall: 60,
      whatWentWell: ['Clear learning goal', 'Good examples'],
      reflection: [{ question: 'What went well?', answer: 'The pairs talked.' }],
    });
    expect(out.sections).toEqual([
      { code: 'B', name: 'Lesson Plan Fidelity', pct: null },
      { code: 'C', name: 'High-Leverage Practices', pct: 63 },
      { code: 'D', name: 'Student Engagement', pct: 75 },
      { code: 'F', name: 'Teacher Subject Knowledge', pct: 75 },
    ]);
    // bd-dgfkgs.3: Lesson Plan Fidelity is the plan steps (lpSteps), never the old B1-B10 practices
    expect(out.practices.map((p) => p.id)).toEqual(['C1', 'C2', 'C10', 'D1', 'F1', 'F5']);
    expect(out.practices.find((p) => p.id === 'C2')).toEqual({ id: 'C2', name: 'Practice C2', section: 'C', score: 2, scaleMax: 4 });
    expect(out.practices.find((p) => p.id === 'F5').score).toBeNull();
    expect(out.lpSteps).toEqual([
      { step: 'Opening', verdict: 'executed', text: 'Warm up', mustHappen: true },
      { step: 'Check', verdict: 'not_done', text: 'Exit ticket', mustHappen: true },
    ]);
  });

  test('no plan checked: lpSteps is null', async () => {
    tables.sessions.find((s) => s.id === 'd1').analysis_data.lp_fidelity = { status: 'lp_absent' };
    expect((await Card.getSession(db, 'coach-1', 'd1', opts())).lpSteps).toBeNull();
  });

  test('B\'s figure is the share of plan steps followed, even where the old B section was assessed (bd-dgfkgs.3)', async () => {
    const a = tables.sessions.find((s) => s.id === 'd1').analysis_data;
    a.lp_fidelity.fidelity_pct = 75;
    a.domains.lesson_plan_fidelity.assessed = true;
    a.scores.has_lesson_plan = true;
    const out = await Card.getSession(db, 'coach-1', 'd1', opts());
    expect(out.sections[0]).toEqual({ code: 'B', name: 'Lesson Plan Fidelity', pct: 75 });
    expect(out.practices.some((p) => p.section === 'B')).toBe(false);
  });

  test('no transcript: the row carries one, the answer never does', async () => {
    const out = await Card.getSession(db, 'coach-1', 'd1', opts());
    const json = JSON.stringify(out);
    expect(json).not.toMatch(/TRANSCRIPT/);
    expect(json).not.toMatch(/transcript/i);
  });

  test('a session of a teacher outside her patch and an unknown id are null', async () => {
    expect(await Card.getSession(db, 'coach-1', 'x1', opts())).toBeNull();
    expect(await Card.getSession(db, 'coach-1', '00000000-0000-4000-8000-000000000000', opts())).toBeNull();
  });

  test('a DC report says it is one (kind dc, no coach)', async () => {
    expect(await Card.getSession(db, 'coach-1', 'd1', opts())).toMatchObject({ kind: 'dc', coachName: null, form: null, reviewed: true });
  });

  test('a repeat send opens the report it repeats', async () => {
    const out = await Card.getSession(db, 'coach-1', 'd2', opts());
    expect(out).toMatchObject({ sessionId: 'd1', overall: 60 });
  });
});

// ── the coach's report of a coach observation ────────────────────────────────

describe('a coach observation opens in the same report view', () => {
  test('a reviewed visit: its coach, its scores, the step agreed; no v10 thing to try, no transcript', async () => {
    tables.ab.push({ school_id: 's1', ab_group: 'C' });
    const out = await Card.getSession(db, 'coach-1', 'h1', opts());
    expect(out).toMatchObject({
      sessionId: 'h1', kind: 'coach', coachName: 'Coach One', form: 'v3', reviewed: true,
      teacher: { teacherExtId: PHONE.t1, name: 'Teacher One' },
      date: '2026-10-26', grade: '3', subject: 'math', overall: 50, nextStep: 'STEP-h1 agreed',
    });
    expect(out.sections.find((x) => x.code === 'C').pct).toBe(63);
    expect(out.practices.find((p) => p.id === 'C2')).toMatchObject({ score: 2, scaleMax: 4 });
    expect(JSON.stringify(out)).not.toMatch(/TRANSCRIPT|transcript/);
  });

  test('a visit another coach recorded opens too (any coach, as the counts)', async () => {
    expect(await Card.getSession(db, 'coach-1', 'h2', opts())).toMatchObject({ kind: 'coach', coachName: 'Coach Two' });
  });

  test('not reviewed yet: no score anywhere until the coach reviews it', async () => {
    const out = await Card.getSession(db, 'coach-1', 'h2', opts());
    expect(out).toMatchObject({ reviewed: false, overall: null });
    expect(out.sections.every((x) => x.pct === null)).toBe(true);
    expect(out.practices.every((p) => p.score === null)).toBe(true);
  });

  test('the field form: opens, marked observe2', async () => {
    expect(await Card.getSession(db, 'coach-1', 'h4', opts())).toMatchObject({ kind: 'coach', form: 'observe2', reviewed: true });
  });

  test('a visit that did not happen, one by a test account, and another coach\'s teacher are null', async () => {
    expect(await Card.getSession(db, 'coach-1', 'h3', opts())).toBeNull();
    expect(await Card.getSession(db, 'coach-1', 'h6', opts())).toBeNull();
    tables.sessions.push({ id: 'hx', user_id: 'u3', created_at: pk('2026-10-26 12:00'), status: 'observer_review_complete', observation_type: 'leader_observation', observer_user_id: 'coach-2', analysis_data: analysis(70) });
    expect(await Card.getSession(db, 'coach-1', 'hx', opts())).toBeNull();
  });

  test('a self-observation is null', async () => {
    tables.sessions.push({ id: 'hs', user_id: 'u1', created_at: pk('2026-10-26 12:00'), status: 'completed', observation_type: 'leader_observation', observer_user_id: 'u1', analysis_data: analysis(70) });
    expect(await Card.getSession(db, 'coach-1', 'hs', opts())).toBeNull();
  });
});

// ── a teacher's scores, per kind ─────────────────────────────────────────────

const FW = require('../../bot/shared/services/coaching/frameworks/fico-framework').getScoringConstants();
const fwName = (id) => Object.values(FW.domains).flatMap((d) => d.indicators).find((i) => i.id === id).name;
// The deployed framework's name for a practice it knows, else the report's own (C10 is a FICO v3 practice, not a v4 one).
const fwNameOr = (id, own) => (Object.values(FW.domains).flatMap((d) => d.indicators).find((i) => i.id === id) || { name: own }).name;

describe('a teacher\'s DC and coach-observation scores, each on its own', () => {
  test('DC: count, average against the week before, each report\'s score, every practice averaged, her reports', async () => {
    const out = await Card.getTeacherScores(db, 'coach-1', PHONE.t1, 'dc', opts());
    expect(out.teacher).toMatchObject({ teacherExtId: PHONE.t1, name: 'Teacher One' });
    expect(out).toMatchObject({ kind: 'dc', count: 2, avg: 65, prevAvg: 50 });
    expect(out.series).toEqual([
      { id: 'd1', date: '2026-10-26', score: 60 },
      { id: 'd5', date: '2026-10-28', score: 70 },
    ]);
    // B is left out: neither report assessed the plan. Each practice's average is on the DEPLOYED framework's own scale
    // (FW.scaleMax: 4 on FICO v3, 2 on v4), from that report's own scale (C: 48 over 12 practices = 4), framework order,
    // the framework's names. Written as shares of FW.scaleMax so it holds on either framework.
    // All four sections. B: no report measured its plan steps (no fidelity_pct), so no plan ("Not scored").
    expect(out.sections.map((x) => x.code)).toEqual(['B', 'C', 'D', 'F']);
    expect(out.sections[0]).toEqual({ code: 'B', name: 'Lesson Plan Fidelity', avg: null, scoredIn: 0, indicators: [], plan: null });
    const c = out.sections[1];
    expect(c).toMatchObject({ name: 'High-Leverage Practices', avg: 0.5 * FW.scaleMax, scoredIn: 2 });
    expect(c.indicators).toEqual([
      { id: 'C1', name: fwName('C1'), avg: 0.75 * FW.scaleMax, pct: 75, scaleMax: FW.scaleMax, n: 2 },
      { id: 'C2', name: fwName('C2'), avg: 0.5 * FW.scaleMax, pct: 50, scaleMax: FW.scaleMax, n: 2 },
      // the framework's name when the deployed framework has it (v3), else the report's own name (v4)
      { id: 'C10', name: fwNameOr('C10', 'Practice C10'), avg: 0.25 * FW.scaleMax, pct: 25, scaleMax: FW.scaleMax, n: 2 },
    ]);
    // a practice the report did not score (F5, not applicable) is not averaged in
    expect(out.sections[3].indicators.map((i) => i.id)).toEqual(['F1']);
    expect(out.reports).toEqual([
      { id: 'd5', date: '2026-10-28', grade: '3', subject: 'math', title: 'Types of Fractions', score: 70, form: null, coachName: null },
      { id: 'd1', date: '2026-10-26', grade: '3', subject: 'math', title: null, score: 60, form: null, coachName: null },
    ]);
  });

  // bd-dgfkgs.3 (operator, 30 Oct: "moves for both, DC and HITL"): B is the plan steps the grader judged
  // (analysis_data.lp_fidelity), never the removed B1-B10 practices, even on a report that still carries them.
  test('B is the plan steps: the share followed and how each of the five steps went, never B1-B10', async () => {
    const d5 = tables.sessions.find((x) => x.id === 'd5');
    d5.analysis_data.domains.lesson_plan_fidelity.assessed = true;
    d5.analysis_data.scores.has_lesson_plan = true;
    d5.analysis_data.lp_fidelity = {
      status: 'ok', fidelity_pct: 75,
      moves: [
        { move_id: 'm1', phase: 'recall', verdict: 'done' },
        { move_id: 'm2', phase: 'hook', verdict: 'executed' },
        { move_id: 'm3', phase: 'explain', verdict: 'done' },
        { move_id: 'm4', phase: 'guided', verdict: 'partial' },
        { move_id: 'm5', phase: 'independent', verdict: 'done' },
        { move_id: 'm6', phase: 'exit', verdict: 'not_done' },
        { move_id: 'm7', phase: 'mystery', verdict: 'done' },
        { move_id: 'm8', phase: 'explain', verdict: null },
      ],
    };
    let out = await Card.getTeacherScores(db, 'coach-1', PHONE.t1, 'dc', opts());
    // measured in 1 of her 2 reports (d1's plan has no fidelity_pct): the page says so
    expect(out.sections[0]).toEqual({
      code: 'B', name: 'Lesson Plan Fidelity', avg: null, scoredIn: 1, indicators: [],
      plan: {
        pct: 75,
        steps: [
          { step: 1, done: 2, partly: 0, skipped: 0 },
          { step: 2, done: 1, partly: 0, skipped: 0 },
          { step: 3, done: 0, partly: 1, skipped: 0 },
          { step: 4, done: 1, partly: 0, skipped: 0 },
          { step: 5, done: 0, partly: 0, skipped: 1 },
        ],
      },
    });
    // a second measured report: the share is the mean of the two, the steps add up; a step nobody judged is left out
    tables.sessions.find((x) => x.id === 'd1').analysis_data.lp_fidelity.fidelity_pct = 50;
    out = await Card.getTeacherScores(db, 'coach-1', PHONE.t1, 'dc', opts());
    expect(out.sections[0]).toMatchObject({ scoredIn: 2, plan: { pct: 63 } });
    expect(out.sections[0].plan.steps[0]).toEqual({ step: 1, done: 3, partly: 0, skipped: 0 });
    expect(out.sections[0].plan.steps[4]).toEqual({ step: 5, done: 0, partly: 0, skipped: 2 });
  });

  test('a coach visit with a plan gets its plan steps too (HITL)', async () => {
    const h1 = tables.sessions.find((x) => x.id === 'h1');
    h1.analysis_data.lp_fidelity = { status: 'ok', fidelity_pct: 80, moves: [{ move_id: 'm1', phase: 'warm_up', verdict: 'done' }] };
    const out = await Card.getTeacherScores(db, 'coach-1', PHONE.t1, 'coach', opts());
    expect(out.sections[0]).toEqual({
      code: 'B', name: 'Lesson Plan Fidelity', avg: null, scoredIn: 1, indicators: [],
      plan: { pct: 80, steps: [{ step: 1, done: 1, partly: 0, skipped: 0 }] },
    });
  });

  test('coach: every visit counted and listed; only reviewed FICO-form visits averaged, charted and put into the practices', async () => {
    const out = await Card.getTeacherScores(db, 'coach-1', PHONE.t1, 'coach', opts());
    expect(out).toMatchObject({ kind: 'coach', count: 3, avg: 50, prevAvg: null });
    expect(out.series).toEqual([{ id: 'h1', date: '2026-10-26', score: 50 }]);
    expect(out.sections.find((x) => x.code === 'C').indicators.every((i) => i.n === 1)).toBe(true);
    expect(out.sections.find((x) => x.code === 'C').scoredIn).toBe(1);
    expect(out.reports).toEqual([
      { id: 'h2', date: '2026-10-28', grade: '3', subject: 'math', title: null, score: null, form: 'v3', coachName: 'Coach Two' },
      { id: 'h4', date: '2026-10-27', grade: '3', subject: 'math', title: null, score: null, form: 'observe2', coachName: 'Coach One' },
      { id: 'h1', date: '2026-10-26', grade: '3', subject: 'math', title: 'Unitary Method', score: 50, form: 'v3', coachName: 'Coach One' },
    ]);
  });

  test('an empty period: zero, no average, no practices, no reports', async () => {
    const out = await Card.getTeacherScores(db, 'coach-1', PHONE.t2, 'dc', opts());
    expect(out).toMatchObject({ count: 0, avg: null, prevAvg: null, series: [], sections: [], reports: [] });
  });

  test('an unknown kind, or a teacher outside her patch, is null', async () => {
    expect(await Card.getTeacherScores(db, 'coach-1', PHONE.t1, 'lp', opts())).toBeNull();
    expect(await Card.getTeacherScores(db, 'coach-1', PHONE.t3, 'dc', opts())).toBeNull();
  });
});

// ── the school's DC and coach-observation scores ─────────────────────────────

describe('the school card\'s Digital Coaching and Coach observations scores', () => {
  test('count, average against the week before, by how many teachers, each report\'s score and a daily average', async () => {
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.scores.dc).toEqual({
      count: 2, avg: 65, prevAvg: 50, makers: 1,
      points: [{ id: 'd1', date: '2026-10-26', score: 60, teacherExtId: PHONE.t1 }, { id: 'd5', date: '2026-10-28', score: 70, teacherExtId: PHONE.t1 }],
      series: [60, null, 70, null, null],
    });
    expect(out.scores.coach).toEqual({
      count: 3, avg: 50, prevAvg: null, makers: 1,
      points: [{ id: 'h1', date: '2026-10-26', score: 50, teacherExtId: PHONE.t1 }],
      series: [50, null, null, null, null],
    });
  });

  test('by teacher: count, average and her points; the school\'s count and average; teachers with none last', async () => {
    const out = await Card.getSchoolScores(db, 'coach-1', '901', 'dc', opts());
    expect(out).toMatchObject({ kind: 'dc', period: { key: 'week' } });
    expect(out.school).toEqual({ emis: '901', name: 'School One', teachers: 2, count: 2, avg: 65, prevAvg: 50, makers: 1 });
    expect(out.rows).toEqual([
      { teacherExtId: PHONE.t1, name: 'Teacher One', count: 2, avg: 65, points: [{ id: 'd1', date: '2026-10-26', score: 60 }, { id: 'd5', date: '2026-10-28', score: 70 }] },
      { teacherExtId: PHONE.t2, name: 'Teacher Two', count: 0, avg: null, points: [] },
    ]);
    const coach = await Card.getSchoolScores(db, 'coach-1', '901', 'coach', opts());
    expect(coach.rows[0]).toMatchObject({ teacherExtId: PHONE.t1, count: 3, avg: 50, points: [{ id: 'h1', date: '2026-10-26', score: 50 }] });
    expect(coach.school).toMatchObject({ count: 3, avg: 50, makers: 1 });
  });

  test('rows sort by count, then by average (higher first), then by name', async () => {
    tables.sessions.push({ id: 'd7', user_id: 'u2', created_at: pk('2026-10-27 10:00'), status: 'completed', observation_type: null, analysis_data: analysis(90) });
    tables.sessions.push({ id: 'd8', user_id: 'u2', created_at: pk('2026-10-28 11:00'), status: 'completed', observation_type: null, analysis_data: analysis(80) });
    const out = await Card.getSchoolScores(db, 'coach-1', '901', 'dc', opts());
    expect(out.rows.map((r) => [r.name, r.count, r.avg])).toEqual([['Teacher Two', 2, 85], ['Teacher One', 2, 65]]);
  });

  test('an unknown kind or another coach\'s school is null', async () => {
    expect(await Card.getSchoolScores(db, 'coach-1', '901', 'papers', opts())).toBeNull();
    expect(await Card.getSchoolScores(db, 'coach-1', '902', 'dc', opts())).toBeNull();
  });
});

describe('no read selects the transcript', () => {
  test('across every endpoint', async () => {
    await Card.getSchoolCard(db, 'coach-1', '901', opts());
    await Card.getTeacherCard(db, 'coach-1', PHONE.t1, opts());
    await Card.getTeacherScores(db, 'coach-1', PHONE.t1, 'dc', opts());
    await Card.getTeacherScores(db, 'coach-1', PHONE.t1, 'coach', opts());
    await Card.getSchoolScores(db, 'coach-1', '901', 'coach', opts());
    await Card.getSession(db, 'coach-1', 'd1', opts());
    await Card.getSession(db, 'coach-1', 'h1', opts());
    for (const c of db.calls) expect(c.sql).not.toMatch(/transcript|diarization|SELECT \*/i);
  });
});

describe('teaching level (bd-ewbzns.1): the school card for her Primary, Middle or High teachers', () => {
  // Teacher One teaches Primary, Teacher Two Middle and High; the principal has no level recorded.
  const levelled = () => {
    tables.users.find((u) => u.id === 'u1').teacher_level = ['primary'];
    tables.users.find((u) => u.id === 'u2').teacher_level = ['HIGH', 'MIDDLE', 'EARLY_YEARS'];
  };

  test('with no level: every teacher, her levels on her row, and how many teach at each level', async () => {
    levelled();
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.level).toBeNull();
    expect(out.levels).toEqual({ PRIMARY: 1, MIDDLE: 1, HIGH: 1 });
    expect(out.school.teachers).toBe(2);
    const by = Object.fromEntries(out.teachers.map((t) => [t.name, t.levels]));
    expect(by).toEqual({ 'Teacher One': ['PRIMARY'], 'Teacher Two': ['MIDDLE', 'HIGH'] });
  });

  test('Primary: only her Primary teachers, and every number on the card is theirs', async () => {
    levelled();
    const out = await Card.getSchoolCard(db, 'coach-1', '901', { ...opts(), level: 'PRIMARY' });
    expect(out.level).toBe('PRIMARY');
    expect(out.teachers.map((t) => t.name)).toEqual(['Teacher One']);
    expect(out.school.teachers).toBe(1);
    // Manage is the whole school's: three on the roster (two teachers and the principal, whom Edit teacher also edits).
    expect(out.school.roster).toBe(3);
    // Teacher Two's typed plan is no longer counted: five, all Teacher One's.
    expect(out.tiles.find((t) => t.feature === 'lp')).toMatchObject({ total: 5, makers: 1 });
    // The chips still name every level the school has.
    expect(out.levels).toEqual({ PRIMARY: 1, MIDDLE: 1, HIGH: 1 });
  });

  test('High: a teacher of two levels is under each; her plan is the only one counted', async () => {
    levelled();
    const out = await Card.getSchoolCard(db, 'coach-1', '901', { ...opts(), level: 'high' });
    expect(out.level).toBe('HIGH');
    expect(out.teachers.map((t) => t.name)).toEqual(['Teacher Two']);
    expect(out.tiles.find((t) => t.feature === 'lp')).toMatchObject({ total: 1, makers: 1 });
    expect(out.scores.dc.count).toBe(0);
  });

  test('an unknown level is the whole school, never an empty one', async () => {
    levelled();
    const out = await Card.getSchoolCard(db, 'coach-1', '901', { ...opts(), level: 'EARLY_YEARS' });
    expect(out.level).toBeNull();
    expect(out.teachers).toHaveLength(2);
  });

  test('a feature page and a scores page follow the level too', async () => {
    levelled();
    const lp = await Card.getSchoolFeature(db, 'coach-1', '901', 'lp', { ...opts(), level: 'MIDDLE' });
    expect(lp.rows.map((r) => r.name)).toEqual(['Teacher Two']);
    expect(lp.total).toBe(1);
    const dc = await Card.getSchoolScores(db, 'coach-1', '901', 'dc', { ...opts(), level: 'PRIMARY' });
    expect(dc.rows.map((r) => r.name)).toEqual(['Teacher One']);
    expect(dc.school.teachers).toBe(1);
  });
});

describe('her role and teaching levels on her page (bd-ewbzns.2): what Edit teacher changed shows where she is', () => {
  test('a teacher: not a principal, her levels in canonical order', async () => {
    tables.users.find((u) => u.id === 'u1').teacher_level = ['MIDDLE', 'primary'];
    const out = await Card.getTeacherCard(db, 'coach-1', PHONE.t1, opts());
    expect(out.teacher).toMatchObject({ isPrincipal: false, levels: ['PRIMARY', 'MIDDLE'] });
  });

  test('a principal with no level recorded', async () => {
    const out = await Card.getTeacherCard(db, 'coach-1', PHONE.p1, opts());
    expect(out.teacher).toMatchObject({ isPrincipal: true, levels: [] });
  });

  // bd-17v39c.4.15 — the principal is no longer a row: the card names them apart (school.principals).
  test('the school card names the principal apart, never as a teacher row', async () => {
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.teachers.find((t) => t.name === 'Principal One')).toBeUndefined();
    expect(out.school.principals).toEqual([{ teacherExtId: PHONE.p1, name: 'Principal One' }]);
  });
});

// ── bd-17v39c.4.13 (queue #19): Rifat's School view ──────────────────────────
// The card's overview (who used NIETE this week and last; lesson plans per teacher per school day, last week the same
// days; modules completed; assessments), training counted as modules completed everywhere, and the numbers each
// details page puts on top. TODAY is Wednesday 28 Oct: this week is Mon 26 - Wed 28, last week's same days Mon 19 -
// Wed 21 (3 school days each). The teachers are Teacher One and Teacher Two (2); Principal One is not counted (bd-17v39c.4.15).
describe('the School view overview (bd-17v39c.4.13)', () => {
  test('active now and last week, LP per teacher per school day (one decimal), modules completed, assessments', async () => {
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.overview).toEqual({
      teachers: 2,
      // now: Teacher One (everything) and Teacher Two (a typed plan); last week's same days: Teacher One's DC report d0 (Tue 20)
      active: { now: 2, prev: 1 },
      // 6 plans / 2 teachers / 3 school days = 1.0; last week's same days had none
      lp: { total: 6, makers: 2, perTeacherDay: 1, prev: { total: 0, perTeacherDay: 0 } },
      training: { modules: 2, makers: 1, prev: { modules: 0 } },
      papers: { total: 2, makers: 1, prev: { total: 0 } },
    });
  });

  test('last week is the same days: a plan on last Thursday is not in it, one on last Tuesday is', async () => {
    tables.lessonPlans.push(
      { id: 'lw1', user_id: 'u2', created_at: pk('2026-10-20 09:00'), grade: '3', subject: 'math', topic: 'A', surface: null, lesson_id: 'grade_3_math_ch3_seg1' },
      { id: 'lw2', user_id: 'u2', created_at: pk('2026-10-22 09:00'), grade: '3', subject: 'math', topic: 'B', surface: null, lesson_id: 'grade_3_math_ch3_seg2' },
    );
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    // 1 / 2 / 3 = 0.17 → 0.2
    expect(out.overview.lp.prev).toEqual({ total: 1, perTeacherDay: 0.2 });
    expect(out.overview.active.prev).toBe(2);
    // the week's own numbers do not move
    expect(out.overview.lp).toMatchObject({ total: 6, makers: 2 });
    expect(out.teachers.find((t) => t.name === 'Teacher Two').counts.lp).toBe(1);
  });

  test('this month against last month\'s 1st to the 28th', async () => {
    tables.lessonPlans.push({ id: 'lm1', user_id: 'u2', created_at: pk('2026-09-28 09:00'), grade: '3', subject: 'math', topic: 'A', surface: null, lesson_id: 'grade_3_math_ch3_seg1' });
    tables.lessonPlans.push({ id: 'lm2', user_id: 'u2', created_at: pk('2026-09-29 09:00'), grade: '3', subject: 'math', topic: 'B', surface: null, lesson_id: 'grade_3_math_ch3_seg2' });
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts('month'));
    // Oct 1-28: 20 school days; 7 plans (l6 on Sun 25 Oct is in the month) / 2 / 20 = 0.175 → 0.2
    expect(out.overview.lp).toMatchObject({ total: 7, perTeacherDay: 0.2 });
    // Sep 1-28 (20 school days): lm1 only, 1 / 2 / 20 = 0.025 → 0
    expect(out.overview.lp.prev).toEqual({ total: 1, perTeacherDay: 0 });
  });

  test('today: per teacher today, against yesterday', async () => {
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts('today'));
    // Wed: l5 (Teacher One), 1 / 2 = 0.5; Tue: 3 / 2 = 1.5
    expect(out.overview.lp).toEqual({ total: 1, makers: 1, perTeacherDay: 0.5, prev: { total: 3, perTeacherDay: 1.5 } });
  });

  test('no school day in the period (a Saturday\'s Today): no rate', async () => {
    const out = await Card.getSchoolCard(db, 'coach-1', '901', { ...opts('today'), today: '2026-10-31' });
    expect(out.overview.lp).toMatchObject({ total: 0, perTeacherDay: null });
  });

  test('a level\'s card counts its own teachers', async () => {
    tables.users.find((u) => u.id === 'u2').teacher_level = ['MIDDLE'];
    const out = await Card.getSchoolCard(db, 'coach-1', '901', { ...opts(), level: 'MIDDLE' });
    expect(out.overview).toMatchObject({ teachers: 1, active: { now: 1, prev: 0 }, lp: { total: 1, makers: 1, perTeacherDay: 0.3 } });
  });
});

describe('training is modules completed (bd-17v39c.4.13)', () => {
  test('an inactive module never counts: not in the overview, not on her row, not in her Contribution', async () => {
    tables.modules.find((m) => m.id === 12).is_active = false;
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.overview.training).toEqual({ modules: 1, makers: 1, prev: { modules: 0 } });
    const t1 = out.teachers.find((t) => t.teacherExtId === PHONE.t1);
    expect(t1.counts.training).toBe(1);
    expect(t1.total).toBe(10);
  });

  test('Training by teacher: the period\'s modules completed on top; each teacher\'s N of M and how many this period', async () => {
    const out = await Card.getSchoolFeature(db, 'coach-1', '901', 'training', opts());
    expect(out).toMatchObject({ feature: 'training', period: { key: 'week' }, total: 2, makers: 1, teachers: 2, prev: { total: 0 } });
    expect(out.rows).toEqual([
      // U1: Empty 0 of 0, NIETE 2 of 4, Smart Schools 1 of 2 → 3 of 6; modules 11 and 12 this week
      { teacherExtId: PHONE.t1, name: 'Teacher One', vendors: U1_TRAININGS, modules: { done: 3, of: 6 }, inPeriod: 2 },
      { teacherExtId: PHONE.t2, name: 'Teacher Two', vendors: [], modules: { done: 0, of: 0 }, inPeriod: 0 },
    ]);
  });
});

describe('the details pages\' tops (bd-17v39c.4.13)', () => {
  test('lesson plans by teacher: by how many, per teacher per school day, last week the same days', async () => {
    const out = await Card.getSchoolFeature(db, 'coach-1', '901', 'lp', opts());
    expect(out).toMatchObject({ total: 6, makers: 2, teachers: 2, perTeacherDay: 1, prev: { total: 0, perTeacherDay: 0 } });
    expect(out.school).toEqual([2, 3, 1, 0, 0]);
  });

  test('assessments by teacher: the same top', async () => {
    const out = await Card.getSchoolFeature(db, 'coach-1', '901', 'papers', opts());
    expect(out).toMatchObject({ total: 2, makers: 1, teachers: 2, prev: { total: 0 } });
  });

  test('Digital Coaching by teacher: the school\'s average against last week\'s same days, and its line', async () => {
    const out = await Card.getSchoolScores(db, 'coach-1', '901', 'dc', opts());
    expect(out.school).toMatchObject({ count: 2, avg: 65, prevAvg: 50, makers: 1 });
    expect(out.series).toEqual([60, null, 70, null, null]);
  });
});

// ── bd-17v39c.4.15 (queue #44): the principal apart from the teachers ────────
// Coach report, 6 Nov: the principal sat in the school's "our teachers" list and asked to come off it. Operator's pick
// (option A): the principal leaves the teacher list and every teacher count, and the card names them apart
// (school.principals, shown as a "Principal: name ›" chip in the header). Their own page still opens.
describe('the principal apart from the teachers (bd-17v39c.4.15)', () => {
  /** The principal is busy this week: a lesson plan Mon, a DC report Tue, a reviewed coach visit to their class Tue. */
  const busyPrincipal = () => {
    tables.lessonPlans.push({ id: 'pl1', user_id: 'up', created_at: pk('2026-10-26 08:00'), grade: '5', subject: 'math', topic: 'Head LP', surface: null, lesson_id: 'grade_5_math_ch1_seg1' });
    tables.sessions.push(
      { id: 'pd1', user_id: 'up', created_at: pk('2026-10-27 09:00'), status: 'completed', observation_type: null, analysis_data: analysis(95) },
      { id: 'ph1', user_id: 'up', created_at: pk('2026-10-27 12:30'), status: 'observer_review_complete', observation_type: 'leader_observation', observer_user_id: 'coach-1', analysis_data: analysis(90) },
    );
  };

  test('their plans, DC and coach visit leave every teacher number: totals, Contribution %, ★, overview, scores, coach observations', async () => {
    busyPrincipal();
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.teachers.map((t) => t.name)).toEqual(['Teacher One', 'Teacher Two']);
    expect(out.teachers.map((t) => [t.total, t.contributionPct, t.star])).toEqual([[11, 92, true], [1, 8, true]]);
    expect(out.tiles.find((t) => t.feature === 'lp')).toMatchObject({ total: 6, makers: 2 });
    expect(out.tiles.find((t) => t.feature === 'dc')).toMatchObject({ total: 2, makers: 1 });
    expect(out.overview).toMatchObject({ teachers: 2, active: { now: 2 }, lp: { total: 6, makers: 2, perTeacherDay: 1 } });
    expect(out.scores.dc).toMatchObject({ count: 2, avg: 65, makers: 1 });
    expect(out.scores.coach).toMatchObject({ count: 3, avg: 50, makers: 1 });
    expect(out.coachObservations.teachers.map((t) => t.name)).toEqual(['Teacher One']);
    expect(out.school).toMatchObject({ teachers: 2, principals: [{ teacherExtId: PHONE.p1, name: 'Principal One' }] });
  });

  test('the details pages list teachers only, and their tops count teachers only', async () => {
    busyPrincipal();
    const lp = await Card.getSchoolFeature(db, 'coach-1', '901', 'lp', opts());
    expect(lp.rows.map((r) => r.name)).toEqual(['Teacher One', 'Teacher Two']);
    expect(lp).toMatchObject({ total: 6, makers: 2, teachers: 2, perTeacherDay: 1 });
    expect(lp.school).toEqual([2, 3, 1, 0, 0]);
    const trn = await Card.getSchoolFeature(db, 'coach-1', '901', 'training', opts());
    expect(trn.rows.map((r) => r.name)).toEqual(['Teacher One', 'Teacher Two']);
    const dc = await Card.getSchoolScores(db, 'coach-1', '901', 'dc', opts());
    expect(dc.rows.map((r) => r.name)).toEqual(['Teacher One', 'Teacher Two']);
    expect(dc.school).toMatchObject({ teachers: 2, count: 2, avg: 65, makers: 1 });
    const coach = await Card.getSchoolScores(db, 'coach-1', '901', 'coach', opts());
    expect(coach.rows.map((r) => r.name)).toEqual(['Teacher One', 'Teacher Two']);
    expect(coach.school).toMatchObject({ count: 3, makers: 1 });
  });

  test('no principal recorded: an empty list (the page shows "not recorded")', async () => {
    const out = await Card.getSchoolCard(db, 'coach-2', '902', opts());
    expect(out.school.principals).toEqual([]);
    expect(out.teachers.map((t) => t.name)).toEqual(['Teacher Three']);
  });

  test('two principals: both named, A to Z, neither a teacher', async () => {
    tables.users.push({ id: 'up2', phone_number: ph(6), name: 'Another Head', role: 'principal', school_id: 's1', is_test_user: false, deleted_at: null });
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.school.principals).toEqual([
      { teacherExtId: ph(6), name: 'Another Head' },
      { teacherExtId: PHONE.p1, name: 'Principal One' },
    ]);
    expect(out.school.teachers).toBe(2);
    expect(out.school.roster).toBe(4);
  });

  test('a test-account or deleted principal is not named', async () => {
    tables.users.push(
      { id: 'upt', phone_number: ph(7), name: 'Test Head', role: 'principal', school_id: 's1', is_test_user: true, deleted_at: null },
      { id: 'upd', phone_number: ph(8), name: 'Gone Head', role: 'principal', school_id: 's1', is_test_user: false, deleted_at: '2026-10-01T00:00:00Z' },
    );
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.school.principals.map((p) => p.name)).toEqual(['Principal One']);
  });

  test('at every level: the principal is named whatever level is picked, and the level chips count teachers only', async () => {
    tables.users.find((u) => u.id === 'u1').teacher_level = ['PRIMARY'];
    tables.users.find((u) => u.id === 'up').teacher_level = ['PRIMARY', 'MIDDLE'];
    const all = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(all.levels).toEqual({ PRIMARY: 1, MIDDLE: 0, HIGH: 0 });
    for (const level of ['PRIMARY', 'MIDDLE', 'HIGH']) {
      const out = await Card.getSchoolCard(db, 'coach-1', '901', { ...opts(), level });
      expect(out.school.principals).toEqual([{ teacherExtId: PHONE.p1, name: 'Principal One' }]);
      expect(out.teachers.find((t) => t.name === 'Principal One')).toBeUndefined();
    }
  });

  test('the school\'s last visit is any visit to it: a visit to the principal\'s class counts', async () => {
    tables.sessions = tables.sessions.filter((c) => !(c.user_id === 'u1' && c.observation_type === 'leader_observation'));
    tables.sessions.push({ id: 'ph2', user_id: 'up', created_at: pk('2026-10-27 12:30'), status: 'observer_review_complete', observation_type: 'leader_observation', observer_user_id: 'coach-1', analysis_data: analysis(90) });
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.school.lastVisitDaysAgo).toBe(1);
    expect(out.coachObservations.count).toBe(0);
  });

  test('their own page still opens from the chip: the card, the lists, the scores and a report', async () => {
    busyPrincipal();
    const card = await Card.getTeacherCard(db, 'coach-1', PHONE.p1, opts());
    expect(card.teacher).toMatchObject({ teacherExtId: PHONE.p1, name: 'Principal One', isPrincipal: true });
    expect(card.tiles.lp.count).toBe(1);
    expect(card.summary.dc).toMatchObject({ count: 1, avg: 95 });
    const lps = await Card.getTeacherItems(db, 'coach-1', PHONE.p1, 'lp', opts());
    expect(lps.items.map((i) => i.id)).toEqual(['pl1']);
    const dc = await Card.getTeacherScores(db, 'coach-1', PHONE.p1, 'dc', opts());
    expect(dc.count).toBe(1);
    const report = await Card.getSession(db, 'coach-1', 'pd1', opts());
    expect(report).toMatchObject({ sessionId: 'pd1', kind: 'dc', teacher: { teacherExtId: PHONE.p1 } });
  });
});

// ── bd-e6gbqj (queue #383): principals who teach, in the regions that switch it on ──────────────────────────────────
// GB report, 3 Dec: GB principals also teach and use Rumi, and the card (option A, above) hides their work. The switch
// coach_card_principals_teach_regions (opts.principalRegions, read by the route) lists the regions whose principals
// count as teachers. Off ([] or absent) = exactly the rule above; ICT is never on the list.
describe('principals count as teachers in the listed regions (bd-e6gbqj)', () => {
  const GB = 'Gilgit-Baltistan';
  const busy = () => {
    tables.lessonPlans.push({ id: 'pl1', user_id: 'up', created_at: pk('2026-10-26 08:00'), grade: '5', subject: 'math', topic: 'Head LP', surface: null, lesson_id: 'grade_5_math_ch1_seg1' });
    tables.sessions.push({ id: 'pd1', user_id: 'up', created_at: pk('2026-10-27 09:00'), status: 'completed', observation_type: null, analysis_data: analysis(95) });
  };
  const gbOn = () => ({ ...opts(), principalRegions: [GB] });
  beforeEach(() => { tables.schools.find((s) => s.id === 's1').region = GB; tables.schools.find((s) => s.id === 's2').region = 'ICT'; });

  test('a GB principal is in the teachers, the tiles, the table and the overview, tagged isPrincipal', async () => {
    busy();
    const out = await Card.getSchoolCard(db, 'coach-1', '901', gbOn());
    expect(out.teachers.map((t) => t.name).sort()).toEqual(['Principal One', 'Teacher One', 'Teacher Two']);
    expect(out.teachers.find((t) => t.name === 'Principal One')).toMatchObject({ isPrincipal: true, total: 2 });
    expect(out.teachers.filter((t) => t.isPrincipal).length).toBe(1);
    expect(out.tiles.find((t) => t.feature === 'lp')).toMatchObject({ total: 7, makers: 3 });
    expect(out.tiles.find((t) => t.feature === 'dc')).toMatchObject({ total: 3, makers: 2 });
    expect(out.overview).toMatchObject({ teachers: 3 });
    expect(out.school).toMatchObject({ teachers: 3, principalsInStaff: 1, principals: [{ teacherExtId: PHONE.p1, name: 'Principal One' }] });
  });

  test('the header chip stays and Manage\'s roster is unchanged', async () => {
    const on = await Card.getSchoolCard(db, 'coach-1', '901', gbOn());
    const off = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(on.school.roster).toBe(off.school.roster);
    expect(on.school.principals).toEqual(off.school.principals);
  });

  test('the details pages and the score pages list the principal too', async () => {
    busy();
    const lp = await Card.getSchoolFeature(db, 'coach-1', '901', 'lp', gbOn());
    expect(lp.rows.map((r) => r.name)).toContain('Principal One');
    expect(lp).toMatchObject({ total: 7, makers: 3, teachers: 3 });
    const dc = await Card.getSchoolScores(db, 'coach-1', '901', 'dc', gbOn());
    expect(dc.rows.map((r) => r.name)).toContain('Principal One');
    expect(dc.school).toMatchObject({ teachers: 3, makers: 2 });
  });

  test('the level chips count the principal when she has a level recorded', async () => {
    tables.users.find((u) => u.id === 'up').teacher_level = ['PRIMARY'];
    const out = await Card.getSchoolCard(db, 'coach-1', '901', gbOn());
    expect(out.levels.PRIMARY).toBe(1);
    const lvl = await Card.getSchoolCard(db, 'coach-1', '901', { ...gbOn(), level: 'PRIMARY' });
    expect(lvl.teachers.map((t) => t.name)).toEqual(['Principal One']);
  });

  test('a school in another region is as before, even with GB switched on (ICT)', async () => {
    tables.users.push({ id: 'up2', phone_number: ph(6), name: 'ICT Head', role: 'principal', school_id: 's2', is_test_user: false, deleted_at: null });
    const out = await Card.getSchoolCard(db, 'coach-2', '902', gbOn());
    const off = await Card.getSchoolCard(db, 'coach-2', '902', opts());
    expect(out).toEqual(off);
    expect(out.school.principalsInStaff).toBeUndefined();
    expect(out.teachers.map((t) => t.name)).toEqual(['Teacher Three']);
  });

  test('the switch off ([] or absent) answers byte for byte as today, with no new field', async () => {
    busy();
    const today = JSON.stringify(await Card.getSchoolCard(db, 'coach-1', '901', opts()));
    expect(JSON.stringify(await Card.getSchoolCard(db, 'coach-1', '901', { ...opts(), principalRegions: [] }))).toBe(today);
    expect(today).not.toMatch(/principalsInStaff/);
  });

  test('a school with no region on file is never switched on', async () => {
    delete tables.schools.find((s) => s.id === 's1').region;
    const out = await Card.getSchoolCard(db, 'coach-1', '901', gbOn());
    expect(out.teachers.map((t) => t.name)).toEqual(['Teacher One', 'Teacher Two']);
  });

  test('the region is matched ignoring case and spaces; a non-list value is nobody', async () => {
    const loose = await Card.getSchoolCard(db, 'coach-1', '901', { ...opts(), principalRegions: [' gilgit-baltistan '] });
    expect(loose.school.principalsInStaff).toBe(1);
    for (const bad of ['Gilgit-Baltistan', true, { 0: GB }, null, [7, null]]) {
      const out = await Card.getSchoolCard(db, 'coach-1', '901', { ...opts(), principalRegions: bad });
      expect(out.school.principalsInStaff).toBeUndefined();
      expect(out.teachers.map((t) => t.name)).toEqual(['Teacher One', 'Teacher Two']);
    }
  });

  test('Who to coach first lists the principal, tagged isPrincipal', async () => {
    const Where = require('../../dashboard/services/where-to-coach.service');
    const out = await Where.getCoachFirst(db, 'coach-1', '901', gbOn());
    expect(JSON.stringify(out)).toMatch(/Principal One/);
    expect(JSON.stringify(out)).toMatch(/"isPrincipal":true/);
    expect(JSON.stringify(await Where.getCoachFirst(db, 'coach-1', '901', opts()))).not.toMatch(/Principal One/);
  });
});

// ── the observations principals MADE, in the regions of principals_visible_regions (opts.visiblePrincipalRegions) ───────
// They were on the card only as one more "Coach observation" under each teacher, with nothing saying a principal made
// them, and an unfinished one was on no page an FMO has. A list of its own; those visits then stop being coach observations,
// on the card and on every page behind it. The teachers, the tiles and the DC scores do not move.
describe('observations by principals, listed apart in the switched-on regions', () => {
  const GB = 'Gilgit-Baltistan';
  const on = () => ({ ...opts(), visiblePrincipalRegions: [GB] });
  const visit = (id, day, o = {}) => ({ id, user_id: 'u1', created_at: pk(day), status: 'observer_review_complete', observation_type: 'leader_observation', observer_user_id: 'up', analysis_data: analysis(70), ...o });
  beforeEach(() => {
    tables.schools.find((s) => s.id === 's1').region = GB;
    tables.schools.find((s) => s.id === 's2').region = 'ICT';
    tables.sessions.push(
      visit('p-done', '2026-10-26 08:00'),
      visit('p-open', '2026-10-27 08:00', { user_id: 'u2', status: 'awaiting_observer_review' }),
      visit('p-failed', '2026-10-27 09:00', { status: 'failed' }),
      visit('p-old', '2026-10-13 09:00'),
      visit('p-elsewhere', '2026-10-26 09:00', { user_id: 'u3' }),
    );
  });

  test('newest first: who made it, of whom, finished or not; the FMO\'s own visits, failed ones, other weeks and other schools are not here', async () => {
    const out = await Card.getSchoolCard(db, 'coach-1', '901', on());
    expect(out.principalObservations).toEqual({
      done: 1,
      open: 1,
      rows: [
        { id: 'p-open', date: '2026-10-27', by: 'Principal One', of: 'Teacher Two', done: false },
        { id: 'p-done', date: '2026-10-26', by: 'Principal One', of: 'Teacher One', done: true },
      ],
    });
  });

  test('a finished one opens for this FMO; another FMO cannot open it', async () => {
    expect(await Card.getSession(db, 'coach-1', 'p-done', opts())).toMatchObject({ sessionId: 'p-done', kind: 'coach', coachName: 'Principal One' });
    expect(await Card.getSession(db, 'coach-2', 'p-done', opts())).toBeNull();
    expect(await Card.getSchoolCard(db, 'coach-2', '901', on())).toBeNull();
  });

  /** The same school with no visit by its principal: what the card must say beside the list. */
  const withoutTheirs = () => {
    const t = { ...tables, sessions: tables.sessions.filter((s) => s.observer_user_id !== 'up') };
    return fakeDb(t);
  };

  test('the rest of the card is the card without those visits: coach observations, Coach average and last visit are the coaches\' alone', async () => {
    // the principal's visit today would otherwise be the school's last visit, ahead of the coach's this morning
    tables.sessions.push(visit('p-today', '2026-10-28 13:00', { user_id: 'u2' }));
    const { principalObservations, ...rest } = await Card.getSchoolCard(db, 'coach-1', '901', on());
    expect(principalObservations.rows).toHaveLength(3);
    expect(rest).toEqual(await Card.getSchoolCard(withoutTheirs(), 'coach-1', '901', opts()));
    expect(rest.coachObservations.teachers.map((t) => [t.name, t.count])).toEqual([['Teacher One', 3]]);
    expect(rest.scores.coach).toMatchObject({ count: 3, avg: 50, prevAvg: null });
    expect(rest.teachers.find((t) => t.name === 'Teacher Two').lastVisitDaysAgo).toBeNull();
  });

  test('the switch off: those visits stay coach observations, as before', async () => {
    const off = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(off.coachObservations.teachers.map((t) => [t.name, t.count])).toEqual([['Teacher One', 4], ['Teacher Two', 1]]);
    expect(off.scores.coach).toMatchObject({ count: 5, avg: 60 });
  });

  test('a school only its principal observes has no coach observation and no Coach average', async () => {
    tables.sessions = tables.sessions.filter((s) => s.observation_type == null || s.observer_user_id === 'up');
    const out = await Card.getSchoolCard(db, 'coach-1', '901', on());
    expect(out.coachObservations).toEqual({ count: 0, teachers: [] });
    expect(out.scores.coach).toMatchObject({ count: 0, avg: null });
    expect(out.school.lastVisitDaysAgo).toBeNull();
    expect(out.principalObservations.rows).toHaveLength(2);
  });

  test('a coach\'s visit to the principal\'s own class is still a coach observation', async () => {
    tables.sessions.push(visit('c-of-p', '2026-10-27 12:30', { user_id: 'up', observer_user_id: 'coach-1' }));
    const out = await Card.getSchoolCard(db, 'coach-1', '901', { ...on(), principalRegions: [GB] });
    expect(out.coachObservations.teachers.find((t) => t.name === 'Principal One')).toMatchObject({ count: 1 });
  });

  test('the scores page and the teacher\'s page say the same as the card; the switch off or another region leaves them as they were', async () => {
    const pages = {
      scores: (q, o) => Card.getSchoolScores(q, 'coach-1', '901', 'coach', o),
      dc: (q, o) => Card.getSchoolScores(q, 'coach-1', '901', 'dc', o),
      card: (q, o) => Card.getTeacherCard(q, 'coach-1', PHONE.t1, o),
      hers: (q, o) => Card.getTeacherScores(q, 'coach-1', PHONE.t1, 'coach', o),
    };
    for (const [name, read] of Object.entries(pages)) {
      /* eslint-disable no-await-in-loop */
      const before = await read(db, opts());
      expect([name, await read(db, on())]).toEqual([name, await read(withoutTheirs(), opts())]);
      for (const bad of [[], true, GB, null, ['ICT']]) expect([name, await read(db, { ...opts(), visiblePrincipalRegions: bad })]).toEqual([name, before]);
      /* eslint-enable no-await-in-loop */
    }
    expect((await pages.scores(db, on())).school).toMatchObject({ count: 3, avg: 50 });
    const hers = await pages.hers(db, on());
    expect(hers.reports.map((r) => r.id)).not.toContain('p-done');
    expect(hers.count).toBe(3);
    expect((await pages.card(db, on())).summary.coach).toMatchObject({ count: 3, avg: 50 });
  });

  test('a level keeps the observations of that level\'s teachers', async () => {
    tables.users.find((u) => u.id === 'u2').teacher_level = ['HIGH'];
    const out = await Card.getSchoolCard(db, 'coach-1', '901', { ...on(), level: 'HIGH' });
    expect(out.principalObservations.rows.map((r) => r.id)).toEqual(['p-open']);
  });

  test('a school in another region, the switch off, or a bad value: no field, and the read is never made', async () => {
    const off = JSON.stringify(await Card.getSchoolCard(db, 'coach-1', '901', opts()));
    const ict = JSON.stringify(await Card.getSchoolCard(db, 'coach-2', '902', opts()));
    db.calls.length = 0;
    for (const bad of [[], true, GB, null, ['ICT']]) {
      expect(JSON.stringify(await Card.getSchoolCard(db, 'coach-1', '901', { ...opts(), visiblePrincipalRegions: bad }))).toBe(off);
    }
    expect(JSON.stringify(await Card.getSchoolCard(db, 'coach-2', '902', on()))).toBe(ict);
    expect(db.calls.some((c) => c.tag === 'principal-observations')).toBe(false);
  });

  test('the read is narrowed to the school and to real principals who observed someone else', () => {
    const sql = Card.SQL.principalObservations.replace(/\s+/g, ' ');
    expect(sql).toMatch(/u\.school_id = ANY\(\$1::uuid\[\]\)/);
    expect(sql).toMatch(/ou\.role = 'principal'/);
    expect(sql).toMatch(/c\.observer_user_id IS DISTINCT FROM c\.user_id/);
    expect(sql).toMatch(/ou\.is_test_user IS NOT TRUE/);
    // the other half: who observed is read with each visit, and the last visit leaves out exactly this role
    expect(Card.SQL.sessions).toMatch(/ou\.role AS observer_role/);
    expect(Card.SQL.lastVisitApart).toMatch(/ou\.role IS DISTINCT FROM 'principal'/);
    expect(Card.SQL.lastVisit).not.toMatch(/ou\.role/);
  });
});

// ── bd-33wxxi.2 — the PRINCIPAL's own school: the same card, read through her users.school_id ──────────────────────

describe('getPrincipalSchoolCard — a principal on the principal app sees her own school (counts only)', () => {
  test('her school is her users.school_id: the same school, teachers and counts the coach card gives', async () => {
    const coach = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    const mine = await Card.getPrincipalSchoolCard(db, 'up', opts());
    // the school register's name: a coach's card shows her own leader_schools label, and a principal has none
    expect(mine.school).toMatchObject({ emis: '901', name: 'School One (register)', teachers: coach.school.teachers });
    expect(mine.overview).toEqual(coach.overview);
    expect(mine.tiles).toEqual(coach.tiles);
    expect(mine.levels).toEqual(coach.levels);
    // the principal herself is never one of the teachers (bd-17v39c.4.15), and the test account is out
    expect(mine.teachers.map((t) => t.teacherExtId).sort()).toEqual([PHONE.t1, PHONE.t2].sort());
    expect(mine.teachers.map(({ id, ...row }) => row)).toEqual(coach.teachers);
  });

  test('bd-33wxxi.3 — each teacher row carries her users.id (a row opens her Analytics page); the coach card has none', async () => {
    const coach = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    const mine = await Card.getPrincipalSchoolCard(db, 'up', opts());
    const byExt = Object.fromEntries(mine.teachers.map((t) => [t.teacherExtId, t.id]));
    expect(byExt).toEqual({ [PHONE.t1]: 'u1', [PHONE.t2]: 'u2' });
    expect(coach.teachers.every((t) => !('id' in t))).toBe(true);
  });

  test('Q1: the DC and coach boxes carry counts and makers only — no average, no score, no series', async () => {
    const coach = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    const mine = await Card.getPrincipalSchoolCard(db, 'up', opts());
    expect(mine.scores).toEqual({
      dc: { count: coach.scores.dc.count, makers: coach.scores.dc.makers },
      coach: { count: coach.scores.coach.count, makers: coach.scores.coach.makers },
    });
    expect(JSON.stringify(mine)).not.toMatch(/"avg"|"prevAvg"|"points"|"score"/);
  });

  test('no coach-observations table on a principal\'s card', async () => {
    const mine = await Card.getPrincipalSchoolCard(db, 'up', opts());
    expect(mine).not.toHaveProperty('coachObservations');
  });

  test('anyone who is not a principal, or a principal with no school, reads nothing: null', async () => {
    expect(await Card.getPrincipalSchoolCard(db, 'u1', opts())).toBeNull();
    expect(await Card.getPrincipalSchoolCard(db, 'coach-1', opts())).toBeNull();
    expect(await Card.getPrincipalSchoolCard(db, null, opts())).toBeNull();
    tables.users.find((u) => u.id === 'up').school_id = null;
    expect(await Card.getPrincipalSchoolCard(db, 'up', opts())).toBeNull();
  });

  test('a level reads that level\'s teachers, as on the coach card', async () => {
    const coach = await Card.getSchoolCard(db, 'coach-1', '901', { ...opts(), level: 'primary' });
    const mine = await Card.getPrincipalSchoolCard(db, 'up', { ...opts(), level: 'primary' });
    expect(mine.level).toBe(coach.level);
    expect(mine.teachers.map(({ id, ...row }) => row)).toEqual(coach.teachers);
  });

  test('a TEST principal (the operator\'s own test school) also sees the test accounts at her school; a real one never', async () => {
    const real = await Card.getPrincipalSchoolCard(db, 'up', opts());
    expect(real.teachers.map((t) => t.teacherExtId)).not.toContain(PHONE.tt);
    tables.users.find((u) => u.id === 'up').is_test_user = true;
    const test = await Card.getPrincipalSchoolCard(fakeDb(tables), 'up', opts());
    expect(test.teachers.map((t) => t.teacherExtId)).toContain(PHONE.tt);
    expect(test.school.teachers).toBe(real.school.teachers + 1);
    // the coach card is unchanged by it
    const coach = await Card.getSchoolCard(fakeDb(tables), 'coach-1', '901', opts());
    expect(coach.teachers.map((t) => t.teacherExtId)).not.toContain(PHONE.tt);
  });

  // bd-0r97p6 — a REAL principal (is_test_user false: her real observations must keep counting on real schools' cards)
  // whose school is a TEST school (schools.is_probable_test) saw "No teachers yet" on Pick the teacher, because only
  // her own flag opened the test roster and a test school's teachers are all test accounts.
  test('the principal-school read opens the test roster for a test account OR a test school (schools.is_probable_test)', () => {
    const sql = Card.SQL.principalSchool.replace(/\s+/g, ' ');
    const viewerTest = (sql.match(/SELECT .*?\((.*?)\) AS viewer_test/) || [])[1] || '';
    expect(viewerTest).toMatch(/\bme\.is_test_user IS TRUE\b/);
    expect(viewerTest).toMatch(/\bsch\.is_probable_test IS TRUE\b/);
    expect(viewerTest).toMatch(/ OR /);
  });

  test('a REAL principal at a TEST school sees its test teachers; at a real school she never does', async () => {
    const real = await Card.getPrincipalSchoolCard(db, 'up', opts());
    expect(real.teachers.map((t) => t.teacherExtId)).not.toContain(PHONE.tt);
    tables.schools.find((s) => s.id === 's1').is_probable_test = true;
    const atTest = await Card.getPrincipalSchoolCard(fakeDb(tables), 'up', opts());
    expect(atTest.teachers.map((t) => t.teacherExtId)).toContain(PHONE.tt);
    expect(atTest.school.teachers).toBe(real.school.teachers + 1);
    // her own account stays real, and the coach card of that school is unchanged by it
    expect(tables.users.find((u) => u.id === 'up').is_test_user).toBe(false);
    const coach = await Card.getSchoolCard(fakeDb(tables), 'coach-1', '901', opts());
    expect(coach.teachers.map((t) => t.teacherExtId)).not.toContain(PHONE.tt);
  });
});


describe('a FICO17 v6 field-form visit is a field-form visit (rubric fico17_v6; FICO6 R16)', () => {
  const asV6 = () => { tables.sessions.find((s) => s.id === 'h4').analysis_data.observe2 = { rubric: 'fico17_v6' }; };

  test('counted, listed as observe2, never averaged or charted with the FICO form (as fico17)', async () => {
    asV6();
    const card = await Card.getTeacherCard(db, 'coach-1', PHONE.t1, opts());
    expect(card.summary.coach).toEqual({ count: 3, avg: 50, prevAvg: null });
    const out = await Card.getTeacherScores(db, 'coach-1', PHONE.t1, 'coach', opts());
    expect(out).toMatchObject({ kind: 'coach', count: 3, avg: 50 });
    expect(out.series).toEqual([{ id: 'h1', date: '2026-10-26', score: 50 }]);
    expect(out.reports.find((x) => x.id === 'h4')).toMatchObject({ score: null, form: 'observe2' });
    const school = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(school.scores.coach).toMatchObject({ count: 3, avg: 50, points: [{ id: 'h1', date: '2026-10-26', score: 50, teacherExtId: PHONE.t1 }] });
  });

  test('opens marked observe2', async () => {
    asV6();
    expect(await Card.getSession(db, 'coach-1', 'h4', opts())).toMatchObject({ kind: 'coach', form: 'observe2', reviewed: true });
  });

  test('every read gives what the fico17 visit gives', async () => {
    const reads = async () => Promise.all([
      Card.getTeacherCard(db, 'coach-1', PHONE.t1, opts()),
      Card.getTeacherScores(db, 'coach-1', PHONE.t1, 'coach', opts()),
      Card.getSchoolCard(db, 'coach-1', '901', opts()),
      Card.getSchoolScores(db, 'coach-1', '901', 'coach', opts()),
      Card.getSession(db, 'coach-1', 'h4', opts()),
    ]);
    const v5 = await reads();
    tables = baseTables();
    db = fakeDb(tables);
    asV6();
    const v6 = await reads();
    // bd-ra8xu.43: the one difference is the session's own rubric label, which names what each visit was scored with.
    expect(v5[4].rubric).toBe('FICO17 v5');
    expect(v6[4].rubric).toBe('FICO17 v6');
    delete v5[4].rubric;
    delete v6[4].rubric;
    expect(v6).toEqual(v5);
  });
});

// ── queue #282 / bd-ra8xu.64.2: a self-recording scored on FICO17 v6 (the 11) is still Digital Coach use ─────────────

/** A switched-on self-recording: v6 sections under their own keys, no V3 score at the top, the V3 analysis kept apart. */
function v6Analysis(extra = {}) {
  const row = (id, result) => ({ id, name: `Name of ${id}`, kind: 'dc', result, score: typeof result === 'number' ? result : null, applicable: typeof result === 'number' });
  return {
    framework: 'fico17_v6', rubric: 'fico17_v6', indicator_set: 'dc11', grade: 3, subject: 'math',
    scores: { overall_marks: 18, overall_max_marks: 28, overall_percentage: 64.3, counted: 7, rubric: 'fico17_v6' },
    domains: {
      v6_teacher: { key: 'C', name: 'What the teacher does', domain_score: 10, domain_max: 16, indicators_applicable: 4,
        indicators: [row('C1', 3), row('C2', 2), row('C4', 'IE'), row('C6', 3), row('C8', 2)] },
      // every row couldn't-tell: not assessed, never 0/0
      v6_children: { key: 'D', name: 'What the children do', domain_score: 0, domain_max: 0, indicators_applicable: 0,
        indicators: [row('D1', 'IE'), row('D5', 'IE')] },
      v6_subject: { key: 'F', name: 'Subject knowledge', domain_score: 8, domain_max: 12, indicators_applicable: 3,
        indicators: [row('F1', 3), row('F2', 3), row('F3', 2), row('F4', 'IE')] },
    },
    lp_fidelity: { status: 'ok', fidelity_pct: 50, moves: [{ move_id: 'm1', phase: 'warm_up', bucket: 'must_happen', verdict: 'executed', text: 'Warm up' }] },
    v3_fico: analysis(55),
    ...extra,
  };
}

describe('queue #282 / bd-ra8xu.64.2: a v6 self-recording counts as Digital Coach use, never in a V3 average', () => {
  const addV6 = () => tables.sessions.push({ id: 'v1', user_id: 'u2', created_at: pk('2026-10-27 10:00'), status: 'completed', observation_type: null, analysis_data: v6Analysis() });

  test('isDcObservation: a completed v6 self-recording with no V3 score counts; one with no score at all still does not', () => {
    expect(Card.isDcObservation({ observation_type: null, status: 'completed', duplicate_of_session_id: null }, null, 'fico17_v6')).toBe(true);
    expect(Card.isDcObservation({ observation_type: null, status: 'completed', duplicate_of_session_id: 'x' }, null, 'fico17_v6')).toBe(false);
    expect(Card.isDcObservation({ observation_type: null, status: 'completed' }, null, null)).toBe(false);
  });

  test('the school card: her v6 lesson is in the DC tally and makers; the DC average stays the V3 lessons only', async () => {
    addV6();
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.tiles.find((t) => t.feature === 'dc')).toMatchObject({ total: 3, makers: 2, series: [1, 1, 1, 0, 0] });
    expect(out.scores.dc).toMatchObject({ count: 3, makers: 2, avg: 65 });
    expect(out.scores.dc.points.map((p) => p.id)).toEqual(['d1', 'd5']);
    expect(out.overview.active.now).toBe(2);
  });

  test('the principal\'s card counts it too', async () => {
    addV6();
    const mine = await Card.getPrincipalSchoolCard(db, 'up', opts());
    expect(mine.scores.dc).toEqual({ count: 3, makers: 2 });
  });

  test('her DC scores page lists it, with no V3 score', async () => {
    addV6();
    const out = await Card.getTeacherScores(db, 'coach-1', PHONE.t2, 'dc', opts());
    expect(out).toMatchObject({ count: 1, avg: null, series: [] });
    expect(out.reports.map((r) => [r.id, r.score])).toEqual([['v1', null]]);
  });

  test('the coach view of a v6 report: its own sections (C, D, F from the v6 rows; D not assessed) and plan, its practices on 1-4', async () => {
    addV6();
    const out = await Card.getSession(db, 'coach-1', 'v1', opts());
    expect(out.sections).toEqual([
      { code: 'B', name: 'Lesson Plan Fidelity', pct: 50 },
      { code: 'C', name: 'What the teacher does', pct: 63 },
      { code: 'D', name: 'What the children do', pct: null },
      { code: 'F', name: 'Subject knowledge', pct: 67 },
    ]);
    expect(out.overall).toBe(64);
    expect(out.practices.map((p) => p.id)).toEqual(['C1', 'C2', 'C4', 'C6', 'C8', 'D1', 'D5', 'F1', 'F2', 'F3', 'F4']);
    expect(out.practices.find((p) => p.id === 'C1')).toEqual({ id: 'C1', name: 'Name of C1', section: 'C', score: 3, scaleMax: 4 });
    expect(out.practices.find((p) => p.id === 'D1').score).toBeNull();
  });
});


// ── bd-d2bdah: a school a teacher added says so, and the NFE flag shows ─────────────────────────────────────────────
describe('the school a teacher added (bd-d2bdah)', () => {
  test('a normal school carries no flag', async () => {
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.school).not.toHaveProperty('schoolType');
    expect(out.school).not.toHaveProperty('addedByTeacher');
  });
  test('an unreviewed teacher-created school is tagged; an NFE one says nfe', async () => {
    tables.schools[0] = { ...tables.schools[0], source_system: 'teacher_created', school_type: 'nfe', reviewed_at: null };
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.school).toMatchObject({ schoolType: 'nfe', addedByTeacher: true });
  });
  test('once reviewed, the "added by a teacher" tag goes; the type stays', async () => {
    tables.schools[0] = { ...tables.schools[0], source_system: 'teacher_created', school_type: 'formal', reviewed_at: '2026-12-11T00:00:00Z' };
    const out = await Card.getSchoolCard(db, 'coach-1', '901', opts());
    expect(out.school).toMatchObject({ schoolType: 'formal' });
    expect(out.school).not.toHaveProperty('addedByTeacher');
  });
  test('a type that is neither nfe nor formal reads as unknown', async () => {
    tables.schools[0] = { ...tables.schools[0], school_type: 'whatever' };
    expect((await Card.getSchoolCard(db, 'coach-1', '901', opts())).school).not.toHaveProperty('schoolType');
  });
});
