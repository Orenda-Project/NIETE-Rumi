'use strict';
/**
 * bd-apnnh2.28.2 (harness copied from n3-is-this-you-endpoint.test.js): with registration_is_this_you_include_active
 * on, an account in use is asked about with the check wording, and a Yes about it goes to a person at Finish
 * (record_active): nothing moves, one review row. Original header follows.
 *
 * "Is this you?" through the registration Flow endpoint (plan N3, sections 2, 5.4 and 6).
 *
 * A v6 form sends form_rev "6" from Pick your school, IS_THIS_YOU and TEACHING. After Pick your school the endpoint asks
 * about ONE other live account with her name at that school (when it is unused or silent); the answer is stored and
 * acted on at Finish, in the request that completes her sign-up:
 *   Yes on an unused import, on a Meta-verified request: her number moves onto that account, her new empty account is
 *   retired, and the rest of the sign-up writes to the claimed account (identity "claimed").
 *   Any other Yes, and every Not sure: nothing moves, one review row (identity "review").
 *   No: nothing (identity "none").
 * v5.1 forms (no form_rev) and a switch that is off behave exactly as today.
 *
 * Beyond the plan, pinned here: a move that stops after her new account was retired puts that account back, so she
 * is never left with no account on her number; and a repeated Finish after the claim writes to the claimed account,
 * never to the retired one.
 *
 * Only the edges are doubled: the database (an in-memory table fake that records every write), Redis, WhatsApp, the
 * language cache and the file logger. The structured event logger is real.
 */
const { recordingDb } = require('../identity/helpers/recording-db');

const mockRedisStore = new Map();
const mockLocks = new Map();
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
  isAvailable: () => true,
  checkRateLimit: jest.fn(async () => ({ allowed: true })),
  acquireLock: jest.fn(async (key, id) => { if (mockLocks.has(key)) return false; mockLocks.set(key, id); return true; }),
  releaseLock: jest.fn(async (key, id) => { if (mockLocks.get(key) === id) mockLocks.delete(key); return true; }),
}));
let mockDb;
jest.mock('../../bot/shared/config/supabase', () => ({ from: (name) => mockDb.client.from(name), rpc: async () => ({ data: null, error: null }) }));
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

const ep = require('../../bot/shared/routes/registration-endpoint');
const SchoolSearch = require('../../bot/shared/services/schools/school-search.service');
const ItU = require('../../bot/shared/services/identity/is-this-you');

const fx = (n) => `92000${String(n).padStart(7, '0')}`;            // synthetic, never a real mobile
const HER = 'b0000000-0000-4000-8000-000000000001';
const REC = 'b0000000-0000-4000-8000-000000000002';
const SCHOOL = { id: 'aaaaaaaa-0000-4000-8000-000000000003', name: 'IMSG(I-X) G-9/1', region: 'Urban-II', emis: '424', is_probable_test: false };
const TOKEN = `${HER}:registration:1763600000000`;
const DAY = 24 * 60 * 60 * 1000;
const ago = (ms) => new Date(Date.now() - ms).toISOString();

const her = (o = {}) => ({
  id: HER, phone_number: fx(1), name: 'Ayesha Siddiqa', role: 'teacher', school_id: null, organization: null,
  registration_completed: false, created_at: ago(60 * 1000), first_message_at: ago(58 * 1000), is_test_user: false,
  deleted_at: null, deleted_by: null, preferred_language: null, language_locked: false, grades_taught: null, subjects_taught: null, ...o,
});
const record = (o = {}) => ({
  id: REC, phone_number: fx(247), name: 'AYESHA SIDDIQA', role: 'teacher', school_id: SCHOOL.id, organization: 'niete',
  registration_completed: false, first_message_at: null, last_message_at: null, portal_last_login: null, is_test_user: false,
  deleted_at: null, ...o,
});
function world({ users = [her(), record()], flag = true, active, ...tables } = {}) {
  const settings = [{ key: 'registration_is_this_you_enabled', value: flag }];
  if (active !== undefined) settings.push({ key: 'registration_is_this_you_include_active', value: active });
  mockDb = recordingDb({
    users, schools: [SCHOOL], app_settings: settings,
    chat_sessions: [], lesson_plans: [], training_certificates: [], training_assessment_attempts: [],
    teacher_training_progress: [], coaching_sessions: [], observation_schedules: [], leader_roster_audit: [], ...tables,
  });
  return mockDb;
}
const row = (id) => mockDb.tables.users.find((r) => r.id === id);
const audits = (action) => mockDb.tables.leader_roster_audit.filter((r) => !action || r.action === action);
const usersWritesTo = (id) => mockDb.writes.filter((w) => w.table === 'users' && w.op === 'update'
  && w.where.some(([k, c, v]) => k === 'eq' && c === 'id' && v === id));

