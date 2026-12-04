'use strict';
/**
 * bd-fzyx0a — "Quiz this" on the teacher home for a lesson held out of machine-written quizzes (Islamiyat, Urdu ch 1-3).
 *
 * Production, 2-3 Dec 2026: 10 lesson taps by 5 teachers answered 'unavailable' (each next to quiz_menu.lesson_held), and
 * each one also sent the teacher a "this lesson is unavailable" WhatsApp message while she was on the page; 5 recorded-
 * lesson taps answered 'busy', the real reason (held subject, failed claim, failed queue) lost.
 *
 *   - lesson path: a held lesson → { error: 'held' }, the provider's start (and its WhatsApp message) never runs;
 *   - recording path: the transcript provider's held / claim_failed / queue_failed are kept, not folded into 'busy';
 *   - lp_v8 provider heldOf: true only for a held lesson of the teacher's own (a delivery, else an app open).
 */
jest.mock('../../shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../shared/services/whatsapp.service', () => ({ sendMessage: jest.fn() }));
jest.mock('../../shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));
jest.mock('../../shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

const Send = require('../../shared/services/first-touch/teacher-home.send');

const USER = { id: 'u1', phone_number: '920000000000', preferred_language: 'ur' };

function providers(provider) {
  return { parseLessonKey: (key) => (key === 'lsn_lp_v8_d1' ? { provider, lessonRef: 'd1' } : null) };
}

describe('startQuiz: a held lesson plan', () => {
  it('→ held, and the provider is never started (no WhatsApp message)', async () => {
    const provider = { heldOf: jest.fn(async () => true), start: jest.fn(async () => ({ outcome: 'unavailable' })) };
    const out = await Send.startQuiz({ user: USER, kind: 'lesson', id: 'lsn_lp_v8_d1', lang: 'ur' }, { Providers: providers(provider) });
    expect(out).toEqual({ error: 'held' });
    expect(provider.heldOf).toHaveBeenCalledWith('u1', 'd1');
    expect(provider.start).not.toHaveBeenCalled();
  });

  it('a lesson that is not held starts as before', async () => {
    const provider = { heldOf: jest.fn(async () => false), start: jest.fn(async () => ({ outcome: 'queued', quizId: 'q1' })) };
    const out = await Send.startQuiz({ user: USER, kind: 'lesson', id: 'lsn_lp_v8_d1', lang: 'en' }, { Providers: providers(provider) });
    expect(out).toEqual({ quizId: 'q1' });
  });
});

describe('startQuiz: a recorded lesson keeps the real reason', () => {
  const run = (outcome) => {
    const supabase = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }) };
    const Transcript = { startTranscriptLesson: jest.fn(async () => ({ outcome })) };
    return Send.startQuiz({ user: USER, kind: 'coaching', id: 'e0000000-0000-4000-8000-0000000000c1', lang: 'ur' }, { supabase, Transcript });
  };
  it.each(['held', 'claim_failed', 'queue_failed'])('%s → %s', async (outcome) => {
    expect(await run(outcome)).toEqual({ error: outcome });
  });
  it('not_found stays not_found; anything else stays busy', async () => {
    expect(await run('not_found')).toEqual({ error: 'not_found' });
    expect(await run('weird')).toEqual({ error: 'busy' });
  });
});

describe('lp_v8 provider heldOf', () => {
  const supabase = require('../../shared/config/supabase');
  const Provider = require('../../shared/services/quiz/lp-v8-lesson-provider');
  const AppOpens = require('../../shared/services/quiz/lp-app-opens.store');
  const delivery = (row) => supabase.from.mockReturnValue({
    select: () => ({ eq: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }) }) }),
  });
  beforeEach(() => jest.spyOn(AppOpens, 'viewerOpenLessonById').mockResolvedValue(null));
  afterEach(() => jest.restoreAllMocks());

  it('an Islamiyat delivery → true', async () => {
    delivery({ id: 'd1', lesson_id: 'grade_4_islamiat_ch6_seg2', asset_id: 'a1', subject: 'islamiat' });
    expect(await Provider.heldOf('u1', 'd1')).toBe(true);
  });
  it('an Urdu Hamd chapter read in the app → true', async () => {
    delivery(null);
    AppOpens.viewerOpenLessonById.mockResolvedValue({ lesson_id: 'grade_2_urdu_ch1_seg1', subject: 'urdu' });
    expect(await Provider.heldOf('u1', 'o1')).toBe(true);
  });
  it('a maths delivery, or no lesson of hers → false', async () => {
    delivery({ id: 'd1', lesson_id: 'grade_3_math_ch9_seg3', asset_id: 'a1', subject: 'math' });
    expect(await Provider.heldOf('u1', 'd1')).toBe(false);
    delivery(null);
    expect(await Provider.heldOf('u1', 'dx')).toBe(false);
  });
});
