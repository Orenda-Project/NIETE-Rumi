'use strict';
/**
 * A child shares a card (web_quiz.card_share, events v3): the line carries the sharer's group in the quiz
 * practice-door test, so the board can count shares A vs B. A label only: never the child's id. A child outside the
 * test, or a failed read, gets no group; every other event is unchanged.
 */
jest.mock('../../../shared/services/cache/railway-redis.service', () => ({ isAvailable: () => false }));
jest.mock('../../../shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn(), logInfo: jest.fn() }));
jest.mock('../../../shared/utils/structured-logger', () => ({ logEvent: jest.fn(), getCurrentCorrelationId: () => null }));
jest.mock('../../../shared/services/quiz/web-quiz-token', () => ({ ...jest.requireActual('../../../shared/services/quiz/web-quiz-token'), verify: jest.fn(() => ({ sid: 'sess-1' })) }));
jest.mock('../../../shared/services/quiz/web-quiz-db-deadline', () => ({ read: jest.fn(async () => ({ data: { student_id: 'f0000000-0000-4000-8000-000000000303' } })) }));
jest.mock('../../../shared/services/quiz/web-quiz-identity-roster', () => ({ canonicalStudentId: async (id) => id }));
jest.mock('../../../shared/services/quiz/test-practice/ledger', () => ({ readArm: jest.fn(async () => null) }));

process.env.WEB_QUIZ_KID_KEY = 'k'.repeat(40);
const { logEvent } = require('../../../shared/utils/structured-logger');
const Ledger = require('../../../shared/services/quiz/test-practice/ledger');
const { TEST_ID } = require('../../../shared/services/quiz/test-practice/arm');
const EV3 = require('../../../shared/services/quiz/web-quiz-events-v3');

const CHILD = 'f0000000-0000-4000-8000-000000000303';
const SHARE = { n: 'card_share', source: 'quiz', kind: 'card_image', path: 'wa', lang: 'en' };
const BODY = { st: 'tok' };
const line = (name) => (logEvent.mock.calls.find(([e]) => e === name) || [])[1];

beforeEach(() => jest.clearAllMocks());

test('a child drawn in group B: the share line carries the test and b', async () => {
  Ledger.readArm.mockResolvedValueOnce('b');
  await EV3.relay(SHARE, BODY);
  expect(Ledger.readArm).toHaveBeenCalledWith(CHILD);
  expect(line('web_quiz.card_share')).toEqual(expect.objectContaining({ test: TEST_ID, arm: 'b', source: 'quiz' }));
});

test('a child drawn in group A: a', async () => {
  Ledger.readArm.mockResolvedValueOnce('a');
  await EV3.relay(SHARE, BODY);
  expect(line('web_quiz.card_share')).toEqual(expect.objectContaining({ test: TEST_ID, arm: 'a' }));
});

test('outside the test, a bad value or a failed read: the line without a group', async () => {
  for (const r of [null, 'c; drop', new Error('db down')]) {
    jest.clearAllMocks();
    if (r instanceof Error) Ledger.readArm.mockRejectedValueOnce(r); else Ledger.readArm.mockResolvedValueOnce(r);
    await EV3.relay(SHARE, BODY);
    const got = line('web_quiz.card_share');
    expect(got).toBeDefined();
    expect(got).not.toHaveProperty('test');
    expect(got).not.toHaveProperty('arm');
  }
});

test('the line never holds the child\'s id', async () => {
  Ledger.readArm.mockResolvedValueOnce('b');
  await EV3.relay(SHARE, BODY);
  expect(JSON.stringify(line('web_quiz.card_share'))).not.toContain(CHILD);
});

test('a share with no child known: no group read', async () => {
  await EV3.relay(SHARE, {});
  expect(Ledger.readArm).not.toHaveBeenCalled();
  expect(line('web_quiz.card_share')).not.toHaveProperty('arm');
});

test('other events are unchanged: no group read, no group', async () => {
  await EV3.relay({ n: 'card_shown', source: 'quiz', lang: 'en' }, BODY);
  expect(Ledger.readArm).not.toHaveBeenCalled();
  const got = line('web_quiz.card_shown');
  if (got) expect(got).not.toHaveProperty('arm');
});
