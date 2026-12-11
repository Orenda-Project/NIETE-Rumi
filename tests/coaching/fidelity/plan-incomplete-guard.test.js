'use strict';
/**
 * A plan the teacher uploaded that covers only part of the lesson is "not scored", never a percentage.
 *
 * Why: when a teacher pastes or uploads a fragment of her plan (two or three steps of a forty-minute lesson), the
 * grader scores the lesson against the fragment. A hand-check of real primary literacy and numeracy sessions found
 * the score wrong both ways: 100% on a two-step fragment, and 16.7% on a three-step fragment while the teacher
 * taught the part of the plan that was never pasted. Of 29 sessions graded from an uploaded plan, those two were
 * the only ones whose plan yielded fewer than 4 moves.
 *
 * Behind app_settings.lp_fidelity_plan_incomplete_guard (true = on). No row, any other value, or a failed read = off.
 */

const mockFrom = jest.fn();
jest.mock('../../../bot/shared/config/supabase', () => ({ from: (...a) => mockFrom(...a) }));
jest.mock('../../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logger: { info: jest.fn(), error: jest.fn() } }));

const guard = require('../../../bot/shared/services/coaching/fidelity/plan-incomplete-guard');
const { computeLpFidelity } = require('../../../bot/shared/services/coaching/fidelity/fidelity-orchestrator');
const { planState } = require('../../../bot/shared/services/observe/lp-check');
const { extractFidelity } = require('../../../bot/shared/services/coaching/report-transformers/_shared');
const strings = require('../../../bot/shared/services/observe/observe-strings');

const settingsRow = (value, error = null) => {
  mockFrom.mockImplementation(() => ({
    select: () => ({ eq: async () => (error ? { data: null, error } : { data: value === undefined ? [] : [{ key: guard.KEY, value }], error: null }) }),
  }));
};

const moves = (n) => Array.from({ length: n }, (_, i) => ({ move_id: `m${i + 1}`, phase: 'guided', text: `Step ${i + 1}`, bucket: 'must_happen' }));
const STAMPED = '[00:10] Teacher: آج ہم حروف پڑھیں گے۔\n\n[10:00] Teacher: سب بچے مل کر پڑھیں۔';

function run({ extracted, corpus = null, guardOn }) {
  let calls = 0;
  const analyzeFidelity = async (mv) => {
    calls += 1;
    return { verdicts: mv.map((m) => ({ move_id: m.move_id, verdict: 'executed', evidence: '[00:10] x' })), model: 'g' };
  };
  const deps = {
    resolveMoveList: async () => (corpus ? { moves: corpus, lesson_id: 'L', template: 'STANDARD', resolved: 'exact' } : null),
    extractUploadedLp: async () => (extracted ? { moves: extracted, goal: 'g' } : null),
    analyzeFidelity,
    isPlanIncompleteGuardOn: async () => guardOn,
  };
  const input = corpus
    ? { corpusKey: { lesson_id: 'L', version_stamp: 'v', content_hash: 'h' }, transcript: STAMPED, audioDurationSeconds: 1800 }
    : { uploadedText: 'a short pasted plan', transcript: STAMPED, audioDurationSeconds: 1800 };
  return computeLpFidelity(input, deps).then((r) => ({ r, calls: () => calls }));
}

describe('partial uploaded plan → not scored', () => {
  const saved = process.env.LP_FIDELITY_RUNS;
  beforeEach(() => { delete process.env.LP_FIDELITY_RUNS; guard._resetCache(); mockFrom.mockReset(); });
  afterAll(() => { if (saved === undefined) delete process.env.LP_FIDELITY_RUNS; else process.env.LP_FIDELITY_RUNS = saved; });

  test('switch ON, an uploaded plan with 3 moves: no grader call, no percentage, marked plan_incomplete', async () => {
    const { r, calls } = await run({ extracted: moves(3), guardOn: true });
    expect(calls()).toBe(0);
    expect(r.status).toBe('ok');
    expect(r.source).toBe('uploaded');
    expect(r.fidelity_pct).toBe(null);
    expect(r.unusable_guard).toBe('plan_incomplete');
    expect(r.moderators).toMatchObject({ note: 'plan_incomplete' });
    // the marker the governed SQL and dashboards already use to leave a session out of averages
    expect(r.recording_unusable).toBe(true);
    expect(r.moves.map((m) => m.verdict)).toEqual(['not_adjudicable', 'not_adjudicable', 'not_adjudicable']);
    expect(r.model).toBe(null);
    expect(r.runs).toEqual([]);
    expect(typeof r.upload_hash).toBe('string');
  });

  test('switch OFF: the same plan is graded as before', async () => {
    const { r, calls } = await run({ extracted: moves(3), guardOn: false });
    expect(calls()).toBeGreaterThan(0);
    expect(r.fidelity_pct).toBe(100);
    expect(r).not.toHaveProperty('unusable_guard');
  });

  test('switch ON, an uploaded plan with 4 moves is graded', async () => {
    const { r, calls } = await run({ extracted: moves(4), guardOn: true });
    expect(calls()).toBeGreaterThan(0);
    expect(r.fidelity_pct).toBe(100);
  });

  test('switch ON, a library plan with 3 moves is graded (library plans are whole)', async () => {
    const { r, calls } = await run({ corpus: moves(3), guardOn: true });
    expect(calls()).toBeGreaterThan(0);
    expect(r.source).toBe('corpus');
    expect(r.fidelity_pct).toBe(100);
  });

  test('a switch reader that throws leaves the plan graded', async () => {
    let calls = 0;
    const r = await computeLpFidelity({ uploadedText: 'x', transcript: STAMPED, audioDurationSeconds: 1800 }, {
      resolveMoveList: async () => null,
      extractUploadedLp: async () => ({ moves: moves(2) }),
      analyzeFidelity: async (mv) => { calls += 1; return { verdicts: mv.map((m) => ({ move_id: m.move_id, verdict: 'executed', evidence: '[00:10] x' })), model: 'g' }; },
      isPlanIncompleteGuardOn: async () => { throw new Error('boom'); },
    });
    expect(calls).toBeGreaterThan(0);
    expect(r.fidelity_pct).toBe(100);
  });
});

describe('app_settings.lp_fidelity_plan_incomplete_guard', () => {
  beforeEach(() => { guard._resetCache(); mockFrom.mockReset(); });

  test('true → on', async () => { settingsRow(true); expect(await guard.isPlanIncompleteGuardOn()).toBe(true); });
  test('false → off', async () => { settingsRow(false); expect(await guard.isPlanIncompleteGuardOn()).toBe(false); });
  test('no row → off', async () => { settingsRow(undefined); expect(await guard.isPlanIncompleteGuardOn()).toBe(false); });
  test('malformed value ("true" as text, a list, a map) → off', async () => {
    for (const v of ['true', 'on', ['u1'], { '*': true }, 1]) {
      guard._resetCache(); settingsRow(v);
      expect(await guard.isPlanIncompleteGuardOn()).toBe(false);
    }
  });
  test('a read error → off', async () => { settingsRow(undefined, { message: 'down' }); expect(await guard.isPlanIncompleteGuardOn()).toBe(false); });
  test('a client that throws → off', async () => {
    mockFrom.mockImplementation(() => { throw new Error('no client'); });
    expect(await guard.isPlanIncompleteGuardOn()).toBe(false);
  });
});

describe('readers say "plan incomplete", not "recording"', () => {
  const blob = {
    status: 'ok', source: 'uploaded', fidelity_pct: null, recording_unusable: true, unusable_guard: 'plan_incomplete',
    moderators: { note: 'plan_incomplete' }, moves: moves(2).map((m) => ({ ...m, verdict: 'not_adjudicable', adjudicable: false })),
  };

  test('the observe lesson-plan check gives reason plan_incomplete', () => {
    expect(planState({ lp_fidelity: blob })).toEqual({ state: 'not_assessed', reason: 'plan_incomplete' });
  });

  test('the reason has an English and an Urdu line', () => {
    const all = JSON.stringify([strings.observeStrings('en'), strings.observeStrings('ur')]);
    expect(all).toContain('Not assessed today: the plan shared covers only part of the lesson.');
    expect(all).toContain('آج یہ چیک نہیں ہوا: جو پلان دیا گیا اس میں سبق کا صرف ایک حصہ تھا۔');
  });

  test('the report block says the plan was incomplete', () => {
    const f = extractFidelity({ lp_fidelity: blob });
    expect(f.score).toBe(null);
    expect(f.note).toBe('Lesson-plan fidelity was not assessed: the plan shared covers only part of the lesson.');
  });

  test('a recording the grader could not use still says "from this recording"', () => {
    const f = extractFidelity({ lp_fidelity: { ...blob, unusable_guard: 'no_timestamps', moderators: { note: 'recording_unusable' } } });
    expect(f.note).toBe('Lesson-plan fidelity was not assessed from this recording.');
  });
});
