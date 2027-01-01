/**
 * bd-o15qnr.3 — the coach app v2's read side. Every number is computed from
 * tables that already exist (observation_schedules, coaching_sessions,
 * teacher_training_progress, leader_schools, the patch resolver); nothing new
 * is stored. A HITL visit is a coaching_sessions row with
 * observation_type='leader_observation'; a DC session is one the teacher
 * recorded herself (observation_type null).
 */

const SVC = require('../../dashboard/services/coach-v2.service');
const Card = require('../../dashboard/services/coach-school-card.service');
const { PATCH_TEACHERS_SQL } = require('../../dashboard/services/leader-patch.service');

const ME = 'coach-me';
const TODAY = '2026-10-06'; // a Tuesday

const pct = (n) => ({ scores: { percentage: n } });

/** Patch rows exactly as PATCH_TEACHERS_SQL returns them. */
const PATCH = [
  {
    teacher_ext_id: '923001110001', name: 'Ayesha Bibi', phone: '923001110001', school_ext_id: 'niete:110',
    role: 'teacher', rumi_user_id: 'u-ayesha', coaching_sessions: 7, observations: 3, training_modules: 4,
    last_analysis_data: pct(61), school_name: 'IMSG I-10/1', teacher_level: ['PRIMARY'],
  },
  {
    teacher_ext_id: '923001110002', name: 'Mehwish Khan', phone: '923001110002', school_ext_id: 'niete:110',
    role: 'teacher', rumi_user_id: 'u-mehwish', coaching_sessions: 11, observations: 4, training_modules: 6,
    last_analysis_data: pct(72), school_name: 'IMSG I-10/1', teacher_level: ['HIGH', 'MIDDLE'],
  },
  {
    teacher_ext_id: '923001110003', name: 'Farah Naz', phone: '923001110003', school_ext_id: 'niete:620',
    role: 'teacher', rumi_user_id: 'u-farah', coaching_sessions: 2, observations: 0, training_modules: 0,
    last_analysis_data: null, school_name: 'IMSG G-6/2',
  },
  {
    teacher_ext_id: '923001110004', name: 'Not On Rumi', phone: '923001110004', school_ext_id: 'niete:620',
    role: 'teacher', rumi_user_id: null, coaching_sessions: 0, observations: 0, training_modules: 0,
    last_analysis_data: null, school_name: 'IMSG G-6/2',
  },
];

const LEADER_SCHOOLS = [
  { school_ext_id: 'niete:110', school_name: 'IMSG I-10/1', emis: '110' },
  { school_ext_id: 'niete:620', school_name: 'IMSG G-6/2', emis: '620' },
  { school_ext_id: 'niete:999', school_name: 'IMSB Empty', emis: '999' },
];

/** HITL visits of the patch teachers (any observer). */
const FACTS = [
  { user_id: 'u-ayesha', created_at: '2026-09-14T09:00:00Z', status: 'observer_review_complete', analysis_data: pct(61) },
  { user_id: 'u-ayesha', created_at: '2026-08-20T09:00:00Z', status: 'completed', analysis_data: pct(64) },
  { user_id: 'u-ayesha', created_at: '2026-07-12T09:00:00Z', status: 'completed', analysis_data: pct(58) },
  // in flight: counts as a visit, never as a score
  { user_id: 'u-mehwish', created_at: '2026-10-06T04:00:00Z', status: 'awaiting_observer_review', analysis_data: pct(10) },
  { user_id: 'u-mehwish', created_at: '2026-09-01T09:00:00Z', status: 'completed', analysis_data: pct(72) },
];

const TRAINING = [
  { user_id: 'u-ayesha', last_training_at: '2026-09-24T10:00:00Z' },
];

/** This coach's observations, for school visits and reports. */
const COACH_SESSIONS = [
  { id: 's-waiting-draft', user_id: 'u-mehwish', created_at: '2026-10-06T04:00:00Z', status: 'awaiting_observer_review', debrief_status: 'pending', analysis_data: null, audio_url: 'https://r2/classroom_audio/coach-me/2026-10/portal_ab12.webm', teacher_name: 'Mehwish Khan', teacher_phone: '923001110002', sched_teacher_name: 'Mehwish Khan', sched_school_name: 'IMSG I-10/1', sched_school_ext_id: 'niete:110', sched_teacher_ext_id: '923001110002' },
  { id: 's-waiting-talk', user_id: 'u-ayesha', created_at: '2026-10-05T09:00:00Z', status: 'observer_review_complete', debrief_status: 'pending', analysis_data: pct(66), audio_url: 'https://r2/classroom_audio/coach-me/2026-10/wa_123.ogg', teacher_name: 'Ayesha Bibi', teacher_phone: '923001110001', sched_teacher_name: null, sched_school_name: null, sched_school_ext_id: null, sched_teacher_ext_id: null },
  { id: 's-analysing', user_id: 'u-ayesha', created_at: '2026-10-05T08:00:00Z', status: 'transcribing', debrief_status: 'pending', analysis_data: null, audio_url: null, teacher_name: 'Ayesha Bibi', teacher_phone: '923001110001', sched_teacher_name: null, sched_school_name: 'IMSG I-10/1', sched_school_ext_id: 'niete:110', sched_teacher_ext_id: null },
  { id: 's-sent', user_id: 'u-ayesha', created_at: '2026-09-14T09:00:00Z', status: 'observer_review_complete', debrief_status: 'done', analysis_data: { ...pct(61), teacher_delivery: { status: 'sent' } }, audio_url: null, teacher_name: 'Ayesha Bibi', teacher_phone: '923001110001', sched_teacher_name: 'Ayesha Bibi', sched_school_name: 'IMSG I-10/1', sched_school_ext_id: 'niete:110', sched_teacher_ext_id: '923001110001' },
  { id: 's-old', user_id: 'u-ayesha', created_at: '2026-05-01T09:00:00Z', status: 'completed', debrief_status: null, analysis_data: pct(50), audio_url: null, teacher_name: 'Ayesha Bibi', teacher_phone: '923001110001', sched_teacher_name: null, sched_school_name: null, sched_school_ext_id: null, sched_teacher_ext_id: null },
  { id: 's-failed', user_id: 'u-farah', created_at: '2026-10-04T09:00:00Z', status: 'failed', debrief_status: 'pending', analysis_data: null, audio_url: null, teacher_name: 'Farah Naz', teacher_phone: '923001110003', sched_teacher_name: null, sched_school_name: null, sched_school_ext_id: null, sched_teacher_ext_id: null },
];

