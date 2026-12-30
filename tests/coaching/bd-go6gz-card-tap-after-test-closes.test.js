/**
 * The commitment-card buttons keep working after the v10 coaching test closes.
 *
 * Closing a test overwrites its app_settings switch with { winner, test_id }, which
 * ab-v10-switch reads as off. The buttons go out with every self-serve report whatever
 * the switch says, so a tap must be recorded and answered whatever it says too.
 * The real switch module runs here: only the database and WhatsApp are stubbed.
 */
const mockSupabase = { from: jest.fn() };
const mockWhatsApp = { sendMessage: jest.fn(async () => true) };
jest.mock('../../bot/shared/config/supabase', () => mockSupabase);
jest.mock('../../bot/shared/services/whatsapp.service', () => mockWhatsApp);
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));

const sw = require('../../bot/shared/services/coaching/ab-v10-switch');
const { resolveUx } = require('../../bot/shared/config/ux-strings');
const { handleCardButton } = require('../../bot/shared/services/coaching/coaching-card/card-response.service');

const SESSION = '11111111-2222-3333-4444-555555555555';
const PHONE = '923000000000';
const CLOSED = { winner: 'a', test_id: 'ict-v10-coaching' };

let updates;
function stubDb(switchValue) {
  updates = [];
  mockSupabase.from.mockImplementation((table) => {
    const chain = {
      select: jest.fn(() => chain),
      eq: jest.fn(() => chain),
      maybeSingle: jest.fn(async () => (table === 'app_settings'
        ? { data: switchValue === undefined ? null : { key: sw.FLAG_KEY, value: switchValue }, error: null }
        : { data: null, error: null })),
      single: jest.fn(async () => ({ data: { prioritized_action: { commitment: 'c' } }, error: null })),
      update: jest.fn((payload) => { updates.push({ table, payload }); return chain; }),
    };
    return chain;
  });
}

beforeEach(() => { jest.clearAllMocks(); sw._resetCache(); });

describe('a commitment-card tap once the coaching test has closed', () => {
  test('the closed value does read as off, so this file tests the state live is in', async () => {
    stubDb(CLOSED);
    expect(await sw.v10Enabled()).toBe(false);
  });

  test.each([
    ['yes', 'coachingCardAckYes'],
    ['later', 'coachingCardAckLater'],
    ['no', 'coachingCardAckNo'],
  ])('%s is recorded and answered with its own words', async (response, ackKey) => {
    stubDb(CLOSED);
    expect(await handleCardButton(`card_${response}_${SESSION}`, PHONE, 'ur')).toBe(true);
    expect(updates).toHaveLength(1);
    expect(updates[0].table).toBe('coaching_sessions');
    expect(updates[0].payload.prioritized_action).toMatchObject({ commitment: 'c', teacher_response: response });
    expect(mockWhatsApp.sendMessage).toHaveBeenCalledTimes(1);
    expect(mockWhatsApp.sendMessage).toHaveBeenCalledWith(PHONE, resolveUx(ackKey, { language: 'ur' }));
  });

  test.each([['no switch row', undefined], ['false', false], ['true', true]])(
    'the tap does not depend on the switch: %s', async (_name, value) => {
      stubDb(value);
      expect(await handleCardButton(`card_yes_${SESSION}`, PHONE, 'en')).toBe(true);
      expect(updates).toHaveLength(1);
      expect(mockWhatsApp.sendMessage).toHaveBeenCalledTimes(1);
    });
});
