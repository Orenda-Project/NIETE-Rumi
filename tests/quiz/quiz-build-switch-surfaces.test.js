'use strict';
/**
 * Two surfaces that show a quiz stopped by app_settings `quiz_new_builds` (reason builds_off) after the fact:
 *   - the /quiz lesson screen (transcript-quiz-flow-endpoint): why it failed, and for a lesson plan "Make it again";
 *   - the report page (report-page-quiz pageState): "Try again", at most twice, for a failed or a skipped row.
 * Real modules; the database is a small in-memory fake. Invented fixtures.
 */
// The endpoint loads these at require time; the screens tested here read none of them (the page gets its db as a dep).
jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn(() => { throw new Error('no database in this test'); }) }));
jest.mock('../../bot/shared/services/cache/railway-redis.service', () => ({ isAvailable: () => false, get: jest.fn(async () => null) }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({ sendMessage: jest.fn() }));
jest.mock('../../bot/shared/services/queue/sqs-queue.service', () => ({ queueJob: jest.fn() }));
jest.mock('../../bot/shared/storage/r2', () => ({ downloadFromR2: jest.fn(), uploadBuffer: jest.fn() }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

const Endpoint = require('../../bot/shared/routes/transcript-quiz-flow-endpoint');
const ReportPage = require('../../bot/shared/services/quiz/report-page-quiz');
const { UX_STRINGS } = require('../../bot/shared/config/ux-strings');

const MARKS = /[‎‏؜⁦-⁩]/g;
const plain = (s) => String(s || '').replace(MARKS, '');
const ux = (key, lang) => plain((UX_STRINGS[key] || {})[lang]);

const LESSON = { lesson_id: 'grade_2_math_ch9_seg3', asset_id: 'a-1' };
const RECORDING = { id: 'q-1', quiz_source: 'transcript', status: 'failed', subject: 'science', meta: { step: 'failed', error: 'builds_off' } };
const PLAN = {
  id: 'q-2', quiz_source: 'lp_v8', status: 'failed', subject: 'maths',
  meta: { step: 'failed', error: 'builds_off', lessons: [LESSON], class: { grade: 2, subject: 'maths' } },
};

describe('the /quiz lesson screen of a quiz stopped while new builds were off', () => {
  test.each(['en', 'ur'])('a recording\'s quiz says it could not be started, not that writing it went wrong (%s)', (lang) => {
    const text = plain(Endpoint.resultsText('failed', [], lang, RECORDING));
    expect(ux('tqFlowResultsFailedStart', lang)).not.toBe('');
    expect(text).toContain(ux('tqFlowResultsFailedStart', lang));
    expect(text).not.toContain(ux('tqFlowResultsFailedModel', lang));
  });

  test.each(['en', 'ur'])('a lesson-plan quiz says the same, and offers "Make it again" (%s)', (lang) => {
    const text = plain(Endpoint.resultsText('failed', [], lang, PLAN));
    expect(text).toContain(ux('tqFlowResultsFailedLpStart', lang));
    expect(text).toContain(ux('tqFlowResultsRemakeHint', lang));
    const ids = Endpoint.actionsFor({ state: 'failed', quiz: PLAN, session: null, language: lang }).map((a) => a.id);
    expect(ids).toContain('remake');
  });
});

describe('the report page of a quiz stopped while new builds were off', () => {
  const SID = 'a1b2c3d4-1111-4111-8111-000000000001';
  const UID = 'b0ffe250-0000-4000-8000-0000000000a1';
  /** Answers the page's two reads: the session (owned by UID) and its recording quiz. */
  const deps = (quiz) => ({
    db: () => ({
      from: (table) => {
        const rows = table === 'coaching_sessions' ? [{ id: SID, user_id: UID, users: { phone_number: '920000000001' } }]
          : table === 'quizzes' ? [{ coaching_session_id: SID, quiz_source: 'transcript', ...quiz }] : [];
        const filters = [];
        const chain = {
          select: () => chain,
          eq: (k, v) => { filters.push([k, v]); return chain; },
          maybeSingle: async () => ({ data: rows.find((r) => filters.every(([k, v]) => r[k] === v)) || null, error: null }),
        };
        return chain;
      },
    }),
    now: () => Date.parse('2026-12-02T09:00:00Z'),
  });
  const page = (status, meta) => ReportPage.pageState({ sessionId: SID, userId: UID, surface: 'cq' }, deps({
    id: 'q-3', status, language: 'en', subject: 'science', topic: 'Plants', teacher_id: UID, meta: { made_via: 'page', ...meta },
  }));

  test('failed as builds_off: "Try again" (none used yet)', async () => {
    expect(await page('failed', { step: 'failed', error: 'builds_off' }))
      .toEqual({ state: 'failed', page: true, reason: 'builds_off', retry: true, remakes: 0 });
  });

  test('stopped at the offer (skipped as builds_off): "Try again"', async () => {
    expect(await page('skipped', { step: 'skipped', skip_reason: 'builds_off', page_remakes: 1 }))
      .toEqual({ state: 'failed', page: true, reason: 'builds_off', retry: true, remakes: 1 });
  });

  test('both retries used: no "Try again", the capped line', async () => {
    expect(await page('failed', { step: 'failed', error: 'builds_off', page_remakes: 2 }))
      .toEqual({ state: 'failed', page: true, reason: 'builds_off', capped: true });
  });
});
