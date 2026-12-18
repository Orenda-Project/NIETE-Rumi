'use strict';
/**
 * The teacher's Wrapped (dashboard/services/teacher-wrapped.service.js): her own 2026 in counts, a card only where she
 * has data, first name only, never a score, never another teacher's row. The database is an in-memory double that
 * applies the filters the service sends, so a wrong filter (another user, another year) shows up as a wrong count.
 */
const ME = '6f1c2a7e-0b8d-4c55-9a51-2d7f0e3b9c10';
const OTHER = '7a1c2a7e-0b8d-4c55-9a51-2d7f0e3b9c11';

function fakeDb(tables) {
  const calls = [];
  const from = (name) => {
    const filters = [];
    let limit = Infinity;
    const q = {
      select() { return q; },
      eq(c, v) { filters.push((r) => r[c] === v); return q; },
      neq(c, v) { filters.push((r) => r[c] !== v); return q; },
      gte(c, v) { filters.push((r) => r[c] >= v); return q; },
      lt(c, v) { filters.push((r) => r[c] < v); return q; },
      in(c, vs) { filters.push((r) => vs.includes(r[c])); return q; },
      is(c, v) { filters.push((r) => (v === null ? r[c] == null : r[c] === v)); return q; },
      limit(n) { limit = n; return q; },
      maybeSingle() { return q.then((x) => ({ data: (x.data || [])[0] || null, error: null })); },
      then(res, rej) {
        calls.push(name);
        const rows = (tables[name] || []).filter((r) => filters.every((f) => f(r))).slice(0, limit);
        return Promise.resolve({ data: rows, error: null }).then(res, rej);
      },
    };
    return q;
  };
  return { from, calls };
}

const T = (d) => `2026-${d}T08:00:00.000Z`;

function world() {
  return {
    users: [
      { id: ME, first_name: 'Ayesha', last_name: 'Khan', created_at: T('02-03') },
      { id: OTHER, first_name: 'Sana', created_at: T('02-03') },
    ],
    niete_lp_opens: [
      { user_id: ME, plan_kind: 'k5', plan_ref: 'g3_math_1', opened_at: T('03-02') },
      { user_id: ME, plan_kind: 'k5', plan_ref: 'g3_math_1', opened_at: T('03-09') }, // same plan again: one plan
      { user_id: ME, plan_kind: 'k5', plan_ref: 'g3_math_2', opened_at: T('03-10') },
      { user_id: ME, plan_kind: 'k5', plan_ref: 'old', opened_at: '2025-11-01T08:00:00.000Z' }, // last year
      { user_id: OTHER, plan_kind: 'k5', plan_ref: 'x', opened_at: T('03-02') },
    ],
    niete_lp_downloads: [{ user_id: ME, lesson_id: 'g3_math_3', status: 'sent', created_at: T('04-01') },
      { user_id: ME, lesson_id: 'g3_math_4', status: 'failed', created_at: T('04-01') }],
    niete_lp612_deliveries: [{ user_id: ME, segment_id: 's1', surface: 'whatsapp', delivered_at: T('05-01') }],
    lp_feedback: [
      { user_id: ME, used_in_class: 'taught', subject: 'science', created_at: T('03-03') },
      { user_id: ME, used_in_class: 'taught', subject: 'science', created_at: T('03-04') },
      { user_id: ME, used_in_class: 'taught', subject: 'math', created_at: T('03-05') },
      { user_id: ME, used_in_class: 'skipped', subject: 'math', created_at: T('03-06') },
      { user_id: OTHER, used_in_class: 'taught', subject: 'math', created_at: T('03-03') },
    ],
    coaching_sessions: [
      { user_id: ME, status: 'completed', observation_type: null, completed_at: T('06-01') },
      { user_id: ME, status: 'completed', observation_type: 'hitl', completed_at: T('06-02') }, // a coach's visit, not hers
      { user_id: ME, status: 'failed', observation_type: null, completed_at: null },
    ],
    quizzes: [
      { teacher_id: ME, status: 'sent', created_at: T('07-01'), total_students_completed: 12 },
      { teacher_id: ME, status: 'report_sent', created_at: T('07-02'), total_students_completed: 30 },
      { teacher_id: ME, status: 'draft', created_at: T('07-03'), total_students_completed: 99 },
    ],
    assessment_requests: [{ id: 'r1', user_id: ME }, { id: 'r2', user_id: OTHER }],
    assessment_papers: [
      { id: 'p1', request_id: 'r1', status: 'ready', edited_from: null, created_at: T('08-01') },
      { id: 'p1e', request_id: 'r1', status: 'ready', edited_from: 'p1', created_at: T('08-02') }, // an edit, not a paper
      { id: 'p2', request_id: 'r2', status: 'ready', edited_from: null, created_at: T('08-01') },
    ],
  };
}

