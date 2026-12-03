/**
 * q377 / bd-vsel51: "Not accurate" on WhatsApp. Behind report_dispute, the 👎 sends one link button to her dispute page
 * (/cr/<token>/dispute) instead of the one-line "what wasn't accurate?" window; the thumb is stored as before. Switch
 * off, no link (no PORTAL_URL / key) or a refused send: today's behaviour, byte for byte.
 */
const mockSupabase = { from: jest.fn() };
const mockRedis = { set: jest.fn(), get: jest.fn(), delete: jest.fn() };
const mockWhatsApp = { sendMessage: jest.fn(), sendInteractiveButtons: jest.fn(), sendCtaUrl: jest.fn() };
const mockSwitch = { onFor: jest.fn() };
const mockLink = { reportLinkUrl: jest.fn() };

jest.mock('../../bot/shared/config/supabase', () => mockSupabase);
jest.mock('../../bot/shared/services/cache/railway-redis.service', () => mockRedis);
jest.mock('../../bot/shared/services/whatsapp.service', () => mockWhatsApp);
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));
jest.mock('../../bot/shared/services/coaching/report-dispute-switch', () => mockSwitch);
jest.mock('../../bot/shared/services/coaching/report-link-token', () => mockLink);
jest.mock('../../bot/shared/services/coaching/ab-v10-arms', () => ({ groupFor: jest.fn(async () => null) }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));
jest.mock('../../bot/shared/services/coaching/ack-reaction', () => ({ reactOrSay: jest.fn(async () => true) }));
jest.mock('../../bot/shared/services/quiz/transcript-quiz-offer.service', () => ({ triggerEarly: jest.fn(async () => {}) }));

const svc = require('../../bot/shared/services/coaching/coaching-feedback.service');
const { UX_STRINGS } = require('../../bot/shared/config/ux-strings');

const SESSION = '11111111-2222-3333-4444-555555555555';
const USER = '99999999-8888-7777-6666-555555555555';
const PHONE = '923001234567';

function stub(lang = 'en') {
  const rows = { users: { preferred_language: lang }, coaching_sessions: { id: SESSION, user_id: USER }, coaching_quality_metrics: { id: 'm1' } };
  mockSupabase.from.mockImplementation((t) => {
    const c = {
      select: () => c, update: () => c, insert: () => c, eq: () => c,
      maybeSingle: async () => ({ data: rows[t] || null, error: null }),
      limit: async () => ({ data: rows[t] ? [rows[t]] : [], error: null }),
    };
    return c;
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRedis.set.mockResolvedValue(true);
  mockWhatsApp.sendCtaUrl.mockResolvedValue(true);
  mockSwitch.onFor.mockResolvedValue(true);
  mockLink.reportLinkUrl.mockReturnValue('https://portal.example/cr/TOKEN');
  stub();
});

describe('copy', () => {
  test('the dispute ask and its button are in the catalog in both languages, the button within 20 code points', () => {
    for (const k of ['coachingDisputeAsk', 'coachingDisputeButton']) {
      expect(UX_STRINGS[k].en).toBeTruthy();
      expect(UX_STRINGS[k].ur).toMatch(/[؀-ۿ]/);
    }
    for (const l of ['en', 'ur']) expect([...UX_STRINGS.coachingDisputeButton[l]].length).toBeLessThanOrEqual(20);
  });
});

describe('👎 with report_dispute on', () => {
  test('one link button to /cr/<token>/dispute, no free-text window, the thumb still stored', async () => {
    const out = await svc.handleFeedbackButton(`coaching_fb_no_${SESSION}`, PHONE);
    expect(out).toBe(true);
    expect(mockLink.reportLinkUrl).toHaveBeenCalledWith({ sessionId: SESSION, userId: USER });
    expect(mockWhatsApp.sendCtaUrl).toHaveBeenCalledTimes(1);
    const [to, opts] = mockWhatsApp.sendCtaUrl.mock.calls[0];
    expect(to).toBe(PHONE);
    expect(opts.url).toBe('https://portal.example/cr/TOKEN/dispute');
    expect(opts.body).toBe(UX_STRINGS.coachingDisputeAsk.en);
    expect(opts.buttonText).toBe(UX_STRINGS.coachingDisputeButton.en);
    expect(mockRedis.set).not.toHaveBeenCalled();
    expect(mockWhatsApp.sendMessage).not.toHaveBeenCalled();
    expect(mockSwitch.onFor).toHaveBeenCalledWith(USER);
  });
  test('in Urdu for an Urdu teacher', async () => {
    stub('ur');
    await svc.handleFeedbackButton(`coaching_fb_no_${SESSION}`, PHONE);
    expect(mockWhatsApp.sendCtaUrl.mock.calls[0][1].body).toBe(UX_STRINGS.coachingDisputeAsk.ur);
  });
  test('no link can be built, or the send is refused: today\'s one-line question, window opened', async () => {
    mockLink.reportLinkUrl.mockReturnValue(null);
    await svc.handleFeedbackButton(`coaching_fb_no_${SESSION}`, PHONE);
    expect(mockWhatsApp.sendCtaUrl).not.toHaveBeenCalled();
    expect(mockRedis.set).toHaveBeenCalledTimes(1);
    expect(mockWhatsApp.sendMessage).toHaveBeenCalledTimes(1);
    jest.clearAllMocks(); stub();
    mockSwitch.onFor.mockResolvedValue(true);
    mockLink.reportLinkUrl.mockReturnValue('https://portal.example/cr/TOKEN');
    mockWhatsApp.sendCtaUrl.mockResolvedValue(false);
    mockRedis.set.mockResolvedValue(true);
    await svc.handleFeedbackButton(`coaching_fb_no_${SESSION}`, PHONE);
    expect(mockRedis.set).toHaveBeenCalledTimes(1);
    expect(mockWhatsApp.sendMessage).toHaveBeenCalledTimes(1);
  });
  test('a 👍 is untouched by the switch', async () => {
    await svc.handleFeedbackButton(`coaching_fb_yes_${SESSION}`, PHONE);
    expect(mockWhatsApp.sendCtaUrl).not.toHaveBeenCalled();
  });
});

describe('👎 with the switch off (or a throwing read)', () => {
  test('exactly today: window opened, one-line question, no link', async () => {
    mockSwitch.onFor.mockResolvedValue(false);
    await svc.handleFeedbackButton(`coaching_fb_no_${SESSION}`, PHONE);
    expect(mockWhatsApp.sendCtaUrl).not.toHaveBeenCalled();
    expect(mockLink.reportLinkUrl).not.toHaveBeenCalled();
    expect(mockRedis.set).toHaveBeenCalledTimes(1);
    expect(mockWhatsApp.sendMessage).toHaveBeenCalledTimes(1);
    jest.clearAllMocks(); stub();
    mockRedis.set.mockResolvedValue(true);
    mockSwitch.onFor.mockRejectedValue(new Error('settings down'));
    await svc.handleFeedbackButton(`coaching_fb_no_${SESSION}`, PHONE);
    expect(mockWhatsApp.sendCtaUrl).not.toHaveBeenCalled();
    expect(mockWhatsApp.sendMessage).toHaveBeenCalledTimes(1);
  });
});
