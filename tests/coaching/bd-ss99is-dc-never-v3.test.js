'use strict';
/**
 * bd-ss99is (queue #459) — the Digital Coach never sends a V3 report once fico_dc_rubric says 'v6'.
 *
 * NIETE prod, 4-10 Dec 2026: 52 teachers' portal recordings got the V3 report because their v6 read failed its own
 * checks (validate(): "C4: time 59:59 outside the lesson" / 'bad time'), and analysis-processor fell back to V3 on
 * anything but an ok read. The checks reject the WHOLE read for one bad evidence time; after the 3 Dec model move
 * (gpt-5-mini -> gpt-5.4-mini) that is 53 of 844 reads (6.3%), against 3 of 1,379 (0.2%) before it.
 *
 *   1. a read that fails validation is asked for once more (same prompt: nothing in the rubric or prompt moves);
 *      an ok second read is the teacher's v6 report.
 *   2. a read that is still not ok ('invalid' / 'failed' / 'timeout' / 'broken') is NOT a reason to send V3: the
 *      analysis throws V6_NOT_OK before the V3 analysis is written. While the queue has attempts left the job is
 *      handed back (a fresh run, nothing sent, row untouched); the last attempt fails as any failed analysis
 *      does (row 'failed', resumable, the existing "please try again" notice).
 *   3. 'v3' and 'shadow' are untouched; so is an ok v6 read.
 */

jest.mock('../../bot/shared/config/supabase', () => {
  const builder = {
    select: jest.fn(() => builder),
    update: jest.fn((patch) => { if (patch && patch.analysis_data) { global.__PERSISTED = patch.analysis_data; global.__PATCH = patch; } return builder; }),
    eq: jest.fn(() => builder), not: jest.fn(() => builder), in: jest.fn(() => builder),
    single: jest.fn(() => Promise.resolve({ data: global.__SESSION, error: null })),
    // Queue #282: a PRIMARY-only teacher, so fico_dc_rubric 'v6' reaches her recording (fico17-v6/dc-grade.js).
    maybeSingle: jest.fn(() => Promise.resolve({ data: { users: { preferred_language: 'en' }, teacher_level: ['PRIMARY'], region: null }, error: null })),
    then: (resolve) => resolve({ data: null, error: null }),
  };
  return { from: jest.fn(() => builder) };
});
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logEvent: jest.fn() }));
jest.mock('../../bot/shared/utils/constants', () => ({ PEDAGOGICAL_ANALYSIS_MEDIA_ID: null }));
jest.mock('jsonrepair', () => ({ jsonrepair: (s) => s }), { virtual: true });
jest.mock('dotenv', () => ({ config: () => ({}) }), { virtual: true });
jest.mock('../../bot/shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn(() => Promise.resolve()), sendSticker: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../bot/shared/services/coaching/coaching-session.service', () => ({
  updateStatus: jest.fn(() => Promise.resolve()), markAsFailed: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../bot/shared/services/coaching/report-generator.service', () => ({
  fetchAndCompressPriorFeedback: jest.fn(() => Promise.resolve({ exists: false })),
}));
jest.mock('../../bot/shared/config/coaching-messages', () => ({ getCoachingMessage: jest.fn(() => 'msg') }));
jest.mock('../../bot/shared/services/coaching/reflective-conversation.service', () => ({
  conductReflectiveConversation: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../bot/shared/services/coaching/coaching-job-queue.service', () => ({
  queueReport: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../bot/shared/services/coaching/frameworks/framework-selector', () => ({
  selectFrameworkWithReason: jest.fn(() => Promise.resolve({
    framework: require('../../bot/shared/services/coaching/frameworks/fico-framework'),
    frameworkKey: 'fico',
    reason: 'deployment_default',
  })),
}));
jest.mock('../../bot/shared/services/coaching/fidelity/fidelity-orchestrator', () => ({
  isFidelityEnabled: jest.fn(() => false),
  resolveFidelitySources: jest.fn(() => ({ corpusKey: null, uploadedText: null, meta: {} })),
  computeLpFidelity: jest.fn(() => Promise.resolve(null)),
  fidelityPatch: jest.fn(() => ({})),
  isPhotoEvidenceOn: jest.fn(() => false),
}));
jest.mock('../../bot/shared/services/coaching/fico-rubric-switch', () => ({
  dcRubric: jest.fn(() => (global.__DC === 'throws' ? Promise.reject(new Error('settings read failed')) : Promise.resolve(global.__DC))),
  coachRubric: jest.fn(() => Promise.resolve('current')),
  regionOfUser: jest.fn(() => Promise.resolve(null)),
  isAnySet: jest.fn(() => (global.__DC === 'throws' ? Promise.reject(new Error('settings read failed')) : Promise.resolve(global.__DC !== 'v3' && global.__DC !== undefined))),
}));

