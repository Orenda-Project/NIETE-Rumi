'use strict';
/**
 * bd-ehz254.41 — scheduled asks lost to a WhatsApp (Meta) outage.
 *
 * 14 Dec 2026, 04:00–06:59Z: 310 sends came back from Meta with 131000 "Something went wrong" (HTTP 500), then
 * 07:56Z on with #2 "Service temporarily unavailable" (is_transient: true). send-retry.js retried only sends that
 * never connected, so every one of those answers failed its row for good: ~14 LP coaching asks and the 15:00 quiz
 * offers among them. An outage answer (HTTP 5xx, or Meta's own is_transient flag) now gets the same bounded retry:
 * back to pending 10 minutes later, at most twice. A refusal (a 4xx that is not transient) still fails at once.
 * Kill switch: NUDGE_META_RETRY=off is the behaviour before the fix (network misses still retry).
 * Real offer, ask and sweeper; fake store, Meta and DB.
 */
const { makeSupabase } = require('../quiz/helpers/filtering-chain');
const { makeStore } = require('../quiz/helpers/nudge-contract-mocks');
const pktTime = require('../../bot/shared/services/nudges/pkt-time');
const { fixturePhone } = require('../../bot/tests/quiz/web-quiz/fixture-phone');

jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn().mockResolvedValue(true),
  sendInteractiveButtons: jest.fn().mockResolvedValue(true),
  sendInteractiveMessage: jest.fn().mockResolvedValue(true),
  sendVideoWithButtons: jest.fn().mockResolvedValue(true),
  sendTemplate: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../bot/shared/services/queue/sqs-queue.service', () => ({ queueJob: jest.fn().mockResolvedValue('m-1') }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

let mockStore;
jest.mock('../../bot/shared/services/nudges/teacher-nudges.store',
  () => require('../quiz/helpers/nudge-contract-mocks').storeFacade(() => mockStore));

const supabase = require('../../bot/shared/config/supabase');
const WhatsAppService = require('../../bot/shared/services/whatsapp.service');
const Ask = require('../../bot/shared/services/nudges/lp-coaching-ask.service');
require('../../bot/shared/services/nudges/lp-quiz-offer.service');
const SendRetry = require('../../bot/shared/services/nudges/send-retry');

const NUDGE_DATE = '2026-09-22';
const T1 = '11111111-1111-4111-8111-111111111111';
const SEND_AT = pktTime.atPkt(NUDGE_DATE, 15, 0);
const lesson = { lesson_id: 'grade_4_math_ch2_seg1', asset_id: 'a-1', version_stamp: 'v', content_hash: 'h', topic: 'Fractions' };
const teacher = {
  id: T1, role: 'teacher', is_test_user: false, deleted_at: null, school_id: 's-1', region: 'X',
  phone_number: fixturePhone(33), preferred_language: 'en',
  last_message_at: pktTime.atPkt(NUDGE_DATE, 12, 0).toISOString(),
};
const offerRow = (context = {}) => ({
  id: 'nudge-1', user_id: T1, kind: 'lp_quiz_offer', nudge_date: NUDGE_DATE, status: 'pending',
  scheduled_at: SEND_AT.toISOString(), quiz_id: null,
  context: { classes: [{ key: 'g4_math', grade: 4, subject: 'math', lessons: [lesson] }], ...context },
});
const askRow = (context = {}) => ({
  id: '22222222-2222-4222-8222-222222222222', user_id: T1, kind: 'coaching_after_lp', nudge_date: NUDGE_DATE,
  status: 'sending', scheduled_at: SEND_AT.toISOString(), context,
});

// The two answers Meta gave on 14 Dec, as axios surfaces them (error.response), and a plain refusal.
const metaError = (status, error) => Object.assign(new Error(`Request failed with status code ${status}`),
  { response: { status, data: { error } } });
const outage500 = () => metaError(500, { message: 'Something went wrong', code: 131000, type: 'OAuthException' });
const transient = () => metaError(400, { message: 'Service temporarily unavailable', code: 2, is_transient: true });
const refused = () => metaError(400, { message: 'Invalid parameter', code: 100 });
function failWith(fn, makeError) {
  WhatsAppService[fn].mockImplementation(async (...args) => {
    const opts = args[args.length - 1];
    if (opts && typeof opts.onError === 'function') opts.onError(makeError());
    return false;
  });
}
const sweep = (now = SEND_AT) => require('../../bot/shared/services/nudges/teacher-nudges.sweeper').runSweep({ now });