const MY_SCHEDULES = [
  { id: 'v-overdue', leader_user_id: ME, teacher_name: 'Sadia Noor', school_name: 'IMCB G-9/4', school_ext_id: 'niete:494', teacher_ext_id: '923009990001', scheduled_for: '2026-10-02', scheduled_slot: '09:00', status: 'upcoming', session_id: null },
  { id: 'v-done', leader_user_id: ME, teacher_name: 'Mehwish Khan', school_name: 'IMSG I-10/1', school_ext_id: 'niete:110', teacher_ext_id: '923001110002', scheduled_for: TODAY, scheduled_slot: '09:00', status: 'done', session_id: 's-waiting-draft' },
  { id: 'v-late', leader_user_id: ME, teacher_name: 'Rabia Saleem', school_name: 'IMCG F-7/2', school_ext_id: 'niete:72', teacher_ext_id: '923001110009', scheduled_for: TODAY, scheduled_slot: '14:00', status: 'upcoming', session_id: null },
  { id: 'v-next', leader_user_id: ME, teacher_name: 'Ayesha Bibi', school_name: 'IMSG I-10/1', school_ext_id: 'niete:110', teacher_ext_id: '923001110001', scheduled_for: TODAY, scheduled_slot: '11:30', status: 'upcoming', session_id: null },
  { id: 'v-wed', leader_user_id: ME, teacher_name: 'Nadia Parveen', school_name: 'IMS Tarnol', school_ext_id: 'niete:801', teacher_ext_id: '923001110010', scheduled_for: '2026-10-07', scheduled_slot: null, status: 'upcoming', session_id: null },
];

function fakeQuery(overrides = {}) {
  const calls = [];
  const q = async (sql, params) => {
    calls.push({ sql, params });
    const S = SVC.SQL;
    if (S.TEACHING_PRINCIPALS && sql === S.TEACHING_PRINCIPALS) return { rows: (overrides.teaching || []).filter((r) => params[0].includes(r.id) && params[1].includes(r.region)) };
    if (sql === PATCH_TEACHERS_SQL) return { rows: overrides.patch || PATCH };
    if (sql === S.LEADER_SCHOOLS) return { rows: LEADER_SCHOOLS };
    if (sql === S.TEACHER_FACTS) return { rows: (overrides.facts || FACTS).filter((f) => params[0].includes(f.user_id)) };
    if (sql === S.TEACHER_TRAINING) return { rows: TRAINING.filter((t) => params[0].includes(t.user_id)) };
    if (sql === S.COACH_SESSIONS) return { rows: COACH_SESSIONS };
    if (sql === S.MY_SCHEDULES) return { rows: MY_SCHEDULES };
    if (sql === S.SCHEDULE_BY_ID) return { rows: MY_SCHEDULES.filter((r) => r.id === params[0]) };
    // bd-o15qnr.20 — lesson plans opened, one teacher at a time
    if (sql === S.LP_OPENED) return { rows: [{ n: 0 }] };
    // bd-o15qnr.8 — the next upcoming visit on or after today (any date)
    if (sql === S.NEXT_VISIT) {
      const up = MY_SCHEDULES.filter((r) => r.status === 'upcoming' && r.scheduled_for >= params[1])
        .sort((a, b) => (a.scheduled_for + (a.scheduled_slot || '~')).localeCompare(b.scheduled_for + (b.scheduled_slot || '~')));
      return { rows: up.slice(0, 1) };
    }
    if (sql === S.TEACHER_HISTORY) return { rows: overrides.history || [] };
    if (sql === S.TEACHER_LEVELS) return { rows: [] }; // bd-o15qnr.13
    if (sql === S.TEAM_TOTALS) return { rows: [{ today: 46, week: 212, month: 840 }] };
    if (sql === S.TEAM_DAYS) return { rows: [{ day: '2026-10-05', n: 41 }, { day: '2026-10-06', n: 46 }] };
    if (sql === S.TEAM_VISITS) return { rows: overrides.team || [] };
    if (sql === S.COACHES) return { rows: [{ id: ME, name: 'Hataf Atif' }, { id: 'coach-2', name: 'Imran S' }] };
    throw new Error(`unexpected SQL: ${sql.slice(0, 60)}`);
  };
  q.calls = calls;
  return q;
}

