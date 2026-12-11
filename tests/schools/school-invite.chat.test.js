'use strict';
/**
 * bd-d2bdah — the chat side of the peer invite: "JOIN <code>" text, the yes/no buttons, the offer after she adds her
 * school, and /invite. Behind the same switch as the Flow; switch off (or a text that is not a join) → false, so today's
 * routing runs untouched. The bot only ever replies to the person who wrote to it.
 */
const mockWa = { sendMessage: jest.fn(async () => true), sendInteractiveButtons: jest.fn(async () => true), sendCtaUrl: jest.fn(async () => true) };
jest.mock('../../bot/shared/services/whatsapp.service', () => mockWa);
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));
const mockReg = { sendRegistrationInvite: jest.fn(async () => true) };
jest.mock('../../bot/shared/services/registration-invite.service', () => mockReg);
const mockFlags = { enabledFor: jest.fn(async () => true) };
jest.mock('../../bot/shared/services/schools/school-create.flags', () => ({ enabledFor: (...a) => mockFlags.enabledFor(...a) }));
const mockInv = { check: jest.fn(), join: jest.fn(), getOrCreateInvite: jest.fn(), shareUrl: jest.fn(), areaLabelOf: (s) => s.region };
jest.mock('../../bot/shared/services/schools/school-invite.service', () => ({
  ...jest.requireActual('../../bot/shared/services/schools/school-invite.service'),
  check: (...a) => mockInv.check(...a), join: (...a) => mockInv.join(...a),
  getOrCreateInvite: (...a) => mockInv.getOrCreateInvite(...a), shareUrl: (...a) => mockInv.shareUrl(...a),
}));
const mockSupabase = { rows: {} };
jest.mock('../../bot/shared/config/supabase', () => ({
  from: (t) => {
    const f = [];
    const q = {
      select: () => q,
      eq: (c, v) => { f.push([c, v]); return q; },
      maybeSingle: async () => ({ data: (mockSupabase.rows[t] || []).find((r) => f.every(([c, v]) => String(r[c]) === String(v))) || null, error: null }),
    };
    return q;
  },
}));

const Chat = require('../../bot/shared/services/schools/school-invite.chat');

const PHONE = '920000000002';
const NEWBIE = { id: 'u-2', name: null, preferred_language: 'en' };
const NAMED = { id: 'u-3', name: 'Sana', preferred_language: 'en', registration_completed: true };
const SCHOOL = { id: 's-1', name: 'Al Huda School', region: 'Nilore' };
const GOOD = { ok: true, invite: { id: 'i-1', code: 'K7QM2X', inviter_user_id: 'u-1' }, school: SCHOOL, areaLabel: 'Nilore', inviterName: 'Ayesha' };

beforeEach(() => {
  jest.clearAllMocks();
  mockFlags.enabledFor.mockImplementation(async () => true);
  mockInv.check.mockImplementation(async () => GOOD);
  mockInv.join.mockImplementation(async () => ({ ok: true, school: SCHOOL, areaLabel: 'Nilore', inviterName: 'Ayesha', invite: GOOD.invite }));
  mockInv.getOrCreateInvite.mockImplementation(async () => ({ ok: true, invite: GOOD.invite, school: SCHOOL }));
  mockInv.shareUrl.mockImplementation(() => 'https://wa.me/?text=hello');
  mockSupabase.rows = { schools: [SCHOOL] };
});

