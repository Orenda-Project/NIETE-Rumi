'use strict';
/**
 * bd-ehz254.44 — a class quiz is not lost to a short AI-supplier outage.
 *
 * Prod 15 Dec 14:44-15:29Z: OpenRouter answered `502 Provider returned error` for the quiz model AND
 * its fallback (same supplier) in the same second, and four quizzes failed at once with model_failed;
 * one teacher's three class quizzes were all lost. The digest (and the author pass) now wait once and
 * ask again when the supplier itself is down; any other error fails exactly as before.
 */
jest.mock('../../shared/services/llm-client', () => ({ getClientForModel: jest.fn() }));
jest.mock('../../shared/utils/logger', () => ({ logToFile: jest.fn() }));

const { getClientForModel } = require('../../shared/services/llm-client');
const Llm = require('../../shared/services/quiz/transcript-quiz-llm');

const ok = { choices: [{ message: { content: '{"topic":"Fractions"}' }, finish_reason: 'stop' }], usage: { cost: 0.01 } };
const http = (status, message) => Object.assign(new Error(message), { status });
const connectionError = () => Object.assign(new Error('Connection error.'), { name: 'APIConnectionError' });

function clientAnswering(...answers) {
  const create = jest.fn();
  for (const a of answers) {
    if (a instanceof Error) create.mockRejectedValueOnce(a);
    else create.mockResolvedValueOnce(a);
  }
  getClientForModel.mockReturnValue({ client: { chat: { completions: { create } } }, model: 'google/gemini-3.7-flash' });
  return create;
}

describe('bd-ehz254.44 quiz AI call: one wait-and-retry on a supplier outage', () => {
  let wait;
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.QUIZ_OUTAGE_WAIT_MS;
    wait = jest.spyOn(Llm, 'outageWait').mockResolvedValue();
  });
  afterEach(() => wait.mockRestore());

  test('a 502 from the supplier is waited out and asked once more', async () => {
    const create = clientAnswering(http(502, '502 Provider returned error'), ok);
    const out = await Llm.completeJson({ prompt: 'p', label: 'lp_quiz.digest', waitOnOutage: true });
    expect(out.json).toEqual({ topic: 'Fractions' });
    expect(create).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledTimes(1);
    expect(wait).toHaveBeenCalledWith(30000);
  });

  test.each([500, 503, 504])('a %i is an outage too', async (status) => {
    const create = clientAnswering(http(status, `${status} upstream`), ok);
    await Llm.completeJson({ prompt: 'p', waitOnOutage: true });
    expect(create).toHaveBeenCalledTimes(2);
  });

  test('a dropped connection is an outage too', async () => {
    const create = clientAnswering(connectionError(), ok);
    await Llm.completeJson({ prompt: 'p', waitOnOutage: true });
    expect(create).toHaveBeenCalledTimes(2);
  });

  test('the wait is QUIZ_OUTAGE_WAIT_MS when set', async () => {
    process.env.QUIZ_OUTAGE_WAIT_MS = '45000';
    clientAnswering(http(502, '502'), ok);
    await Llm.completeJson({ prompt: 'p', waitOnOutage: true });
    expect(wait).toHaveBeenCalledWith(45000);
  });

  test('it waits only once: a second outage fails the call as before', async () => {
    const create = clientAnswering(http(502, 'first'), http(502, 'second'));
    await expect(Llm.completeJson({ prompt: 'p', waitOnOutage: true })).rejects.toThrow('second');
    expect(create).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledTimes(1);
  });

  test('our own bad request (400) is never waited on', async () => {
    const create = clientAnswering(http(400, 'bad request'), ok);
    await expect(Llm.completeJson({ prompt: 'p', waitOnOutage: true })).rejects.toThrow('bad request');
    expect(create).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });

  test('a caller that did not ask for the wait fails at once, as before', async () => {
    const create = clientAnswering(http(502, '502 Provider returned error'), ok);
    await expect(Llm.completeJson({ prompt: 'p' })).rejects.toThrow('502');
    expect(create).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });

  test('QUIZ_OUTAGE_WAIT_MS=0 switches the wait off', async () => {
    process.env.QUIZ_OUTAGE_WAIT_MS = '0';
    const create = clientAnswering(http(502, '502'), ok);
    await expect(Llm.completeJson({ prompt: 'p', waitOnOutage: true })).rejects.toThrow('502');
    expect(create).toHaveBeenCalledTimes(1);
  });

  test('the transcript digest, the lesson-plan digest and the author ask for the wait', () => {
    const fs = require('fs');
    const path = require('path');
    const dir = path.join(__dirname, '../../shared/services/quiz');
    for (const [file, label] of [
      ['transcript-quiz-digest.service.js', 'transcript_quiz.digest'],
      ['lp-quiz-digest.service.js', 'lp_quiz.digest'],
      ['transcript-quiz-author.service.js', 'transcript_quiz.author'],
    ]) {
      const src = fs.readFileSync(path.join(dir, file), 'utf8');
      const call = src.split('\n').find((l) => l.includes(`label: '${label}'`));
      expect(call).toContain('waitOnOutage: true');
    }
  });
});
