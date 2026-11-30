'use strict';
/**
 * bd-ilfwxy — "Quiz this" on the teacher home made Urdu lessons into ENGLISH quizzes.
 *
 * The home passes its own page language as the quiz language (teacher-home.send startQuiz →
 * provider.start({ quizLanguage })). For Maths or Science that is the teacher's choice. For an
 * Urdu lesson it is not a choice at all — the subject rule (needsLanguageAsk / quizLanguageFor)
 * says an Urdu-grammar lesson quizzed in English is not a quiz about that lesson, which is why
 * nobody is asked. Production, 16–30 Nov: 84 Urdu lesson quizzes were made in English, every one
 * from the home; 15 failed (validator_failed, key_conflict, key_disagreement — the English-script
 * check throws out every question about Urdu letters), incl. e9185af7 and b4e2747d on 30 Nov.
 * The 15:00 offer never made one.
 *
 * Driven through the real provider; only Supabase (in memory), WhatsApp, SQS and Redis are stubbed.
 */

const { createMemorySupabase } = require('./helpers/memory-supabase');

jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn().mockResolvedValue(true),
  sendInteractiveButtons: jest.fn().mockResolvedValue(true),
  sendInteractiveMessage: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../bot/shared/services/queue/sqs-queue.service', () => ({
  queueJob: jest.fn().mockResolvedValue('m-1'),
}));
jest.mock('../../bot/shared/services/cache/railway-redis.service', () => ({
  setNX: jest.fn().mockResolvedValue(true),
  delete: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

const supabase = require('../../bot/shared/config/supabase');
const SQS = require('../../bot/shared/services/queue/sqs-queue.service');
const Provider = require('../../bot/shared/services/quiz/lp-v8-lesson-provider');

const T1 = '11111111-1111-4111-8111-111111111111';
const PHONE = '923001112222';
const TOOK_AT = new Date(Date.now() - 2 * 3600000).toISOString();

// Real catalogue lessons (bot/data/lp_catalog.json); the Urdu one is e9185af7's lesson.
const URDU = 'grade_1_urdu_ch10_seg2';
const MATH = 'grade_5_math_ch2_seg1';
const D_URDU = 'aaaaaaaa-0000-4000-8000-000000000011';
const D_MATH = 'aaaaaaaa-0000-4000-8000-000000000012';

function download(id, lessonId, subject, grade, assetId) {
  return {
    id, user_id: T1, lesson_id: lessonId, asset_id: assetId,
    version_stamp: 'v8.2026-09-01', content_hash: `hash-${assetId}`,
    grade, subject, chapter_number: 10, segment_index: 2, status: 'sent', created_at: TOOK_AT,
  };
}
const DOWNLOADS = [download(D_URDU, URDU, 'urdu', 1, 'asset-urdu'), download(D_MATH, MATH, 'math', 5, 'asset-math')];
const teacher = { id: T1, phone_number: PHONE, preferred_language: 'en' };

let db;
function install() {
  db = createMemorySupabase({
    niete_lp_downloads: DOWNLOADS,
    niete_lp_assets: DOWNLOADS.map((d) => ({ id: d.asset_id, asset_kind: 'lesson' })),
    niete_lp_asset_sources: DOWNLOADS.map((d) => ({
      lesson_id: d.lesson_id, version_stamp: d.version_stamp, content_hash: d.content_hash,
    })),
    niete_lp_opens: [],
    users: [{ ...teacher, role: 'teacher', is_test_user: false, deleted_at: null }],
    quizzes: [],
  });
  supabase.from.mockImplementation(db.from);
}

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.QUIZ_MENU_LESSON_ROWS;
  install();
});

describe('"Quiz this" on an English home page', () => {
  test('an Urdu lesson is still made into an Urdu quiz — the page language does not override the subject', async () => {
    const out = await Provider.start(teacher, D_URDU, { phone: PHONE, quizLanguage: 'en', via: 'home' });

    expect(out.outcome).toBe('queued');
    expect(db.tables.quizzes).toHaveLength(1);
    expect(db.tables.quizzes[0]).toEqual(expect.objectContaining({ subject: 'urdu', language: 'ur', status: 'generating' }));
    expect(db.tables.quizzes[0].meta.language_choice).toBe('ur');
    expect(SQS.queueJob).toHaveBeenCalledTimes(1);
  });

  test('a Maths lesson keeps the language the home asked for', async () => {
    const out = await Provider.start(teacher, D_MATH, { phone: PHONE, quizLanguage: 'en', via: 'home' });

    expect(out.outcome).toBe('queued');
    expect(db.tables.quizzes[0]).toEqual(expect.objectContaining({ subject: 'math', language: 'en' }));
  });

  test('an Urdu lesson from the list (no language given) is not asked and is written in Urdu', async () => {
    const out = await Provider.start(teacher, D_URDU, { phone: PHONE, via: 'list' });

    expect(out.outcome).toBe('queued');
    expect(db.tables.quizzes[0].language).toBe('ur');
  });
});
