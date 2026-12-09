'use strict';
/**
 * Round 29 (app_settings sa_r29_story_read_on, default OFF; the content owner, 9 Dec): after the story's minute the
 * child may read on, unrecorded, up to a total the switch sets (true: 180 s), before the questions. The server's side:
 *
 *   1. Fluency stays the first minute. The phone's recorder runs only while the story is `running` (0-60 s), so the
 *      scorer hears the first minute and its rate is words correct per minute of that minute: a child reading a word a
 *      second scores 60, ON and OFF alike. Simply lengthening the timer would not do: the scorer clamps the time used to
 *      1-60 s, so 90 words heard over 90 s would score 90 a minute (proved below, on today's scorer).
 *   2. The phone's one `read_on` event per story ({ ms, ended, limit_s }: how long the child read on) is kept on the
 *      session, the last per task, outside the 200 cap.
 *   3. Comprehension two ways on Results (computed on read, so past sessions have it too; nothing is written): the
 *      standard EGRA score, the questions about the text read in the first minute (a W3 question's gate.min_words, else
 *      its needs_line, within the words the story's marks attempted), beside today's all-questions score. OFF: Results
 *      is byte-identical.
 *
 * The scorer's real path runs (battery task, prompt, rows, numbers, marks) with a stand-in clip and model; the runner is
 * the phone's own (dashboard/sa/sa-core.js).
 */
jest.mock('../../shared/config/supabase', () => ({ from: () => { throw new Error('no db in this test'); } }));
const score = require('../../shared/services/child-test/sa/score');
const sa = require('../../shared/services/child-test/app/sa-api.service');
const core = require('../../../dashboard/sa/sa-core');
// read lazily, so every test above them runs (and fails on its own assertion) before the modules exist
const egra = () => require('../../shared/services/child-test/sa/egra-comp'); // eslint-disable-line global-require
const readOnSwitch = () => require('../../shared/services/child-test/app/story-read-on-switch'); // eslint-disable-line global-require

// ─── 1. fluency stays the first minute ─────────────────────────────────────────────────────────────────────────────

const N = 100;
const WORDS = Array.from({ length: N }, (_, k) => `w${k + 1}`);
const LINES = Array.from({ length: 10 }, (_, k) => ({ n: k + 1, from: k * 10, to: k * 10 + 9 }));
function story(limitS = 60) {
  return {
    id: 'en.story_w3', w3: true, kind: 'passage', subtask: 'oral_reading_fluency', lang: 'en', response: 'record', time_limit_s: limitS, stop: {},
    passage: { text: WORDS.join(' '), lines: LINES, print_lines: LINES.map((l) => WORDS.slice(l.from, l.to + 1).join(' ')) },
    items: WORDS.map((w, k) => ({ id: `en.story_w3.w${k + 1}`, target: w, line: 1 + Math.floor(k / 10) })),
  };
}
const COMP = () => ({
  id: 'en.story_comp_w3', subtask: 'reading_comprehension', lang: 'en', response: 'oral', kind: 'questions',
  items: [{ id: 'en.story_w3.q1', prompt: { text: 'one?' }, gate: { min_words: 1 }, needs_line: 1 }],
  depends_on: { task: 'en.story_w3', upto_item: 'last_word_tap' },
});

/**
 * One child at the phone (RDF auto: no last-word step): a word every 1/wps s from t = 0. The recorder hears a word only
 * while the story is `running` (sa-ui.js recorderHooks); `doneAt` (ms) is when she taps Done, if the phone still waits.
 */
function child({ readOnS, limitS = 60, wps = 1, doneAt = 90000 } = {}) {
  let t = 0;
  const events = [];
  const r = core.createRunner({
    battery: { battery_id: 'b', tasks: [story(limitS), COMP()] }, now: () => t, mic: () => 'ok', wall: () => 'w', onEvent: (e) => events.push(e),
    skip_last_word: true, ...(readOnS !== undefined ? { read_on_s: readOnS } : {}),
  });
  r.start(); r.instructionDone(); r.begin();
  let said = 0;
  let heard = 0;
  const phases = [];
  for (t = 100; t <= doneAt; t += 100) {
    const due = Math.min(N, Math.floor((t / 1000) * wps));
    const running = r.view().phase === 'running';
    while (said < due) { said += 1; if (running) heard = said; }
    r.tick();
    const p = r.view().phase;
    if (phases[phases.length - 1] !== p) phases.push(p);
  }
  t = doneAt; // the loop's last step left the clock one step past
  if (['running', 'read_on'].includes(r.view().phase)) r.done();
  return { r, events, heard, phases, result: r.results().find((x) => x.task_id === 'en.story_w3') };
}

