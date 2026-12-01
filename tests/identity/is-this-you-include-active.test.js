'use strict';
/**
 * bd-apnnh2.28.2 (harness copied from is-this-you.offer.test.js): with the setting
 * registration_is_this_you_include_active on, an account in use (a message or portal sign-in in the last 30 days) is
 * asked about too, as state "active"; a Yes about it goes to a person at Finish (record_active), never a claim.
 * Operator, 30 Nov 2026: a teacher with an account in use makes a second one on a new number within 30 days.
 * The setting reads like registration_is_this_you_enabled: true or "true" for everyone, a JSON list of users.id for
 * testers; absent, false, junk or a failed read = off, which is exactly today's behaviour.
 *
 * Original header:
 * "Is this you?" (bd-apnnh2.6, plan sections 2.2 to 2.4 and 5.3): who is asked, at "Pick your school".
 *
 * offer() looks for ONE other live account at the picked school with her normalised name, and asks about it only when
 * that account is unused (state "unused") or silent for over 30 days (state "silent"). It reads only, never throws,
 * and logs `registration.is_this_you` with keyed references: never a phone number, a name or a raw id. With the switch
 * off it reads no account and logs nothing, so the feature costs nothing until it is turned on.
 *
 * Only the edges are doubled: the database (an in-memory table fake), Redis and the file logger. The structured event
 * logger is real, spied.
 */
const { recordingDb } = require('./helpers/recording-db');