describe('getCoachPeople — the Teachers and Schools tabs', () => {
  test('teachers carry the five numbers, computed from existing tables', async () => {
    const { teachers } = await SVC.getCoachPeople(fakeQuery(), ME, { today: TODAY });
    const ayesha = teachers.find((t) => t.name === 'Ayesha Bibi');
    expect(ayesha).toMatchObject({
      teacherExtId: '923001110001', phone: '923001110001', schoolName: 'IMSG I-10/1', schoolExtId: 'niete:110',
      hitl: 3, dc: 7, avgHitl: 61, daysSinceVisit: 22, daysSinceTraining: 12,
    });
  });

  test('an in-flight observation counts as a visit but never as a score', async () => {
    const { teachers } = await SVC.getCoachPeople(fakeQuery(), ME, { today: TODAY });
    const mehwish = teachers.find((t) => t.name === 'Mehwish Khan');
    expect(mehwish.daysSinceVisit).toBe(0);
    expect(mehwish.avgHitl).toBe(72);
  });

  test('never visited, never trained, or not on Rumi: null, so the screen shows a dash', async () => {
    const { teachers } = await SVC.getCoachPeople(fakeQuery(), ME, { today: TODAY });
    const farah = teachers.find((t) => t.name === 'Farah Naz');
    expect(farah).toMatchObject({ daysSinceVisit: null, avgHitl: null, daysSinceTraining: null, hitl: 0, dc: 2 });
    const off = teachers.find((t) => t.phone === '923001110004');
    expect(off).toMatchObject({ daysSinceVisit: null, avgHitl: null });
  });

  test('facts and training are read once for every on-Rumi teacher, never per row', async () => {
    const q = fakeQuery();
    await SVC.getCoachPeople(q, ME, { today: TODAY });
    const facts = q.calls.filter((c) => c.sql === SVC.SQL.TEACHER_FACTS);
    expect(facts).toHaveLength(1);
    expect(facts[0].params[0].sort()).toEqual(['u-ayesha', 'u-farah', 'u-mehwish']);
  });

  // bd-ewbzns.1 — the Primary / Middle / High filter on My schools reads her levels off her row.
  test('teachers carry their teaching levels (users.teacher_level, canonical order; none recorded is [])', async () => {
    const { teachers } = await SVC.getCoachPeople(fakeQuery(), ME, { today: TODAY });
    const by = Object.fromEntries(teachers.map((t) => [t.name, t.levels]));
    expect(by['Ayesha Bibi']).toEqual(['PRIMARY']);
    expect(by['Mehwish Khan']).toEqual(['MIDDLE', 'HIGH']);
    expect(by['Not On Rumi']).toEqual([]);
  });

  test('schools: every assigned school, even one with no teachers yet', async () => {
    const { schools } = await SVC.getCoachPeople(fakeQuery(), ME, { today: TODAY });
    expect(schools.map((s) => s.name).sort()).toEqual(['IMSB Empty', 'IMSG G-6/2', 'IMSG I-10/1']);
    const empty = schools.find((s) => s.name === 'IMSB Empty');
    expect(empty).toMatchObject({ emis: '999', teachers: 0, visits: 0, daysSinceVisit: null, avgHitl: null });
  });

  test('a school counts THIS coach\'s visits in the last 90 days, and days since her last one', async () => {
    const { schools } = await SVC.getCoachPeople(fakeQuery(), ME, { today: TODAY });
    const i10 = schools.find((s) => s.emis === '110');
    // s-waiting-draft, s-waiting-talk, s-analysing, s-sent are inside 90 days; s-old is not; failed never counts
    expect(i10).toMatchObject({ teachers: 2, visits: 4, daysSinceVisit: 0 });
    // average of the scored HITL visits of its teachers: 61, 64, 58, 72
    expect(i10.avgHitl).toBe(63.8);
  });
});

// bd-17v39c.4.16 (queue #47) — the Schools tab row counts teachers only, as the
// School card does since #44. Principals stay in the roster (Edit teacher's list
// needs them), flagged, but never in "N teachers", the Teachers number or the avg.
describe('getCoachPeople — principals are not counted on the Schools tab', () => {
  const principal = (ext, name, school, rumi) => ({
    teacher_ext_id: ext, name, phone: ext, school_ext_id: school, role: 'principal', rumi_user_id: rumi,
    coaching_sessions: 1, observations: 1, training_modules: 0, last_analysis_data: pct(95),
    school_name: school === 'niete:110' ? 'IMSG I-10/1' : 'IMSG G-6/2',
  });
  const SANA = {
    teacher_ext_id: '923001110005', name: 'Sana Iqbal', phone: '923001110005', school_ext_id: 'niete:110',
    role: 'teacher', rumi_user_id: 'u-sana', coaching_sessions: 0, observations: 0, training_modules: 0,
    last_analysis_data: null, school_name: 'IMSG I-10/1',
  };
  // I-10/1: three teachers and one principal (who has a score); G-6/2: two teachers and two principals.
  const patch = [
    ...PATCH, SANA,
    principal('923001119001', 'Head I-10', 'niete:110', 'u-head110'),
    principal('923001119002', 'Head G-6 A', 'niete:620', 'u-head620a'),
    principal('923001119003', 'Head G-6 B', 'niete:620', 'u-head620b'),
  ];
  const facts = [
    ...FACTS,
    { user_id: 'u-head110', created_at: '2026-09-20T09:00:00Z', status: 'completed', analysis_data: pct(95) },
    { user_id: 'u-head620a', created_at: '2026-09-21T09:00:00Z', status: 'completed', analysis_data: pct(90) },
  ];
  const q = () => fakeQuery({ patch, facts });

  test('"N teachers" is role teacher only: 3 at I-10/1, 2 at G-6/2 with two principals', async () => {
    const { schools } = await SVC.getCoachPeople(q(), ME, { today: TODAY });
    expect(schools.find((s) => s.emis === '110').teachers).toBe(3);
    expect(schools.find((s) => s.emis === '620').teachers).toBe(2);
  });

  test('the avg leaves out a principal\'s scores', async () => {
    const { schools } = await SVC.getCoachPeople(q(), ME, { today: TODAY });
    // the teachers' scored visits only: 61, 64, 58, 72 (not the principal's 95)
    expect(schools.find((s) => s.emis === '110').avgHitl).toBe(63.8);
    // G-6/2's teachers have no scores; the principal's 90 does not make one
    expect(schools.find((s) => s.emis === '620').avgHitl).toBeNull();
  });

  test('the people list still carries every principal, flagged', async () => {
    const { teachers } = await SVC.getCoachPeople(q(), ME, { today: TODAY });
    expect(teachers.filter((t) => t.isPrincipal).map((t) => t.name).sort())
      .toEqual(['Head G-6 A', 'Head G-6 B', 'Head I-10']);
  });

  // Home's "N teachers" tile is the same total as the Teachers tab number.
  test('Home\'s teacher count leaves out principals: 5 teachers, 3 principals', async () => {
    const out = await SVC.getCoachHome(q(), ME, { today: TODAY });
    expect(out.counts.teachers).toBe(5);
  });

  // coach_card_principals_teach_regions already counts them on the School card; these screens then disagreed with it.
  describe('in a region whose principals count as teachers (opts.principalRegions)', () => {
    const teaching = [{ id: 'u-head110', region: 'gilgit-baltistan' }, { id: 'u-head620a', region: 'ict' }, { id: 'u-head620b', region: 'ict' }];
    const on = { today: TODAY, principalRegions: ['Gilgit-Baltistan'] };
    const db = () => fakeQuery({ patch, facts, teaching });

    test('her school counts her and her scores; a school in another region is as before', async () => {
      const { schools } = await SVC.getCoachPeople(db(), ME, on);
      expect(schools.find((s) => s.emis === '110').teachers).toBe(4);
      expect(schools.find((s) => s.emis === '110').avgHitl).toBe(70);
      expect(schools.find((s) => s.emis === '620')).toMatchObject({ teachers: 2, avgHitl: null });
    });

    test('only she is marked as teaching, and she keeps her Principal flag', async () => {
      const { teachers } = await SVC.getCoachPeople(db(), ME, on);
      expect(teachers.filter((t) => t.teaches).map((t) => [t.name, t.isPrincipal])).toEqual([['Head I-10', true]]);
    });

    test('Home counts her too: 6 teachers', async () => {
      expect((await SVC.getCoachHome(db(), ME, on)).counts.teachers).toBe(6);
    });

    test('no region listed: the same answer as today, and the region is never read', async () => {
      const before = JSON.stringify(await SVC.getCoachPeople(db(), ME, { today: TODAY }));
      const q2 = db();
      expect(JSON.stringify(await SVC.getCoachPeople(q2, ME, { today: TODAY, principalRegions: [] }))).toBe(before);
      expect(q2.calls.some((c) => c.sql === SVC.SQL.TEACHING_PRINCIPALS)).toBe(false);
      expect(before).not.toMatch(/"teaches"/);
    });
  });

  test('getCoachSchool returns all four people at I-10/1, the principal flagged; the school says 3', async () => {
    const out = await SVC.getCoachSchool(q(), ME, '110', { today: TODAY });
    expect(out.school.teachers).toBe(3);
    expect(out.teachers.map((t) => [t.name, t.isPrincipal]).sort()).toEqual([
      ['Ayesha Bibi', false], ['Head I-10', true], ['Mehwish Khan', false], ['Sana Iqbal', false],
    ]);
  });
});

