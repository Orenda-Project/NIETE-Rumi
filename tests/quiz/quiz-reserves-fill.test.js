'use strict';
const { fillFromReserves } = require('../../bot/shared/services/quiz/transcript-quiz-reserves');

const Q = (n) => ({ question: `Q${n}` });
const set = [Q(1), Q(2), Q(3)];
const okUnless = (...badStems) => async (qs, i) => !badStems.includes(qs[i].question);

test('a wrong slot takes the first reserve the solver accepts; the rest of the set is untouched', async () => {
  const r = await fillFromReserves(set, [1], [Q('a'), Q('b')], okUnless());
  expect(r.questions.map((q) => q.question)).toEqual(['Q1', 'Qa', 'Q3']);
  expect(r.used).toEqual([1]);
  expect(set[1].question).toBe('Q2');
});

test('a reserve the solver rejects is skipped for the next one', async () => {
  const r = await fillFromReserves(set, [1], [Q('a'), Q('b')], okUnless('Qa'));
  expect(r.questions.map((q) => q.question)).toEqual(['Q1', 'Qb', 'Q3']);
});

test('each reserve is used once across slots', async () => {
  const r = await fillFromReserves(set, [0, 2], [Q('a'), Q('b')], okUnless());
  expect(r.questions.map((q) => q.question)).toEqual(['Qa', 'Q2', 'Qb']);
  expect(r.used).toEqual([0, 2]);
});

test('no reserves, too few, or all rejected → null', async () => {
  expect(await fillFromReserves(set, [1], [], okUnless())).toBeNull();
  expect(await fillFromReserves(set, [1], undefined, okUnless())).toBeNull();
  expect(await fillFromReserves(set, [0, 2], [Q('a')], okUnless())).toBeNull();
  expect(await fillFromReserves(set, [1], [Q('a'), Q('b')], okUnless('Qa', 'Qb'))).toBeNull();
});
