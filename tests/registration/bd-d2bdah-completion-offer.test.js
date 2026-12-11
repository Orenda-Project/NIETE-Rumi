/**
 * bd-d2bdah — completion: when the Flow says she CREATED her school, one invite-link message follows the welcome; the
 * claim is checked against the database in school-invite.chat (not here). A Finish without it, or a v4 payload, sends none.
 */
const mockRedisStore = new Map();
jest.mock('../../bot/shared/services/cache/railway-redis.service', () => ({
  get: jest.fn(async (key) => {
    if (!mockRedisStore.has(key)) return null;
    const raw = mockRedisStore.get(key);
    try { return JSON.parse(raw); } catch { return raw; }
  }),
  set: jest.fn(async (key, value) => {
    mockRedisStore.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    return true;
  }),
}));

jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));
jest.mock('../../bot/shared/utils/language-cache', () => ({ setUserLanguage: jest.fn(async () => true) }));
jest.mock('../../bot/shared/config/branding', () => ({ portalUrl: () => 'https://portal.example.com' }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn(async () => ({ ok: true })),
  sendCtaUrl: jest.fn(async () => true),
}));
jest.mock('../../bot/shared/services/conversation-state.service', () => ({}));
jest.mock('../../bot/shared/services/reading/passage-generation.service', () => ({}));
jest.mock('../../bot/shared/services/reading/auto-level-orchestrator.service', () => ({}));
jest.mock('../../bot/shared/services/student-ingress-cache', () => ({ forget: jest.fn(async () => {}) }));

const mockUsers = new Map();
const mockUpdates = [];
const mockSchools = [];
let mockFailUserUpdate = false;
jest.mock('../../bot/shared/config/supabase', () => {
  const usersQuery = () => {
    const q = {
      _id: null,
      select: () => q,
      eq: (col, val) => { if (col === 'id') q._id = val; return q; },
      single: async () => ({ data: mockUsers.get(q._id) || null, error: mockUsers.has(q._id) ? null : { message: 'not found' } }),
      maybeSingle: async () => ({ data: mockUsers.get(q._id) || null, error: null }),
    };
    return q;
  };
  const schoolsQuery = () => {
    const filters = [];
    const run = async () => {
      let rows = mockSchools.slice();
      for (const [col, val] of filters) rows = rows.filter((r) => String(r[col]) === String(val));
      return rows;
    };
    const q = {
      select: () => q,
      eq: (col, val) => { filters.push([col, val]); return q; },
      maybeSingle: async () => ({ data: (await run())[0] || null, error: null }),
      then: (resolve, reject) => run().then((data) => resolve({ data, error: null }), reject),
    };
    return q;
  };
  return {
    from: jest.fn((table) => {
      if (table === 'schools') return schoolsQuery();
      const q = usersQuery();
      q.update = (cols) => ({
        eq: async (col, val) => {
          if (mockFailUserUpdate) return { data: null, error: { message: 'value too long for type character varying(100)' } };
          mockUpdates.push({ table, cols, id: val });
          if (table === 'users') mockUsers.set(val, { ...(mockUsers.get(val) || {}), ...cols });
          return { data: null, error: null };
        },
      });
      return q;
    }),
  };
});

const mockChat = { offerIfCreator: jest.fn(async () => true) };
jest.mock('../../bot/shared/services/schools/school-invite.chat', () => ({ offerIfCreator: (...a) => mockChat.offerIfCreator(...a) }));

const UID = '11111111-1111-4111-8111-111111111111';
const TOKEN = `${UID}:registration:1760000000000`;
const payload = (fields) => ({ interactive: { nfm_reply: { response_json: JSON.stringify(fields) } } });
const handler = () => require('../../bot/shared/handlers/flow-response.handler');

beforeEach(() => {
  mockRedisStore.clear(); mockUsers.clear(); mockUpdates.length = 0; mockSchools.length = 0; mockFailUserUpdate = false;
  mockUsers.set(UID, { id: UID, name: null, role: 'teacher', preferred_language: 'en', language_locked: false, school_id: null, organization: null });
  jest.clearAllMocks();
});

test('a v5/v7 completion naming a created school offers the invite, after the welcome, with her number and language', async () => {
  await handler().handleRegistrationFlow(payload({ registration_action: 'complete', flow_token: TOKEN, full_name: 'Ayesha', language: 'ur', school_linked: 'yes', created_school_id: 'sch-1' }), '923001234567', UID);
  expect(mockChat.offerIfCreator).toHaveBeenCalledWith({ userId: UID, phone: '923001234567', language: 'ur', claimedSchoolId: 'sch-1' });
});

test('no created_school_id → no offer; a v4 payload → no offer', async () => {
  await handler().handleRegistrationFlow(payload({ registration_action: 'complete', flow_token: TOKEN, full_name: 'Ayesha', language: 'en', school_linked: 'yes' }), '923001234567', UID);
  await handler().handleRegistrationFlow(payload({ full_name: 'Ayesha', country: 'PK', created_school_id: 'sch-1' }), '923001234567', UID);
  expect(mockChat.offerIfCreator).not.toHaveBeenCalled();
});

test('a failing offer never fails her registration', async () => {
  mockChat.offerIfCreator.mockImplementation(async () => { throw new Error('boom'); });
  const ok = await handler().handleRegistrationFlow(payload({ registration_action: 'complete', flow_token: TOKEN, full_name: 'Ayesha', language: 'en', school_linked: 'yes', created_school_id: 'sch-1' }), '923001234567', UID);
  expect(ok).toBe(true);
});