// A principal who records their own class is stored as observing themselves. Where principals are shown apart
// (opts.visiblePrincipalRegions, principals_visible_regions) that is not a visit; everywhere else nothing moves.
describe('self-observations on My schools', () => {
  const head = {
    teacher_ext_id: '923001110005', name: 'Head I-10', phone: '923001110005', school_ext_id: 'niete:110',
    role: 'principal', rumi_user_id: 'u-head', coaching_sessions: 0, observations: 2, training_modules: 0,
    last_analysis_data: null, school_name: 'IMSG I-10/1',
  };
  const by = (observer, day, score, extra = {}) => ({ user_id: 'u-head', observer_user_id: observer, created_at: `${day}T09:00:00Z`, status: 'completed', analysis_data: pct(score), ...extra });
  const facts = [...FACTS, by('u-head', '2026-10-01', 10), by('coach-2', '2026-09-20', 80), by('u-head', '2026-10-02', 5, { status: 'awaiting_observer_review' })];
  const GB = ['Gilgit-Baltistan'];
  const db = (region = 'gilgit-baltistan') => fakeQuery({ patch: [...PATCH, head], facts, teaching: [{ id: 'u-head', region }] });
  const read = async (opts, q = db()) => {
    const out = await SVC.getCoachPeople(q, ME, { today: TODAY, principalRegions: GB, ...opts });
    return { head: out.teachers.find((t) => t.name === 'Head I-10'), school: out.schools.find((s) => s.emis === '110'), out };
  };

  test('listed: not in the count, the average or the last visit; another person\'s visit to them is', async () => {
    const { head: h, school } = await read({ visiblePrincipalRegions: GB });
    expect(h).toMatchObject({ hitl: 1, avgHitl: 80, lastVisitScore: 80, lastVisitAt: '2026-09-20T09:00:00Z' });
    // (61 + 64 + 58 + 72 + 80) / 5
    expect(school.avgHitl).toBe(67);
  });

  test('nothing listed, or a school in another region: as before', async () => {
    const before = await read({});
    expect(before.head).toMatchObject({ hitl: 2, avgHitl: 45 });
    expect(before.school.avgHitl).toBe(57.5);
    expect((await read({ visiblePrincipalRegions: [] })).out).toEqual(before.out);
    const ict = await read({ visiblePrincipalRegions: GB, principalRegions: ['ICT'] }, db('ict'));
    expect(ict.out).toEqual((await read({ principalRegions: ['ICT'] }, db('ict'))).out);
    expect(ict.head).toMatchObject({ hitl: 2, avgHitl: 45 });
  });

  test('no self-observation in the patch: the region is never read for it', async () => {
    const q = fakeQuery();
    const on = await SVC.getCoachPeople(q, ME, { today: TODAY, visiblePrincipalRegions: GB });
    expect(q.calls.some((c) => c.sql === SVC.SQL.TEACHING_PRINCIPALS)).toBe(false);
    expect(on).toEqual(await SVC.getCoachPeople(fakeQuery(), ME, { today: TODAY }));
  });

  test('their own page agrees', async () => {
    const out = await SVC.getCoachTeacher(db(), ME, '923001110005', { today: TODAY, visiblePrincipalRegions: GB });
    expect(out.teacher).toMatchObject({ hitl: 1, avgHitl: 80 });
  });
});