const session = () => ({ id: 's1', grade: 3, form: 'A', item_bank_version: 'sa-battery', status: 'completed' });
const row = (res) => ({ id: 'row-story', session_id: 's1', block: 'en.story_w3', lang: 'en', response_mode: 'record', audio_r2_key: 'k', audio_r2_keys: null, responses: [{ kind: 'result', mode: 'record', session_id: 'p1', ...res }] });
/** The stand-in model hears the recorded words read right, and nothing after them. */
const scoreOf = (res, heard, task = story()) => score.scoreRow(row(res), session(), {
  bank: null,
  phoneBattery: () => ({ tasks: [task] }),
  clipOf: async () => ({ base64: 'AAAA', durationSec: 60 }),
  model: () => 'test-model',
  chatJSON: async () => ({ json: { words: WORDS.map((_, k) => ({ i: k + 1, w: 'x', v: k + 1 <= heard ? 'correct' : 'skipped' })) }, cost: 0, seconds: 1 }),
});
const still = (m) => { const c = JSON.parse(JSON.stringify(m)); delete c.meta.seconds; return c; };

describe('fluency is the first minute: 90 words in 90 s is 60 a minute', () => {
  test('why the timer is not lengthened: a 90-s story timer scores 90 words in 90 s as 90 a minute (today\'s scorer)', async () => {
    const run = child({ limitS: 90 });
    expect(run.heard).toBe(90);
    expect(run.result).toEqual(expect.objectContaining({ stop_reason: 'time_up', time_used_ms: 90000 }));
    const got = await scoreOf(run.result, run.heard, story(90));
    expect(got.marks).toMatchObject({ correct: 90, attempted: 90, per_minute: 90, seconds_used: 60 });
  });

  test('ON: the child reads on to 90 s and taps Done; the recorder heard 60 words; 60 words correct per minute', async () => {
    const run = child({ readOnS: 180 });
    expect(run.phases).toEqual(['running', 'read_on']);
    expect(run.heard).toBe(60);
    expect(run.result).toEqual(expect.objectContaining({ stop_reason: 'time_up', time_used_ms: 60000, last_word_skipped: true }));
    expect(run.events.filter((e) => e.type === 'read_on').map((e) => e.value)).toEqual([{ ms: 30000, ended: 'done', limit_s: 180 }]);
    const got = await scoreOf(run.result, run.heard);
    expect(got.marks).toMatchObject({ correct: 60, attempted: 60, per_minute: 60, seconds_used: 60 });
  });

  for (const wps of [0.5, 1, 1.5, 2]) {
    test(`ON and OFF: the same child (${wps} words a second), the same story result and the same marks`, async () => {
      const off = child({ wps });
      const on = child({ wps, readOnS: 180 });
      expect(on.phases).toEqual(['running', 'read_on']);
      expect(off.phases).toEqual(['running', 'task_end']);
      expect(on.heard).toBe(off.heard);
      expect(on.result).toEqual(off.result);
      const mOff = await scoreOf(off.result, off.heard);
      const mOn = await scoreOf(on.result, on.heard);
      expect(still(mOn.marks)).toEqual(still(mOff.marks));
      expect(mOn.marks.per_minute).toBe(Math.min(N, Math.floor(60 * wps)));
    });
  }
});

// ─── 2. the read_on event is kept ──────────────────────────────────────────────────────────────────────────────────

const COACH = 'aaaaaaaa-0000-4000-8000-000000000001';
const SCHOOL = 'bbbbbbbb-0000-4000-8000-000000000002';
const SID = 'cccccccc-0000-4000-8000-000000000003';

