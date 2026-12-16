/**
 * The "Which test?" screen: how a teacher reaches the ready FLN checks inside the assessment
 * generator (bd-zf49au.5, TASK-399). Shown only for Grades 1-5 English, Urdu and Maths, only while
 * assessment_fln_fixed_sets is on. With the switch off every screen is what it was (the goldens pin that).
 */
const fs = require('fs');
const path = require('path');
const H = require('./helpers/golden-g1-5');
const Door = require('../../bot/shared/services/assessment/fln-front-door');

const SHELF = {
  1: ['english', 'general_knowledge', 'islamiat', 'maths', 'urdu'],
  2: ['english', 'general_knowledge', 'islamiat', 'maths', 'urdu'],
  3: ['english', 'general_knowledge', 'islamiat', 'maths', 'urdu'],
  4: ['english', 'islamiat', 'maths', 'science', 'social_studies', 'urdu'],
  5: ['english', 'islamiat', 'maths', 'science', 'social_studies', 'urdu'],
};
const ON = { assessment_fln_fixed_sets: true };

let state;
let Flow;
function load(settings) {
  jest.resetModules();
  state = { rows: {}, seq: 0, updates: [], settings, tables: { textbooks: [] }, queued: [], redis: new Map() };
  Object.entries(SHELF).forEach(([g, subs]) => subs.forEach((s) => state.tables.textbooks.push(
    { id: `book-${g}-${s}`, curriculum: 'ict', grade: Number(g), subject: s, total_pages: 120 })));
  jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));
  jest.doMock('../../bot/shared/config/supabase', () => H.fakeDb(state));
  jest.doMock('../../bot/shared/services/cache/railway-redis.service', () => ({
    get: async (k) => (state.redis.has(k) ? JSON.parse(state.redis.get(k)) : null),
    set: async (k, v) => { state.redis.set(k, JSON.stringify(v)); return true; },
    setNX: async (k, v) => (state.redis.has(k) ? false : (state.redis.set(k, JSON.stringify(v)), true)),
    delete: async (k) => { state.redis.delete(k); return true; },
  }));
  jest.doMock('../../bot/shared/services/queue', () => ({ queueJob: async (...a) => { state.queued.push(a); return { messageId: 'm' }; } }));
  const Real = jest.requireActual('../../bot/shared/services/assessment/book-content.service');
  jest.doMock('../../bot/shared/services/assessment/book-content.service', () => ({
    ...Real,
    listChapters: async ({ grade }) => (grade === 3 ? [] : [
      { chapterNumber: 1, title: 'Our School', pageStart: 1, pageEnd: 12 },
      { chapterNumber: 2, title: 'ہمارا گھر', pageStart: 13, pageEnd: 30 },
    ]),
  }));
  Flow = require('../../bot/shared/routes/assessment-gen-endpoint');
}

const USER = 'u-fln-1';
async function toClass(token, grade, subject) {
  await Flow.handleAssessmentGenInit(USER, token);
  await Flow.handleAssessmentGenDataExchange(USER, 'CLASS', { grade: String(grade), trigger: 'grade_selected' }, token);
  return Flow.handleAssessmentGenDataExchange(USER, 'CLASS', { grade: String(grade), subject }, token);
}
const x = (token, id, data) => Flow.handleAssessmentGenDataExchange(USER, id, data, token);
const jobOf = (i) => {
  const job = state.queued[i].find((a) => a && typeof a === 'object' && a.grade !== undefined)
    || state.queued[i].map((a) => a && a.payload).find(Boolean);
  return job;
};
async function makeFln(token, grade, subject, kind) {
  await toClass(token, grade, subject);
  await x(token, 'TEST_KIND', { test_kind: kind });
  return Flow.submitFromCompletion({ flowToken: token, userId: USER });
}

