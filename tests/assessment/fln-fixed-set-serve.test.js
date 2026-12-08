/**
 * TASK-399 (bd-zf49au): serveFlnSet, the one entry the orchestrator calls. Behind the switch, only for
 * scope.kind 'fln', fail-open to null, never a model call. Fixtures through the injectable loader.
 */
const Serve = require('../../bot/shared/services/assessment/fln-fixed-set.serve');
const { litSet, mathsSet, unreviewed } = require('./helpers/fln-fixtures');

const forms = (o = {}) => ['A', 'B', 'C', 'D'].map((form) => litSet({ form, ...o }));
const on = async (k) => k === 'assessment_fln_fixed_sets';
const off = async () => false;
const readFor = (map) => jest.fn((rel) => { if (!(rel in map)) throw new Error('ENOENT'); return map[rel]; });

describe('serveFlnSet, reading rounds', () => {
  const read = () => readFor({ 'ur/g1-2.json': { sets: forms() }, 'ur/g3.json': { sets: forms({ band: 'G3' }) } });
  test('round 1 returns a donor with the round pack', async () => {
    const d = await Serve.serveFlnSet({ scope: { kind: 'fln', round: 1 }, grade: 2, subject: 'urdu', flag: on, read: read() });
    expect(d.id).toBe('fln:fln/ur/g1-2:r1');
    expect(d.model).toBe('fixed-fln');
    expect(d.questionCount).toBe(8);
    expect(d.pageReference).toBeNull();
    expect(d.examJson._oral.tasks[0].id).toBe('A-t1');
  });
  test('round 2 returns C and D', async () => {
    const d = await Serve.serveFlnSet({ scope: { kind: 'fln', round: 2 }, grade: 3, subject: 'urdu', flag: on, read: read() });
    expect(d.id).toBe('fln:fln/ur/g3:r2');
    expect(d.examJson._oral.tasks[0].id).toBe('C-t1');
  });
  test('the donor examJson carries no reuse stamp or page counts', async () => {
    const d = await Serve.serveFlnSet({ scope: { kind: 'fln', round: 1 }, grade: 2, subject: 'urdu', flag: on, read: read() });
    expect(d.examJson._reuse).toBeUndefined();
  });
  test('a round with an unreviewed form is null', async () => {
    const sets = forms(); sets[1] = litSet({ form: 'B', review: unreviewed });
    expect(await Serve.serveFlnSet({ scope: { kind: 'fln', round: 1 }, grade: 2, subject: 'urdu', flag: on, read: readFor({ 'ur/g1-2.json': { sets } }) })).toBeNull();
  });
});

describe('serveFlnSet, maths', () => {
  const read = readFor({ 'ma/g3.json': { sets: [mathsSet({ digits: 'ur' }), mathsSet({ digits: 'en' })] } });
  test('serves the set of the asked digit script', async () => {
    const d = await Serve.serveFlnSet({ scope: { kind: 'fln', round: 1, digits: 'en' }, grade: 3, subject: 'maths', flag: on, read });
    expect(d.id).toBe('fln:fln/ma/g3/en:r1');
    expect(d.questionCount).toBe(10);
    expect(JSON.stringify(d.examJson)).not.toMatch(/[۰-۹]/);
  });
  test('no digit script, or round 2, is null', async () => {
    expect(await Serve.serveFlnSet({ scope: { kind: 'fln', round: 1 }, grade: 3, subject: 'maths', flag: on, read })).toBeNull();
    expect(await Serve.serveFlnSet({ scope: { kind: 'fln', round: 2, digits: 'ur' }, grade: 3, subject: 'maths', flag: on, read })).toBeNull();
  });
});

describe('serveFlnSet, practice', () => {
  const piece = (rung, n) => ({ id: `p-${rung}-${n}`, rung, group: { R1: 'Green', R2: 'Blue', R3: 'Yellow', R4: 'Orange' }[rung], title: 't', teacher_note: 'n', child_text: 'c', questions: [{ ask: 'a', answer: 'b' }], review: litSet().review });
  const file = { lang: 'ur', band: 'g1-2', pieces: ['R1', 'R2', 'R3', 'R4'].flatMap((r) => [piece(r, 1), piece(r, 2)]) };
  test('part practice serves the practice pack, whatever the round', async () => {
    const read = readFor({ 'ur/g1-2.practice.json': file });
    const d = await Serve.serveFlnSet({ scope: { kind: 'fln', part: 'practice' }, grade: 1, subject: 'urdu', flag: on, read });
    expect(d.id).toBe('fln:fln/ur/g1-2.practice');
    expect(d.questionCount).toBe(8);
    expect(d.model).toBe('fixed-fln');
  });
  test('no practice file is null', async () => {
    expect(await Serve.serveFlnSet({ scope: { kind: 'fln', part: 'practice' }, grade: 1, subject: 'urdu', flag: on, read: readFor({}) })).toBeNull();
  });
});

describe('serveFlnSet, the gates', () => {
  const read = () => readFor({ 'ur/g1-2.json': { sets: forms() } });
  const args = (o = {}) => ({ scope: { kind: 'fln', round: 1 }, grade: 2, subject: 'urdu', flag: on, read: read(), ...o });
  test('switch off: null and nothing is read', async () => {
    const r = read();
    expect(await Serve.serveFlnSet(args({ flag: off, read: r }))).toBeNull();
    expect(r).not.toHaveBeenCalled();
  });
  test('a flag that throws fails closed', async () => {
    expect(await Serve.serveFlnSet(args({ flag: async () => { throw new Error('db down'); } }))).toBeNull();
  });
  test('the switch key is the one named in fln-fixed-set', async () => {
    const asked = [];
    await Serve.serveFlnSet(args({ flag: async (k) => { asked.push(k); return true; } }));
    expect(asked).toEqual(['assessment_fln_fixed_sets']);
  });
  test('any other scope is null, switch not even asked', async () => {
    const flag = jest.fn(on);
    for (const scope of [null, undefined, {}, { kind: 'fde' }, { kind: 'topics' }, { kind: 'FLN', round: 1 }]) {
      expect(await Serve.serveFlnSet(args({ scope, flag }))).toBeNull();
    }
    expect(flag).not.toHaveBeenCalled();
  });
  test('grade 6, an unknown round, or a missing file is null, never a throw', async () => {
    expect(await Serve.serveFlnSet(args({ grade: 6 }))).toBeNull();
    expect(await Serve.serveFlnSet(args({ scope: { kind: 'fln', round: 3 } }))).toBeNull();
    expect(await Serve.serveFlnSet(args({ read: readFor({}) }))).toBeNull();
    expect(await Serve.serveFlnSet()).toBeNull();
  });
  test('bad data (an unfilled placeholder) fails open to null', async () => {
    const sets = forms(); sets[0].examJson._oral.note_en = '{R9_STOP}';
    expect(await Serve.serveFlnSet(args({ read: readFor({ 'ur/g1-2.json': { sets } }) }))).toBeNull();
  });
});
