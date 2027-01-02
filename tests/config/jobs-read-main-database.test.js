'use strict';
/**
 * A server with one database and no read copy (bot/shared/config/supabase-replica-only.js, readerFor). The scheduled
 * jobs that read only a read copy are off there, until app_settings jobs_read_main_database lists a job by its own
 * settings key; then that job, and no other, reads the server's own database.
 *   - no row, a malformed value, a failed read or another job's name → off, as before;
 *   - a read copy, when there is one, always wins: the row is not read, and a copy that fails its check is refused;
 *   - taken off the list → off at the next tick;
 *   - both jobs through run(): the nightly answer-key check and the teacher activity count.
 * Faked at the network edge: createClient gives a fake database by address, Redis is a map.
 */
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn(), logInfo: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({
  logEvent: jest.fn(),
  generateCorrelationId: () => 'corr-test',
  runWithCorrelation: (_id, fn) => fn(),
  getCurrentCorrelationId: () => null,
}));
const mockDatabases = {};
const mockCreated = [];
jest.mock('@supabase/supabase-js', () => ({ createClient: (url) => { mockCreated.push(url); return mockDatabases[url]; } }));

const MAIN = 'https://example-main.test';
const COPY = 'https://example-copy.test';
const LIST = 'jobs_read_main_database';
const KEYS_JOB = 'quiz_key_review_job';
const ACTIVITY_JOB = 'teacher_activity_slots';
const ONE_SERVER = { SUPABASE_URL: MAIN, SUPABASE_SERVICE_ROLE_KEY: 'k', RAILWAY_ENVIRONMENT_NAME: 'production' };
const ENV = ['NIETE_SUPABASE_REPLICA_URL', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'RAILWAY_ENVIRONMENT_NAME'];
const TEACHER = '00000000-0000-4000-8000-000000000001';
const QUESTION = '00000000-0000-4000-8000-000000000002';

/** A database: its app_settings rows, whether it is a read copy, and every call it answered, in order. */
function database({ settings = {}, isCopy = false, failSettings = false } = {}) {
  const calls = [];
  const rpcs = {
    db_is_replica: () => isCopy,
    quiz_key_answer_counts: (args, q) => (q.after ? [] : [{ question_id: QUESTION, correct_option: 'C', option_a: 'x', option_b: 'y', option_c: 'z',
      option_d: null, media: {}, counts: { A: 16, B: 2, C: 7 }, answers_n: 25 }]),
    teacher_activity_teachers: () => [{ id: TEACHER, name: 'Test Teacherwala', school: 'Test School', region: 'Sihala', source: 'direct', level: ['PRIMARY'] }],
    teacher_activity_batch: () => [],
  };
  return {
    settings,
    calls,
    inserted: [],
    from(table) {
      const db = this;
      const q = { key: null, rows: null };
      const b = {
        select: () => b, in: () => b, order: () => b,
        eq: (_c, v) => { q.key = v; return b; },
        insert: (rows) => { q.rows = rows; return b; },
        maybeSingle: async () => {
          calls.push([table, q.key]);
          if (failSettings) return { data: null, error: { message: 'connection reset' } };
          return { data: q.key in settings ? { value: settings[q.key] } : null, error: null };
        },
        then: (res, rej) => {
          if (q.rows) { db.inserted.push(...q.rows); calls.push([table, 'insert']); } else calls.push([table, 'read']);
          return Promise.resolve({ data: [], error: null }).then(res, rej);
        },
      };
      return b;
    },
    rpc(name, args, opts) {
      calls.push([name]);
      const q = { after: null };
      const answer = () => (opts && opts.get === true ? { data: rpcs[name](args, q), error: null } : { data: null, error: { message: 'POST refused' } });
      const b = { gt: (_c, v) => { q.after = v; return b; }, order: () => b, limit: () => b, then: (res, rej) => Promise.resolve(answer()).then(res, rej) };
      return b;
    },
  };
}

