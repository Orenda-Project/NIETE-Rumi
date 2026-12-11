'use strict';
/**
 * bd-d2bdah — the switch for "a teacher adds her own school in the registration Flow".
 *   school_create_in_flow          true  → on for every new person (JSON true only; the string 'true' is off)
 *   school_create_in_flow_phones   ["92300…", …] → on for those phones only, while the main switch is off
 * Fail closed: an unreadable settings table is OFF. Cached 30 s (one read per TTL, even through an outage).
 */
const mockDb = { rows: [], mode: 'ok', reads: 0 };
jest.mock('../../bot/shared/config/supabase', () => ({
  from: (table) => ({
    select: () => ({
      in: (col, keys) => {
        if (table === 'app_settings') mockDb.reads += 1;
        if (mockDb.mode === 'throw') return Promise.reject(new Error('settings down'));
        return Promise.resolve({ data: mockDb.rows.filter((r) => keys.includes(r.key)), error: null });
      },
    }),
  }),
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));

const Flags = require('../../bot/shared/services/schools/school-create.flags');
const TTL = 30 * 1000;
beforeEach(() => { mockDb.rows = []; mockDb.mode = 'ok'; mockDb.reads = 0; Flags._resetCache(); });

test('absent → off for everyone', async () => {
  expect(await Flags.enabledFor('923001112233', 1000)).toBe(false);
  expect(await Flags.enabledFor(null, 1000)).toBe(false);
});

test('true → on for everyone, including a phone we do not know', async () => {
  mockDb.rows = [{ key: 'school_create_in_flow', value: true }];
  expect(await Flags.enabledFor('923001112233', 1000)).toBe(true);
  expect(await Flags.enabledFor(null, 1000)).toBe(true);
});

test("the string 'true' is off (JSON true only)", async () => {
  mockDb.rows = [{ key: 'school_create_in_flow', value: 'true' }];
  expect(await Flags.enabledFor('923001112233', 1000)).toBe(false);
});

test('a phone list turns it on for those phones only, compared as digits', async () => {
  mockDb.rows = [{ key: 'school_create_in_flow', value: false }, { key: 'school_create_in_flow_phones', value: ['+92 300 1112233', '923009998877'] }];
  expect(await Flags.enabledFor('923001112233', 1000)).toBe(true);
  expect(await Flags.enabledFor('923009998877', 1000)).toBe(true);
  expect(await Flags.enabledFor('923005550000', 1000)).toBe(false);
  expect(await Flags.enabledFor(null, 1000)).toBe(false);
});

test('a malformed phone list is off, never everyone', async () => {
  mockDb.rows = [{ key: 'school_create_in_flow_phones', value: 'all' }];
  expect(await Flags.enabledFor('923001112233', 1000)).toBe(false);
  mockDb.rows = [{ key: 'school_create_in_flow_phones', value: [] }];
  Flags._resetCache();
  expect(await Flags.enabledFor('923001112233', 1000)).toBe(false);
});

test('one read per 30 s, and an outage is off with one read per TTL', async () => {
  mockDb.rows = [{ key: 'school_create_in_flow', value: true }];
  await Flags.enabledFor('1', 0); await Flags.enabledFor('2', 10); await Flags.enabledFor('3', 20);
  expect(mockDb.reads).toBe(1);
  Flags._resetCache(); mockDb.reads = 0; mockDb.mode = 'throw';
  for (let i = 0; i < 20; i++) expect(await Flags.enabledFor('923001112233', i)).toBe(false);
  expect(mockDb.reads).toBe(1);
  await Flags.enabledFor('923001112233', TTL + 5);
  expect(mockDb.reads).toBe(2);
});

test('last good value survives an outage for one more TTL', async () => {
  mockDb.rows = [{ key: 'school_create_in_flow', value: true }];
  expect(await Flags.enabledFor('1', 0)).toBe(true);
  mockDb.mode = 'throw';
  expect(await Flags.enabledFor('1', TTL + 1)).toBe(true);
});
