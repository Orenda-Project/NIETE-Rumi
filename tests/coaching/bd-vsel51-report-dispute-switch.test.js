'use strict';
/**
 * q377 / bd-vsel51: the report_dispute switch. Off unless set exactly; a pilot list of teacher ids, or everyone.
 */
const sw = require('../../bot/shared/services/coaching/report-dispute-switch');

const T1 = '60530046-7ac3-4ea3-a976-b43c37c23213';
const T2 = '0b6f3c7e-2a41-4d8e-9a55-3f1c2d4e5f60';

describe('parse', () => {
  test('no row, junk, false and a failed JSON parse are all off', () => {
    for (const v of [undefined, null, 0, 'nope', '{bad', false, 'false', [], { on: false }, { on: 'yes' }, { teachers: [T1] }]) {
      expect(sw.covers(sw.parse(v), T1)).toBe(false);
    }
  });
  test('plain true, "true" and {on:true} cover everyone', () => {
    for (const v of [true, 'true', { on: true }, '{"on":true}', { on: true, teachers: '*' }, { on: 'true', teachers: '*' }]) {
      const p = sw.parse(v);
      expect(sw.covers(p, T1)).toBe(true);
      expect(sw.covers(p, T2)).toBe(true);
    }
  });
  test('a pilot list covers only those teachers, an empty list nobody', () => {
    const p = sw.parse({ on: true, teachers: [T1] });
    expect(sw.covers(p, T1)).toBe(true);
    expect(sw.covers(p, T2)).toBe(false);
    expect(sw.covers(sw.parse({ on: true, teachers: [] }), T1)).toBe(false);
    expect(sw.covers(sw.parse('{"on":true,"teachers":["' + T2 + '"]}'), T2)).toBe(true);
  });
  test('a teacher id that is not a string, or no id at all, is never covered', () => {
    const p = sw.parse({ on: true, teachers: '*' });
    expect(sw.covers(p, undefined)).toBe(false);
    expect(sw.covers(p, 42)).toBe(false);
  });
});

describe('fetchFrom', () => {
  const db = (res) => ({ from: () => ({ select: () => ({ eq: async () => res }) }) });
  test('reads the report_dispute row', async () => {
    const p = await sw.fetchFrom(db({ data: [{ key: 'report_dispute', value: { on: true, teachers: [T1] } }], error: null }));
    expect(sw.covers(p, T1)).toBe(true);
  });
  test('no row is off; a failed read throws so the caller decides (off)', async () => {
    expect(sw.covers(await sw.fetchFrom(db({ data: [], error: null })), T1)).toBe(false);
    await expect(sw.fetchFrom(db({ data: null, error: { message: 'boom' } }))).rejects.toThrow('boom');
  });
  test('the key is report_dispute and is independent of ab_v10_enabled', () => {
    expect(sw.KEY).toBe('report_dispute');
  });
});