describe('the choices themselves', () => {
  test('only Grades 1-5 English, Urdu and Maths are FLN', () => {
    expect(Door.eligible({ grade: 2, subject: 'urdu' })).toBe(true);
    expect(Door.eligible({ grade: 5, subject: 'maths' })).toBe(true);
    expect(Door.eligible({ grade: 1, subject: 'english' })).toBe(true);
    expect(Door.eligible({ grade: 4, subject: 'science' })).toBe(false);
    expect(Door.eligible({ grade: 1, subject: 'islamiat' })).toBe(false);
    expect(Door.eligible({ grade: 6, subject: 'english' })).toBe(false);
    expect(Door.eligible({ grade: 2, subject: 'urdu', curriculum: 'gb' })).toBe(false);
  });

  test('reading has one FLN choice, Maths has one for each kind of digits', () => {
    expect(Door.kinds('urdu')).toEqual([
      { id: 'chapter', title: 'Chapter test' },
      { id: 'fln', title: 'FLN reading check' },
    ]);
    expect(Door.kinds('maths')).toEqual([
      { id: 'chapter', title: 'Chapter test' },
      { id: 'fln_en', title: 'FLN number check (English digits)' },
      { id: 'fln_ur', title: 'FLN number check (Urdu digits)' },
    ]);
  });

  test('a choice that is not on that subject\'s list is refused', () => {
    expect(Door.pick('urdu', 'fln_en')).toEqual({ ok: false });
    expect(Door.pick('maths', 'fln')).toEqual({ ok: false });
    expect(Door.pick('maths', '')).toEqual({ ok: false });
    expect(Door.pick('english', 'chapter')).toEqual({ ok: true, fln: null });
    expect(Door.pick('english', 'fln')).toEqual({ ok: true, fln: {} });
    expect(Door.pick('maths', 'fln_ur')).toEqual({ ok: true, fln: { digits: 'ur' } });
  });

  test('the set alternates: first set one, then set two, then set one again', () => {
    expect(Door.nextRound(null)).toBe(1);
    expect(Door.nextRound(1)).toBe(2);
    expect(Door.nextRound(2)).toBe(1);
    expect(Door.nextRound('junk')).toBe(1);
    expect(Door.nextRound(1, false)).toBe(1);
    const two = [{ grade: 2, subject: 'urdu', fln: {} }, { grade: '4', subject: 'maths', fln: { digits: 'ur' } }, { grade: 9, subject: 'urdu' }];
    expect(two.map(Door.hasSecondSet)).toEqual([true, false, false]);
  });
});

describe('switch off: nothing changes', () => {
  test.each([[{}], [{ assessment_fln_fixed_sets: false }]])('CLASS goes straight to the chapters (%j)', async (settings) => {
    load(settings);
    const out = await toClass('t-off', 2, 'urdu');
    expect(out.screen).toBe('COVERAGE');
  });
});