function chain(data) {
  const q = {
    select: () => q, eq: () => q, in: () => q, gte: () => q, order: () => q, limit: () => q,
    then: (res, rej) => Promise.resolve({ data, error: null }).then(res, rej),
  };
  return q;
}
function batchWorld() {
  const sess = { id: SID, coach_user_id: COACH, draw_id: 'd-1', school_id: SCHOOL, visit_key: 'day:x', grade: 3, form: 'A', item_bank_version: 'sa-battery', status: 'in_progress', device: { block: 'rdf_auto' } };
  const synced = [];
  const deps = {
    enabled: async () => true,
    supabase: { from: (t) => chain(t === 'leader_schools' ? [{ school_id: SCHOOL, school_name: 'Testwala School' }] : []) },
    store: { getSession: async () => ({ ok: true, session: sess }), recordTiming: async () => ({ ok: true }), setSessionStatus: async () => ({ ok: true }) },
    saStore: { findByClient: async () => ({ ok: true, sessionId: null }), markSynced: async (id, v) => { synced.push(v); return { ok: true }; }, putResults: async () => ({ ok: true }) },
    now: () => new Date('2026-12-09T09:00:00Z'),
    log: () => {}, logError: () => {},
  };
  return { deps, synced };
}
const readOn = (seq, task, ms, ended = 'done', extra = {}) => ({ seq, type: 'read_on', task_id: task, value: { ms, ended, limit_s: 180 }, ...extra });

describe('the read_on event is kept on the session', () => {
  test('the batch keeps read_on, the last one per task, with its values', async () => {
    const { deps, synced } = batchWorld();
    const events = [
      { seq: 1, type: 'session_start', at: '2026-12-09T08:59:00Z' },
      readOn(2, 'ur.story_w3', 30000, 'done', { at: '2026-12-09T09:00:00Z' }),
      readOn(3, 'ur.story_w3', 120000, 'cap', { at: '2026-12-09T09:01:00Z' }),
      readOn(4, 'en.story_w3', 15000, 'coach', { at: '2026-12-09T09:05:00Z' }),
    ];
    const out = await sa.saBatch({ userId: COACH, sessionId: SID, seqFrom: 1, seqTo: 4, events, results: [] }, deps);
    expect(out).toEqual({ status: 'ok', ackedTo: 4 });
    expect(synced[0].events).toEqual([
      { seq: 1, type: 'session_start', task_id: null, at: '2026-12-09T08:59:00Z', data: null },
      { seq: 3, type: 'read_on', task_id: 'ur.story_w3', at: '2026-12-09T09:01:00Z', data: { ms: 120000, ended: 'cap', limit_s: 180 } },
      { seq: 4, type: 'read_on', task_id: 'en.story_w3', at: '2026-12-09T09:05:00Z', data: { ms: 15000, ended: 'coach', limit_s: 180 } },
    ]);
  });

  function keepEventsFresh() {
    jest.resetModules();
    jest.doMock('../../shared/config/supabase', () => ({}));
    return require('../../shared/services/child-test/sa-store').__internals.keepEvents; // eslint-disable-line global-require
  }
  test('a session at the 200 cap still keeps the story\'s read_on, and it displaces no other row', () => {
    const keepEvents = keepEventsFresh();
    const many = Array.from({ length: 230 }, (_, i) => ({ seq: i + 1, type: 'visibility_lost' }));
    const before = keepEvents([], many);
    const kept = keepEvents([], [...many, readOn(231, 'ur.story_w3', 120000, 'cap')]);
    expect(kept.filter((e) => e.type === 'read_on')).toEqual([readOn(231, 'ur.story_w3', 120000, 'cap')]);
    expect(kept.filter((e) => e.type === 'visibility_lost')).toEqual(before);
  });
  test('across batches the last read_on of a task stays (one per task)', () => {
    const keepEvents = keepEventsFresh();
    const had = keepEvents([], [readOn(5, 'ur.story_w3', 30000)]);
    const kept = keepEvents(had, [readOn(9, 'ur.story_w3', 45000)]);
    expect(kept).toEqual([readOn(9, 'ur.story_w3', 45000)]);
  });
});

// ─── 3. comprehension two ways ─────────────────────────────────────────────────────────────────────────────────────

const UR = require('../../shared/data/child-test/sa/sa.coach.G3.A.ur.json');
const Q = (n, variant = 'rwp2026') => (variant === 'select2024' ? `ur.story2.q${n}` : `ur.story_w3.q${n}`);

