'use strict';
/**
 * bd-ss99is (queue #459, round 3; operator 16 Dec: "V3 scoring is still run on every observation? it shouldnt",
 * "v6 should be self-sufficient ... subject is the teacher's entry ... topic should be part of v6 and v3 should not be
 * trigger for that").
 *
 * A DC self-recording is read by v6 alone: the V3 analyzePedagogy call (about $0.045 a report, never shown) is not made.
 * What the v6 report took from it is now sourced without it:
 *   topic    the linked lesson plan's topic, else the v6 read's own `topic` field; never inferred by another call
 *   subject  the teacher's own class pick (subject_resolution.code, source 'teacher') only; blank when she gave none
 *   cost     the analysis_cost / token columns hold the v6 read's usage
 * Coach visits and other frameworks keep their one analysis call, unchanged.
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
  const reply = { levels, combined_evidence };
  if (global.__V6_TOPIC !== undefined) reply.topic = global.__V6_TOPIC;
  if (global.__V6_SUBJECT !== undefined) reply.subject = global.__V6_SUBJECT;
  return reply;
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

const SID = 'sess-v3-removed';
beforeEach(() => {
  jest.clearAllMocks();
  global.__PERSISTED = undefined;
  global.__PATCH = undefined;
  global.__V6_SEQ = ['ok'];
  global.__V6_CALLS = 0;
  global.__V6_TOPIC = 'Halves of ten';
  global.__V6_SUBJECT = undefined;
  global.__SESSION = {
    id: SID, user_id: 'u-teacher', observation_type: null, audio_duration_seconds: 1900,
    transcript_text: TRANSCRIPT, transcript_language: 'ur', classroom_photos: [],
    conversation_state: { teacher_class: { grade: 3, subject: 'Mathematics', picked_at: '2026-12-16T04:00:00Z' } },
    users: { phone_number: '92300', name: 'A B', region: null },
  };
});

async function run(job = {}) {
  global.__DC = 'v6';
  try {
    await AnalysisProcessor.processAnalysis(SID, { from: '92300' }, job);
    return { data: global.__PERSISTED, patch: global.__PATCH };
  } catch (error) {
    return { error, data: global.__PERSISTED, patch: global.__PATCH };
  }
}
const callsOn = (name) => mockAnalyze.mock.calls.filter((c) => c[3] && c[3].name === name).length;
const v3Calls = () => callsOn('fico');

describe('a DC self-recording is read by v6 alone', () => {
  test('no V3 analysis call is made; exactly one v6 read', async () => {
    const { error } = await run();
    expect(error).toBeUndefined();
    expect(v3Calls()).toBe(0);
    expect(callsOn('fico17_v6')).toBe(1);
  });

  test('the report is v6, carries no V3 copy, and keeps no V3-only field', async () => {
    const { data, patch } = await run();
    expect(patch.framework).toBe('fico17_v6');
    expect(patch.framework_selection_reason).toBe('dc_rubric_v6');
    expect(data.framework).toBe('fico17_v6');
    expect(data.v3_fico).toBeUndefined();
    expect(data.focus_area).toBeUndefined();
    expect(data.executive_summary).toBeUndefined();
    expect((data.dc || data.shadow).fico17_v6.status).toBe('ok'); // main keeps the read under shadow
  });

  test('the cost columns hold the v6 read usage (not zero, not missing)', async () => {
    const { patch } = await run();
    expect(patch.analysis_cost).toBe(0.01);
    expect(patch.gpt5_input_tokens).toBe(5);
    expect(patch.gpt5_output_tokens).toBe(5);
  });

  test('a v6 read that is not ok still throws V6_NOT_OK and writes nothing, with no V3 call', async () => {
    global.__V6_SEQ = ['bad'];
    const { error, data } = await run({ receiveCount: 1, messageId: 'm1' });
    expect(error && error.code).toBe('V6_NOT_OK');
    expect(data).toBeUndefined();
    expect(v3Calls()).toBe(0);
  });

  test('a handed-back retry does not pay for V3 either', async () => {
    global.__V6_SEQ = ['bad', 'ok'];
    const { error } = await run();
    expect(error).toBeUndefined();
    expect(v3Calls()).toBe(0);
    expect(callsOn('fico17_v6')).toBe(2);
  });
});

describe('topic: the v6 read produces it, nothing else does', () => {
  test("the read's topic is the report's topic", async () => {
    const { data } = await run();
    expect(data.topic).toBe('Halves of ten');
  });

  test('a linked lesson plan names the topic and has_lesson_plan, as it did under V3', async () => {
    global.__SESSION.lesson_plan_structured = { topic: 'Fractions: halves', subject: 'Mathematics', grade_level: 3 };
    const { data } = await run();
    expect(data.topic).toBe('Fractions: halves');
    expect(data.has_lesson_plan).toBe(true);
  });

  test('no plan: has_lesson_plan is false', async () => {
    const { data } = await run();
    expect(data.has_lesson_plan).toBe(false);
  });

  test('a read with no topic leaves the topic blank: no inference call, no placeholder', async () => {
    global.__V6_TOPIC = undefined;
    const { data, error } = await run();
    expect(error).toBeUndefined();
    expect(data.topic).toBeUndefined();
    expect(v3Calls()).toBe(0);
    expect(mockAnalyze.mock.calls.every((c) => c[3] && c[3].name === 'fico17_v6')).toBe(true);
  });
});

describe("subject: the teacher's own entry only, never inferred", () => {
  test('her class pick is the subject', async () => {
    const { data } = await run();
    expect(data.subject_resolution.source).toBe('teacher');
    expect(data.subject).toBe('maths');
  });

  test("a subject the model volunteers is ignored", async () => {
    global.__V6_SUBJECT = 'Science';
    const { data } = await run();
    expect(data.subject).toBe('maths');
  });

  test('no pick: the subject is blank even when the model offers one', async () => {
    global.__SESSION.conversation_state = {};
    global.__V6_SUBJECT = 'Science';
    const { data, error } = await run();
    expect(error).toBeUndefined();
    expect(data.subject).toBeUndefined();
  });

  test("a pick that is not her entry (a plan or a download guess) is not used", async () => {
    global.__SESSION.conversation_state = {};
    global.__SESSION.lesson_plan_structured = { topic: 'T', subject: 'Science', grade_level: 3 };
    const { data } = await run();
    expect(data.subject_resolution.source).not.toBe('teacher');
    expect(data.subject).toBeUndefined();
  });
});

describe('everything that is not a DC self-recording keeps its one analysis call', () => {
  test('another framework (oecd) still runs its analysis', async () => {
    const selector = require('../../bot/shared/services/coaching/frameworks/framework-selector');
    selector.selectFrameworkWithReason.mockResolvedValueOnce({
      framework: require('../../bot/shared/services/coaching/frameworks/oecd-framework'), frameworkKey: 'oecd', reason: 'region_default',
    });
    const { error } = await run();
    expect(error).toBeUndefined();
    expect(callsOn('oecd')).toBe(1);
    expect(callsOn('fico17_v6')).toBe(0);
  });
});

describe('the topic parser (the v6 read may bring a `topic`)', () => {
  const fw = require('../../bot/shared/services/coaching/frameworks/fico17-v6-framework');
  const shadow = require('../../bot/shared/services/coaching/frameworks/fico17-v6/shadow');

  test.each([
    ['  Halves   of ten ', 'Halves of ten'],
    ['"Area of a Rectangle"', 'Area of a Rectangle'],
    ['اردو: خط لکھنا', 'اردو: خط لکھنا'],
  ])('topicOf(%p) -> %p', (raw, out) => { expect(fw.topicOf(raw)).toBe(out); });

  test.each([[undefined], [null], [''], ['   '], [42], [{ a: 1 }], [['x']]])('topicOf(%p) is null, never a throw', (raw) => {
    expect(fw.topicOf(raw)).toBeNull();
  });

  test('a long topic is cut at the cap', () => {
    const out = fw.topicOf('x'.repeat(200));
    expect(out.length).toBeLessThanOrEqual(fw.TOPIC_MAX);
    expect(out.endsWith('…')).toBe(true);
  });

  test('the stored v6 blob carries the topic, and a clean read without one carries no key', async () => {
    global.__V6_CALLS = 0; global.__V6_SEQ = ['ok'];
    global.__V6_TOPIC = ' Rights of People ';
    let blob = await shadow.scoreV6(TRANSCRIPT, { coachingSessionId: 's1', duration: 1900 }, undefined, fw.dc11Variant());
    expect(blob.status).toBe('ok');
    expect(blob.topic).toBe('Rights of People');
    global.__V6_TOPIC = undefined;
    blob = await shadow.scoreV6(TRANSCRIPT, { coachingSessionId: 's2', duration: 1900 }, undefined, fw.dc11Variant());
    expect(blob.status).toBe('ok');
    expect('topic' in blob).toBe(false);
  });

  test('a non-text topic never invalidates the read', async () => {
    global.__V6_TOPIC = { not: 'text' };
    const blob = await shadow.scoreV6(TRANSCRIPT, { coachingSessionId: 's3', duration: 1900 }, undefined, fw.dc11Variant());
    expect(blob.status).toBe('ok');
    expect('topic' in blob).toBe(false);
  });

  test('lessonFactsOf: plan topic, plan flag, her own subject only', () => {
    expect(shadow.lessonFactsOf({}, { source: 'teacher', code: 'urdu' })).toEqual({ has_lesson_plan: false, subject: 'urdu' });
    expect(shadow.lessonFactsOf({ lesson_plan_structured: { topic: ' T ' } }, { source: 'recent_download', code: 'urdu' }))
      .toEqual({ has_lesson_plan: true, topic: 'T' });
    expect(shadow.lessonFactsOf(null, null)).toEqual({ has_lesson_plan: false });
  });
});