describe('switch on', () => {
  test('Grade 2 Urdu gets the "Which test?" screen', async () => {
    load(ON);
    const out = await toClass('t-1', 2, 'urdu');
    expect(out.screen).toBe('TEST_KIND');
    expect(out.data.summary).toBe('Grade 2 · Urdu');
    expect(out.data.kinds).toEqual(Door.kinds('urdu'));
    expect(out.data.error).toBe('');
  });

  test('a subject that is not FLN goes straight to the chapters, as before', async () => {
    load({});
    const before = await toClass('t-2a', 4, 'science');
    load(ON);
    const after = await toClass('t-2b', 4, 'science');
    expect(after).toEqual(before);
    expect(after.screen).toBe('COVERAGE');
  });

  test('a book with no contents page still asks for pages, as before', async () => {
    load({});
    const before = await toClass('t-3a', 3, 'urdu');
    load(ON);
    const after = await toClass('t-3b', 3, 'urdu');
    expect(after).toEqual(before);
    expect(after.screen).toBe('PAGES');
  });

  test('"Chapter test" lands on the same chapter screen as today, and makes an ordinary paper', async () => {
    load({});
    const before = await toClass('t-4a', 2, 'english');
    load(ON);
    await toClass('t-4b', 2, 'english');
    const after = await x('t-4b', 'TEST_KIND', { test_kind: 'chapter' });
    expect(after).toEqual(before);

    await x('t-4b', 'COVERAGE', { chapters: ['1'] });
    await x('t-4b', 'QUESTIONS', { content_source: 'unseen' });
    const done = await Flow.submitFromCompletion({ flowToken: 't-4b', userId: USER, outputFormat: 'pdf' });
    expect(done.status).toBe('queued');
    expect(JSON.stringify(state.queued)).not.toContain('"scope"');
  });

  test('an unknown choice re-shows the screen with a message', async () => {
    load(ON);
    await toClass('t-5', 1, 'maths');
    const out = await x('t-5', 'TEST_KIND', { test_kind: 'fln' });
    expect(out.screen).toBe('TEST_KIND');
    expect(out.data.error).toMatch(/pick/i);
    expect(out.data.has_error).toBe(true);
  });

  test('the FLN reading check goes to the last screen, with what she will get', async () => {
    load(ON);
    await toClass('t-6', 2, 'urdu');
    const out = await x('t-6', 'TEST_KIND', { test_kind: 'fln' });
    expect(out.screen).toBe('FLN_READY');
    expect(out.data.recap).toContain('Grade 2 · Urdu');
    expect(out.data.recap).toContain('FLN reading check');
    expect(out.data.recap).not.toMatch(/round|scope/i);
    expect(out.data.extension_message_response).toEqual({
      params: { assessment_action: 'queued', summary: 'Grade 2 · Urdu · FLN reading check' },
    });
  });

  test('finishing queues the paper marked as FLN, on the book\'s first chapter', async () => {
    load(ON);
    const done = await makeFln('t-7', 2, 'urdu', 'fln');
    expect(done).toEqual({ status: 'queued', summary: 'Grade 2 · Urdu · FLN reading check' });
    expect(state.queued).toHaveLength(1);
    const job = jobOf(0);
    expect(job.scope).toEqual({ kind: 'fln', round: 1 });
    expect(job.grade).toBe(2);
    expect(job.subject).toBe('urdu');
    expect(job.chapterNumber).toBe(1);
    expect(job.outputFormat).toBe('pdf');
    const row = Object.values(state.rows).flat().find((r) => r && r.subject_code === 'urdu');
    expect(row.chapter_number).toBe(1);
  });

  test('Maths carries the digits she chose', async () => {
    load(ON);
    await makeFln('t-8', 4, 'maths', 'fln_ur');
    expect(jobOf(0).scope).toEqual({ kind: 'fln', round: 1, digits: 'ur' });
    load(ON);
    await makeFln('t-8b', 4, 'maths', 'fln_en');
    expect(jobOf(0).scope).toEqual({ kind: 'fln', round: 1, digits: 'en' });
  });

  test('asking again gives the other set, then the first again; each class and subject keeps its own turn', async () => {
    load(ON);
    await makeFln('t-9a', 2, 'urdu', 'fln');
    await makeFln('t-9b', 2, 'urdu', 'fln');
    await makeFln('t-9c', 2, 'urdu', 'fln');
    await makeFln('t-9d', 2, 'english', 'fln');
    await makeFln('t-9e', 4, 'urdu', 'fln');
    expect(state.queued.map((_, i) => jobOf(i).scope.round)).toEqual([1, 2, 1, 1, 1]);
  });

  test('Maths has one ready set, so asking again gives the same number check, never an ordinary paper (bd-zf49au.10)', async () => {
    load(ON);
    for (const [t, d] of [['a', 'ur'], ['b', 'ur'], ['c', 'en'], ['d', 'en']]) await makeFln(`t-10${t}`, 4, 'maths', `fln_${d}`);
    const one = (digits) => ({ kind: 'fln', round: 1, digits });
    expect(state.queued.map((_, i) => jobOf(i).scope)).toEqual([one('ur'), one('ur'), one('en'), one('en')]);
  });

  test('the last screen promises a second set only where there is one (bd-zf49au.10)', async () => {
    load(ON);
    await toClass('t-11a', 2, 'urdu');
    const reading = await x('t-11a', 'TEST_KIND', { test_kind: 'fln' });
    expect(reading.data.recap).toMatch(/second set/i);
    await toClass('t-11b', 4, 'maths');
    const numbers = await x('t-11b', 'TEST_KIND', { test_kind: 'fln_en' });
    expect(numbers.screen).toBe('FLN_READY');
    expect(numbers.data.recap).toContain('FLN number check (English digits)');
    expect(numbers.data.recap).toContain('A ready check, not made from a chapter.');
    expect(numbers.data.recap).not.toMatch(/second set|ask again/i);
  });

  test('going back to "Chapter test" after choosing FLN makes an ordinary paper', async () => {
    load(ON);
    await toClass('t-10', 2, 'urdu');
    await x('t-10', 'TEST_KIND', { test_kind: 'fln' });
    const back = await Flow.handleAssessmentGenBack(USER, 'FLN_READY', 't-10');
    expect(back.screen).toBe('TEST_KIND');
    expect(back.data.kinds).toEqual(Door.kinds('urdu'));
    await x('t-10', 'TEST_KIND', { test_kind: 'chapter' });
    await x('t-10', 'COVERAGE', { chapters: ['2'] });
    await x('t-10', 'QUESTIONS', { content_source: 'unseen' });
    await Flow.submitFromCompletion({ flowToken: 't-10', userId: USER });
    expect(JSON.stringify(state.queued)).not.toContain('"scope"');
    expect(jobOf(0).chapterNumber).toBe(2);
  });

  test('picking a different class after choosing FLN forgets the FLN choice', async () => {
    load(ON);
    await toClass('t-11', 2, 'urdu');
    await x('t-11', 'TEST_KIND', { test_kind: 'fln' });
    await x('t-11', 'CLASS', { grade: '4', subject: 'science' });
    await x('t-11', 'COVERAGE', { chapters: ['1'] });
    await x('t-11', 'QUESTIONS', { content_source: 'unseen' });
    await Flow.submitFromCompletion({ flowToken: 't-11', userId: USER });
    expect(JSON.stringify(state.queued)).not.toContain('"scope"');
  });

  test('back from "Which test?" is the class screen', async () => {
    load(ON);
    await toClass('t-12', 2, 'urdu');
    const back = await Flow.handleAssessmentGenBack(USER, 'TEST_KIND', 't-12');
    expect(back.screen).toBe('CLASS');
  });
});

