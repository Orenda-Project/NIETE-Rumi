'use strict';
/**
 * A unit's arm from the bot's LOCAL copy of the draw (NIETE ab_assignment), else the test's default_arm from
 * ab/registry.json (bd-b32z56.3). Never throws, never draws. Faked boundary: Supabase. Invented ids only.
 */
jest.mock('../../shared/config/supabase', () => ({}));
jest.mock('../../shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn(), logInfo: jest.fn() }));

const path = require('path');
const { makeFake } = require('../quiz/web-quiz/fake-supabase');
const supabase = require('../../shared/config/supabase');
const AB = require('../../shared/services/ab-assign.service');
const Local = require('../../shared/services/ab-local-arm');

const TEST = 't-one';
const U = '11111111-1111-4111-8111-111111111111';
const REG = { ok: true, entries: [{ test_id: TEST, flag_key: 'ab_one', card_sha256: 'f'.repeat(64), default_arm: 'a' }] };

function use(rows) {
  const fake = makeFake({ ab_assignment: rows });
  Object.assign(supabase, { from: fake.from, rpc: fake.rpc });
  return fake;
}

afterEach(() => jest.restoreAllMocks());

describe('defaultArmOf', () => {
  test('the default_arm the registry entry carries', () => {
    expect(Local.defaultArmOf(TEST, { registry: REG })).toBe('a');
  });
  test('no entry, no default_arm, or a registry that cannot be read: the caller\'s fallback', () => {
    expect(Local.defaultArmOf('other', { registry: REG, fallback: 'a' })).toBe('a');
    expect(Local.defaultArmOf(TEST, { registry: { ok: true, entries: [{ test_id: TEST }] }, fallback: 'c' })).toBe('c');
    expect(Local.defaultArmOf(TEST, { registry: { ok: false, why: 'x' } })).toBeNull();
  });
  test('the repo registry gives the practice door test its card\'s default arm (A)', () => {
    const reg = AB.readRegistry(path.resolve(__dirname, '..', '..', '..'));
    expect(Local.defaultArmOf('ict-quiz-practice-door-r2', { registry: reg })).toBe('a');
  });
});

describe('localArm', () => {
  test('a row in the local copy decides the arm', async () => {
    use([{ test_id: TEST, unit_id: U, arm: 'b' }, { test_id: 'x', unit_id: U, arm: 'a' }]);
    expect(await Local.localArm({ testId: TEST, unitId: U, registry: REG })).toEqual({ arm: 'b', source: 'local' });
  });
  test('no row: the default arm, marked no_row', async () => {
    use([]);
    expect(await Local.localArm({ testId: TEST, unitId: U, registry: REG })).toEqual({ arm: 'a', source: 'default', why: 'no_row' });
  });
  test('the read answers an error: the default arm, marked read_failed', async () => {
    use([]);
    supabase.from = () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: '08006', message: 'down' } }) }) }) }) });
    expect(await Local.localArm({ testId: TEST, unitId: U, registry: REG })).toEqual({ arm: 'a', source: 'default', why: 'read_failed' });
  });
  test('the table is unreachable (the client throws): the default arm, never a throw, never a draw', async () => {
    use([]);
    const draw = jest.spyOn(AB, 'assignArm');
    const rnd = jest.spyOn(Math, 'random');
    supabase.from = () => { throw new Error('fetch failed'); };
    for (let i = 0; i < 5; i += 1) {
      expect(await Local.localArm({ testId: TEST, unitId: U, registry: REG })).toEqual({ arm: 'a', source: 'default', why: 'read_failed' });
    }
    expect(draw).not.toHaveBeenCalled();
    expect(rnd).not.toHaveBeenCalled();
  });
});
