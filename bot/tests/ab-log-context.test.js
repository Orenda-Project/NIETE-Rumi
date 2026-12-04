'use strict';
/**
 * A/B log context (shared by every A/B test): a log line from a feature under test carries the test, the arm and
 * the unit's uuid as structured fields, so a board check can split any log count by arm. Never a phone or a name.
 */
const AbLog = require('../shared/services/ab-log-context');

const KID = '11111111-1111-4111-8111-111111111111';

describe('fields', () => {
  test('test, arm and a uuid unit', () => {
    expect(AbLog.fields({ testId: 'ict-x', arm: 'b', unitId: KID })).toEqual({ ab_test: 'ict-x', ab_arm: 'b', ab_unit_id: KID });
  });
  test.each([['a phone', '923001234567'], ['a name', 'Ayesha Khan'], ['a group hash', 'pg:abc123'], ['a number', 42]])(
    'a unit that is %s is dropped, the rest kept', (_n, unitId) => {
      expect(AbLog.fields({ testId: 'ict-x', arm: 'a', unitId })).toEqual({ ab_test: 'ict-x', ab_arm: 'a' });
    });
  test('no test → nothing (an arm alone says nothing)', () => {
    expect(AbLog.fields({ arm: 'b', unitId: KID })).toEqual({});
    expect(AbLog.fields()).toEqual({});
    expect(AbLog.fields(null)).toEqual({});
  });
  test('the arm is kept only as a short string', () => {
    expect(AbLog.fields({ testId: 'ict-x', arm: { a: 1 } })).toEqual({ ab_test: 'ict-x' });
  });
});

describe('scope', () => {
  test('outside a scope there is nothing current and tag leaves data as it is', () => {
    expect(AbLog.current()).toBeNull();
    expect(AbLog.tag()).toBeNull();
    expect(AbLog.tag({ n: 1 })).toEqual({ n: 1 });
  });
  test('inside run every await sees the scope; tag merges it; it ends with run', async () => {
    const seen = await AbLog.run({ testId: 'ict-x', arm: 'b', unitId: KID }, async () => {
      await new Promise((r) => setTimeout(r, 1));
      return { cur: AbLog.current(), tagged: AbLog.tag({ n: 1 }), bare: AbLog.tag() };
    });
    expect(seen.cur).toEqual({ ab_test: 'ict-x', ab_arm: 'b', ab_unit_id: KID });
    expect(seen.tagged).toEqual({ n: 1, ab_test: 'ict-x', ab_arm: 'b', ab_unit_id: KID });
    expect(seen.bare).toEqual({ ab_test: 'ict-x', ab_arm: 'b', ab_unit_id: KID });
    expect(AbLog.current()).toBeNull();
  });
  test('an explicit context beats the scope; a caller\'s own field is never overwritten', () => {
    AbLog.run({ testId: 'ict-x', arm: 'a' }, () => {
      expect(AbLog.tag(null, { testId: 'ict-y', arm: 'b' })).toEqual({ ab_test: 'ict-y', ab_arm: 'b' });
      expect(AbLog.tag({ ab_arm: 'own' })).toEqual({ ab_test: 'ict-x', ab_arm: 'own' });
    });
  });
  test('run with no test runs the function unscoped', () => {
    expect(AbLog.run(null, () => AbLog.current())).toBeNull();
  });
});