/** The modules as a worker on that server loads them: fresh, with that server's settings in the environment for the
 *  whole test (the jobs load the read-copy module when they run, not when they are required). */
function onServer(env, databases) {
  Object.assign(mockDatabases, databases);
  for (const k of ENV) delete process.env[k];
  Object.assign(process.env, env);
  jest.resetModules();
  return {
    only: require('../../bot/shared/config/supabase-replica-only'),
    keys: require('../../bot/shared/services/quiz/quiz-key-review.service'),
    activity: require('../../bot/shared/services/teacher-activity/teacher-activity-run.service'),
  };
}

function fakeRedis() {
  const m = new Map();
  return { m, isAvailable: () => true, async setNX(k, v) { if (!m.has(k)) m.set(k, v); return true; },
    async get(k) { return m.has(k) ? m.get(k) : null; }, async set(k, v) { m.set(k, v); return true; } };
}

const before = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
beforeEach(() => { mockCreated.length = 0; for (const k of Object.keys(mockDatabases)) delete mockDatabases[k]; });
afterEach(() => { for (const k of ENV) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; } });

describe('readerFor: one database, no read copy', () => {
  test('the list names the job → the server\'s own database, and it passes the check without being asked', async () => {
    const main = database({ settings: { [LIST]: [KEYS_JOB] } });
    const { only } = onServer(ONE_SERVER, { [MAIN]: main });
    const reader = await only.readerFor(KEYS_JOB);
    expect(reader).toBe(main);
    await expect(only.checkReplica(reader)).resolves.toEqual({ ok: true, tier: 'main_database' });
    expect(main.calls).toEqual([['app_settings', LIST]]);
  });

  test('another job\'s name opens nothing for this one', async () => {
    const { only } = onServer(ONE_SERVER, { [MAIN]: database({ settings: { [LIST]: [KEYS_JOB] } }) });
    await expect(only.readerFor(ACTIVITY_JOB)).resolves.toBeNull();
  });

  test.each([
    ['no row', {}],
    ['an empty list', { [LIST]: [] }],
    ['true', { [LIST]: true }],
    ['the bare name', { [LIST]: KEYS_JOB }],
    ['a map', { [LIST]: { [KEYS_JOB]: true } }],
    ['a star', { [LIST]: ['*'] }],
    ['null', { [LIST]: null }],
  ])('%s → off', async (_, settings) => {
    const { only } = onServer(ONE_SERVER, { [MAIN]: database({ settings }) });
    await expect(only.readerFor(KEYS_JOB)).resolves.toBeNull();
  });

  test('the list cannot be read → off, and no error gets out', async () => {
    const failing = onServer(ONE_SERVER, { [MAIN]: database({ settings: { [LIST]: [KEYS_JOB] }, failSettings: true }) });
    await expect(failing.only.readerFor(KEYS_JOB)).resolves.toBeNull();
    const throwing = onServer(ONE_SERVER, { [MAIN]: { from: () => { throw new Error('ECONNRESET'); } } });
    await expect(throwing.only.readerFor(KEYS_JOB)).resolves.toBeNull();
  });

  test('taken off the list → off at the next tick', async () => {
    const main = database({ settings: { [LIST]: [KEYS_JOB] } });
    const { only } = onServer(ONE_SERVER, { [MAIN]: main });
    await expect(only.readerFor(KEYS_JOB)).resolves.toBe(main);
    main.settings[LIST] = [];
    await expect(only.readerFor(KEYS_JOB)).resolves.toBeNull();
    expect(mockCreated).toEqual([MAIN]); // one connection, however many ticks
  });

  test.each([
    ['no address of its own', { SUPABASE_SERVICE_ROLE_KEY: 'k' }],
    ['no key', { SUPABASE_URL: MAIN }],
    ['a read copy but no key', { SUPABASE_URL: MAIN, NIETE_SUPABASE_REPLICA_URL: COPY }],
  ])('%s → off, and no client is made', async (_, env) => {
    const { only } = onServer(env, {});
    await expect(only.readerFor(KEYS_JOB)).resolves.toBeNull();
    expect(mockCreated).toEqual([]);
  });
});

