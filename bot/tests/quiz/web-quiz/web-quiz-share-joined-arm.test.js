'use strict';
/**
 * A friend joined from a shared card (web_quiz_share_joined): the share_joined line carries the sharer's group in the
 * quiz practice-door test, so the board can count new children brought in by a share, A vs B. A label only: never the
 * sharer, the friend or the phone. A sharer outside the test gets no group; a failed read never stops the credit.
 */
jest.mock('../../../shared/services/cache/railway-redis.service', () => {
  const keys = new Map();
  return {
    __keys: keys,
    get: jest.fn(async (k) => (keys.has(k) ? keys.get(k) : null)),
    setNX: jest.fn(async (k, v) => { if (keys.has(k)) return false; keys.set(k, v); return true; }),
    incr: jest.fn(async (k) => { const v = (Number(keys.get(k)) || 0) + 1; keys.set(k, v); return v; }),
    expire: jest.fn(async () => true),
  };
});
jest.mock('../../../shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../../shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));
jest.mock('../../../shared/services/quiz/web-quiz-card-switch', () => ({ joinedOn: jest.fn(async () => true) }));
jest.mock('../../../shared/services/quiz/test-practice/ledger', () => ({ readArm: jest.fn(async () => null) }));

const redis = require('../../../shared/services/cache/railway-redis.service');
const { logEvent } = require('../../../shared/utils/structured-logger');
const Ledger = require('../../../shared/services/quiz/test-practice/ledger');
const { TEST_ID } = require('../../../shared/services/quiz/test-practice/arm');
const Open = require('../../../shared/services/quiz/web-quiz-share-open');

const SHARER = 'f0000000-0000-4000-8000-000000000101';
const FRIEND = { id: 'f0000000-0000-4000-8000-000000000202', set: ['f0000000-0000-4000-8000-000000000202'] };
const PHONE = '923000000722';
const CARD = 'a1b2c3d4';

beforeEach(() => {
  redis.__keys.clear();
  redis.__keys.set(`wq:share:card:${CARD}`, { s: SHARER });
  jest.clearAllMocks();
});

const joinedLine = () => logEvent.mock.calls.find(([e]) => e === 'share_joined');

test('a sharer drawn in group B: the line carries the test and b', async () => {
  Ledger.readArm.mockResolvedValueOnce('b');
  expect(await Open.credit(CARD, PHONE, FRIEND)).toBe(true);
  expect(Ledger.readArm).toHaveBeenCalledWith(SHARER);
  expect(joinedLine()[1]).toEqual({ count: 1, test: TEST_ID, arm: 'b' });
});

test('a sharer drawn in group A: a', async () => {
  Ledger.readArm.mockResolvedValueOnce('a');
  await Open.credit(CARD, PHONE, FRIEND);
  expect(joinedLine()[1]).toEqual({ count: 1, test: TEST_ID, arm: 'a' });
});

test('a sharer outside the test: the count alone, no group', async () => {
  Ledger.readArm.mockResolvedValueOnce(null);
  await Open.credit(CARD, PHONE, FRIEND);
  expect(joinedLine()[1]).toEqual({ count: 1 });
});

test('a failed group read still credits the sharer, with no group', async () => {
  Ledger.readArm.mockRejectedValueOnce(new Error('db down'));
  expect(await Open.credit(CARD, PHONE, FRIEND)).toBe(true);
  expect(joinedLine()[1]).toEqual({ count: 1 });
});

test('a stored value that is not a or b is never logged', async () => {
  Ledger.readArm.mockResolvedValueOnce('c; drop');
  await Open.credit(CARD, PHONE, FRIEND);
  expect(joinedLine()[1]).toEqual({ count: 1 });
});

test('the line never holds the sharer, the friend or the phone', async () => {
  Ledger.readArm.mockResolvedValueOnce('b');
  await Open.credit(CARD, PHONE, FRIEND);
  const text = JSON.stringify(joinedLine());
  for (const id of [SHARER, FRIEND.id, PHONE, CARD]) expect(text).not.toContain(id);
});

test('no credit, no group read: a sibling on the same phone', async () => {
  await Open.credit(CARD, PHONE, { id: SHARER, set: [SHARER] });
  expect(Ledger.readArm).not.toHaveBeenCalled();
  expect(joinedLine()).toBeUndefined();
});