/** The story's scored row: `attempted` words in the first minute. */
function storyRow(attempted, { variant = 'rwp2026', stopped = false, scored = true } = {}) {
  return {
    block: 'ur.story_w3', response_mode: 'record', lang: 'ur', created_at: '2026-12-09T05:10:00Z', audio_r2_key: 'k-story',
    ai_status: scored ? 'scored' : 'pending',
    ai_marks: scored ? { version: 1, task: 'ur.story_w3', correct: Math.max(0, attempted - 2), attempted, per_minute: Math.max(0, attempted - 2), seconds_used: 60, detail: { kind: 'passage', variant, stopped_by_rule: stopped, items: [] } } : null,
    responses: [{ kind: 'result', mode: 'record', stop_reason: 'time_up', time_used_ms: 60000, last_word_skipped: true }],
  };
}
/** The spoken questions' scored row: verdicts by question number. */
function compRow(verdicts, { variant = 'rwp2026', gated = false } = {}) {
  const ids = Object.keys(verdicts).map((n) => Q(n, variant));
  const items = Object.entries(verdicts).map(([n, v], k) => ({ i: k + 1, id: Q(n, variant), verdict: v, heard: '', conf: 0.9, clip: true }));
  return {
    block: 'ur.story_comp_w3', response_mode: 'oral', lang: 'ur', created_at: '2026-12-09T05:14:00Z', audio_r2_key: 'k-comp',
    ai_status: 'scored',
    ai_marks: { version: 1, task: 'ur.story_comp_w3', correct: items.filter((x) => x.verdict === 'correct').length, of: items.length, detail: { kind: 'questions', variant, stopped_by_rule: gated, ...(gated ? { stop_detail: 'comprehension' } : {}), items } },
    responses: [{ kind: 'result', mode: 'oral', stop_reason: 'complete', asked: ids }],
  };
}
/** The tapped questions' row (sa_r28_mcq): the phone's answers, ok per question. */
function mcqRow(oks, { gated = false } = {}) {
  const ids = Object.keys(oks).map((n) => Q(n));
  const right = Object.values(oks).filter(Boolean).length;
  return {
    block: 'ur.story_mcq_w3', response_mode: 'tap', lang: 'ur', created_at: '2026-12-09T05:14:00Z',
    ai_status: 'scored',
    ai_marks: gated
      ? { version: 1, task: 'ur.story_mcq_w3', correct: 0, of: ids.length, tap_correct: 0, tap_attempted: ids.length, options_n: 4, chance_corrected: 0, detail: { kind: 'mcq', stopped_by_rule: true, stop_detail: 'comprehension', gated: true, of_all: ids.length, of_asked: 0 } }
      : { version: 1, task: 'ur.story_mcq_w3', correct: right, of: ids.length, tap_correct: right, tap_attempted: ids.length, options_n: 4, chance_corrected: right, detail: { kind: 'mcq', stopped_by_rule: false, gate_checked: true, of_all: ids.length, of_asked: ids.length } },
    responses: [
      { kind: 'result', mode: 'tap', stop_reason: 'complete', asked: ids, of_all: ids.length, presented: ids.length },
      ...Object.entries(oks).map(([n, ok]) => ({ kind: 'answer', item_id: Q(n), ok, value: ok ? 0 : 1 })),
    ],
  };
}

