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
  'google/gemini-3.1-flash-lite-preview', // OpenRouter, 28 Dec 2026
  'google/gemini-3.7-flash', // Google Cloud and OpenRouter, 28 Jan 2027
];

describe('no job runs on a withdrawn model', () => {
  for (const job of Object.keys(JOBS)) {
    it(`${job}: default and fallback are both still served`, () => {
      expect(WITHDRAWN).not.toContain(JOBS[job].default);
      expect(WITHDRAWN).not.toContain(fallbackForJob(job));
    });
  }

  // The defaults are the models picked for these jobs in app_settings.llm_per_job. A call that row does not steer, or
  // hands back because its model failed, still gets them (the quizzes: bd-lk7e3f.32.21).
  // The fallback stays a DIFFERENT model, so a failure of the default still has somewhere to go.
  it('the quiz jobs default to what production runs, with a different model behind them', () => {
    expect(JOBS['quiz.transcript'].default).toBe('google/gemini-3.8-flash');
    expect(fallbackForJob('quiz.transcript')).toBe('google/gemini-3.5-flash-lite');
    expect(JOBS['lp.extractVision'].default).toBe('google/gemini-3.1-flash-lite');
    expect(fallbackForJob('lp.extractVision')).toBe('google/gemini-3.5-flash-lite');
  });

  // Production's row has named this model for the class list since 27 Dec 18:49Z (bd-lk7e3f.32.18).
  it('the class list reader does too', () => {
    expect(JOBS['roster.extract'].default).toBe('google/gemini-3.1-flash-lite');
    expect(fallbackForJob('roster.extract')).toBe('google/gemini-3.5-flash-lite');
  });
});
