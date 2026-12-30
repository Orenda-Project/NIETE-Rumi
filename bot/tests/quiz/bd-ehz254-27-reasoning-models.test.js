// bd-ehz254.27: on 2 Dec prod ran quiz.transcript on google/gemini-3.7-flash (app_settings
// llm_per_job, and the sandbox default). REASONING_RE did not know it, so it was not asked for
// low effort, thought through the whole 16k budget and was "cut off at the output limit" 78
// times; every quiz then waited for the fallback model.
const { REASONING_RE } = require('../../shared/services/quiz/transcript-quiz-llm');

describe('bd-ehz254.27 transcript quiz: which models are asked for low reasoning effort', () => {
  test.each([
    'google/gemini-3.8-flash',
    'google/gemini-3.7-flash',
    'google/gemini-3.5-flash',
    'google/gemini-3-flash',
    'google/gemini-3-flash-preview',
    'google/gemini-3.9-flash',
  ])('%s is a reasoning model', (m) => {
    expect(REASONING_RE.test(m)).toBe(true);
  });

  test.each([
    'google/gemini-3.5-flash-lite',
    'google/gemini-3.7-flash-lite',
    'google/gemini-2.5-flash',
  ])('%s is not', (m) => {
    expect(REASONING_RE.test(m)).toBe(false);
  });

  test('the model the registry ships for this job is asked for low effort', () => {
    const { JOBS } = require('../../shared/config/model-registry');
    expect(REASONING_RE.test(JOBS['quiz.transcript'].default)).toBe(true);
  });
});
