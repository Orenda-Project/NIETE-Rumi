/**
 * TASK-399 (bd-zf49au), ruling 9.2: the SHIPPED data renders, not fixtures. Every literacy file, both rounds,
 * through buildRoundPack and renderAnswerKey; every practice file through buildPracticePack; every maths set
 * through the plain answer key. The sets are passed in directly with a test-only signature, so the review gate
 * does not hide an unsigned set. HTML strings only, no browser.
 */
const fs = require('fs');
const path = require('path');
const Renderer = require('../../bot/shared/services/assessment/assessment-paper.renderer');
const Fixed = require('../../bot/shared/services/assessment/fln-fixed-set');
const Practice = require('../../bot/shared/services/assessment/fln-practice-pack');

const ROOT = path.join(__dirname, '../../bot/shared/data/fln-placement');
const read = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const SIGNED = { checked_by: 'test-only', date: '2026-12-08', open: [] };
const signAll = (list) => list.map((s) => ({ ...JSON.parse(JSON.stringify(s)), review: SIGNED }));
const GRADE = { 'g1-2': 2, g3: 3, 'g4-5': 4 };
const SUBJECT = { ur: 'urdu', en: 'english' };
const body = (h) => h.replace(/<style[\s\S]*?<\/style>/g, '');
const esc = Renderer.esc;
const key = (examJson, subject, grade) => Renderer.renderAnswerKey({ examJson, grade, subject, schoolName: null });

function clean(h) {
  const b = body(h);
  expect(b).not.toMatch(/\{[^}]*\}/);
  expect(b).not.toMatch(/undefined/);
  const card = b.split('<section class="oral-card')[1];
  if (card !== undefined) expect(card).not.toMatch(/class="ans"/);
}

const LIT = [];
for (const lang of ['ur', 'en']) for (const band of ['g1-2', 'g3', 'g4-5']) for (const round of [1, 2]) LIT.push([`${lang}/${band}`, round, lang, band]);

describe.each(LIT)('shipped literacy %s round %s', (name, round, lang, band) => {
  const file = read(`${lang}/${band}.json`);
  const sets = signAll(file.sets);
  const mine = sets.filter((s) => s.round === round);
  const pack = Fixed.buildRoundPack({ sets, round, setKey: `fln/${name}` });
  const html = () => key(pack.examJson, SUBJECT[lang], GRADE[band]);

  test('the round pack builds', () => { expect(pack).not.toBeNull(); });
  test('the title from the data prints, non-empty', () => {
    const titles = mine.map((s) => s.examJson._oral.title);
    for (const t of titles) expect(String(t || '').trim()).not.toBe('');
    const printed = /<div class="oral-title">([\s\S]*?)<\/div>/.exec(html());
    expect(printed && printed[1].trim()).toBeTruthy();
    for (const t of titles) expect(printed[1]).toContain(esc(t));
  });
  test('the teacher script prints once, above the tasks', () => {
    const h = html();
    const first = mine[0].examJson._oral.teacher_script.split('\n').find((l) => l.trim() && !/\{/.test(l));
    expect(h).toContain(esc(first));
    expect(h.split('class="fln-teacher-script"').length).toBe(2);
    expect(h.indexOf('class="fln-teacher-script"')).toBeLessThan(h.indexOf('class="oral-task"'));
  });
  test('no placeholder, no undefined, no answer on the child card', () => { clean(html()); });
});

const PRACTICE = [];
for (const lang of ['ur', 'en']) for (const band of ['g1-2', 'g3', 'g4-5']) PRACTICE.push([`${lang}/${band}.practice`, lang, band]);

describe.each(PRACTICE)('shipped practice %s', (_name, lang, band) => {
  const file = read(`${lang}/${band}.practice.json`);
  const exam = Practice.buildPracticePack({ file: { ...file, pieces: signAll(file.pieces) } });
  test('builds with every piece and renders clean', () => {
    expect(exam._oral.tasks).toHaveLength(file.pieces.length);
    const h = key(exam, SUBJECT[lang], GRADE[band]);
    expect(/<div class="oral-title">([\s\S]*?)<\/div>/.exec(h)[1].trim()).toBeTruthy();
    for (const p of file.pieces) expect(h).toContain(esc(p.child_text.split('\n')[0]));
    clean(h);
  });
});

const MATHS = [1, 2, 3, 4, 5].flatMap((g) => read(`ma/g${g}.json`).sets.map((s) => [s.id, g, s]));

describe.each(MATHS)('shipped maths %s', (_id, grade, set) => {
  test('renders clean through the plain answer key and paper', () => {
    const pack = Fixed.buildRoundPack({ sets: signAll([set]), round: set.round, setKey: `fln/ma/g${grade}/${set.digits}` });
    expect(pack).not.toBeNull();
    clean(key(pack.examJson, 'maths', grade));
    clean(Renderer.renderPaper({ examJson: pack.examJson, grade, subject: 'maths', schoolName: null }));
  });
});
