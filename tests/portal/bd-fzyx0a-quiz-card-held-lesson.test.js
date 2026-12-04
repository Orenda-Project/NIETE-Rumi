/**
 * bd-fzyx0a — the teacher app's "Make a quiz on today's lesson" card never offers a lesson held out of machine-written
 * quizzes (Islamiyat, and the Hamd / Naat / Prophet's-life chapters 1-3 of every K-5 Urdu book: lp-religious-hold).
 *
 * Production, 2-3 Dec 2026: 39 skipped `coaching_after_lp` rows carried a held lesson (the coaching ask is not held, the
 * quiz is). The card offered it; its tap opened the quiz home on that lesson, and "Quiz this" failed every time
 * (teacher_home.quiz_make outcome 'unavailable', 10 taps by 5 teachers, next to quiz_menu.lesson_held). A held lesson is
 * skipped like a lesson already quizzed: the next lesson is offered, and a row with only held lessons lists no card.
 */

const TEACHER = '6f1c2a7e-0b8d-4c55-9a51-2d7f0e3b9c10';
const NUDGE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NUDGE2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NOW = new Date('2026-12-03T11:00:00Z'); // 16:00 in Pakistan
const TODAY = '2026-12-03';

const N = () => require('../../dashboard/services/teacher-notices.service');

const askRow = (lessonId, over = {}) => ({
  id: NUDGE2, user_id: TEACHER, kind: 'coaching_after_lp', nudge_date: TODAY, status: 'skipped',
  created_at: '2026-12-03T06:00:00Z', updated_at: '2026-12-03T07:30:00Z',
  context: { skip_reason: 'window_closed', lesson_id: lessonId, delivered_at: '2026-12-03T05:00:00Z' },
  ...over,
});
const offerRow = (lessons, subject = 'Urdu') => ({
  id: NUDGE, user_id: TEACHER, kind: 'lp_quiz_offer', nudge_date: TODAY, status: 'skipped',
  created_at: '2026-12-03T09:55:00Z', updated_at: '2026-12-03T10:00:00Z',
  context: { skip_reason: 'window_closed', classes: [{ key: 'g2', grade: 2, subject, lessons }] },
});

/** Answers the card's reads from fixture rows; everything else empty. */
function fakeDb(nudges) {
  return jest.fn(async (sql, params = []) => {
    if (/FROM app_settings/i.test(sql)) return { rows: [{ value: { app_card: true } }] };
    if (/FROM teacher_nudges/i.test(sql)) {
      const [user, day, kinds] = params;
      return { rows: nudges.filter((r) => r.user_id === user && r.nudge_date === day && kinds.includes(r.kind)) };
    }
    return { rows: [] };
  });
}

beforeEach(() => {
  jest.resetModules();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.doMock('../../dashboard/services/telemetry.service', () => ({ logEvent: () => {}, flush: () => {}, isEnabled: () => true }));
});
afterEach(() => jest.restoreAllMocks());

const card = async (nudges) => {
  const { items } = await N().listNotices(fakeDb(nudges), TEACHER, { now: NOW });
  return items.filter((i) => i.kind === 'quiz_offer');
};

describe('a held lesson is never offered on the app quiz card', () => {
  it('an Islamiyat lesson (the coaching ask\'s only lesson) → no card', async () => {
    expect(await card([askRow('grade_4_islamiat_ch6_seg2')])).toEqual([]);
  });

  it('an Urdu Hamd / Naat chapter (ch 1-3) → no card', async () => {
    expect(await card([askRow('grade_2_urdu_ch2_seg1')])).toEqual([]);
  });

  it('a held first lesson → the next lesson of the row is offered', async () => {
    const items = await card([offerRow([{ lesson_id: 'grade_2_urdu_ch1_seg1', topic: 'Hamd' }, { lesson_id: 'grade_2_urdu_ch5_seg1', topic: 'Ghar' }])]);
    expect(items).toEqual([expect.objectContaining({ lessonId: 'grade_2_urdu_ch5_seg1', title: 'Ghar' })]);
  });

  it('a held row is passed over for the next row with a lesson that can be quizzed', async () => {
    const items = await card([offerRow([{ lesson_id: 'grade_4_islamiat_ch2_seg1', topic: 'Wudu' }], 'Islamiat'), askRow('grade_4_english_ch3_seg1')]);
    expect(items).toEqual([expect.objectContaining({ lessonId: 'grade_4_english_ch3_seg1', nudgeId: NUDGE2 })]);
  });

  it('a lesson that is not held is offered as before', async () => {
    expect(await card([askRow('grade_2_urdu_ch5_seg1')])).toEqual([expect.objectContaining({ lessonId: 'grade_2_urdu_ch5_seg1' })]);
  });
});