const fico = require('../../bot/shared/services/coaching/frameworks/fico-framework');
const v6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');

// Timed, two halves, so the transcript gate passes and D2 can be counted. The lesson runs 00:10 - 30:00.
const TRANSCRIPT = [
  '[00:10] Teacher (ur): Ali, what is half of ten?', '[00:15] Student (ur): Five.',
  '[05:00] Teacher (ur): Good. Tell your partner why.', '[05:10] Student (ur): Because two fives make ten.',
  '[15:00] Teacher (ur): Now page twenty.', '[20:00] Student (ur): I agree.', '[30:00] Student (ur): Done.',
].join('\n');

function v3Analysis() {
  const domains = {};
  for (const [key, def] of Object.entries(fico.getScoringConstants().domains)) {
    domains[key] = { indicators: def.indicators.map((i) => ({ id: i.id, score: 2 })) };
  }
  return { ...fico.computeScores({ framework: 'fico', domains }), topic: 'Halves', subject: 'maths', has_lesson_plan: false,
    focus_area: { indicator: 'C3', title: 'a V3 code' }, executive_summary: 'V3 summary' };
}

// bad: a reply that cannot be salvaged (an indicator missing from levels): the whole read fails validate().
// (A bad evidence TIME is salvaged since round 2: bd-ss99is-r2-validate-salvage.test.js.)
function v6Reply(bad = false) {
  const levels = {};
  for (const c of v6.DC_CODES) levels[c] = { result: 3, because: 'seen', evidence: [{ time: '00:15', quote: 'Five.' }] };
  if (bad) delete levels.C1;
  const combined_evidence = {};
  for (const c of ['C3', 'C5', 'C7', 'D3', 'D4']) combined_evidence[c] = { result: null, items: [] };
  return { levels, combined_evidence };
}

// global.__V6_SEQ: what each v6 call answers, in order: 'ok' | 'bad' (fails validation) | 'down' (provider error).
// The last entry repeats.
const mockAnalyze = jest.fn((transcript, metadata, lp, framework) => {
  if (framework && framework.name === 'fico17_v6') {
    const seq = global.__V6_SEQ;
    const how = seq[Math.min(global.__V6_CALLS++, seq.length - 1)];
    if (how === 'down') return Promise.reject(new Error('v6 provider down'));
    return Promise.resolve({
      analysis: { ...framework.computeScores(v6Reply(how === 'bad'), false, transcript), framework: 'fico17_v6' },
      usage: { input_tokens: 5, output_tokens: 5, cached_tokens: 0, cost: 0.01 },
    });
  }
  return Promise.resolve({ analysis: { ...v3Analysis(), framework: 'fico' }, usage: { input_tokens: 1, output_tokens: 1, cached_tokens: 0, cost: 0 } });
});
jest.mock('../../bot/shared/services/gpt5-mini.service', () => ({
  analyzePedagogy: (...args) => mockAnalyze(...args),
  extractReflectiveCorpus: jest.fn(() => Promise.resolve(null)),
}));

const AnalysisProcessor = require('../../bot/shared/services/coaching/analysis-processor.service');
const CoachingSession = require('../../bot/shared/services/coaching/coaching-session.service');
const WhatsApp = require('../../bot/shared/services/whatsapp.service');
const Reflective = require('../../bot/shared/services/coaching/reflective-conversation.service');
const Queue = require('../../bot/shared/services/coaching/coaching-job-queue.service');

const SID = 'sess-dc-never-v3';
beforeEach(() => {
  jest.clearAllMocks();
  global.__PERSISTED = undefined;
  global.__PATCH = undefined;
  global.__V6_SEQ = ['ok'];
  global.__V6_CALLS = 0;
  global.__SESSION = {
    id: SID, user_id: 'u-teacher', observation_type: null, audio_duration_seconds: 1900,
    transcript_text: TRANSCRIPT, transcript_language: 'ur', classroom_photos: [],
    users: { phone_number: '92300', name: 'A B', region: null },
  };
});