// An observation a principal made has its own list on the School card and is not a coach observation there. Where principals
// are shown apart, the coach score, the count and the last visit here leave it out too, so My schools agrees with the card.
describe("principals' observations of their teachers on My schools", () => {
  const GB = ['Gilgit-Baltistan'];
  const made = (role, user, day, score, extra = {}) => ({
    user_id: user, observer_user_id: `u-${role}`, observer_role: role, created_at: `${day}T09:00:00Z`, status: 'completed', analysis_data: pct(score), ...extra,
  });
  const byCoach = FACTS.map((f) => ({ ...f, observer_user_id: 'coach-2', observer_role: 'coach' }));
  // Ayesha: three coach visits, then her principal's. Mehwish: an unfinished one. Farah: her principal's visit only.
  const byPrincipal = [
    made('principal', 'u-ayesha', '2026-10-03', 90),
    made('principal', 'u-mehwish', '2026-10-06', 20, { status: 'awaiting_observer_review' }),
    made('principal', 'u-farah', '2026-10-01', 40),
  ];
  // the patch's own count holds every finished visit, whoever made it
  const counted = { 'u-ayesha': 1, 'u-farah': 1 };
  const patch = PATCH.map((p) => ({ ...p, observations: p.observations + (counted[p.rumi_user_id] || 0) }));
  const region = (r) => ['u-ayesha', 'u-mehwish', 'u-farah'].map((id) => ({ id, region: r }));
  const db = (r = 'gilgit-baltistan') => fakeQuery({ patch, facts: [...byCoach, ...byPrincipal], teaching: region(r) });
  const withoutTheirs = () => fakeQuery({ facts: byCoach });
  const on = { today: TODAY, visiblePrincipalRegions: GB };

  /** The answer without the one field that says a principal visited. */
  const numbersOf = (out) => ({ ...out, teachers: out.teachers.map(({ daysSincePrincipalVisit, ...t }) => t) });

  test('listed: every number is the one without those visits', async () => {
    const out = await SVC.getCoachPeople(db(), ME, on);
    expect(numbersOf(out)).toEqual(await SVC.getCoachPeople(withoutTheirs(), ME, { today: TODAY }));
    expect(out.teachers.find((t) => t.name === 'Ayesha Bibi')).toMatchObject({ hitl: 3, avgHitl: 61, daysSinceVisit: 22, lastVisitScore: 61 });
    // (61 + 64 + 58 + 72) / 4
    expect(out.schools.find((s) => s.emis === '110').avgHitl).toBe(63.8);
  });

  test('a school only its principal observed has no coach score, no count and no last visit', async () => {
    const { teachers, schools } = await SVC.getCoachPeople(db(), ME, on);
    expect(teachers.find((t) => t.name === 'Farah Naz')).toMatchObject({ hitl: 0, avgHitl: null, lastVisitAt: null, daysSinceVisit: null, lastVisitScore: null });
    expect(schools.find((s) => s.emis === '620')).toMatchObject({ visits: 0, daysSinceVisit: null, avgHitl: null });
  });

  test('listed: the principal\'s latest visit is said on its own, finished or not, only on a teacher who has one', async () => {
    const facts = [...byCoach.filter((f) => f.user_id !== 'u-mehwish'), made('principal', 'u-ayesha', '2026-09-20', 50), ...byPrincipal];
    const { teachers } = await SVC.getCoachPeople(fakeQuery({ patch, facts, teaching: region('gilgit-baltistan') }), ME, on);
    const said = (name) => { const t = teachers.find((x) => x.name === name); return [t.daysSinceVisit, t.daysSincePrincipalVisit]; };
    expect(said('Ayesha Bibi')).toEqual([22, 3]);
    expect(said('Mehwish Khan')).toEqual([null, 0]);
    expect(said('Farah Naz')).toEqual([null, 5]);
    expect(teachers.find((t) => t.name === 'Not On Rumi')).not.toHaveProperty('daysSincePrincipalVisit');
  });

  test('a principal observing their own class is no visit of either kind; another principal\'s visit to them is', async () => {
    const head = { ...PATCH[0], teacher_ext_id: '923001110005', name: 'Head I-10', role: 'principal', rumi_user_id: 'u-head', observations: 1 };
    const own = made('principal', 'u-head', '2026-10-05', 90, { observer_user_id: 'u-head' });
    const read = async (facts) => (await SVC.getCoachPeople(fakeQuery({ patch: [head], facts, teaching: [{ id: 'u-head', region: 'gilgit-baltistan' }] }), ME, on)).teachers[0];
    const self = await read([own]);
    expect(self).toMatchObject({ hitl: 0, avgHitl: null, daysSinceVisit: null });
    expect(self).not.toHaveProperty('daysSincePrincipalVisit');
    expect(await read([own, made('principal', 'u-head', '2026-10-02', 70)])).toMatchObject({ daysSinceVisit: null, daysSincePrincipalVisit: 4 });
  });

  test('not set, malformed or another region: as before, and nothing is read with no region listed', async () => {
    const before = await SVC.getCoachPeople(db(), ME, { today: TODAY });
    expect(before.teachers.find((t) => t.name === 'Ayesha Bibi')).toMatchObject({ hitl: 4, avgHitl: 68.3, daysSinceVisit: 3 });
    expect(before.teachers.find((t) => t.name === 'Farah Naz')).toMatchObject({ hitl: 1, avgHitl: 40 });
    expect(JSON.stringify(before)).not.toContain('daysSincePrincipalVisit');
    for (const bad of [[], null, true, 'Gilgit-Baltistan', {}]) {
      const q = db();
      // eslint-disable-next-line no-await-in-loop
      expect(await SVC.getCoachPeople(q, ME, { today: TODAY, visiblePrincipalRegions: bad })).toEqual(before);
      expect(q.calls.some((c) => c.sql === SVC.SQL.TEACHING_PRINCIPALS)).toBe(false);
    }
    expect(await SVC.getCoachPeople(db(), ME, { today: TODAY, visiblePrincipalRegions: ['ICT'] })).toEqual(before);
    expect(await SVC.getCoachPeople(db('ict'), ME, on)).toEqual(before);
  });

  test('only a principal\'s visit is left out: another observer\'s, or one with no role on file, stays', async () => {
    const facts = [made('supervisor', 'u-farah', '2026-10-02', 70), made('unknown', 'u-farah', '2026-10-01', 50, { observer_role: null })];
    const q = fakeQuery({ facts, teaching: region('gilgit-baltistan') });
    const { teachers } = await SVC.getCoachPeople(q, ME, on);
    expect(teachers.find((t) => t.name === 'Farah Naz')).toMatchObject({ avgHitl: 60, lastVisitScore: 70 });
  });

  test('the teacher\'s page and the Visit page\'s Last visit agree', async () => {
    expect((await SVC.getCoachTeacher(db(), ME, '923001110001', on)).teacher).toMatchObject({ hitl: 3, avgHitl: 61, daysSinceVisit: 22 });
    expect((await SVC.getCoachVisit(db(), ME, 'v-next', on)).lastVisit).toMatchObject({ date: '2026-09-14T09:00:00Z', score: 61 });
    expect((await SVC.getCoachVisit(db(), ME, 'v-next', { today: TODAY })).lastVisit).toMatchObject({ date: '2026-10-03T09:00:00Z', score: 90 });
  });

  test('the observer\'s role is read with each visit', () => {
    expect(SVC.SQL.TEACHER_FACTS).toMatch(/ou\.role AS observer_role/);
  });

  // The same visits through both services: all in October and on the FICO form, so the card's month holds every one of them.
  test('the coach score, the count and the last visit are the School card\'s', async () => {
    const marks = (n) => ({ scores: { overall_percentage: n, overall_marks: n, overall_max_marks: 100 } });
    const visits = [
      made('coach', 'u-ayesha', '2026-10-01', 60, { analysis_data: marks(60) }),
      made('coach', 'u-mehwish', '2026-10-02', 70, { analysis_data: marks(70) }),
      made('principal', 'u-ayesha', '2026-10-05', 95, { analysis_data: marks(95) }),
    ].map((v, i) => ({ ...v, id: `c${i}`, observation_type: 'leader_observation' }));
    const own = PATCH.filter((p) => p.school_ext_id === 'niete:110');
    const finished = (id) => visits.filter((v) => v.user_id === id).length;
    const people = fakeQuery({ patch: own.map((p) => ({ ...p, observations: finished(p.rumi_user_id) })), facts: visits, teaching: region('gilgit-baltistan') });
    const card = async (sql, params) => {
      const tag = (sql.match(/sc:([a-z-]+)/) || [])[1];
      if (tag === 'school') return { rows: [{ id: 's110', name: 'IMSG I-10/1', emis: '110', region: GB[0] }] };
      if (tag === 'roster') return { rows: own.map((p) => ({ id: p.rumi_user_id, phone_number: p.phone, name: p.name, role: p.role, school_id: 's110' })) };
      if (tag === 'sessions') return { rows: visits.map((v) => ({ ...v, at: v.created_at })) };
      if (tag === 'scores') return { rows: visits.filter((v) => params[0].includes(v.id)).map((v) => ({ id: v.id, scores: v.analysis_data.scores })) };
      if (tag === 'last-visit') {
        const seen = visits.filter((v) => sql !== Card.SQL.lastVisitApart || v.observer_role !== 'principal');
        return { rows: own.map((p) => ({ user_id: p.rumi_user_id, at: seen.filter((v) => v.user_id === p.rumi_user_id).map((v) => v.created_at).sort().pop() })) };
      }
      return { rows: [] };
    };
    for (const [opts, avg, count] of [[on, 65, 2], [{ today: TODAY }, 75, 3]]) {
      /* eslint-disable no-await-in-loop */
      const mine = await SVC.getCoachSchool(people, ME, '110', opts);
      const theirs = await Card.getSchoolCard(card, ME, '110', { ...opts, period: 'month', memo: Card.createMemo() });
      /* eslint-enable no-await-in-loop */
      expect([mine.school.avgHitl, theirs.scores.coach.avg]).toEqual([avg, avg]);
      expect([mine.teachers.reduce((n, t) => n + t.hitl, 0), theirs.coachObservations.count]).toEqual([count, count]);
      const last = (rows, key) => rows.map((t) => [t.name, t[key]]).sort();
      expect(last(mine.teachers, 'daysSinceVisit')).toEqual(last(theirs.teachers, 'lastVisitDaysAgo'));
    }
  });
});

