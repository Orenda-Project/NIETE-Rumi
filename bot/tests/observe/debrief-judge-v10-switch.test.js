'use strict';
jest.mock('../../shared/config/supabase', () => ({ from: jest.fn() }));
const supabase = require('../../shared/config/supabase');
const sw = require('../../shared/services/observe/debrief-judge-v10/switch');
const rows = (data, error = null) => supabase.from.mockReturnValue({ select: () => ({ eq: () => Promise.resolve({ data, error }) }) });

beforeEach(() => { sw._resetCache(); supabase.from.mockReset(); });
test('on only for true / "true"; anything else, no row or a read error is off', async () => {
  expect(sw.isOn(true)).toBe(true); expect(sw.isOn(' TRUE ')).toBe(true);
  for (const v of [false, 'false', 'yes', 1, null, undefined]) expect(sw.isOn(v)).toBe(false);
  rows([{ key: sw.SETTING, value: true }]); expect(await sw.on('coach-1', 1)).toBe(true);
  sw._resetCache(); rows([]); expect(await sw.on('coach-1', 2)).toBe(false);
  sw._resetCache(); rows(null, { message: 'down' }); expect(await sw.on('coach-1', 3)).toBe(false);
  expect(sw.SETTING).toBe('debrief_judge_v10');
});

test('a list of coach user ids turns it on for those coaches only (any case); a list with no match, or no coach id, is off', async () => {
  rows([{ key: sw.SETTING, value: ['Coach-1', 7, null] }]);
  expect(await sw.on('coach-1', 1)).toBe(true);
  expect(await sw.on('COACH-1', 1)).toBe(true);
  expect(await sw.on('coach-2', 1)).toBe(false);
  expect(await sw.on(undefined, 1)).toBe(false);
  sw._resetCache(); rows([{ key: sw.SETTING, value: [] }]); expect(await sw.on('coach-1', 2)).toBe(false);
  sw._resetCache(); rows([{ key: sw.SETTING, value: { all: true } }]); expect(await sw.on('coach-1', 3)).toBe(false);
});
