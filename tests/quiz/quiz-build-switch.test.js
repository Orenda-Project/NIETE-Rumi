'use strict';
/**
 * app_settings `quiz_new_builds` = "off" stops every NEW quiz build in the generate step, the one step that writes a
 * quiz from a recording, a lesson plan or a class's evening round. (The recording offer calls the model earlier:
 * quiz-build-switch-offer.test.js.)
 *
 * Anything but exactly "off", no row, or a failed read: builds run as before.
 *
 * The generate step runs for real. Mocked: supabase, WhatsApp, the queue, R2, the PDF renderer, Redis, and the
 * LLM-backed digest and author. Invented fixtures.
 */
jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn().mockResolvedValue(true),
  sendDocument: jest.fn().mockResolvedValue(true),
  sendInteractiveButtons: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../bot/shared/services/queue/sqs-queue.service', () => ({ queueJob: jest.fn().mockResolvedValue('mid') }));
jest.mock('../../bot/shared/services/quiz/transcript-quiz-digest.service', () => ({ run: jest.fn(), normaliseDigest: jest.fn() }));
jest.mock('../../bot/shared/services/quiz/lp-quiz-digest.service', () => ({
  run: jest.fn(), lessonExcerpts: jest.fn().mockReturnValue('add with carrying'), lessonDrewBlock: jest.fn().mockReturnValue(''),
}));
jest.mock('../../bot/shared/services/quiz/lp-asset-source.store', () => ({ resolveSlideScript: jest.fn() }));
jest.mock('../../bot/shared/services/quiz/transcript-quiz-author.service', () => ({
  author: jest.fn(), excerptsFor: jest.fn().mockReturnValue('…'),
}));
jest.mock('../../bot/shared/utils/html-to-pdf', () => ({ htmlToPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4 fake')) }));
jest.mock('../../bot/shared/storage/r2', () => ({ uploadBuffer: jest.fn(), downloadFromR2: jest.fn(), extractKeyFromUrl: jest.fn() }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));
jest.mock('../../bot/shared/services/cache/railway-redis.service', () => ({
  isAvailable: () => true, acquireLock: jest.fn(async () => true), releaseLock: jest.fn(async () => true), evalScript: jest.fn(async () => 1),
}));

const supabase = require('../../bot/shared/config/supabase');
const WhatsAppService = require('../../bot/shared/services/whatsapp.service');
const Digest = require('../../bot/shared/services/quiz/transcript-quiz-digest.service');
const LpDigest = require('../../bot/shared/services/quiz/lp-quiz-digest.service');
const Store = require('../../bot/shared/services/quiz/lp-asset-source.store');
const Author = require('../../bot/shared/services/quiz/transcript-quiz-author.service');
const Redis = require('../../bot/shared/services/cache/railway-redis.service');
const { logEvent } = require('../../bot/shared/utils/structured-logger');
const { installFrom } = require('./helpers/supabase-chain');
const Gen = require('../../bot/shared/services/quiz/transcript-quiz-generate.service');
const Sources = require('../../bot/shared/services/quiz/quiz-sources');
const { PAGE_NO_SEND } = require('../../bot/shared/services/quiz/page-no-send');
const { UX_STRINGS } = require('../../bot/shared/config/ux-strings');

const KEY = 'quiz_new_builds';
const QID = '44444444-4444-4444-8444-444444444444';
const LESSON = { lesson_id: 'grade_2_math_ch9_seg3', asset_id: 'a-1', version_stamp: 'v8-1', content_hash: 'h', delivered_at: '2026-11-24T04:10:00Z' };
const USER = { id: 'u-1', name: 'T', phone_number: '920000000001', preferred_language: 'en' };
const LP = {
  id: QID, teacher_id: 'u-1', coaching_session_id: null, quiz_source: 'lp_v8', topic: 'Adding', subject: 'maths', language: 'en',
  status: 'generating', grade: '2',
  meta: { step: 'digest', source: 'lp_offer', lessons: [LESSON], class: { grade: 2, subject: 'maths' }, lesson_date: '2026-11-24' },
};
const RECORDING = { ...LP, quiz_source: 'transcript', coaching_session_id: 's-1', meta: { step: 'digest', source: 'list' } };
const ROUND = { ...LP, meta: { ...LP.meta, source: 'evening_round', class_id: 'c-1', round_day: '2026-11-24', class_link_code: 'K7Q2MXTRAB' } };
const SESSION = { id: 's-1', user_id: 'u-1', created_at: '2026-11-24T08:00:00Z', transcript_text: 'x'.repeat(5000), transcript_language: 'en', users: USER };

// A build that gets past the switch stops at its first model call, so "it ran" is that call being made.
const MODEL = new Error('stop here: the build reached its first model call');

beforeEach(() => {
  jest.clearAllMocks();
  process.env.QUIZ_LP_CACHE = 'off';
  Store.resolveSlideScript.mockResolvedValue({ slideScript: { meta: { lessonId: LESSON.lesson_id, grade: 2, subject: 'math' } }, verified: 'upload', assetId: 'a-1' });
  LpDigest.run.mockRejectedValue(MODEL);
  Digest.run.mockRejectedValue(MODEL);
});
afterAll(() => { delete process.env.QUIZ_LP_CACHE; });

/** `setting`: the row's value, undefined for no row, or { error } for a failed read. Other keys have no row. */
function wire(quiz, setting) {
  installFrom(supabase.from, {
    quizzes: (calls) => (calls.some((c) => c[0] === 'update') ? { data: [{ id: QID }] } : { data: [quiz] }),
    quiz_questions: () => ({ data: [] }),
    users: { data: [USER] },
    coaching_sessions: { data: [SESSION] },
    app_settings: (calls) => {
      if (!calls.some((c) => c[0] === 'eq' && c[1] === 'key' && c[2] === KEY)) return { data: [] };
      if (setting && setting.error) return { data: null, error: setting.error };
      return { data: setting === undefined ? [] : [{ value: setting }] };
    },
  });
}
const failedMeta = () => {
  const u = supabase.from.callsFor('quizzes').flat().filter((c) => c[0] === 'update').map((c) => c[1]).find((p) => p.status === 'failed');
  return u && u.meta;
};
const modelCalls = () => LpDigest.run.mock.calls.length + Digest.run.mock.calls.length + Author.author.mock.calls.length;
const stopped = () => logEvent.mock.calls.filter((c) => c[0] === 'quiz_builds.stopped');

describe('switched off: no new quiz is built, whatever it is made from', () => {
  test.each([
    ['a lesson plan', LP, 'lp_v8', false],
    ['a recording', RECORDING, 'transcript', false],
    ['a class\'s evening round', ROUND, 'lp_v8', true],
  ])('%s: no model call, no daily-cap use, one counts-only event', async (_name, quiz, source, round) => {
    wire(quiz, 'off');
    expect(await Gen.process(QID, {})).toEqual({ failed: true, reason: 'builds_off' });
    expect(modelCalls()).toBe(0);
    expect(Store.resolveSlideScript).not.toHaveBeenCalled();
    expect(Redis.evalScript).not.toHaveBeenCalled();
    expect(failedMeta()).toEqual(expect.objectContaining({ step: 'failed', error: 'builds_off' }));
    expect(stopped()).toEqual([['quiz_builds.stopped', { step: 'generate', quiz_source: source, round }]]);
  });

  test('a value stored as a quoted JSON string is still off', async () => {
    wire(LP, '"off"');
    expect(await Gen.process(QID, {})).toEqual({ failed: true, reason: 'builds_off' });
  });

  test('a build already written and only being handed over is not stopped', async () => {
    wire({ ...LP, status: 'ready', meta: { ...LP.meta, step: 'ready', digest: {} } }, 'off');
    await Gen.process(QID, {}).catch(() => {});
    expect(stopped()).toEqual([]);
    expect((failedMeta() || {}).error).not.toBe('builds_off');
  });
});

describe('anything else: builds run as before', () => {
  test.each([
    ['no row', undefined], ['on', 'on'], ['true', true], ['false', false], ['OFF in capitals', 'OFF'], ['off with a space', 'off '], ['an object', { off: true }],
  ])('%s', async (_name, value) => {
    wire(LP, value);
    expect((await Gen.process(QID, {})).reason).toBe('model_failed');
    expect(LpDigest.run).toHaveBeenCalledTimes(1);
    expect(stopped()).toEqual([]);
  });

  test.each([['a lesson plan', LP], ['a recording', RECORDING], ['an evening round', ROUND]])(
    'a failed read, %s: the build runs, and the failed read is logged', async (_name, quiz) => {
      wire(quiz, { error: { message: 'db down' } });
      expect((await Gen.process(QID, {})).reason).toBe('model_failed');
      expect(modelCalls()).toBe(1);
      expect(stopped()).toEqual([]);
      expect(logEvent).toHaveBeenCalledWith('quiz_builds.switch_unreadable', { error: 'db down' });
    });
});

describe('what the teacher is told', () => {
  test('a lesson plan: it could not start, not their plan, try later', async () => {
    wire(LP, 'off');
    await Gen.process(QID, {});
    expect(WhatsAppService.sendMessage.mock.calls).toEqual([[USER.phone_number, UX_STRINGS.lpQuizCouldNotStartLater.en]]);
  });

  test('a recording: the same, about the recording', async () => {
    wire(RECORDING, 'off');
    await Gen.process(QID, {});
    expect(WhatsAppService.sendMessage.mock.calls).toEqual([[USER.phone_number, UX_STRINGS.tqCouldNotStartLater.en]]);
  });

  test('an evening round and a quiz made on the report page: no message', async () => {
    wire(ROUND, 'off');
    await Gen.process(QID, {});
    wire(RECORDING, 'off');
    await Gen.process(QID, { phone: PAGE_NO_SEND });
    expect(stopped()).toHaveLength(2);
    expect(WhatsAppService.sendMessage).not.toHaveBeenCalled();
  });

  test('both new lines exist in English and Urdu, and the Urdu keeps /quiz left to right', () => {
    for (const key of ['tqCouldNotStartLater', 'tqFlowResultsFailedStart']) {
      expect(Object.keys(UX_STRINGS[key] || {}).sort()).toEqual(['en', 'ur']);
    }
    expect(UX_STRINGS.tqCouldNotStartLater.ur).toContain('⁦/quiz⁩');
  });
});

describe('a stopped build costs the teacher and the class nothing', () => {
  test('a lesson plan can be made again from /quiz', () => {
    expect(Sources.lpRemakeable({ ...LP.meta, error: 'builds_off' })).toBe(true);
  });

  test('"Make it again": the remake is given back', async () => {
    wire({ ...LP, meta: { ...LP.meta, remakes: 2, remade_at: '2026-11-24T10:00:00Z' } }, 'off');
    await Gen.process(QID, {});
    expect(failedMeta().remakes).toBe(1);
  });

  test('a retest keeps its own mark (remakes 1 there means "write new questions", nobody asked for a remake)', async () => {
    wire({ ...LP, meta: { ...LP.meta, remakes: 1, source: 'retest' } }, 'off');
    await Gen.process(QID, {});
    expect(failedMeta().remakes).toBe(1);
  });

  test('an evening round: the try is given back, and the round can be tried again', async () => {
    wire({ ...ROUND, meta: { ...ROUND.meta, attempts: 3 } }, 'off');
    await Gen.process(QID, {});
    expect(failedMeta().attempts).toBe(2);
    expect(failedMeta().failed_at).toEqual(expect.any(String));
  });

  test('the report page: its retry is given back; the same row built from a chat keeps its count', async () => {
    const row = { ...RECORDING, meta: { ...RECORDING.meta, made_via: 'page', page_remakes: 2 } };
    wire(row, 'off');
    await Gen.process(QID, { phone: PAGE_NO_SEND });
    expect(failedMeta().page_remakes).toBe(1);
    wire(row, 'off');
    await Gen.process(QID, {});
    expect(failedMeta().page_remakes).toBe(2);
  });
});