const { buildWrapped } = require('../../dashboard/services/teacher-wrapped.service');
const NOW = new Date('2026-12-20T08:00:00.000Z');

test('counts her own 2026: distinct plans, taught, coached, quizzes, papers', async () => {
  const w = await buildWrapped(fakeDb(world()), ME, { now: NOW });
  const by = Object.fromEntries(w.cards.map((c) => [c.kind, c]));
  expect(by.plans.n).toBe(4);       // g3_math_1, g3_math_2, g3_math_3 (sent), s1 (whatsapp)
  expect(by.taught.n).toBe(3);
  expect(by.coached.n).toBe(1);     // her own lessons only, not a coach's visit
  expect(by.quizzes.n).toBe(2);
  expect(by.quizzes.played).toBe(42);
  expect(by.papers.n).toBe(1);      // one request, an edit is not a second paper
  expect(w.year).toBe(2026);
});

test('first name only: no family name, no id, in the whole answer', async () => {
  const w = await buildWrapped(fakeDb(world()), ME, { now: NOW });
  expect(w.firstName).toBe('Ayesha');
  const s = JSON.stringify(w);
  expect(s).not.toContain('Khan');
  expect(s).not.toContain(ME);
  expect(s).not.toContain(OTHER);
});

test('a card only where she has data; the story opens and closes around them', async () => {
  const db = world();
  db.quizzes = []; db.assessment_requests = []; db.assessment_papers = []; db.coaching_sessions = [];
  const w = await buildWrapped(fakeDb(db), ME, { now: NOW });
  expect(w.cards.map((c) => c.kind)).toEqual(['plans', 'taught']);
  expect(w.empty).toBe(false);
});

test('no data at all: empty, no cards, no share line', async () => {
  const w = await buildWrapped(fakeDb({ users: [{ id: ME, first_name: 'Ayesha' }] }), ME, { now: NOW });
  expect(w.empty).toBe(true);
  expect(w.cards).toEqual([]);
  expect(w.share).toBeNull();
});

test('favourite subject and busiest month come from her own dates', async () => {
  const w = await buildWrapped(fakeDb(world()), ME, { now: NOW });
  const taught = w.cards.find((c) => c.kind === 'taught');
  expect(taught.topSubject).toBe('science');
  expect(w.busiestMonth).toBe(3); // March: two opens, three taught
});

test('the share line is her first name and her three biggest counts, nothing else', async () => {
  const w = await buildWrapped(fakeDb(world()), ME, { now: NOW });
  expect(w.share.firstName).toBe('Ayesha');
  expect(w.share.counts).toEqual([
    { kind: 'plans', n: 4 }, { kind: 'taught', n: 3 }, { kind: 'quizzes', n: 2 },
  ]);
  expect(Object.keys(w.share).sort()).toEqual(['counts', 'firstName']);
});

test('never another teacher\'s rows: every read is filtered by her id', async () => {
  const w = await buildWrapped(fakeDb(world()), OTHER, { now: NOW });
  const by = Object.fromEntries(w.cards.map((c) => [c.kind, c]));
  expect(by.plans.n).toBe(1);
  expect(by.taught.n).toBe(1);
  expect(by.papers.n).toBe(1);
  expect(w.firstName).toBe('Sana');
});

test('peer: none until the pairing rule is decided (the owner\'s call)', async () => {
  const w = await buildWrapped(fakeDb(world()), ME, { now: NOW });
  expect(w.peer).toBeNull();
});

test('a failed read of one source drops that card, never the page', async () => {
  const db = fakeDb(world());
  const realFrom = db.from;
  db.from = (n) => (n === 'quizzes' ? { select: () => ({ eq() { return this; }, in() { return this; }, gte() { return this; }, lt() { return this; }, limit() { return this; }, then(res) { return Promise.resolve({ data: null, error: { message: 'boom' } }).then(res); } }) } : realFrom(n));
  const w = await buildWrapped(db, ME, { now: NOW });
  expect(w.cards.map((c) => c.kind)).not.toContain('quizzes');
  expect(w.cards.map((c) => c.kind)).toContain('plans');
});