describe('getCoachSchool — one school and its teachers', () => {
  test('returns the school numbers and only its teachers', async () => {
    const out = await SVC.getCoachSchool(fakeQuery(), ME, '110', { today: TODAY });
    expect(out.school).toMatchObject({ name: 'IMSG I-10/1', teachers: 2 });
    expect(out.teachers.map((t) => t.name).sort()).toEqual(['Ayesha Bibi', 'Mehwish Khan']);
  });

  test('a school that is not hers: null', async () => {
    expect(await SVC.getCoachSchool(fakeQuery(), ME, '494', { today: TODAY })).toBeNull();
  });
});

describe('getCoachTeacher — one teacher, her history', () => {
  test('HITL and DC rows, each with its score, newest first', async () => {
    const history = [
      { id: 'h1', created_at: '2026-09-28T09:00:00Z', status: 'completed', observation_type: null, analysis_data: pct(63) },
      { id: 'h2', created_at: '2026-09-14T09:00:00Z', status: 'observer_review_complete', observation_type: 'leader_observation', analysis_data: pct(61) },
      { id: 'h3', created_at: '2026-09-10T09:00:00Z', status: 'transcribing', observation_type: null, analysis_data: null },
    ];
    const out = await SVC.getCoachTeacher(fakeQuery({ history }), ME, '923001110001', { today: TODAY });
    expect(out.teacher).toMatchObject({ name: 'Ayesha Bibi', avgHitl: 61 });
    expect(out.history).toEqual([
      // bd-o15qnr.10: each row also says where it stands and what it opens
      { id: 'h1', date: '2026-09-28T09:00:00Z', kind: 'DC', score: 63, step: null, open: null },
      { id: 'h2', date: '2026-09-14T09:00:00Z', kind: 'HITL', score: 61, step: 'sent', open: 'report' },
      { id: 'h3', date: '2026-09-10T09:00:00Z', kind: 'DC', score: null, step: null, open: null },
    ]);
    expect(out.nextVisit).toMatchObject({ id: 'v-next', scheduledFor: TODAY, scheduledSlot: '11:30' });
  });

  test('a teacher outside her patch: null, and her history is never read', async () => {
    const q = fakeQuery();
    expect(await SVC.getCoachTeacher(q, ME, '923000000000', { today: TODAY })).toBeNull();
    expect(q.calls.some((c) => c.sql === SVC.SQL.TEACHER_HISTORY)).toBe(false);
  });
});