describe('readerFor: a read copy wins', () => {
  test('the copy is used and the list is never read', async () => {
    const main = database({ settings: { [LIST]: [KEYS_JOB] } });
    const copy = database({ isCopy: true });
    const { only } = onServer({ ...ONE_SERVER, NIETE_SUPABASE_REPLICA_URL: COPY }, { [MAIN]: main, [COPY]: copy });
    const reader = await only.readerFor(KEYS_JOB);
    expect(reader).toBe(copy);
    await expect(only.checkReplica(reader)).resolves.toEqual({ ok: true });
    expect(main.calls).toEqual([]);
  });

  test('an address that is not a read copy is refused, whatever the list says', async () => {
    const wrong = database({ settings: { [LIST]: [KEYS_JOB] }, isCopy: false });
    const { only } = onServer({ ...ONE_SERVER, NIETE_SUPABASE_REPLICA_URL: COPY }, { [COPY]: wrong });
    await expect(only.checkReplica(await only.readerFor(KEYS_JOB))).resolves.toEqual({ ok: false, reason: 'not_replica' });
  });

  test('a test site reads its own database as before, list or no list', async () => {
    const own = database();
    const { only } = onServer({ ...ONE_SERVER, RAILWAY_ENVIRONMENT_NAME: 'sandbox' }, { [MAIN]: own });
    await expect(only.checkReplica(await only.readerFor(KEYS_JOB))).resolves.toEqual({ ok: true, tier: 'test_site' });
    expect(own.calls).toEqual([]);
  });
});

describe('the two jobs on a server with one database', () => {
  const NIGHT = new Date('2027-01-02T21:10:00Z'); // 02:10 in Pakistan
  const KEYS_ON = { [KEYS_JOB]: { at: '02:00' } };
  const ACTIVITY_ON = { [ACTIVITY_JOB]: { night: '01:30' } };

  test('answer-key check: not listed → off, and nothing but the list is read', async () => {
    const main = database({ settings: KEYS_ON });
    const { keys } = onServer(ONE_SERVER, { [MAIN]: main });
    await expect(keys.run({ now: NIGHT, redis: fakeRedis(), writer: () => main })).resolves.toEqual({ outcome: 'off', reason: 'no_replica' });
    expect(main.calls).toEqual([['app_settings', LIST]]);
  });

  test('answer-key check: listed → it runs and puts the suspect question in the review queue', async () => {
    const main = database({ settings: { ...KEYS_ON, [LIST]: [KEYS_JOB] } });
    const { keys } = onServer(ONE_SERVER, { [MAIN]: main });
    await expect(keys.run({ now: NIGHT, redis: fakeRedis(), writer: () => main })).resolves.toMatchObject({ outcome: 'ran', scanned: 1, n_total: 1, n_new: 1 });
    expect(main.inserted.map((r) => r.question_id)).toEqual([QUESTION]);
  });

  test('teacher activity: not listed → off, and nothing but the list is read', async () => {
    const main = database({ settings: ACTIVITY_ON });
    const { activity } = onServer(ONE_SERVER, { [MAIN]: main });
    await expect(activity.run({ now: NIGHT, redis: fakeRedis(), sleep: async () => {} })).resolves.toEqual({ outcome: 'off', reason: 'no_replica' });
    expect(main.calls).toEqual([['app_settings', LIST]]);
  });

  test('teacher activity: listed → it counts', async () => {
    const main = database({ settings: { ...ACTIVITY_ON, [LIST]: [ACTIVITY_JOB] } });
    const { activity } = onServer(ONE_SERVER, { [MAIN]: main });
    await expect(activity.run({ now: NIGHT, redis: fakeRedis(), sleep: async () => {} })).resolves.toMatchObject({ outcome: 'ran', slot: 'night', teachers: 1, batches: 1 });
    expect(main.calls.map(([name]) => name)).toContain('teacher_activity_batch');
  });
});
