/**
 * TASK-399 (bd-zf49au), rulings 9.1 + 9.2: the round pack takes the SHIPPED oral shape (title, note,
 * teacher_script, tasks without `scoring`) and the teacher sheet prints the filled script once, above the tasks,
 * only on an FLN card. Fixtures only; the shipped files are walked by fln-shipped-render.test.js.
 */
const Fixed = require('../../bot/shared/services/assessment/fln-fixed-set');
const Oral = require('../../bot/shared/services/assessment/fde-oral-sheet');
const { litSet } = require('./helpers/fln-fixtures');

const SCRIPT = 'Say: read to me.\nStop after {R1_STOP} misses; pass = {R1_PASS} of {R1_WORDS}.\nAsk {Q_N} questions, pass {Q_PASS}. Letters early stop {R4_EARLY}.';

/** litSet reshaped as the shipped files are: one-language title/note, a teacher_script, no scoring on tasks. */
function shipped(form, { lang = 'en', r1 = {}, note } = {}) {
  const s = litSet({ lang, form });
  const o = s.examJson._oral;
  o.title = lang === 'ur' ? 'زبانی جانچ' : 'Reading check';
  o.note = note === undefined ? 'Use the round pack. Passage {R1_WORDS} words.' : note;
  o.teacher_script = lang === 'ur' ? 'کہیں: پڑھو۔\nرکیں {R1_STOP} پر۔' : SCRIPT;
  for (const k of ['title_en', 'title_ur', 'note_en', 'note_ur']) delete o[k];
  o.tasks.forEach((t) => delete t.scoring);
  Object.assign(o.content[0], r1);
  return s;
}
const pack = (sets, round = 1) => Fixed.buildRoundPack({ sets, round, setKey: 'fln/en/g3' }).examJson._oral;

describe('readingPack takes the shipped oral shape', () => {
  test('title and note map to title_<lang> and note_<lang>; the raw keys are gone', () => {
    const o = pack([shipped('A'), shipped('B')]);
    expect(o.title_en).toBe('Reading check');
    expect(o.note_en).toContain('Odd roll numbers read form A');
    expect(o.note_en).toContain('Passage 9 words.');
    expect(o.title).toBeUndefined();
    expect(o.note).toBeUndefined();
  });
  test('a note the forms share prints once, not once per form', () => {
    const o = pack([shipped('A'), shipped('B')]);
    expect(o.note_en.split('Use the round pack.').length).toBe(2);
  });
  test('the teacher script is filled: R1, Q and R4 placeholders', () => {
    const o = pack([shipped('A'), shipped('B')]);
    expect(o.teacher_script).toContain('pass = 8 of 9');
    expect(o.teacher_script).toContain('Ask 2 questions, pass 2.');
    expect(o.teacher_script).toContain('early stop 5');
    expect(o.teacher_script).not.toMatch(/\{[^}]*\}/);
  });
  test('a number the forms disagree on prints per form', () => {
    const o = pack([shipped('A', { r1: { stop: 3 } }), shipped('B', { r1: { stop: 4 } })]);
    expect(o.teacher_script).toContain('Stop after 3 (A) / 4 (B) misses');
  });
  test('an Urdu script gets Urdu digits', () => {
    const o = pack([shipped('A', { lang: 'ur', r1: { stop: 3 } }), shipped('B', { lang: 'ur', r1: { stop: 3 } })]);
    expect(o.teacher_script).toContain('رکیں ۳ پر');
    expect(o.title_ur).toBe('زبانی جانچ');
  });
  test('a placeholder with no value throws rather than print unfilled', () => {
    const a = shipped('A'); a.examJson._oral.teacher_script = 'Stop at {R9_STOP}';
    expect(() => pack([a, shipped('B')])).toThrow(/unfilled placeholder/);
  });
  test('a task without scoring is scored "each"; a set scoring is kept', () => {
    const a = shipped('A'); a.examJson._oral.tasks[1].scoring = 'bands';
    const o = pack([a, shipped('B')]);
    expect(o.tasks[0].scoring).toBe('each');
    expect(o.tasks[1].scoring).toBe('bands');
  });
});

describe('the teacher sheet prints the script', () => {
  const t = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const base = (extra) => ({ ...pack([shipped('A'), shipped('B')]), ...extra });
  test('once, escaped, line breaks kept, above the first task', () => {
    const h = Oral.oralSheet(base({ teacher_script: 'Say <b>this</b>\nthen that' }), { medium: 'en', text: t });
    expect(h.split('class="fln-teacher-script"').length).toBe(2);
    expect(h).toContain('Say &lt;b&gt;this&lt;/b&gt;\nthen that');
    expect(h.indexOf('class="fln-teacher-script"')).toBeLessThan(h.indexOf('class="oral-task"'));
  });
  test('not without an FLN card class, not when empty', () => {
    expect(Oral.oralSheet(base({ cardClass: undefined }), { medium: 'en', text: t })).not.toContain('fln-teacher-script');
    expect(Oral.oralSheet(base({ teacher_script: '  ' }), { medium: 'en', text: t })).not.toContain('fln-teacher-script');
  });
  test('its CSS is in FLN_CSS, keeps line breaks, and never touches the oral selectors', () => {
    expect(Oral.FLN_CSS).toMatch(/\.fln-teacher-script\s*\{[^}]*white-space:\s*pre-line/);
    expect(Oral.ORAL_CSS).not.toContain('fln-teacher-script');
  });
});
