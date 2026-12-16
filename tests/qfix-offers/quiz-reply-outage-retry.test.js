'use strict';
/**
 * bd-ehz254.42 — the quiz offer's reply to a tap, lost to a WhatsApp (Meta) outage.
 *
 * 14 Dec 2026: `lp quiz offer: reply not delivered` x3 inside Meta's 131000 / #2 is_transient block. The reply
 * answers a tap the teacher has just made, so it is time-sensitive: a copy 10 minutes later would land after
 * whatever she did next. It gets a short retry in place instead: wait REPLY_WAIT_MS, at most REPLY_RETRIES more
 * tries, only for a send that never connected or an outage answer (send-retry.isRetryable). A plain refusal is
 * not retried. Kill switches as the sweeper's: NUDGE_META_RETRY=off / NUDGE_NET_RETRY=off.
 */
const { makeStore } = require('../quiz/helpers/nudge-contract-mocks');
const { fixturePhone } = require('../../bot/tests/quiz/web-quiz/fixture-phone');

jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../bot/shared/services/queue/sqs-queue.service', () => ({ queueJob: jest.fn().mockResolvedValue('m-1') }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

let mockStore;
jest.mock('../../bot/shared/services/nudges/teacher-nudges.store',
  () => require('../quiz/helpers/nudge-contract-mocks').storeFacade(() => mockStore));

const WhatsAppService = require('../../bot/shared/services/whatsapp.service');
const { logToFile } = require('../../bot/shared/utils/logger');
const Offer = require('../../bot/shared/services/nudges/lp-quiz-offer.service');

const PHONE = fixturePhone(34);
const user = { id: '11111111-1111-4111-8111-111111111111', preferred_language: 'en' };
// A tap on an offer this teacher has no row for: answered with the "expired" reply.
const tap = () => Offer.handleButton('lpquiz_no_99999999-9999-4999-8999-999999999999', PHONE, user);

const metaError = (status, error) => Object.assign(new Error(`Request failed with status code ${status}`),
  { response: { status, data: { error } } });
const outage500 = () => metaError(500, { message: 'Something went wrong', code: 131000 });
const transient = () => metaError(400, { message: 'Service temporarily unavailable', code: 2, is_transient: true });
const refused = () => metaError(400, { message: 'Invalid parameter', code: 100 });
const unreached = () => Object.assign(new Error('connect ENETUNREACH'), { code: 'ENETUNREACH' });

/** Each call fails with the next error maker in `makers`; once they run out, the send goes. */
function failThen(...makers) {
  let i = 0;
  WhatsAppService.sendMessage.mockImplementation(async (to, text, opts) => {
    const make = makers[i++];
    if (!make) return true;
    if (opts && typeof opts.onError === 'function') opts.onError(make());
    return false;
  });
}
const notDelivered = () => logToFile.mock.calls.filter(([m]) => m === '❌ lp quiz offer: reply not delivered');

async function run() {
  const p = tap();
  // Every wait between tries is a timer; run them all.
  for (let k = 0; k < 10; k += 1) await jest.advanceTimersByTimeAsync(Offer.REPLY_WAIT_MS || 60000);
  return p;
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockStore = makeStore([]);
  delete process.env.NUDGE_NET_RETRY;
  delete process.env.NUDGE_META_RETRY;
});
afterEach(() => jest.useRealTimers());
afterAll(() => { delete process.env.NUDGE_NET_RETRY; delete process.env.NUDGE_META_RETRY; });

describe('the reply to a quiz offer tap, during a Meta outage', () => {
  test('the wait is short and the retries few (time-sensitive)', () => {
    expect(Offer.REPLY_RETRIES).toBe(2);
    expect(Offer.REPLY_WAIT_MS).toBeLessThanOrEqual(5000);
  });

  test.each([['131000 / 500', outage500], ['#2 is_transient', transient], ['ENETUNREACH', unreached]])(
    '%s once → tried again after a short wait, and it goes', async (_, make) => {
      failThen(make);
      await run();
      expect(WhatsAppService.sendMessage).toHaveBeenCalledTimes(2);
      expect(WhatsAppService.sendMessage.mock.calls[1][1]).toBe(WhatsAppService.sendMessage.mock.calls[0][1]);
      expect(notDelivered()).toHaveLength(0);
    });

  test('outage on every try → 3 tries in all, then "not delivered" (bounded)', async () => {
    failThen(outage500, outage500, outage500, outage500);
    await run();
    expect(WhatsAppService.sendMessage).toHaveBeenCalledTimes(3);
    expect(notDelivered()).toHaveLength(1);
  });

  test('a plain refusal → no retry, as before', async () => {
    failThen(refused);
    await run();
    expect(WhatsAppService.sendMessage).toHaveBeenCalledTimes(1);
    expect(notDelivered()).toHaveLength(1);
  });

  test('kill switch NUDGE_META_RETRY=off → an outage answer is not retried', async () => {
    process.env.NUDGE_META_RETRY = 'off';
    failThen(outage500);
    await run();
    expect(WhatsAppService.sendMessage).toHaveBeenCalledTimes(1);
  });

  test('kill switch NUDGE_NET_RETRY=off → nothing is retried', async () => {
    process.env.NUDGE_NET_RETRY = 'off';
    failThen(unreached);
    await run();
    expect(WhatsAppService.sendMessage).toHaveBeenCalledTimes(1);
  });
});