const pick = (formRev = '6') => ep.handleRegistrationDataExchange(HER, 'SCHOOL_PICK',
  { school_id: SCHOOL.id, ...(formRev ? { form_rev: formRev } : {}) }, TOKEN);
const answer = (a) => ep.handleRegistrationDataExchange(HER, 'IS_THIS_YOU', { is_this_you: a, form_rev: '6' }, TOKEN);
const finish = ({ signatureOk = true, formRev = '6' } = {}) => ep.handleRegistrationDataExchange(HER, 'TEACHING',
  { grade: ['grade_3'], subjects: [], ...(formRev ? { form_rev: formRev } : {}) }, TOKEN, { signatureOk });
const identity = (res) => res.data.extension_message_response.params.identity;
const inUse = (o = {}) => record({ first_message_at: ago(40 * DAY), last_message_at: ago(3 * DAY), ...o });
const stashed = () => [...mockRedisStore.values()].map((v) => { try { return JSON.parse(v); } catch { return null; } }).find((v) => v && v.itu);

beforeEach(() => {
  mockRedisStore.clear();
  mockLocks.clear();
  SchoolSearch._resetCache();
  mockRedisStore.set(`reg_flow:${TOKEN}`, JSON.stringify({ v: 5, full_name: 'Ayesha Siddiqa', language: 'en', role: 'teacher' }));
});
afterEach(() => jest.restoreAllMocks());

test('EA1: without the setting (today), an account in use is not asked about: Pick your school goes on to Teaching', async () => {
  world({ users: [her(), inUse()] });
  const res = await pick();
  expect(res.screen).toBe('TEACHING');
});

test('EA2: with the setting, an account in use is asked about with the check wording', async () => {
  world({ users: [her(), inUse()], active: true });
  const res = await pick();
  expect(res.screen).toBe('IS_THIS_YOU');
  expect(res.data.t_body).toMatch(/If it is, I’ll ask for it to be linked to this number\.$/);
  expect(stashed().itu).toMatchObject({ candidateId: REC, state: 'active' });
});

test('EA3: a never-used account keeps today\'s wording with the setting on', async () => {
  world({ users: [her(), record()], active: true });
  const res = await pick();
  expect(res.screen).toBe('IS_THIS_YOU');
  expect(res.data.t_body).toMatch(/If it is, I’ll link it to this number\.$/);
});

test('EA2b: in Urdu, an account in use is asked about with the Urdu check wording, never the link promise', async () => {
  mockRedisStore.set(`reg_flow:${TOKEN}`, JSON.stringify({ v: 5, full_name: 'Ayesha Siddiqa', language: 'ur', role: 'teacher' }));
  world({ users: [her({ preferred_language: 'ur' }), inUse()], active: true });
  const res = await pick();
  expect(res.screen).toBe('IS_THIS_YOU');
  expect(res.data.t_body).toContain('جوڑنے کی درخواست کروں گی');
  expect(res.data.t_body).not.toContain('جوڑ دوں گی');
});

// bd-apnnh2.28.4: a Yes claims only a never-used account. A used one that has gone quiet (silent) goes to a person at
// Finish (record_used), so its question asks for a check too; only an unused account keeps the promise to link.
const silent = (o = {}) => record({ first_message_at: ago(90 * DAY), last_message_at: ago(45 * DAY), ...o });

test('EA3b: a silent account (last message 45 days ago) is asked about with the check wording, never the link promise', async () => {
  world({ users: [her(), silent()], active: true });
  const res = await pick();
  expect(res.screen).toBe('IS_THIS_YOU');
  expect(res.data.t_body).toMatch(/If it is, I’ll ask for it to be linked to this number\.$/);
  expect(res.data.t_body).not.toContain('I’ll link it');
});

test('EA3c: without the include-active setting (today), a silent account is still asked about, with the check wording', async () => {
  world({ users: [her(), silent()] });
  const res = await pick();
  expect(res.screen).toBe('IS_THIS_YOU');
  expect(res.data.t_body).toMatch(/made with a number ending in .*47.*\. Is it yours\? If it is, I’ll ask for it to be linked to this number\.$/);
  expect(stashed().itu).toMatchObject({ candidateId: REC, state: 'silent' });
});

