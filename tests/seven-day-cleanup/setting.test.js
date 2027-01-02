'use strict';
/** The switch of the seven-day clean-up: off unless a well-formed setting says otherwise, and never "on" by mistake. */
const { parse } = require('../../bot/shared/services/seven-day-cleanup/setting');

test.each([undefined, null, false, 'off', 'false', { mode: 'off' }, '{"mode":"off"}'])('%p is off, without a complaint', (v) => {
  expect(parse(v)).toEqual({ mode: 'off' });
});

test.each([
  [true, /object/], ['yes', /JSON/], [7, /object/], [['on'], /object/], [{}, /mode/], [{ mode: 'ON' }, /mode/],
  [{ mode: 'on' }, /from is required/], [{ mode: 'on', from: '1 Feb' }, /date/], [{ mode: 'on', from: '2027-02-31' }, /date/],
  [{ mode: 'dry_run', days: 6 }, /days/], [{ mode: 'dry_run', days: '7' }, /days/], [{ mode: 'dry_run', per_run: 0 }, /per_run/],
  [{ mode: 'dry_run', per_run: 5001 }, /per_run/], [{ mode: 'dry_run', day: 30 }, /unknown day/],
])('%p is off, and says why', (v, why) => {
  const got = parse(v);
  expect(got.mode).toBe('off');
  expect(got.wrong).toMatch(why);
});

test('a dry run and the real run, with their defaults', () => {
  expect(parse({ mode: 'dry_run' })).toEqual({ mode: 'dry_run', days: 7, perRun: 1000, from: null });
  expect(parse('{"mode":"on","from":"2027-02-01","days":10,"per_run":200}')).toEqual({ mode: 'on', days: 10, perRun: 200, from: '2027-02-01' });
});