describe('getCoachSchedule — My schedule', () => {
  test('the week\'s visits, and overdue ones on their own', async () => {
    const out = await SVC.getCoachSchedule(fakeQuery(), ME, { today: TODAY, from: '2026-10-05', to: '2026-10-11' });
    expect(out.overdue.map((v) => v.id)).toEqual(['v-overdue']);
    expect(out.visits.map((v) => v.id)).toEqual(['v-done', 'v-next', 'v-late', 'v-wed']);
    expect(out.visits[0]).toMatchObject({ teacherName: 'Mehwish Khan', scheduledSlot: '09:00', status: 'done', overdue: false });
  });

  test('passes the coach, the range and today to the query', async () => {
    const q = fakeQuery();
    await SVC.getCoachSchedule(q, ME, { today: TODAY, from: '2026-10-05', to: '2026-10-11' });
    const call = q.calls.find((c) => c.sql === SVC.SQL.MY_SCHEDULES);
    expect(call.params).toEqual([ME, '2026-10-05', '2026-10-11', TODAY]);
  });
});

describe('getCoachHome — today\'s visits and the tile numbers', () => {
  test('today in time order, the next upcoming one marked current', async () => {
    const out = await SVC.getCoachHome(fakeQuery(), ME, { today: TODAY });
    expect(out.today.map((v) => [v.id, v.current])).toEqual([['v-done', false], ['v-next', true], ['v-late', false]]);
    expect(out.next && out.next.id).toBe('v-next');
  });

  test('tile numbers', async () => {
    const out = await SVC.getCoachHome(fakeQuery(), ME, { today: TODAY });
    expect(out.counts).toMatchObject({ week: 4, overdue: 1, waiting: 2, inProgress: 1, teachers: 4, schools: 3 });
  });
});

describe('getCoachVisit — one schedule entry', () => {
  test('her own visit, with the teacher\'s numbers', async () => {
    const out = await SVC.getCoachVisit(fakeQuery(), ME, 'v-next', { today: TODAY });
    expect(out.visit).toMatchObject({ id: 'v-next', teacherExtId: '923001110001', schoolExtId: 'niete:110', scheduledSlot: '11:30', status: 'upcoming' });
    expect(out.teacher).toMatchObject({ hitl: 3, dc: 7, avgHitl: 61, daysSinceTraining: 12 });
    expect(out.lastVisit).toMatchObject({ date: '2026-09-14T09:00:00Z', score: 61 });
  });

  test('another coach\'s visit: null', async () => {
    const q = fakeQuery();
    MY_SCHEDULES.push({ id: 'v-theirs', leader_user_id: 'coach-2', teacher_ext_id: 'x', scheduled_for: TODAY, status: 'upcoming' });
    try {
      expect(await SVC.getCoachVisit(q, ME, 'v-theirs', { today: TODAY })).toBeNull();
    } finally {
      MY_SCHEDULES.pop();
    }
  });
});

describe('getTeamSchedule — every coach', () => {
  const TEAM = [
    { id: 't1', leader_user_id: 'coach-2', coach_name: 'Imran S', teacher_name: 'Huma', school_name: 'IMSB F-6/2', scheduled_slot: '09:00', status: 'done' },
    { id: 't2', leader_user_id: ME, coach_name: 'Hataf Atif', teacher_name: 'Mehwish Khan', school_name: 'IMSG I-10/1', scheduled_slot: '09:00', status: 'done' },
    { id: 't3', leader_user_id: 'coach-2', coach_name: 'Imran S', teacher_name: 'Sana', school_name: 'IMCG I-8/3', scheduled_slot: '14:00', status: 'upcoming' },
    { id: 't4', leader_user_id: ME, coach_name: 'Hataf Atif', teacher_name: 'Ayesha Bibi', school_name: 'IMSG I-10/1', scheduled_slot: '11:30', status: 'upcoming' },
    { id: 't5', leader_user_id: 'coach-2', coach_name: 'Imran S', teacher_name: 'No time', school_name: 'X', scheduled_slot: null, status: 'upcoming' },
  ];

  test('totals today / this week / this month, and a count for each day of the week', async () => {
    const out = await SVC.getTeamSchedule(fakeQuery({ team: TEAM }), { today: TODAY, date: TODAY, me: ME });
    expect(out.totals).toEqual({ today: 46, week: 212, month: 840 });
    expect(out.days).toHaveLength(7);
    expect(out.days[0]).toEqual({ date: '2026-10-05', count: 41 });
    expect(out.days[1]).toEqual({ date: '2026-10-06', count: 46 });
    expect(out.days[6]).toEqual({ date: '2026-10-11', count: 0 });
  });

  test('visits grouped by time in time order, no-time last, hers marked', async () => {
    const out = await SVC.getTeamSchedule(fakeQuery({ team: TEAM }), { today: TODAY, date: TODAY, me: ME });
    expect(out.groups.map((g) => [g.slot, g.visits.length])).toEqual([['09:00', 2], ['11:30', 1], ['14:00', 1], [null, 1]]);
    expect(out.groups[0].visits.find((v) => v.id === 't2')).toMatchObject({ mine: true, done: true, coachName: 'Hataf Atif' });
  });

  test('a single coach: every query is narrowed to her', async () => {
    const q = fakeQuery({ team: [] });
    await SVC.getTeamSchedule(q, { today: TODAY, date: TODAY, me: ME, coachId: 'coach-2' });
    for (const s of [SVC.SQL.TEAM_TOTALS, SVC.SQL.TEAM_DAYS, SVC.SQL.TEAM_VISITS]) {
      const call = q.calls.find((c) => c.sql === s);
      expect(call.params[call.params.length - 1]).toBe('coach-2');
    }
  });

  test('the coach list for the filter', async () => {
    const out = await SVC.getTeamSchedule(fakeQuery({ team: [] }), { today: TODAY, date: TODAY, me: ME });
    expect(out.coaches).toEqual([{ id: ME, name: 'Hataf Atif', me: true }, { id: 'coach-2', name: 'Imran S', me: false }]);
  });
});