describe('egraOf: the questions about the text read in the first minute', () => {
  const of = (comp, passage) => egra().egraOf({ comp, passage, battery: UR });

  test('W3 gates (min_words): 34 words read reaches q1 (1), q2 (23) and q3 (30); q5 (44), q4 and q6 (55) are past it', () => {
    const got = of(compRow({ 1: 'correct', 2: 'correct', 3: 'correct', 4: 'correct', 5: 'wrong', 6: 'no_answer' }), storyRow(34));
    expect(got).toEqual({ correct: 3, of: 6, reached: 3, words: 34, all: { correct: 4, of: 6 } });
  });

  test('the boundary: exactly 23 words reaches q2; 22 does not', () => {
    const all = { 1: 'correct', 2: 'correct', 3: 'correct', 4: 'wrong', 5: 'wrong', 6: 'wrong' };
    expect(of(compRow(all), storyRow(23))).toMatchObject({ correct: 2, reached: 2, words: 23 });
    expect(of(compRow(all), storyRow(22))).toMatchObject({ correct: 1, reached: 1, words: 22 });
  });

  test('the whole story read in the minute: EGRA and all questions agree', () => {
    const got = of(compRow({ 1: 'correct', 2: 'wrong', 3: 'correct', 4: 'correct', 5: 'correct', 6: 'wrong' }), storyRow(60));
    expect(got).toEqual({ correct: 4, of: 6, reached: 6, words: 60, all: { correct: 4, of: 6 } });
  });

  test('needs_line (the select2024 story): 25 words ends on line 4 (words 21-30), so q1 (line 1), q2 (3) and q3 (4) count', () => {
    const got = of(compRow({ 1: 'correct', 2: 'correct', 3: 'wrong', 4: 'correct', 5: 'correct' }, { variant: 'select2024' }), storyRow(25, { variant: 'select2024' }));
    expect(got).toEqual({ correct: 2, of: 5, reached: 3, words: 25, all: { correct: 4, of: 5 } });
  });

  test('the tapped questions (sa_r28_mcq): the phone\'s right answers among the questions reached', () => {
    const got = of(mcqRow({ 1: true, 2: false, 3: false, 4: true, 5: false, 6: true }), storyRow(34));
    expect(got).toEqual({ correct: 1, of: 6, reached: 3, words: 34, all: { correct: 3, of: 6 } });
  });

  test('a reading floor (gated questions) or a first-line stop counts nothing', () => {
    expect(of(compRow({ 1: 'not_reached', 2: 'not_reached', 3: 'not_reached', 4: 'not_reached', 5: 'not_reached', 6: 'not_reached' }, { gated: true }), storyRow(8)))
      .toEqual({ correct: 0, of: 6, reached: 1, words: 8, all: { correct: 0, of: 6 } });
    expect(of(mcqRow({ 1: true, 2: true, 3: false, 4: false, 5: false, 6: false }, { gated: true }), storyRow(8)))
      .toEqual({ correct: 0, of: 6, reached: 1, words: 8, all: { correct: 0, of: 6 } });
    expect(of(compRow({ 1: 'correct', 2: 'wrong', 3: 'wrong', 4: 'wrong', 5: 'wrong', 6: 'wrong' }), storyRow(4, { stopped: true })))
      .toEqual({ correct: 0, of: 6, reached: 0, words: 0, all: { correct: 1, of: 6 } });
  });

  test('not yet known: the story not scored, the questions not scored, or a task the battery does not have', () => {
    expect(of(compRow({ 1: 'correct' }), storyRow(34, { scored: false }))).toBeNull();
    expect(of({ ...compRow({ 1: 'correct' }), ai_marks: null, ai_status: 'pending' }, storyRow(34))).toBeNull();
    expect(of({ ...compRow({ 1: 'correct' }), block: 'ur.listening' }, storyRow(34))).toBeNull();
    expect(egra().egraOf({ comp: compRow({ 1: 'correct' }), passage: storyRow(34), battery: null })).toBeNull();
  });
});

describe('the switch: sa_r29_story_read_on', () => {
  test('the key; on for true or a whole number of seconds 61-600; everything else is off', () => {
    const s = readOnSwitch();
    expect(s.KEY).toBe('sa_r29_story_read_on');
    for (const v of [true, 61, 120, 180, 600]) expect([v, s.valueOf(v)]).toEqual([v, true]);
    for (const v of [undefined, null, false, 0, 60, 601, 90.5, '180', 'true', 'yes', {}, [180]]) expect([v, s.valueOf(v)]).toEqual([v, false]);
  });
  test('fails closed: a read error is off', async () => {
    const s = readOnSwitch();
    await expect(s.enabled({ supabase: { from: () => { throw new Error('down'); } } })).resolves.toBe(false);
    await expect(s.enabled({ storyReadOn: 180 })).resolves.toBe(true);
    await expect(s.enabled({ storyReadOn: async () => true })).resolves.toBe(true);
    await expect(s.enabled({ storyReadOn: 'yes' })).resolves.toBe(false);
  });
});

