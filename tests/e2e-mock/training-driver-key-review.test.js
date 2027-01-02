/**
 * training T958 (training-key-review.cjs): the nightly answer-key check on a server with one database. The lane run is
 * the proof; these pin what the driver depends on: the night it picks, the answers it seeds, the names it sets.
 */
const fs = require('fs');
const path = require('path');
const KR = require('../../.claude/qa/shared/training-key-review.cjs');
const review = require('../../bot/shared/services/quiz/quiz-key-review.service');
const replica = require('../../bot/shared/config/supabase-replica-only');
const { pktDate, pktHour, pktMinute } = require('../../bot/shared/services/nudges/pkt-time');

const cfg = review.parseSwitch(true);

describe('the night the driver picks', () => {
  // The stack's own hourly check works on today's Pakistan date, so the driver's nights must never be today.
  test.each(['2027-01-02T00:30:00Z', '2027-01-02T18:59:00Z', '2027-01-02T19:00:00Z', '2027-01-02T21:10:00Z', '2027-01-02T23:59:00Z'])(
    'started at %s: the check is due, on a Pakistan date after today', (from) => {
      const started = new Date(from);
      const nights = [1, 2].map((n) => new Date(KR.nightAt(n, started)));
      for (const at of nights) {
        const minute = pktHour(at) * 60 + pktMinute(at);
        expect(minute).toBeGreaterThanOrEqual(cfg.at);
        expect(minute).toBeLessThan(cfg.at + review.DUE_WINDOW_MIN);
        expect(pktDate(at) > pktDate(started)).toBe(true);
      }
      expect(pktDate(nights[1]) > pktDate(nights[0])).toBe(true);
    });
});

describe('the children\'s answers', () => {
  test.each(['A', 'B', 'C', 'D'])('with %s as the key, the check finds the question suspect: 25 answers, 16 on one wrong option', (key) => {
    const picks = KR.picksFor(key);
    const counts = picks.reduce((c, p) => ({ ...c, [p]: (c[p] || 0) + 1 }), {});
    const row = { question_id: 'q1', correct_option: key, option_a: '1', option_b: '2', option_c: '3', option_d: '4', counts };
    const s = review.suspectOf(row, cfg);
    expect(s).toMatchObject({ key_at_flag: key, answers_n: 25, top_wrong_n: 16 });
    expect(s.top_wrong_option).toBe(KR.wrongFor(key));
    expect(s.top_wrong_option).not.toBe(key);
  });
});

describe('the names it sets are the ones the product reads', () => {
  test('the job, the list of jobs, and the hourly claim', () => {
    expect(KR.JOB).toBe(review.SWITCH_KEY);
    expect(KR.LIST).toBe(replica.MAIN_KEY);
    expect(KR.TICK).toBe(review.TICK_KEY);
  });
  test('training.cjs hands T958 to this helper and records none of it itself', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '..', '..', '.claude/qa/shared/features/training.cjs'), 'utf8');
    expect(src).toMatch(/require\('\.\.\/training-key-review\.cjs'\)\.run\(/);
    expect(src).not.toMatch(/rec\('T958'/);
  });
});