async function run(dc, job = {}) {
  global.__DC = dc;
  try {
    await AnalysisProcessor.processAnalysis(SID, { from: '92300' }, job);
    return { data: global.__PERSISTED, patch: global.__PATCH };
  } catch (error) {
    return { error, data: global.__PERSISTED, patch: global.__PATCH };
  }
}
const v6Calls = () => mockAnalyze.mock.calls.filter((c) => c[3] && c[3].name === 'fico17_v6').length;
const failureNotice = () => WhatsApp.sendMessage.mock.calls.filter((c) => /error analyzing/i.test(String(c[1])));

describe("a v6 read that fails its checks is asked for once more", () => {
  test('bad then ok: the teacher gets the v6 report, after two v6 calls', async () => {
    global.__V6_SEQ = ['bad', 'ok'];
    const { data, patch, error } = await run('v6');
    expect(error).toBeUndefined();
    expect(v6Calls()).toBe(2);
    expect(patch.framework).toBe('fico17_v6');
    expect(data.framework).toBe('fico17_v6');
    expect((data.dc || data.shadow).fico17_v6.status).toBe('ok');
  });

  test("an ok first read is not asked for again", async () => {
    await run('v6');
    expect(v6Calls()).toBe(1);
  });

  test("a stale 'shadow' value is v6 now (bd-zjj69d: the switch no longer picks V3), so it re-asks like v6", async () => {
    global.__V6_SEQ = ['bad', 'ok'];
    const { data, error } = await run('shadow');
    expect(error).toBeUndefined();
    expect(v6Calls()).toBe(2);
    expect(data.framework).toBe('fico17_v6');
  });
});

describe("a v6 read that is still not ok never becomes a V3 report", () => {
  test.each([['invalid twice', ['bad']], ['provider down', ['down']]])('%s: V6_NOT_OK, no analysis written, no hand-off', async (_n, seq) => {
    global.__V6_SEQ = seq;
    const { error, data } = await run('v6', { receiveCount: 1, messageId: 'm1' });
    expect(error && error.code).toBe('V6_NOT_OK');
    expect(data).toBeUndefined();                       // no V3 analysis was written
    expect(Reflective.conductReflectiveConversation).not.toHaveBeenCalled();
    expect(Queue.queueReport).not.toHaveBeenCalled();
  });

  test('attempts left: handed back, row untouched, teacher told nothing', async () => {
    global.__V6_SEQ = ['bad'];
    for (const receiveCount of [1, 2]) {
      jest.clearAllMocks();
      const { error } = await run('v6', { receiveCount, messageId: 'm1' });
      expect(error.retryable).toBe(true);
      expect(error.retryReason).toBe('v6_unread');
      expect(CoachingSession.markAsFailed).not.toHaveBeenCalled();
      expect(failureNotice()).toHaveLength(0);
    }
  });

  test("the last attempt fails like any failed analysis: row 'failed', the existing notice, still no V3", async () => {
    global.__V6_SEQ = ['bad'];
    const { error, data } = await run('v6', { receiveCount: 3, messageId: 'm1' });
    expect(error.retryable).toBeUndefined();
    expect(CoachingSession.markAsFailed).toHaveBeenCalledWith(SID, 'analysis', expect.stringMatching(/v6/i));
    expect(failureNotice()).toHaveLength(1);
    expect(data).toBeUndefined();
  });

  test('no job info (a direct call): fails at once rather than loop', async () => {
    global.__V6_SEQ = ['bad'];
    const { error } = await run('v6');
    expect(error.retryable).toBeUndefined();
    expect(CoachingSession.markAsFailed).toHaveBeenCalledTimes(1);
  });
});

describe("bd-zjj69d: the switch can no longer put a teacher on V3 (operator, 11 Dec: 'never send v3. only v6. no fallback to v3.')", () => {
  test.each(['v3', 'shadow', undefined, 'garbage', 'throws'])("switch says %p: the report is still v6", async (mode) => {
    const { data, patch, error } = await run(mode);
    expect(error).toBeUndefined();
    expect(v6Calls()).toBe(1);
    expect(patch.framework).toBe('fico17_v6');
    expect(data.framework).toBe('fico17_v6');
  });

  test("no switch value anywhere and a v6 read that is not ok: V6_NOT_OK, never a V3 write", async () => {
    global.__V6_SEQ = ['bad'];
    const { error, data } = await run('v3', { receiveCount: 1, messageId: 'm1' });
    expect(error && error.code).toBe('V6_NOT_OK');
    expect(data).toBeUndefined();
  });

  test('an ok v6 read is the report, as before', async () => {
    const { data } = await run('v6');
    expect(data.framework).toBe('fico17_v6');
    expect(data.v3_fico).toBeUndefined(); // V3 is not run any more (bd-ss99is-v3-removed.test.js)
  });
});