describe('Results: both comprehension scores, ON only', () => {
  const SESSION = {
    id: SID, coach_user_id: COACH, student_id: 'st-1', draw_id: 'd-1', school_id: 'sch-1', grade: 3, form: 'A',
    item_bank_version: 'sa-battery', status: 'completed', started_at: '2026-12-09T05:00:00Z', finished_at: '2026-12-09T05:20:00Z', device: { block: 'rdf_auto' },
  };
  function world(blocks, extra = {}) {
    return {
      enabled: async () => true,
      supabase: { from: () => { throw new Error('no direct reads'); } },
      store: { getSession: async (id) => ({ ok: true, session: id === SID ? SESSION : null }), listBlocks: async (id) => ({ ok: true, blocks: id === SID ? blocks : [] }) },
      saStore: { findByClient: async () => ({ ok: true, sessionId: null }) },
      bank: null,
      now: () => new Date('2026-12-09T06:00:00Z'),
      log: () => {}, logError: () => {},
      ...extra,
    };
  }
  const SPOKEN = () => [storyRow(34), compRow({ 1: 'correct', 2: 'correct', 3: 'correct', 4: 'correct', 5: 'wrong', 6: 'no_answer' })];
  const TAPPED = () => [storyRow(34), mcqRow({ 1: true, 2: false, 3: false, 4: true, 5: false, 6: true })];

  test('ON: the spoken questions carry egra beside today\'s score; the story and other tasks do not', async () => {
    const out = await sa.saResults({ userId: COACH, sessionId: SID }, world(SPOKEN(), { storyReadOn: 180 }));
    const by = Object.fromEntries(out.tasks.map((t) => [t.taskId, t]));
    expect(by['ur.story_comp_w3'].egra).toEqual({ correct: 3, of: 6, reached: 3, words: 34, all: { correct: 4, of: 6 } });
    expect(by['ur.story_comp_w3'].score).toEqual({ version: 1, correct: 4, of: 6 });
    expect(by['ur.story_w3']).not.toHaveProperty('egra');
  });

  test('ON: the tapped questions carry egra too (the phone\'s answers)', async () => {
    const out = await sa.saResults({ userId: COACH, sessionId: SID }, world(TAPPED(), { storyReadOn: true }));
    const mcq = out.tasks.find((t) => t.taskId === 'ur.story_mcq_w3');
    expect(mcq.egra).toEqual({ correct: 1, of: 6, reached: 3, words: 34, all: { correct: 3, of: 6 } });
  });

  test('ON, the story not scored yet: no egra (never a guess)', async () => {
    const out = await sa.saResults({ userId: COACH, sessionId: SID }, world([storyRow(34, { scored: false }), SPOKEN()[1]], { storyReadOn: 180 }));
    expect(out.tasks.find((t) => t.taskId === 'ur.story_comp_w3')).not.toHaveProperty('egra');
  });

  test('OFF (no row, false, a value that is not a total): Results is byte-identical to today, no egra anywhere', async () => {
    for (const blocks of [SPOKEN, TAPPED]) {
      const today = JSON.stringify(await sa.saResults({ userId: COACH, sessionId: SID }, world(blocks())));
      for (const v of [false, 60, 'yes', null]) {
        const off = JSON.stringify(await sa.saResults({ userId: COACH, sessionId: SID }, world(blocks(), { storyReadOn: v })));
        expect(off).toBe(today);
      }
      expect(today).not.toContain('egra');
      // ON adds egra and changes nothing else
      const on = await sa.saResults({ userId: COACH, sessionId: SID }, world(blocks(), { storyReadOn: 180 }));
      const strip = JSON.parse(JSON.stringify(on));
      strip.tasks.forEach((t) => { delete t.egra; });
      expect(JSON.stringify(strip)).toBe(today);
    }
  });

  test('the dashboard\'s sessions carry it too (ON)', async () => {
    const rows = SPOKEN().map((r) => ({ ...r, session_id: SID }));
    const store = {
      listSaSessions: async () => ({ ok: true, sessions: [SESSION] }),
      listBlocksForSessions: async () => ({ ok: true, blocks: rows }),
      getSchoolsByIds: async () => ({ ok: true, schools: [{ id: 'sch-1', name: 'School One', region: 'Urban-I' }] }),
    };
    const deps = { ...world(rows), store, practiceSwitch: false, dashFilters: false, hidePractice: false, practiceOnly: false };
    const on = await sa.saSessions({ userId: COACH }, { ...deps, storyReadOn: 180 });
    expect(on.sessions[0].results.tasks.find((t) => t.taskId === 'ur.story_comp_w3').egra).toEqual({ correct: 3, of: 6, reached: 3, words: 34, all: { correct: 4, of: 6 } });
    const off = await sa.saSessions({ userId: COACH }, { ...deps, storyReadOn: false });
    expect(JSON.stringify(off)).not.toContain('egra');
  });
});
