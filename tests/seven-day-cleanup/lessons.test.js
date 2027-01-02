'use strict';
/** One lesson and everything made from it: which are due, what goes, what stays, and what happens when something fails. */
const { dueLessons, cleanLessons } = require('../../bot/shared/services/seven-day-cleanup/lessons');
const { world, lesson, filesOfLesson, uuid, url, ago, DAY, NOW } = require('./world');

const WINDOW = { from: NOW - 30 * DAY, until: NOW - 7 * DAY, now: NOW, days: 7, limit: 100 };
const due = async (w, over = {}) => dueLessons({ ...WINDOW, ...over }, w.deps);
const clean = async (w, over = {}) => cleanLessons((await due(w, over)).lessons, { now: NOW }, w.deps);
const ids = (d) => d.lessons.map((l) => l.id);

describe('which lessons are due', () => {
  test('finished and older than the set days; newer ones, and ones from before the start day, are left alone', async () => {
    const w = world({ tables: { coaching_sessions: [lesson(1), lesson(2, { created_at: ago(6), completed_at: ago(6) }), lesson(3, { created_at: ago(31), completed_at: ago(31) })] } });
    expect(ids(await due(w))).toEqual([uuid(1)]);
  });
  test('the days count from when the lesson was finished', async () => {
    const w = world({ tables: { coaching_sessions: [lesson(1, { completed_at: ago(2) })] } });
    expect(await due(w)).toMatchObject({ lessons: [], waiting: { finished_lately: 1 } });
  });
  test('never a disputed lesson, or one a teacher asked her coach to visit about; a withdrawn dispute or a visit that happened no longer holds it', async () => {
    const w = world({ tables: {
      coaching_sessions: [1, 2, 3, 4].map((n) => lesson(n)),
      report_disputes: [{ id: 'd1', coaching_session_id: uuid(1), deleted_at: null, created_at: ago(8) }, { id: 'd3', coaching_session_id: uuid(3), deleted_at: ago(1), created_at: ago(8) }],
      coach_visit_requests: [{ id: 'v2', coaching_session_id: uuid(2), status: 'sent', created_at: ago(8) }, { id: 'v4', coaching_session_id: uuid(4), status: 'visited', created_at: ago(8) }],
    } });
    const got = await due(w);
    expect(ids(got)).toEqual([uuid(3), uuid(4)]);
    expect(got.waiting).toMatchObject({ disputed: 1, visit_asked: 1 });
  });
  test('a dispute or a visit asked for keeps its lesson 30 days from when it was made; after that it goes, though nobody closed it', async () => {
    const old = { created_at: ago(45), completed_at: ago(45), updated_at: ago(45) };
    const dispute = (n, days) => ({ id: `d${n}`, coaching_session_id: uuid(n), deleted_at: null, created_at: ago(days) });
    const visit = (n, status, days) => ({ id: `v${n}`, coaching_session_id: uuid(n), status, created_at: ago(days) });
    const w = world({ tables: {
      coaching_sessions: [1, 2, 3, 4, 5, 6, 7].map((n) => lesson(n, old)),
      report_disputes: [dispute(1, 30), dispute(2, 31), dispute(7, 31)],
      coach_visit_requests: [visit(3, 'sent', 30), visit(4, 'sent', 31), visit(5, 'pending', 31), visit(6, 'failed', 31), visit(7, 'sent', 2)],
    } });
    const got = await due(w, { from: null });
    expect(ids(got)).toEqual([uuid(2), uuid(4), uuid(5), uuid(6)]); // the seventh: its dispute is old, its visit was asked for two days ago
    expect(got.waiting).toEqual({ disputed: 1, visit_asked: 2 });
  });
  test('a lesson is asked for its small columns first: opening the big one for every lesson takes longer than the database allows', async () => {
    const w = world({ tables: { coaching_sessions: [lesson(1)] } }); const asked = []; const from = w.db.from.bind(w.db);
    w.db.from = (t) => { const q = from(t); const or = q.or.bind(q); q.or = (f) => { asked.push(f); return or(f); }; return q; };
    await due(w);
    expect([...new Set(asked)]).toEqual(['audio_url.not.is.null,voice_debrief_url.not.is.null,report_pdf_url.not.is.null,transcript_text.not.is.null,diarization_data->>removed_at.is.null']);
  });

  test('an unfinished lesson waits 14 days, and longer while somebody works on it; a visit whose report has not gone out is unfinished', async () => {
    const visit = (n, over) => lesson(n, { observation_type: 'leader_observation', status: 'observer_review_complete', completed_at: null, ...over });
    const w = world({ tables: { coaching_sessions: [
      visit(1), visit(2, { created_at: ago(20), updated_at: ago(20) }), visit(3, { created_at: ago(20), updated_at: ago(1) }),
      lesson(4, { status: 'conducting_conversation', completed_at: null }), lesson(5, { status: 'abandoned', completed_at: null }),
    ] } });
    const got = await due(w);
    expect(ids(got)).toEqual([uuid(2), uuid(5)]);
    expect(got.waiting).toMatchObject({ unfinished: 3 });
  });
  test('a lesson already done is not listed again, unless a file or its text came back', async () => {
    const done = { audio_url: null, transcript_text: null, voice_debrief_url: null, report_pdf_url: null, diarization_data: { removed_at: ago(1) } };
    const w = world({ tables: { coaching_sessions: [lesson(1, done), lesson(2, { ...done, report_pdf_url: url('reports/x') })] } });
    expect(ids(await due(w))).toEqual([uuid(2)]);
  });
  test('if the disputes cannot be read, nothing is due', async () => {
    const w = world({ tables: { coaching_sessions: [lesson(1)] }, failTables: { report_disputes: 'down' } });
    await expect(due(w)).rejects.toThrow(/report_disputes/);
  });
  test('at most the set number a night, oldest first', async () => {
    const w = world({ tables: { coaching_sessions: [lesson(1, { created_at: ago(8) }), lesson(2, { created_at: ago(12) }), lesson(3, { created_at: ago(10) })] } });
    expect(ids(await due(w, { limit: 2 }))).toEqual([uuid(2), uuid(3)]);
  });
});