test('EA3d: in Urdu, a silent account is asked about with the Urdu check wording, never the link promise', async () => {
  mockRedisStore.set(`reg_flow:${TOKEN}`, JSON.stringify({ v: 5, full_name: 'Ayesha Siddiqa', language: 'ur', role: 'teacher' }));
  world({ users: [her({ preferred_language: 'ur' }), silent()] });
  const res = await pick();
  expect(res.screen).toBe('IS_THIS_YOU');
  expect(res.data.t_body).toContain('جوڑنے کی درخواست کروں گی');
  expect(res.data.t_body).not.toContain('جوڑ دوں گی');
});

test('EA3e: an account used only through lesson plans (no message ever) is silent: the check wording', async () => {
  world({ users: [her(), record()], lesson_plans: [{ id: 'lp-1', user_id: REC }] });
  const res = await pick();
  expect(res.screen).toBe('IS_THIS_YOU');
  expect(res.data.t_body).toMatch(/If it is, I’ll ask for it to be linked to this number\.$/);
  expect(stashed().itu).toMatchObject({ state: 'silent' });
});

test('EA3f: a silent account whose number has fewer than ten digits: the check wording without digits', async () => {
  world({ users: [her(), silent({ phone_number: '4471' })] });
  const res = await pick();
  expect(res.screen).toBe('IS_THIS_YOU');
  expect(res.data.t_body).toMatch(/^There’s already an account for .*Ayesha.* at .+\. Is it yours\? If it is, I’ll ask for it to be linked to this number\.$/);
  expect(res.data.t_body).not.toMatch(/ending in/);
});

test.each([[undefined], [null], ['record_admin']])('EA3g: an offer with a state it does not know (%p: an older form, a future state) never promises a link', async (state) => {
  world({ users: [her(), record()] });
  jest.spyOn(ItU, 'offer').mockResolvedValue({ ask: true, why: null, state, candidate: { id: REC, last2: '47' } });
  const res = await pick();
  expect(res.screen).toBe('IS_THIS_YOU');
  expect(res.data.t_body).toMatch(/If it is, I’ll ask for it to be linked to this number\.$/);
});

test('EA3i: in Urdu, a never-used account keeps the Urdu promise to link', async () => {
  mockRedisStore.set(`reg_flow:${TOKEN}`, JSON.stringify({ v: 5, full_name: 'Ayesha Siddiqa', language: 'ur', role: 'teacher' }));
  world({ users: [her({ preferred_language: 'ur' }), record()] });
  const res = await pick();
  expect(res.screen).toBe('IS_THIS_YOU');
  expect(res.data.t_body).toContain('جوڑ دوں گی');
  expect(res.data.t_body).not.toContain('جوڑنے کی درخواست کروں گی');
});

test('EA3j: a never-used account whose number has fewer than ten digits keeps the promise to link, without digits', async () => {
  world({ users: [her(), record({ phone_number: '4471' })] });
  const res = await pick();
  expect(res.screen).toBe('IS_THIS_YOU');
  expect(res.data.t_body).toMatch(/^There’s already an account for .*Ayesha.* at .+\. Is it yours\? If it is, I’ll link it to this number\.$/);
});

test('EA3h: Yes about a silent account: Finish sends it to a person (record_used), and nothing moves', async () => {
  world({ users: [her(), silent()] });
  await pick();
  await answer('yes');
  const res = await finish();
  expect(identity(res)).toBe('review');
  expect(row(REC).phone_number).toBe(fx(247));
  expect(row(HER).phone_number).toBe(fx(1));
  const [esc] = audits('edit_phone_escalated');
  expect(esc && esc.detail).toMatchObject({ via: 'registration_claim', reason: 'record_used' });
});

test('EA4: Yes about an account in use: Finish sends it to a person (record_active), and nothing moves', async () => {
  world({ users: [her(), inUse()], active: true });
  await pick();
  await answer('yes');
  const res = await finish();
  expect(identity(res)).toBe('review');
  expect(row(REC).phone_number).toBe(fx(247));
  expect(row(HER).phone_number).toBe(fx(1));
  const [esc] = audits('edit_phone_escalated');
  expect(esc && esc.detail).toMatchObject({ via: 'registration_claim', reason: 'record_active' });
});

test('EA5: Not sure about an account in use: a person checks it; No: nothing at all', async () => {
  world({ users: [her(), inUse()], active: true });
  await pick();
  await answer('not_sure');
  expect(identity(await finish())).toBe('review');
  mockRedisStore.clear();
  mockRedisStore.set(`reg_flow:${TOKEN}`, JSON.stringify({ v: 5, full_name: 'Ayesha Siddiqa', language: 'en', role: 'teacher' }));
  SchoolSearch._resetCache();
  world({ users: [her(), inUse()], active: true });
  await pick();
  await answer('no');
  expect(identity(await finish())).toBe('none');
  expect(audits('edit_phone_escalated')).toHaveLength(0);
});