let mockDb;
const mockReads = [];
jest.mock('../../bot/shared/config/supabase', () => ({
  from: (name) => { mockReads.push(name); return mockDb.client.from(name); },
}));
const mockRedis = { up: true, allowed: true };
jest.mock('../../bot/shared/services/cache/railway-redis.service', () => ({
  isAvailable: () => mockRedis.up,
  checkRateLimit: jest.fn(async () => ({ allowed: mockRedis.allowed })),
  acquireLock: jest.fn(async () => true),
  releaseLock: jest.fn(async () => true),
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));

const StructuredLogger = require('../../bot/shared/utils/structured-logger');
const ItU = require('../../bot/shared/services/identity/is-this-you');

const fx = (n) => `92000${String(n).padStart(7, '0')}`;            // synthetic, never a real mobile
const HER = 'b0000000-0000-4000-8000-000000000001';
const REC = 'b0000000-0000-4000-8000-000000000002';
const REC2 = 'b0000000-0000-4000-8000-000000000003';
const OTHER = 'b0000000-0000-4000-8000-000000000009';
const SCHOOL = 'aaaaaaaa-0000-4000-8000-000000000003';
const DAY = 24 * 60 * 60 * 1000;
const ago = (ms) => new Date(Date.now() - ms).toISOString();

const her = (o = {}) => ({
  id: HER, phone_number: fx(1), name: null, role: 'teacher', school_id: null, is_test_user: false, deleted_at: null,
  deleted_by: null, registration_completed: false, created_at: ago(60 * 1000), first_message_at: ago(58 * 1000), ...o,
});
const record = (o = {}) => ({
  id: REC, phone_number: fx(247), name: 'AYESHA SIDDIQA', role: 'teacher', school_id: SCHOOL, is_test_user: false,
  deleted_at: null, registration_completed: false, first_message_at: null, last_message_at: null, portal_last_login: null, ...o,
});
const world = ({ users, chats = [], plans = [], active, ...o }) => {
  const flag = 'flag' in o ? o.flag : true;               // flag: undefined means no row at all (the default: off)
  const settings = flag === undefined ? [] : [{ key: 'registration_is_this_you_enabled', value: flag }];
  if (active !== undefined) settings.push({ key: 'registration_is_this_you_include_active', value: active });
  mockDb = recordingDb({ users, app_settings: settings, chat_sessions: chats, lesson_plans: plans });
};
const ask = (fullName = 'Ayesha Siddiqa') => ItU.offer({ userId: HER, schoolId: SCHOOL, fullName });
const events = () => StructuredLogger.logEvent.mock.calls.filter(([name]) => name === 'registration.is_this_you');

beforeEach(() => {
  mockReads.length = 0;
  mockRedis.up = true;
  mockRedis.allowed = true;
  jest.spyOn(StructuredLogger, 'logEvent');
});
afterEach(() => jest.restoreAllMocks());

const inUse = (o = {}) => record({ first_message_at: ago(40 * DAY), last_message_at: ago(3 * DAY), ...o });

test('IA1: no include-active setting (today): an account in use is not asked (active)', async () => {
  world({ users: [her(), inUse()] });
  await expect(ask()).resolves.toMatchObject({ ask: false, why: 'active' });
});

test.each([[false], ['false'], ['junk'], [0], [null]])('IA2: include-active %p is off: not asked (active)', async (value) => {
  world({ users: [her(), inUse()], active: value });
  await expect(ask()).resolves.toMatchObject({ ask: false, why: 'active' });
});

test.each([[true], ['true']])('IA3: include-active %p: an account that messaged 3 days ago is asked about, state active', async (value) => {
  world({ users: [her(), inUse()], active: value });
  await expect(ask()).resolves.toEqual({ ask: true, why: null, state: 'active', candidate: { id: REC, last2: '47' } });
  const [[, ev]] = events();
  expect(ev).toMatchObject({ step: 'offer', outcome: 'asked', why: null, state: 'active' });
});

test('IA3: a portal sign-in 3 days ago counts as in use, and is asked about too', async () => {
  world({ users: [her(), record({ portal_last_login: ago(3 * DAY) })], active: true });
  await expect(ask()).resolves.toMatchObject({ ask: true, state: 'active' });
});

test('IA4: testers: a JSON list naming her turns it on for her only', async () => {
  world({ users: [her(), inUse()], active: JSON.stringify([HER]) });
  await expect(ask()).resolves.toMatchObject({ ask: true, state: 'active' });
  world({ users: [her(), inUse()], active: JSON.stringify([OTHER]) });
  await expect(ask()).resolves.toMatchObject({ ask: false, why: 'active' });
});

test('IA5: include-active on but "Is this you?" itself off: nothing is asked, read or logged', async () => {
  world({ users: [her(), inUse()], flag: false, active: true });
  await expect(ask()).resolves.toEqual({ ask: false, why: 'flag_off' });
  expect(events()).toHaveLength(0);
});

test('IA6: every other rule still holds: already registered, two with her name, the daily limit', async () => {
  world({ users: [her({ registration_completed: true }), inUse()], active: true });
  await expect(ask()).resolves.toMatchObject({ ask: false, why: 'already_registered' });
  world({ users: [her(), inUse(), inUse({ id: REC2, phone_number: fx(355) })], active: true });
  await expect(ask()).resolves.toMatchObject({ ask: false, why: 'several' });
  world({ users: [her(), inUse()], active: true });
  mockRedis.allowed = false;
  await expect(ask()).resolves.toMatchObject({ ask: false, why: 'rate_limited' });
});

test('IA7: a quiet account keeps its state with the setting on: unused, or silent', async () => {
  world({ users: [her(), record()], active: true });
  await expect(ask()).resolves.toMatchObject({ ask: true, state: 'unused' });
  world({ users: [her(), record({ first_message_at: ago(90 * DAY), last_message_at: ago(45 * DAY) })], active: true });
  await expect(ask()).resolves.toMatchObject({ ask: true, state: 'silent' });
});

test('IA8: the setting is read only when the account is in use: a quiet account costs no extra read', async () => {
  world({ users: [her(), record()], active: true });
  await ask();
  const settingsReads = mockReads.filter((t) => t === 'app_settings').length;
  world({ users: [her(), inUse()], active: true });
  mockReads.length = 0;
  await ask();
  expect(mockReads.filter((t) => t === 'app_settings').length).toBe(settingsReads + 1);
});
