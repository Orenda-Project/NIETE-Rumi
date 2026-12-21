#!/usr/bin/env node
/* test_niete_class_lists.js — the class-list seed and the judges behind training T410–T415, T497, T498 (identity v2)
 * and T165, T210, T212, T213 (the roll-number class list), and the run-database SQL door they use (bd-kbo9h0.31.28).
 *
 * Run: node .claude/qa/shared/test_niete_class_lists.js
 *
 * Pins what the scenarios' Givens depend on — the class 4-A the spec names (ten children numbered 1 to 10, two Alis
 * with different full names, two Sanas with different fathers, two Hinas with nothing else on file, one child pasted
 * twice with the same father, one child merged away) — and that the SQL door only ever opens this run's own clone.
 * Red-first: fails before niete_class_lists.cjs and niete_run_sql.cjs exist.
 */
const assert = require('assert');
const path = require('path');
const L = require(path.join(__dirname, 'niete_class_lists.cjs'));
const S = require(path.join(__dirname, 'niete_run_sql.cjs'));

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('  ok  ' + name); };

const P = L.plan();
const A = P.classes.find((c) => c.key === '4A');

t('class 4-A has ten children numbered 1 to 10, plus one merged away with no number', () => {
  const live = A.kids.filter((k) => !k.merged);
  assert.deepStrictEqual(live.map((k) => k.roll).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const gone = A.kids.filter((k) => k.merged);
  assert.strictEqual(gone.length, 1);
  assert.strictEqual(gone[0].roll, null);
});
t('two Alis with different full names, two Sanas with one full name and different fathers', () => {
  const alis = A.kids.filter((k) => /^Ali /.test(k.name));
  assert.strictEqual(alis.length, 2); assert.notStrictEqual(alis[0].name, alis[1].name);
  const sanas = A.kids.filter((k) => /^Sana /.test(k.name));
  assert.strictEqual(sanas.length, 2); assert.strictEqual(sanas[0].name, sanas[1].name);
  assert.ok(sanas[0].father && sanas[1].father && sanas[0].father !== sanas[1].father);
});
t('two Hinas with nothing else on file, and one child pasted twice with the same father', () => {
  const hinas = A.kids.filter((k) => /^Hina /.test(k.name));
  assert.strictEqual(hinas.length, 2); assert.ok(hinas.every((k) => !k.father) && hinas[0].name === hinas[1].name);
  const twice = A.kids.filter((k) => k.name === P.pastedTwice);
  assert.strictEqual(twice.length, 2); assert.ok(twice[0].father && twice[0].father === twice[1].father);
});
t('the other class\'s child and the merged child never share a first name with a live 4-A child', () => {
  const first = (s) => s.split(' ')[0];
  const live = new Set(A.kids.filter((k) => !k.merged).map((k) => first(k.name)));
  const B = P.classes.find((c) => c.key === '4B');
  assert.ok(!live.has(first(P.otherClassChild)) && B.kids.some((k) => k.name.startsWith(P.otherClassChild)));
  assert.ok(!live.has(first(A.kids.find((k) => k.merged).name)));
});
t('the near-name the teacher is offered is near exactly one 4-A child (Omer ~ Omar)', () => {
  assert.strictEqual(A.kids.filter((k) => k.name.split(' ')[0] === P.nearOf).length, 1);
});
t('teacher T teaches 4-A, 4-B (both grade 4) and 3-B; teacher T3 has one class', () => {
  const of = (who) => P.classes.filter((c) => c.teacher === who).map((c) => c.key).sort();
  assert.deepStrictEqual(of('T'), ['3B', '4A', '4B']);
  assert.deepStrictEqual(of('T3'), ['5A']);
});
t('the roll-number lists: 3-B and 5-A for T2, a roll only 5-A has, two children of 3-B sharing a first name', () => {
  const lists = P.lists.map((l) => l.label).sort();
  assert.deepStrictEqual(lists, ['3-B', '4-A', '5-A']);
  const l3 = P.lists.find((l) => l.label === '3-B'); const l5 = P.lists.find((l) => l.label === '5-A');
  assert.ok(l5.kids.some((k) => k.roll === P.onlyIn5A.roll && k.name.startsWith(P.onlyIn5A.first)));
  assert.ok(!l3.kids.some((k) => k.roll === P.onlyIn5A.roll || k.name.startsWith(P.onlyIn5A.first)));
  const twins = l3.kids.filter((k) => k.name.split(' ')[0] === P.twinFirst);
  assert.strictEqual(twins.length, 2); assert.notStrictEqual(twins[0].roll, twins[1].roll);
  assert.strictEqual(P.lists.find((l) => l.label === '4-A').kids.length, 30);
});

t('cardOnly: exactly {chip, first, animal} (+ cls when asked), a first name only', () => {
  assert.ok(L.judges.cardOnly({ chip: 'ab12', first: 'Danish', animal: 'owl' }));
  assert.ok(!L.judges.cardOnly({ chip: 'ab12', first: 'Danish Kamal', animal: 'owl' }));
  assert.ok(!L.judges.cardOnly({ chip: 'ab12', first: 'Danish', animal: 'owl', roll: 1 }));
  assert.ok(!L.judges.cardOnly({ chip: 'ab12', first: 'Danish', animal: 'owl', cls: '4-B' }));
  assert.ok(L.judges.cardOnly({ chip: 'ab12', first: 'Sara', animal: 'owl', cls: '4-B' }, { cls: '4-B' }));
});
t('leaks: the words of a body that should never be there', () => {
  assert.deepStrictEqual(L.judges.leaks({ a: 'Ali', b: ['Raza'] }, ['Raza', 'Naveed']), ['Raza']);
  assert.deepStrictEqual(L.judges.leaks(null, ['x']), []);
});
t('readsIn: the GETs of one table in a query log slice that carry a needle', () => {
  const log = 'GET classes?select=id&id=eq.c1\nGET classes?select=id&id=eq.c2\nPOST classes\nGET class_enrollments?class_id=eq.c1\nGET classes?id=eq.c1&x=1\n';
  assert.strictEqual(L.judges.readsIn(log, 'classes', 'c1'), 2);
  assert.strictEqual(L.judges.readsIn(log, 'class_enrollments', 'c1'), 1);
  assert.strictEqual(L.judges.readsIn(log, 'students', ''), 0);
});

t('eventEntries/fieldOf: one event\'s pino-pretty entries and their fields, never a look-alike name', () => {
  const log = '[2026-12-09 10:00:00.000 +0500] INFO: web_quiz.bind_undo\n    via: "teacher"\n    n: 1\n    ev_v: 2\n'
    + '[2026-12-09 10:00:01.000 +0500] INFO: web_quiz.bind_undone\n    via: "page"\n';
  const e = L.judges.eventEntries(log, 'web_quiz.bind_undo');
  assert.strictEqual(e.length, 1);
  assert.strictEqual(L.judges.fieldOf(e[0], 'via'), 'teacher');
  assert.strictEqual(L.judges.fieldOf(e[0], 'ev_v'), 2);
  assert.strictEqual(L.judges.fieldOf(e[0], 'kid'), undefined);
});
t('run SQL: opens only a run clone on 127.0.0.1', () => {
  assert.ok(S.target({ dbName: 'run_1765300000_4242', port: '54359' }).ok);
  assert.ok(!S.target({ dbName: 'golden_abc', port: '54359' }).ok);
  assert.ok(!S.target({ dbName: 'postgres', port: '54359' }).ok);
  assert.ok(!S.target({ dbName: 'run_1_2; drop database x', port: '54359' }).ok);
  assert.ok(!S.target({ dbName: 'run_1765300000_4242', port: 'abc' }).ok);
  assert.ok(!S.target({ dbName: null, port: '54359' }).ok);
});
t('run SQL: the psql argv names the local host, the run database and stops on the first error', () => {
  const a = S.argv({ dbName: 'run_1765300000_4242', port: '54359' });
  assert.ok(a.includes('127.0.0.1') && a.includes('run_1765300000_4242') && a.includes('ON_ERROR_STOP=1'));
});

console.log(n + ' passed');
