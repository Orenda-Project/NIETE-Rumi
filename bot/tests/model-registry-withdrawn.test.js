/**
 * No job defaults to, or falls back to, a model its supplier has withdrawn. bd-0wxqmc.
 *
 * 1 Dec 2026: OpenRouter withdrew google/gemini-2.5-flash ("no longer available on OpenRouter: no
 * provider serves this model anymore"). quiz.transcript and lp.extractVision named it as BOTH their
 * default and their frozen fallback, so from 13:26Z every lesson and recording quiz failed at the
 * digest as model_failed, with nothing behind it to catch the call.
 *
 * When a supplier announces a shutdown, add the id here before moving the jobs: this test then
 * fails until every default and fallback has moved.
 */
const { JOBS, fallbackForJob } = require('../shared/config/model-registry');

const WITHDRAWN = [
  'google/gemini-2.5-flash', // OpenRouter, 1 Dec 2026
];

describe('no job runs on a withdrawn model', () => {
  for (const job of Object.keys(JOBS)) {
    it(`${job}: default and fallback are both still served`, () => {
      expect(WITHDRAWN).not.toContain(JOBS[job].default);
      expect(WITHDRAWN).not.toContain(fallbackForJob(job));
    });
  }

  it('the quiz jobs moved to the same-price successor', () => {
    expect(JOBS['quiz.transcript'].default).toBe('google/gemini-3.5-flash-lite');
    expect(fallbackForJob('quiz.transcript')).toBe('google/gemini-3.5-flash-lite');
    expect(JOBS['lp.extractVision'].default).toBe('google/gemini-3.5-flash-lite');
    expect(fallbackForJob('lp.extractVision')).toBe('google/gemini-3.5-flash-lite');
  });
});
