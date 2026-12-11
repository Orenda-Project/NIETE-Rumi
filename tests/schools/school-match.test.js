'use strict';
/**
 * bd-d2bdah — is this typed school name the same school as that row? English and Urdu spellings, no network.
 * The duplicate gate (a second teacher must not add a school the first already added) stands on this function,
 * so the cases are the ones that matter: a spelling slip is the SAME school; a girls school next to a boys school
 * with the same sector, or G-7/2 next to G-9/1, is NOT.
 */
const M = require('../../bot/shared/services/schools/school-match');

const same = (a, b) => expect(M.similarity(a, b).similar).toBe(true);
const different = (a, b) => expect(M.similarity(a, b).similar).toBe(false);

describe('fold: one spelling of Urdu letters', () => {
  test('Arabic yeh and kaf, harakat, tatweel and zero-width characters fold to the Urdu letters', () => {
    expect(M.fold('كمیونٹي')).toBe(M.fold('کمیونٹی'));
    expect(M.fold('نُورؔ')).toBe(M.fold('نور'));
    expect(M.fold('نـور')).toBe(M.fold('نور'));
    expect(M.fold('نور‌')).toBe(M.fold('نور'));
  });
  test('Latin is lowercased, accents dropped, punctuation made into spaces', () => {
    expect(M.fold('  IMSG (VI-X)  G-7/2 ')).toBe('imsg vi-x g-7/2');
  });
});

describe('the same school, spelled differently', () => {
  test.each([
    ['Noor Community School', 'Noor Comunity School'],
    ['Noor Community School', 'noor community school'],
    ['Noor Community School', 'Nur Community School'],
    ['Noor Community School', 'Noor Community School.'],
    ['Noor Community School', 'Noor Community'],
    ['IMSG G-9/1', 'IMSG (I-X) G-9/1'],
    ['IMSG(I-X) G-9/1', 'IMSG (I-X) G 9/1'],
    ['Government Girls High School Hamid', 'Govt Girls High School Hamid'],
    ['Govt. Girls High Scool Hamid', 'Government Girls High School Hamid'],
    ['Al Falah Model School', 'Alfalah Model School'],
    ['Muhammad Ali Jinnah School', 'Mohammad Ali Jinnah School'],
  ])('%s = %s', (a, b) => same(a, b));

  test.each([
    ['نور کمیونٹی اسکول', 'نور کمیونٹی سکول'],
    ['نور کمیونٹی اسکول', 'نور كمیونٹی اسکول'],
    ['نور کمیونٹی اسکول', 'Noor Community School'],
    ['گورنمنٹ گرلز ہائی اسکول حامد', 'Government Girls High School Hamid'],
  ])('Urdu: %s = %s', (a, b) => same(a, b));
});

describe('a different school, even when the words overlap', () => {
  test.each([
    ['IMSB (I-V) Tarnol', 'IMSG (I-V) Tarnol'],                          // boys next to girls
    ['IMSG G-7/2', 'IMSG G-9/1'],                                        // different sector number
    ['Government Girls High School Hamid', 'Government Girls Primary School Hamid'],   // different level
    ['Noor Community School', 'Noor Model School'],
    ['Noor Community School', 'Iqra Community School'],
    ['Al Falah School', 'Al Huda School'],
    ['Govt Boys School Sihala', 'Govt Girls School Sihala'],
  ])('%s ≠ %s', (a, b) => different(a, b));

  test('two generic words alone do not make a match', () => {
    different('Model School', 'Noor Model School Nilore');
    different('Government School', 'Government Girls Middle School Kuri');
  });
  test('empty or one-letter input is never similar', () => {
    different('', 'Noor Community School');
    different('a', 'a');
  });
});

describe('best match and the EMIS rule', () => {
  const rows = [
    { id: '1', name: 'Noor Model School', emis: null },
    { id: '2', name: 'Noor Community School', emis: '555001' },
    { id: '3', name: 'IMSG G-9/1', emis: '424' },
  ];
  test('same EMIS wins over any name, as an exact match', () => {
    expect(M.findDuplicate(rows, { name: 'Something Else Entirely', emis: '424' })).toMatchObject({ kind: 'emis', school: { id: '3' } });
  });
  test('an EMIS with spaces or a leading # is compared as digits', () => {
    expect(M.findDuplicate(rows, { name: 'x', emis: ' #555001 ' })).toMatchObject({ kind: 'emis', school: { id: '2' } });
  });
  test('a similar name is offered, the closest first', () => {
    const r = M.findDuplicate(rows, { name: 'Noor Comunity School', emis: '' });
    expect(r.kind).toBe('similar');
    expect(r.school.id).toBe('2');
    expect(r.others.map((x) => x.id)).not.toContain('2');
  });
  test('nothing close is none', () => {
    expect(M.findDuplicate(rows, { name: 'Iqra Public School', emis: '' })).toEqual({ kind: 'none' });
  });
  test('no EMIS typed never matches a row that has no EMIS', () => {
    expect(M.findDuplicate([{ id: '9', name: 'Zzz', emis: null }], { name: 'Totally New', emis: '' })).toEqual({ kind: 'none' });
  });
});

describe('skeleton bridges English and Urdu spellings of a name', () => {
  test.each([['noor', 'نور'], ['community', 'کمیونٹی'], ['school', 'اسکول'], ['hamid', 'حامد'], ['tarnol', 'ترنول']])('%s ~ %s', (l, u) => {
    expect(M.skeleton(l)).toBe(M.skeleton(u));
  });
  test('different words keep different skeletons', () => {
    expect(M.skeleton('noor')).not.toBe(M.skeleton('iqra'));
  });
});