describe('cleaning one lesson', () => {
  test('its files go first, then its text and every quote of it; scores, advice and the recording\'s fingerprint stay', async () => {
    const w = world({ tables: { coaching_sessions: [lesson(1)] }, files: { ...filesOfLesson(1), 'lesson_plans/x/plan.pdf': 1 } });
    expect(await clean(w)).toMatchObject({ cleaned: 1, failed: 0, files: 4 });
    const row = w.t('coaching_sessions')[0];
    expect([...w.have.keys()]).toEqual(['lesson_plans/x/plan.pdf']);
    expect(w.cleared[w.cleared.length - 1].deletedBefore).toHaveLength(4);
    expect(row).toMatchObject({ audio_url: null, audio_id: null, transcript_text: null, tokens_raw: null, silence_markers: null, voice_debrief_url: null, report_pdf_url: null,
      classroom_photos: [], audio_hash: 'hash-1', status: 'completed', diarization_data: { removed_at: new Date(NOW).toISOString() } });
    expect(row.analysis_data).toEqual({ overall: 78, domains: { teaching: { score: 3, evidence: '' } }, tip: 'Wait three seconds after a question.' });
    expect(row.conversation_state.questions[0]).toEqual({ question: 'What went well?', answer: '' });
    expect(row.autofill_analysis_data).toBeNull();
  });
  test('the quiz, the coach\'s form with its photos, the video pick and files nobody links to go with it', async () => {
    const id = uuid(1); const form = { id: uuid(50), coaching_session_id: id, photos: ['observe2/f/p1.jpg'], answers: { levels: { B2: { level: 3, evidence: [{ quote: 'open page twelve please' }] } } }, rumi_moments: null, evidence_review: {} };
    const w = world({
      tables: { coaching_sessions: [lesson(1)], observation_field_forms: [form],
        quizzes: [{ id: uuid(60), coaching_session_id: id, meta: { digest: { slos: [{ slo: 'Adjectives', evidence_quote: 'what an adjective is' }] } } }],
        video_recommendations: [{ id: uuid(70), coaching_session_id: id, moment_quote: 'Who can tell me', reason_en: 'Asks well' }] },
      files: { ...filesOfLesson(1), 'observe2/f/p1.jpg': 1, [`classroom_audio/${uuid(900)}/2027-03/${id}-repaired_2.m4a`]: 1, [`observe_debrief_audio/${id}/a.ogg`]: 1 },
    });
    expect(await clean(w)).toMatchObject({ cleaned: 1 });
    expect([...w.have.keys()]).toEqual([]);
    expect(w.t('observation_field_forms')[0]).toMatchObject({ photos: [], answers: { levels: { B2: { level: 3, evidence: [{ quote: '' }] } } } });
    expect(w.t('quizzes')[0].meta.digest.slos[0]).toEqual({ slo: 'Adjectives', evidence_quote: '' });
    expect(w.t('video_recommendations')[0]).toMatchObject({ moment_quote: null, reason_en: 'Asks well' });
    expect(w.cleared[w.cleared.length - 1].table).toBe('coaching_sessions'); // the lesson last: until then it is tried again
  });
  test('the reason for a training clip goes when it repeats the lesson; a reason in the app\'s own words stays', async () => {
    const said = lesson(1).transcript_text.split(/\s+/).slice(0, 7).join(' ');
    const pick = { id: uuid(70), coaching_session_id: uuid(1), moment_quote: null, reason_en: 'You asked a question and gave time to think.', reason_ur: `You told the class: ${said}`, step_text_query: said };
    const w = world({ tables: { coaching_sessions: [lesson(1)], video_recommendations: [pick] }, files: filesOfLesson(1) });
    expect(await clean(w)).toMatchObject({ cleaned: 1 });
    expect(w.t('video_recommendations')[0]).toEqual({ ...pick, reason_ur: '', step_text_query: '' });
  });
  test('a file that could not be deleted keeps the whole lesson for the next night, which then finishes it', async () => {
    const bad = `reports/${uuid(900)}/${uuid(1)}_report.png`; const refuse = [bad];
    const w = world({ tables: { coaching_sessions: [lesson(1), lesson(2)] }, files: { ...filesOfLesson(1), ...filesOfLesson(2) }, refuse });
    expect(await clean(w)).toMatchObject({ cleaned: 1, failed: 1, why: { file_not_deleted: 1 } });
    expect(w.t('coaching_sessions')[0]).toMatchObject({ transcript_text: expect.any(String), report_pdf_url: expect.any(String) });
    refuse.length = 0;
    expect(await clean(w)).toMatchObject({ cleaned: 1, failed: 0 });
    expect(w.have.size).toBe(0);
  });
  test('a file two lessons share stays until the last of them is cleaned', async () => {
    const shared = url(`reports/${uuid(900)}/${uuid(1)}_report.png`);
    const w = world({ tables: { coaching_sessions: [lesson(1), lesson(2, { report_pdf_url: shared, created_at: ago(5), completed_at: ago(5) })] }, files: filesOfLesson(1) });
    await clean(w);
    expect(w.t('coaching_sessions')[0].report_pdf_url).toBeNull();
    expect([...w.have.keys()]).toEqual([`reports/${uuid(900)}/${uuid(1)}_report.png`]);
    await clean(w, { until: NOW - 4 * DAY });
    expect(w.have.size).toBe(0);
  });
  test('the same recording sent twice: the copy of its report goes with the lesson, and a dispute of the copy holds both, for its 30 days', async () => {
    const copy = lesson(2, { duplicate_of_session_id: uuid(1), created_at: ago(3), completed_at: ago(3), transcript_text: null, audio_url: null, voice_debrief_url: null, classroom_photos: [],
      report_pdf_url: url(`reports/${uuid(900)}/${uuid(1)}_report.png`), analysis_data: { overall: 78, summary: 'You said books and open page twelve to all.' }, conversation_state: null });
    const w = world({ tables: { coaching_sessions: [lesson(1), copy], report_disputes: [{ id: 'd', coaching_session_id: uuid(2), deleted_at: null, created_at: ago(2) }] }, files: filesOfLesson(1) });
    expect(await due(w)).toMatchObject({ lessons: [], waiting: { disputed: 1 } });
    w.t('report_disputes')[0].created_at = ago(31);
    expect(await clean(w)).toMatchObject({ cleaned: 1 });
    expect(w.have.size).toBe(0);
    expect(w.t('coaching_sessions')[1]).toMatchObject({ report_pdf_url: null, analysis_data: { overall: 78, summary: '' }, diarization_data: { removed_at: expect.any(String) } });
  });
  test('a lesson touched since it was listed is left for the next night', async () => {
    const w = world({ tables: { coaching_sessions: [lesson(1)] }, files: filesOfLesson(1) });
    const { lessons } = await due(w);
    w.t('coaching_sessions')[0].updated_at = ago(0);
    expect(await cleanLessons(lessons, { now: NOW }, w.deps)).toMatchObject({ cleaned: 0, failed: 1, why: { touched: 1 } });
    expect(w.deleted).toEqual([]);
  });
  test('a link to a place we do not know is not guessed at: the lesson stays', async () => {
    const w = world({ tables: { coaching_sessions: [lesson(1, { audio_url: 'https://old-host.example/a/b.ogg' })] }, files: filesOfLesson(1) });
    expect(await clean(w)).toMatchObject({ cleaned: 0, failed: 1, why: { unknown_file: 1 } });
    expect(w.deleted).toEqual([]);
  });
  test('a dry run reads and counts the same, and deletes and changes nothing', async () => {
    const w = world({ tables: { coaching_sessions: [lesson(1), lesson(2, { audio_url: 'https://old-host.example/a/b.ogg' })] }, files: { ...filesOfLesson(1), ...filesOfLesson(2) } });
    const before = JSON.stringify(w.t('coaching_sessions'));
    const out = await cleanLessons((await due(w)).lessons, { now: NOW, dry: true }, w.deps);
    expect(out).toMatchObject({ cleaned: 1, failed: 1, files: 4, why: { unknown_file: 1 } });
    expect(out.emptied).toBeGreaterThan(0);
    expect([w.deleted, w.cleared, JSON.stringify(w.t('coaching_sessions'))]).toEqual([[], [], before]);
  });
  test('it stops between two lessons when the worker shuts down', async () => {
    const w = world({ tables: { coaching_sessions: [lesson(1), lesson(2)] }, files: { ...filesOfLesson(1), ...filesOfLesson(2) } });
    let asked = 0;
    const out = await cleanLessons((await due(w)).lessons, { now: NOW, stop: () => { asked += 1; return asked > 1; } }, w.deps);
    expect(out).toMatchObject({ cleaned: 1, stopped: true });
  });
});