describe('the Flow definition', () => {
  const flow = JSON.parse(fs.readFileSync(path.join(__dirname, '../../docs/flows/assessment-gen-flow.json'), 'utf8'));
  const byId = Object.fromEntries(flow.screens.map((s) => [s.id, s]));

  test('routes: CLASS can reach "Which test?", which reaches the chapters or the FLN last screen', () => {
    expect(flow.routing_model.CLASS).toEqual(['COVERAGE', 'TEST_KIND']);
    expect(flow.routing_model.TEST_KIND).toEqual(['COVERAGE', 'FLN_READY']);
    expect(flow.routing_model.FLN_READY).toEqual([]);
    expect(flow.screens[0].id).toBe('CLASS');
  });

  test('"Which test?" asks one question and sends the answer to the server', () => {
    const json = JSON.stringify(byId.TEST_KIND);
    expect(json).toContain('"Which test?"');
    expect(json).toContain('${data.kinds}');
    expect(json).toContain('"test_kind":"${form.test_kind}"');
    expect(json).toContain('"name":"data_exchange"');
    expect(byId.TEST_KIND.terminal).toBeUndefined();
  });

  test('the FLN last screen closes the Flow the way CONFIRM does', () => {
    const s = byId.FLN_READY;
    expect(s.terminal).toBe(true);
    expect(s.success).toBe(true);
    const json = JSON.stringify(s);
    expect(json).toContain('"name":"complete"');
    expect(json).toContain('"extension_message_response":"${data.extension_message_response}"');
    expect(json).toContain('${data.recap}');
  });
});