describe('getCoachReports — waiting, in progress, then all by day', () => {
  test('waiting for her: the draft to check and the talk to have', async () => {
    const out = await SVC.getCoachReports(fakeQuery(), ME, {});
    expect(out.waiting.map((r) => [r.id, r.step])).toEqual([['s-waiting-draft', 'draft'], ['s-waiting-talk', 'talk']]);
  });

  test('in progress: still being analysed', async () => {
    const out = await SVC.getCoachReports(fakeQuery(), ME, {});
    expect(out.inProgress.map((r) => [r.id, r.step])).toEqual([['s-analysing', 'analysing']]);
  });

  test('all observations: newest first, failed ones left out, each with its score', async () => {
    const out = await SVC.getCoachReports(fakeQuery(), ME, {});
    expect(out.all.total).toBe(5);
    expect(out.all.items.map((r) => r.id)).toEqual(['s-waiting-draft', 's-waiting-talk', 's-analysing', 's-sent', 's-old']);
    expect(out.all.items.find((r) => r.id === 's-sent')).toMatchObject({ teacherName: 'Ayesha Bibi', schoolName: 'IMSG I-10/1', score: 61, step: 'sent' });
  });

  test('a portal-started observation opens in the portal; a WhatsApp one does not', async () => {
    const out = await SVC.getCoachReports(fakeQuery(), ME, {});
    expect(out.waiting.find((r) => r.id === 's-waiting-draft').portal).toBe(true);
    expect(out.waiting.find((r) => r.id === 's-waiting-talk').portal).toBe(false);
  });

  test('search by teacher name or phone', async () => {
    expect((await SVC.getCoachReports(fakeQuery(), ME, { q: 'mehwish' })).all.items.map((r) => r.id)).toEqual(['s-waiting-draft']);
    expect((await SVC.getCoachReports(fakeQuery(), ME, { q: '0300 1110001' })).all.total).toBe(4);
  });

  test('pages of a fixed size', async () => {
    const out = await SVC.getCoachReports(fakeQuery(), ME, { page: 2, pageSize: 2 });
    expect(out.all).toMatchObject({ total: 5, page: 2, pageSize: 2 });
    expect(out.all.items.map((r) => r.id)).toEqual(['s-analysing', 's-sent']);
  });

  test('the portal-session rule is the bot\'s own (kept in step)', () => {
    const botSrc = require('fs').readFileSync(require.resolve('../../bot/shared/services/coaching/portal-coaching.service.js'), 'utf8');
    const m = /const PORTAL_KEY_RX = (\/.*\/);/.exec(botSrc);
    expect(String(SVC.PORTAL_KEY_RX)).toBe(m[1]);
  });
});

describe('date helpers', () => {
  test('a week runs Monday to Sunday', () => {
    expect(SVC.weekBounds('2026-10-06')).toEqual({ from: '2026-10-05', to: '2026-10-11' });
    expect(SVC.weekBounds('2026-10-11')).toEqual({ from: '2026-10-05', to: '2026-10-11' });
    expect(SVC.weekBounds('2026-10-05')).toEqual({ from: '2026-10-05', to: '2026-10-11' });
  });

  test('a month is the calendar month', () => {
    expect(SVC.monthBounds('2026-10-06')).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(SVC.monthBounds('2026-02-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
});

describe('dates come back as text, never as a JS Date', () => {
  // node-pg turns a DATE into a Date at LOCAL midnight; toISOString() then moves
  // it a day back on any server east of UTC (found live: two 2026-10-05 visits
  // counted on 2026-10-04 on a PKT machine, so the week strip read 0).
  test.each(['MY_SCHEDULES', 'SCHEDULE_BY_ID'])('%s returns scheduled_for as text', (key) => {
    expect(SVC.SQL[key]).toMatch(/scheduled_for::text AS scheduled_for/);
  });

  test('TEAM_DAYS returns the day as text', () => {
    expect(SVC.SQL.TEAM_DAYS).toMatch(/scheduled_for::text AS day/);
  });
});

describe('Class R — no bare analysis_data: only the slices the numbers need', () => {
  // analysis_data is the big per-session JSONB (the 24/25-Aug NIETE wedge was
  // full analysis_data pulls). Scores come from analysis_data->'scores' and a
  // report's name from ->'teacher_delivery'; nothing else is read.
  test.each(['TEACHER_FACTS', 'COACH_SESSIONS', 'TEACHER_HISTORY'])('%s selects slices only', (key) => {
    const sql = SVC.SQL[key];
    expect(sql).toMatch(/analysis_data->'scores'/);
    // bd-pni007: COACH_SESSIONS also reads an FDE visit's obs612 rubric id and result (a slice key with digits).
    const bare = sql.replace(/analysis_data->'[a-z0-9_]+'/g, '').replace(/AS analysis_data/g, '');
    expect(bare).not.toMatch(/analysis_data/);
  });
});
