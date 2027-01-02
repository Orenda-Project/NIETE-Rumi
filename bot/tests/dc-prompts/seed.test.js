'use strict';
/**
 * q484 — the seed: v1 of every prompt is a byte-for-byte copy of the code prompt, checked against the goldens before it
 * writes and again from the database after; it is idempotent, never moves a label an operator moved, and never touches prod.
 */
const { spawnSync } = require('child_process');
const path = require('path');
const { tableDouble } = require('../helpers/table-double');

let mockDb;
jest.mock('../../shared/config/supabase', () => ({ from: (...a) => mockDb.from(...a) }));
jest.mock('../../shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));

const { seed, seedSet, checkAgainstGoldens } = require('../../shared/services/prompts/dc-seed');
const store = require('../../shared/services/prompts/prompt-store');
const v6 = require('../../shared/services/coaching/frameworks/fico17-v6-framework');
const { CASES } = require('./fixtures');

const fresh = () => { mockDb = tableDouble({ prompt_versions: [], prompt_labels: [], app_settings: [] }); return mockDb; };
beforeEach(() => { store._resetCache(); });
const N = seedSet().length; // 9 prompts; 8 on a branch without the observer-notes scorer (staging)
const CASE_COUNT = Object.keys(CASES).length;

test('the code prompts equal every golden: every case over every prompt', () => {
  const set = seedSet();
  expect(set).toHaveLength(N);
  const out = checkAgainstGoldens(Object.fromEntries(set.map((s) => [s.key, s.body])));
  expect(out).toEqual({ ok: true, checked: Object.keys(CASES).length, mismatches: [] });
});

test('a stored body that differs by one byte is caught, naming the case', () => {
  const bodies = Object.fromEntries(seedSet().map((s) => [s.key, s.body]));
  const out = checkAgainstGoldens({ ...bodies, 'dc.focus.voice': `${bodies['dc.focus.voice']} ` });
  expect(out.ok).toBe(false);
  expect(out.mismatches[0]).toMatchObject({ key: 'dc.focus.voice' });
  expect(checkAgainstGoldens({ ...bodies, 'dc.v6.dc11': undefined }).ok).toBe(false); // a missing prompt too
});

describe('seed', () => {
  test('a dry run writes nothing and says what it would do', async () => {
    const db = fresh();
    const out = await seed({ apply: false });
    expect(out.applied).toBe(false);
    expect(out.report.every((r) => r.action === 'would insert')).toBe(true);
    expect(db.tables.prompt_versions).toHaveLength(0);
    expect(db.writes).toHaveLength(0);
  });

  test('apply stores v1 of all nine, labels each production, and re-checks the database render', async () => {
    const db = fresh();
    const out = await seed({ apply: true });
    expect(db.tables.prompt_versions).toHaveLength(N);
    expect(db.tables.prompt_versions.every((v) => v.version === 1 && v.created_by === 'seed-dc-prompts')).toBe(true);
    expect(db.tables.prompt_labels.map((l) => [l.label, l.version])).toEqual(Array(N).fill(['production', 1]));
    expect(out.goldens).toEqual({ code: CASE_COUNT, db: CASE_COUNT });
    const dc11 = db.tables.prompt_versions.find((v) => v.key === 'dc.v6.dc11');
    expect(dc11.body).toBe(v6.dc11Variant().getSystemPrompt());
    expect(dc11.code_stamp).toBe(v6.DC11_PROMPT_VERSION);
    expect(dc11.rubric_sha8).toBe(v6.DC11_PROMPT_VERSION.split('+')[1]);
  });

  test('idempotent: a second run adds nothing', async () => {
    const db = fresh();
    await seed({ apply: true });
    const writesAfterFirst = db.writes.length;
    const out = await seed({ apply: true });
    expect(out.report.every((r) => r.action === 'kept' && r.label === 'unchanged')).toBe(true);
    expect(db.writes).toHaveLength(writesAfterFirst);
  });

  test('a label the operator moved is left where it is', async () => {
    const db = fresh();
    await seed({ apply: true });
    await store.insertVersion({ key: 'dc.v6.dc11', body: `${v6.dc11Variant().getSystemPrompt()}\nedited`, createdBy: 'Hataf' });
    db.tables.prompt_labels.find((l) => l.key === 'dc.v6.dc11').version = 2;
    const out = await seed({ apply: true });
    expect(db.tables.prompt_labels.find((l) => l.key === 'dc.v6.dc11').version).toBe(2);
    expect(out.report.find((r) => r.key === 'dc.v6.dc11').label).toMatch(/production stays at v2/);
  });

  test('code whose prompt differs from its golden is refused and nothing is stored', async () => {
    const db = fresh();
    await seed({ apply: true });
    // The code's prompts must still equal the goldens to seed at all: so a changed prompt is refused, never stored.
    const spy = jest.spyOn(v6, 'getSystemPrompt').mockReturnValue(`${v6.getSystemPrompt()} changed`);
    await expect(seed({ apply: true })).rejects.toThrow(/seed refused: the code's prompts differ from the goldens/);
    spy.mockRestore();
    expect(db.tables.prompt_versions).toHaveLength(N);
  });
});

describe('scripts/seed-dc-prompts.js', () => {
  const run = (args, url) => spawnSync(process.execPath, [path.join(__dirname, '../../scripts/seed-dc-prompts.js'), ...args], {
    env: { PATH: process.env.PATH, SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: 'x', ALLOW_LIVE_SERVICES_IN_TESTS: '' }, encoding: 'utf8',
  });
  test('refuses a target that is not the database SUPABASE_URL points at', () => {
    const r = run(['--target', 'sandbox'], 'https://rpqkekcfvumypldbejhp.supabase.co');
    expect(r.status).toBe(65);
    expect(r.stderr).toMatch(/REFUSED: you named sandbox, but SUPABASE_URL is the staging database/);
  });
  test('refuses production without the operator\'s go, even with the right url', () => {
    const r = run(['--target', 'prod', '--confirm-host', 'db.example.invalid', '--apply'], 'https://db.example.invalid');
    expect(r.status).toBe(66);
    expect(r.stderr).toMatch(/typed go/);
  });
  test('an unknown target is a usage error', () => {
    expect(run(['--target', 'nowhere'], 'https://x.supabase.co').status).toBe(64);
  });
});
