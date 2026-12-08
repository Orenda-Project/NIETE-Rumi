'use strict';
/**
 * Queue #343 (bd-v8ytru): coaches on the portal's /observe only, behind its own switch.
 *
 * The operator, 1 Dec: "asma is confirming from the coaches if the coaches are not facing any issues on the portal's
 * /observe. Once she does ill let you know, you will turn off the alternative from whatsapp for them."
 *
 * app_settings `coach_observe_app_only` (true, "true" or a list of users.id): for a coach it names WHO HAS ACTIVATED THE
 * PORTAL (users.portal_activated true), /observe sends the app's button and NOT the "Continue on WhatsApp" button.
 * A coach who never activated the portal (prod 8 Dec: all 6 Gilgit-Baltistan coaches) keeps the button: she has no
 * portal to go to. No row, off, a failed read: today's two messages. Principals, /menu and the tap itself are unchanged
 * (a button already in a chat still starts the WhatsApp flow, so an observation under way finishes).
 */
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));
const mockCta = jest.fn();
const mockSend = jest.fn();
const mockButtons = jest.fn();
const mockOrder = [];
jest.mock('../../bot/shared/services/whatsapp.service', () => ({
  sendMessage: (...a) => { mockOrder.push('text'); return mockSend(...a); },
  sendCtaUrl: (...a) => { mockOrder.push('cta'); return mockCta(...a); },
  sendInteractiveButtons: (...a) => { mockOrder.push('buttons'); return mockButtons(...a); },
}));

const mockRedis = new Map();
jest.mock('../../bot/shared/services/cache/railway-redis.service', () => ({
  get: async (k) => {
    const v = mockRedis.get(k);
    if (v == null) return null;
    try { return JSON.parse(v); } catch (_) { return v; }
  },
  set: async (k, v) => { mockRedis.set(k, typeof v === 'string' ? v : JSON.stringify(v)); return true; },
  delete: async (k) => { mockRedis.delete(k); return true; },
}));

let mockState;
jest.mock('../../bot/shared/config/supabase', () => ({ from: (table) => mockFrom(table) }));
function mockFrom(table) {
  const filters = {};
  const chain = {
    select: () => chain,
    eq: (c, v) => { filters[c] = v; return chain; },
    in: (_c, vals) => {
      if (mockState.settingsError) return Promise.resolve({ data: null, error: { message: 'boom' } });
      return Promise.resolve({ data: mockState.settings.filter((r) => vals.includes(r.key)), error: null });
    },
    maybeSingle: () => {
      if (table === 'users') {
        if (mockState.usersError) return Promise.resolve({ data: null, error: { message: 'boom' } });
        return Promise.resolve({ data: mockState.users[filters.id] || null, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
    upsert: () => Promise.resolve({ error: null }),
  };
  return chain;
}

const ENV = { ...process.env };
const ME = '60530046-7ac3-4ea3-a976-b43c37c23213';
const OTHER = '11111111-1111-4111-8111-111111111111';
const FROM = '923330000099';
const PORTAL = 'https://portal.example.test';
const BUTTON_ID = 'coach_app_wa:observe';
// No coach-app-nudge require: the change also ships to a branch that has no nudge, so this suite must not need it.

const row = (role, portalActivated = true) => ({ id: ME, role, name: 'Test Coach', registration_completed: true, registration_state: 'completed', portal_activated: portalActivated });

let svc; let link; let logger;
beforeEach(() => {
  jest.resetModules();
  mockRedis.clear();
  mockOrder.length = 0;
  mockCta.mockReset().mockResolvedValue(true);
  mockSend.mockReset().mockResolvedValue(true);
  mockButtons.mockReset().mockResolvedValue(true);
  mockState = { settings: [], users: { [ME]: row('coach') }, usersError: false, settingsError: false };
  process.env = { ...ENV, INTERNAL_API_KEY: 'test-internal-key', PORTAL_URL: PORTAL, SUPABASE_URL: 'https://abcdefgh.supabase.co' };
  delete process.env.WEB_TRAINING_TOKEN_SECRET;
  svc = require('../../bot/shared/services/app-redirect.service');
  link = require('../../bot/shared/services/app-login-link');
  logger = require('../../bot/shared/utils/logger');
});
afterAll(() => { process.env = ENV; });

const set = (key, value) => mockState.settings.push({ key, value });
const ask = (feature, { userId = ME, language = 'en', reason = 'command' } = {}) =>
  svc.redirectIfFlagged(feature, { userId, from: FROM, language, reason });
const hitl = (ids = [ME]) => { set('portal_coach_v2', true); set('portal_coach_full_app', ids); set('portal_coach_flow_v2', ids); };

describe('coach_observe_app_only', () => {
  test('on (true): the app button only, no WhatsApp button', async () => {
    hitl(); set('coach_observe_app_only', true);
    expect(await ask('observe')).toBe(true);
    expect(mockOrder).toEqual(['cta']);
    expect(mockButtons).not.toHaveBeenCalled();
    expect(mockCta.mock.calls[0][1].buttonText).toBe('Open in the app');
  });
  test('on as the string "true" and as a list holding her', async () => {
    hitl(); set('coach_observe_app_only', 'true');
    await ask('observe');
    expect(mockButtons).not.toHaveBeenCalled();
    mockState.settings = []; jest.resetModules(); svc = require('../../bot/shared/services/app-redirect.service');
    hitl(); set('coach_observe_app_only', [ME]);
    await ask('observe');
    expect(mockButtons).not.toHaveBeenCalled();
  });
  test('a list that does not hold her: both buttons, as today', async () => {
    hitl(); set('coach_observe_app_only', [OTHER]);
    await ask('observe');
    expect(mockOrder).toEqual(['cta', 'buttons']);
  });
  test('no row / false: both buttons, as today', async () => {
    hitl();
    await ask('observe');
    expect(mockOrder).toEqual(['cta', 'buttons']);
    mockOrder.length = 0; mockState.settings = []; jest.resetModules(); svc = require('../../bot/shared/services/app-redirect.service');
    hitl(); set('coach_observe_app_only', false);
    await ask('observe');
    expect(mockOrder).toEqual(['cta', 'buttons']);
  });
  test('a coach who never activated the portal (a GB coach) keeps the WhatsApp button', async () => {
    hitl(); set('coach_observe_app_only', true);
    mockState.users[ME] = row('coach', false);
    expect(await ask('observe')).toBe(true);
    expect(mockOrder).toEqual(['cta', 'buttons']);
    expect(mockButtons.mock.calls[0][1].buttons[0].id).toBe(BUTTON_ID);
  });
  test('the users row cannot be read for the second look: she keeps the button (fail safe)', async () => {
    hitl(); set('coach_observe_app_only', true);
    let reads = 0;
    const orig = mockState.users;
    mockState.users = new Proxy(orig, { get: (t, k) => { if (k === ME) { reads += 1; if (reads > 1) throw new Error('boom'); } return t[k]; } });
    await ask('observe');
    expect(mockOrder).toEqual(['cta', 'buttons']);
  });
  test('the tap on a button already in a chat still starts the WhatsApp flow (module still answers its id)', () => {
    const c = require('../../bot/shared/services/observe/coach-observe-continue');
    expect(c.continueKindOf(BUTTON_ID)).toBe('observe');
  });
});