beforeEach(() => {
  jest.clearAllMocks();
  WhatsAppService.sendInteractiveButtons.mockResolvedValue(true);
  supabase.from.mockImplementation(makeSupabase({ users: [teacher], coaching_sessions: [], quizzes: [], teacher_nudges: [], app_settings: [] }).from);
  process.env.TEACHER_NUDGES_ENABLED = 'true';
  process.env.LP_QUIZ_OFFER_ENABLED = 'true';
  process.env.LP_COACHING_ASK_ENABLED = 'true';
  delete process.env.NUDGE_NET_RETRY;
  delete process.env.NUDGE_META_RETRY;
});
afterAll(() => {
  for (const k of ['TEACHER_NUDGES_ENABLED', 'LP_QUIZ_OFFER_ENABLED', 'LP_COACHING_ASK_ENABLED', 'NUDGE_NET_RETRY',
    'NUDGE_META_RETRY']) delete process.env[k];
});

describe('isMetaOutage: an answer from Meta that says "try again later"', () => {
  test('131000 at HTTP 500', () => expect(SendRetry.isMetaOutage(outage500())).toBe(true));
  test('HTTP 503 with no body', () => expect(SendRetry.isMetaOutage(metaError(503, undefined))).toBe(true));
  test('#2 with is_transient true, whatever the status', () => expect(SendRetry.isMetaOutage(transient())).toBe(true));
  test('a plain 400 refusal → no', () => expect(SendRetry.isMetaOutage(refused())).toBe(false));
  test('no answer at all → no (that is isUnreached\'s job)', () => {
    expect(SendRetry.isMetaOutage(Object.assign(new Error('x'), { code: 'ENETUNREACH' }))).toBe(false);
    expect(SendRetry.isMetaOutage(null)).toBe(false);
  });
});

describe('the 15:00 quiz offer during a Meta outage (through the real sweeper)', () => {
  test.each([['131000 / 500', outage500, 'meta_500_131000'], ['#2 is_transient', transient, 'meta_400_2']])(
    '%s → back to pending in 10 minutes', async (_, make, code) => {
      mockStore = makeStore([offerRow()]);
      failWith('sendInteractiveButtons', make);
      await sweep();
      const row = mockStore.rows[0];
      expect(row.status).toBe('pending');
      expect(new Date(row.scheduled_at).getTime()).toBe(SEND_AT.getTime() + 10 * 60 * 1000);
      expect(row.context).toMatchObject({ net_retries: 1, net_error: code });
    });

  test('third outage answer in a row → failed (bounded)', async () => {
    mockStore = makeStore([offerRow({ net_retries: 2 })]);
    failWith('sendInteractiveButtons', outage500);
    await sweep(new Date(SEND_AT.getTime() + 20 * 60 * 1000));
    expect(mockStore.rows[0].status).toBe('failed');
  });

  test('a plain refusal → failed at once, as before', async () => {
    mockStore = makeStore([offerRow()]);
    failWith('sendInteractiveButtons', refused);
    await sweep();
    expect(mockStore.rows[0].status).toBe('failed');
  });

  test('kill switch NUDGE_META_RETRY=off → failed at once, as before the fix', async () => {
    process.env.NUDGE_META_RETRY = 'off';
    mockStore = makeStore([offerRow()]);
    failWith('sendInteractiveButtons', outage500);
    await sweep();
    expect(mockStore.rows[0].status).toBe('failed');
  });
});

describe('the LP coaching ask during a Meta outage', () => {
  test('131000 / 500 → asks the sweeper for another try in 10 minutes', async () => {
    mockStore = makeStore([]);
    failWith('sendInteractiveButtons', outage500);
    const err = await Ask.send(askRow(), { now: SEND_AT }).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.retryAt).toEqual(new Date(SEND_AT.getTime() + 10 * 60 * 1000));
    expect(err.retryContext).toEqual({ net_retries: 1, net_error: 'meta_500_131000' });
  });

  test('a network miss → also retried (same path as the quiz offer)', async () => {
    mockStore = makeStore([]);
    failWith('sendInteractiveButtons', () => Object.assign(new Error('connect ENETUNREACH'), { code: 'ENETUNREACH' }));
    const err = await Ask.send(askRow(), { now: SEND_AT }).catch((e) => e);
    expect(err.retryContext).toEqual({ net_retries: 1, net_error: 'ENETUNREACH' });
  });

  test('out of tries → the old failure, no retryAt', async () => {
    mockStore = makeStore([]);
    failWith('sendInteractiveButtons', outage500);
    const err = await Ask.send(askRow({ net_retries: 2 }), { now: SEND_AT }).catch((e) => e);
    expect(err.message).toBe('coaching ask buttons not delivered');
    expect(err.retryAt).toBeUndefined();
  });

  test('a plain refusal → the old failure, no retryAt', async () => {
    mockStore = makeStore([]);
    failWith('sendInteractiveButtons', refused);
    const err = await Ask.send(askRow(), { now: SEND_AT }).catch((e) => e);
    expect(err.message).toBe('coaching ask buttons not delivered');
    expect(err.retryAt).toBeUndefined();
  });
});