describe('JOIN <code> as text', () => {
  test('a good code asks "is this your school?" with two buttons; nothing is written yet', async () => {
    const handled = await Chat.tryJoinText({ user: NEWBIE, phone: PHONE, text: 'JOIN K7QM2X', language: 'en' });
    expect(handled).toBe(true);
    const [to, opts] = mockWa.sendInteractiveButtons.mock.calls[0];
    expect(to).toBe(PHONE);
    expect(opts.body).toMatch(/Ayesha/);
    expect(opts.body).toMatch(/Al Huda School/);
    expect(opts.buttons.map((b) => b.id)).toEqual(['sjoin_yes:K7QM2X', 'sjoin_no']);
    expect(opts.buttons.every((b) => [...b.title].length <= 20)).toBe(true);
    expect(mockInv.join).not.toHaveBeenCalled();
  });
  test('not a join text → false (today\'s routing runs); switch off → false', async () => {
    expect(await Chat.tryJoinText({ user: NEWBIE, phone: PHONE, text: 'hello', language: 'en' })).toBe(false);
    mockFlags.enabledFor.mockImplementation(async () => false);
    expect(await Chat.tryJoinText({ user: NEWBIE, phone: PHONE, text: 'JOIN K7QM2X', language: 'en' })).toBe(false);
    expect(mockWa.sendInteractiveButtons).not.toHaveBeenCalled();
  });
  test('a code that is no longer valid says so, and a new person is then sent the normal form', async () => {
    mockInv.check.mockImplementation(async () => ({ ok: false, reason: 'expired' }));
    expect(await Chat.tryJoinText({ user: NEWBIE, phone: PHONE, text: 'join k7qm2x', language: 'en' })).toBe(true);
    expect(mockWa.sendMessage.mock.calls[0][1]).toMatch(/no longer valid/);
    expect(mockReg.sendRegistrationInvite).toHaveBeenCalledWith(expect.objectContaining({ user: NEWBIE, phone: PHONE }));
  });
  test('too many today says so', async () => {
    mockInv.check.mockImplementation(async () => ({ ok: false, reason: 'too_many' }));
    await Chat.tryJoinText({ user: NAMED, phone: PHONE, text: 'JOIN K7QM2X', language: 'en' });
    expect(mockWa.sendMessage.mock.calls[0][1]).toMatch(/Too many/);
    expect(mockReg.sendRegistrationInvite).not.toHaveBeenCalled();
  });
  test('no user row yet → false (the join needs an account to write to)', async () => {
    expect(await Chat.tryJoinText({ user: null, phone: PHONE, text: 'JOIN K7QM2X', language: 'en' })).toBe(false);
  });
});

describe('the buttons', () => {
  test('Yes, join: a new person gets the short registration form; nothing else is sent', async () => {
    expect(await Chat.handleJoinButton({ user: NEWBIE, phone: PHONE, buttonId: 'sjoin_yes:K7QM2X', language: 'en' })).toBe(true);
    expect(mockInv.join).toHaveBeenCalledWith(expect.objectContaining({ code: 'K7QM2X', user: NEWBIE }));
    expect(mockReg.sendRegistrationInvite).toHaveBeenCalledWith(expect.objectContaining({ reason: 'school_join', phone: PHONE }));
  });
  test('Yes, join: an already-registered teacher is told where she is now', async () => {
    await Chat.handleJoinButton({ user: NAMED, phone: PHONE, buttonId: 'sjoin_yes:K7QM2X', language: 'en' });
    expect(mockWa.sendMessage.mock.calls[0][1]).toMatch(/Al Huda School/);
    expect(mockReg.sendRegistrationInvite).not.toHaveBeenCalled();
  });
  test('Yes but the join is refused → the invalid line', async () => {
    mockInv.join.mockImplementation(async () => ({ ok: false, reason: 'expired' }));
    await Chat.handleJoinButton({ user: NEWBIE, phone: PHONE, buttonId: 'sjoin_yes:K7QM2X', language: 'en' });
    expect(mockWa.sendMessage.mock.calls[0][1]).toMatch(/no longer valid/);
  });
  test('Different school: no join; a new person gets the normal form, a registered one a short note', async () => {
    expect(await Chat.handleJoinButton({ user: NEWBIE, phone: PHONE, buttonId: 'sjoin_no', language: 'en' })).toBe(true);
    expect(mockInv.join).not.toHaveBeenCalled();
    expect(mockReg.sendRegistrationInvite).toHaveBeenCalledWith(expect.objectContaining({ reason: 'first_greeting' }));
    jest.clearAllMocks();
    await Chat.handleJoinButton({ user: NAMED, phone: PHONE, buttonId: 'sjoin_no', language: 'en' });
    expect(mockWa.sendMessage.mock.calls[0][1]).toMatch(/\/register/);
  });
  test('an id that is not ours is not handled', async () => {
    expect(await Chat.handleJoinButton({ user: NEWBIE, phone: PHONE, buttonId: 'da_main_menu', language: 'en' })).toBe(false);
  });
  test('a bad code in the id is not handled as a join', async () => {
    await Chat.handleJoinButton({ user: NEWBIE, phone: PHONE, buttonId: 'sjoin_yes:!!', language: 'en' });
    expect(mockInv.join).not.toHaveBeenCalled();
  });
});

