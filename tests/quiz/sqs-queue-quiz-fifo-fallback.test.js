/**
 * bd-mg9c7.113 — with SQS_QUIZ_QUEUE_URL unset, a quiz job falls back to the
 * main queue. That queue is FIFO and cannot delay a message, so a quiz job that
 * asks for a delay (the grace period, the report/expire cascade) used to go out
 * at once with no error. It must now refuse loudly; an undelayed quiz job still
 * rides the fallback exactly as before.
 */

let sendMessageMock;
let logToFile;
const MAIN_FIFO = 'https://sqs/main.fifo';
const QUIZ = 'https://sqs/quiz';

function load({ quizUrl } = {}) {
  jest.resetModules();
  sendMessageMock = jest.fn(() => ({ promise: () => Promise.resolve({ MessageId: 'm1' }) }));
  logToFile = jest.fn();
  jest.doMock('aws-sdk', () => ({
    config: { update: jest.fn() },
    SQS: jest.fn(() => ({ sendMessage: sendMessageMock })),
  }), { virtual: true });
  jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile }));
  jest.doMock('../../bot/shared/services/cache/railway-redis.service', () => ({}), { virtual: true });
  jest.doMock('../../bot/shared/utils/structured-logger', () => ({ getCurrentCorrelationId: () => 'c1', logEvent: jest.fn() }));
  process.env.SQS_QUEUE_URL = MAIN_FIFO;
  if (quizUrl) process.env.SQS_QUIZ_QUEUE_URL = quizUrl; else delete process.env.SQS_QUIZ_QUEUE_URL;
  return require('../../bot/shared/services/queue/sqs-queue.service');
}

afterEach(() => {
  jest.resetModules();
  delete process.env.SQS_QUIZ_QUEUE_URL;
  delete process.env.SQS_QUEUE_URL;
});

describe('quiz job on the FIFO fallback (bd-mg9c7.113)', () => {
  it('refuses a delayed quiz job instead of sending it with no delay', async () => {
    const q = load();
    await expect(q.queueJob('quiz1', 'quiz_report', {}, { delaySeconds: 600 }))
      .rejects.toThrow(/SQS_QUIZ_QUEUE_URL/);
    expect(sendMessageMock).not.toHaveBeenCalled();
  });

  it('still sends an undelayed quiz job on the fallback, as before', async () => {
    const q = load();
    await q.queueJob('quiz1', 'quiz_generate', {}, { delaySeconds: 0 });
    expect(sendMessageMock.mock.calls[0][0].QueueUrl).toBe(MAIN_FIFO);
  });

  it('warns at boot when quiz jobs would fall back to a FIFO main queue', () => {
    load();
    expect(logToFile.mock.calls.some(([msg, , level]) => /SQS_QUIZ_QUEUE_URL/.test(msg) && level === 'warn')).toBe(true);
  });

  it('with the quiz queue set: delays as before and no boot warning', async () => {
    const q = load({ quizUrl: QUIZ });
    await q.queueJob('quiz1', 'quiz_report', {}, { delaySeconds: 600 });
    expect(sendMessageMock.mock.calls[0][0]).toMatchObject({ QueueUrl: QUIZ, DelaySeconds: 600 });
    expect(logToFile.mock.calls.some(([msg]) => /SQS_QUIZ_QUEUE_URL/.test(msg))).toBe(false);
  });
});
