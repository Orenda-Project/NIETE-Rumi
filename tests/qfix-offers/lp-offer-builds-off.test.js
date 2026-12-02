'use strict';
/**
 * While app_settings `quiz_new_builds` is "off", the 15:00 lesson-plan quiz offer is not sent. Otherwise a teacher who
 * accepts it gets a second paid message saying the quiz could not start: two sends that lead nowhere.
 *
 * send() runs for real. The database answers only the switch; a row with no lessons makes a send that gets past the
 * switch stop at the existing `no_lesson` skip, before any read or send.
 */
jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn(), sendInteractiveButtons: jest.fn(), sendInteractiveMessage: jest.fn(), sendVideoFromUrl: jest.fn(),
}));
jest.mock('../../bot/shared/services/queue/sqs-queue.service', () => ({ queueJob: jest.fn() }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

const supabase = require('../../bot/shared/config/supabase');
const WhatsAppService = require('../../bot/shared/services/whatsapp.service');
const { logEvent } = require('../../bot/shared/utils/structured-logger');
const Offer = require('../../bot/shared/services/nudges/lp-quiz-offer.service');

const SEND_AT = new Date('2026-12-02T10:00:00Z'); // 15:00 PKT
const ROW = { id: 'n-1', user_id: 'u-1', context: { classes: [] } };

/** `setting`: the switch row's value, undefined for no row, or { error } for a failed read. */
function wire(setting) {
  supabase.from.mockImplementation((table) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: async () => {
        if (table !== 'app_settings') throw new Error(`unexpected read of ${table}`);
        if (setting && setting.error) return { data: null, error: setting.error };
        return { data: setting === undefined ? null : { value: setting }, error: null };
      },
    };
    return chain;
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.LP_QUIZ_OFFER_ENABLED = 'true';
});
afterAll(() => { delete process.env.LP_QUIZ_OFFER_ENABLED; });

const sends = () => Object.values(WhatsAppService).reduce((n, f) => n + f.mock.calls.length, 0);

test('off: not sent, skipped as builds_off, and the skip is logged', async () => {
  wire('off');
  expect(await Offer.send({ ...ROW, context: { classes: [{ lessons: [{ lesson_id: 'L1' }] }] } }, { now: SEND_AT }))
    .toEqual({ skipped: 'builds_off' });
  expect(sends()).toBe(0);
  expect(logEvent).toHaveBeenCalledWith('lp_quiz.offer_skipped', expect.objectContaining({ nudgeId: 'n-1', reason: 'builds_off', at: 'send' }));
});

test.each([['no row', undefined], ['on', 'on'], ['OFF in capitals', 'OFF'], ['a failed read', { error: { message: 'db down' } }]])(
  '%s: the offer goes on as before (here it stops at its own no_lesson skip)', async (_name, value) => {
    wire(value);
    expect(await Offer.send(ROW, { now: SEND_AT })).toEqual({ skipped: 'no_lesson' });
    expect(sends()).toBe(0);
  });

test('the skip is RECORDED as a skip: the real store accepts builds_off, and the row ends skipped, not failed', async () => {
  wire('off');
  const outcome = await Offer.send({ ...ROW, context: { classes: [{ lessons: [{ lesson_id: 'L1' }] }] } }, { now: SEND_AT });
  // The sweeper hands outcome.skipped to store.markSkipped (teacher-nudges.sweeper), which throws on a reason
  // outside its closed list, and the sweeper then marks the row FAILED. Run it through the real store.
  const row = { id: 'n-1', status: 'sending', context: { classes: [] } };
  supabase.from.mockImplementation((table) => {
    if (table === 'app_settings') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { value: 'off' }, error: null }) }) }) };
    const read = { select: () => read, eq: () => read, maybeSingle: async () => ({ data: row, error: null }) };
    return {
      ...read,
      update: (patch) => {
        const q = { eq: () => q, select: async () => { Object.assign(row, patch); return { data: [row], error: null }; } };
        return q;
      },
    };
  });
  const Store = require('../../bot/shared/services/nudges/teacher-nudges.store');
  await expect(Store.markSkipped(row.id, outcome.skipped)).resolves.toBe(true);
  expect(row).toMatchObject({ status: 'skipped', context: { skip_reason: 'builds_off' } });
  expect(Offer.SKIP_REASONS_USED).toContain('builds_off');
});

test('the offer\'s own switch still comes first', async () => {
  wire('off');
  delete process.env.LP_QUIZ_OFFER_ENABLED;
  expect(await Offer.send(ROW, { now: SEND_AT })).toEqual({ skipped: 'disabled' });
  expect(supabase.from).not.toHaveBeenCalled();
});