describe('offerIfCreator: the Flow says she created a school; the database must agree', () => {
  test('her own school → the link is sent', async () => {
    mockSupabase.rows = { schools: [{ ...SCHOOL, created_by_user_id: 'u-1' }] };
    expect(await Chat.offerIfCreator({ userId: 'u-1', phone: '9200', language: 'en', claimedSchoolId: 's-1' })).toBe(true);
    expect(mockWa.sendCtaUrl).toHaveBeenCalled();
  });
  test('a school someone else created (a forged payload) → nothing is sent', async () => {
    mockSupabase.rows = { schools: [{ ...SCHOOL, created_by_user_id: 'u-9' }] };
    expect(await Chat.offerIfCreator({ userId: 'u-1', phone: '9200', language: 'en', claimedSchoolId: 's-1' })).toBe(false);
    expect(mockWa.sendCtaUrl).not.toHaveBeenCalled();
  });
  test('no claimed id, or the switch off → nothing', async () => {
    expect(await Chat.offerIfCreator({ userId: 'u-1', phone: '9200', language: 'en', claimedSchoolId: '' })).toBe(false);
    mockSupabase.rows = { schools: [{ ...SCHOOL, created_by_user_id: 'u-1' }] };
    mockFlags.enabledFor.mockImplementation(async () => false);
    expect(await Chat.offerIfCreator({ userId: 'u-1', phone: '9200', language: 'en', claimedSchoolId: 's-1' })).toBe(false);
  });
});

describe('the offer after she adds her school, and /invite', () => {
  test('offerAfterRegistration sends one link button to HER, with the wa.me share url', async () => {
    const ok = await Chat.offerAfterRegistration({ userId: 'u-1', phone: '920000000001', language: 'en', schoolId: 's-1' });
    expect(ok).toBe(true);
    const [to, opts] = mockWa.sendCtaUrl.mock.calls[0];
    expect(to).toBe('920000000001');
    expect(opts.url).toBe('https://wa.me/?text=hello');
    expect(opts.body).toMatch(/Al Huda School/);
    expect([...opts.buttonText].length).toBeLessThanOrEqual(20);
  });
  test('no share link (bot number unset) → nothing is sent, false', async () => {
    mockInv.shareUrl.mockImplementation(() => null);
    expect(await Chat.offerAfterRegistration({ userId: 'u-1', phone: '9200', language: 'en', schoolId: 's-1' })).toBe(false);
    expect(mockWa.sendCtaUrl).not.toHaveBeenCalled();
  });
  test('/invite: a teacher with a school gets the link; without one, the "set your school first" line; switch off → false', async () => {
    expect(await Chat.handleInviteCommand({ user: { id: 'u-1', school_id: 's-1', name: 'Ayesha' }, phone: '9200', language: 'en' })).toBe(true);
    expect(mockWa.sendCtaUrl).toHaveBeenCalled();
    jest.clearAllMocks();
    expect(await Chat.handleInviteCommand({ user: { id: 'u-1', school_id: null }, phone: '9200', language: 'en' })).toBe(true);
    expect(mockWa.sendMessage.mock.calls[0][1]).toMatch(/\/register/);
    mockFlags.enabledFor.mockImplementation(async () => false);
    expect(await Chat.handleInviteCommand({ user: { id: 'u-1', school_id: 's-1' }, phone: '9200', language: 'en' })).toBe(false);
  });
});
