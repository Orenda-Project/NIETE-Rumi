'use strict';
/**
 * A coach opens the card of a lesson whose recording is no longer kept (the seven-day clean-up). The scores, the names and
 * the verdicts are still there. Nothing offers to play what is gone: no item carries a time, so the card draws no Listen
 * button, which would only answer "not found" (recordingFor), and recordingGone has the card say so in its place
 * (portal/src/portal/coach/disagreements: CoachingBox, whereToLook).
 */
const { cardFor, recordingFor } = require('../../dashboard/services/coach-disagreements.service');
const { tableDouble } = require('../../bot/tests/helpers/table-double');

const AT = '2027-01-20T05:00:00Z';
const analysis = (quote) => ({
  scores: { overall_percentage: 64, has_lesson_plan: true },
  domains: { high_leverage_practices: { domain_score: 6, domain_max: 12, indicators: [{ id: 'B2', name: 'Checks understanding', score: 2, evidence: quote, timestamp: '12:30' }] } },
  lp_fidelity: { status: 'ok', moves: [{ move_id: 'm1', text: 'Ask two children to explain', phase: 'We Do', bucket: 'must_happen', verdict: 'not_done', evidence: quote && `14:05 ${quote}` }] },
});
const world = (lesson, quote) => {
  const db = tableDouble({
    coach_visit_requests: [{ id: 'r1', coaching_session_id: 's1', teacher_user_id: 't1', coach_user_id: 'me', school_id: null, ab_group: 'C', status: 'sent', reasons: ['score', 'missed'], created_at: AT, updated_at: AT }],
    users: [{ id: 't1', name: 'Test Teacher' }, { id: 'me', preferred_language: 'en' }],
    coaching_sessions: [{ id: 's1', user_id: 't1', created_at: AT, audio_duration_seconds: 1800, analysis_data: analysis(quote), ...lesson }],
  });
  const loadReport = async () => ({ session: { id: 's1', created_at: AT, analysis_data: analysis(quote) }, language: 'en', firstName: 'Test', trend: [], quizMessage: null });
  return { db, card: () => cardFor(db, 'me', 'r1', { loadReport, presign: async () => null, now: new Date('2027-02-25T05:00:00Z') }) };
};
const times = (v) => (v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => (k === 'at' ? [x] : times(x))) : []);

test('while the recording is kept, each item says when to listen', async () => {
  const card = await world({ audio_url: 'https://files.example/a.m4a' }, 'Who can tell me?').card();
  expect(card.indicators[0].items[0]).toMatchObject({ at: 750, evidence: 'Who can tell me?' });
  expect(card.moves[0].at).toBe(845);
  expect(card.recordingGone).toBe(false);
});

test('once it is gone the card still opens, with its scores and verdicts and with nothing to play', async () => {
  const w = world({ audio_url: null }, '');
  const card = await w.card();
  expect(card).toMatchObject({ id: 'r1', durationSec: 1800, recordingGone: true, done: false, reasons: ['score', 'missed'] });
  expect(card.indicators[0].items[0]).toMatchObject({ name: 'Checks understanding', score: 2, evidence: null, at: null });
  expect(card.moves[0]).toMatchObject({ text: 'Ask two children to explain', verdict: 'not_done', evidence: null });
  expect(times(card).length).toBeGreaterThan(2);
  expect(times(card).every((t) => t === null)).toBe(true);
  expect(await recordingFor(w.db, 'me', 'r1', async () => 'https://signed')).toBeNull();
});

test('when the lesson\'s row cannot be read, the times stay: nobody knows that the recording is gone', async () => {
  const w = world({ audio_url: null }, 'Who can tell me?');
  const from = w.db.from.bind(w.db);
  w.db.from = (t) => {
    const q = from(t); const select = q.select.bind(q);
    q.select = (cols, ...rest) => (t === 'coaching_sessions' && /audio_url/.test(cols) ? { eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'timeout' } }) }) } : select(cols, ...rest));
    return q;
  };
  const card = await w.card();
  expect(card.indicators[0].items[0].at).toBe(750);
  expect(card.recordingGone).toBe(false);
});
