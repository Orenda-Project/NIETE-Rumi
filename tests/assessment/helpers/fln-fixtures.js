/** TASK-399 (bd-zf49au): FLN set fixtures shared by the fln-* tests. Built here, never read from shipped data. */
const T = {
  ur: { s1: 'علی کے پاس ایک بڑی گیند ہے\nوہ روز سکول جاتا ہے', s2: 'علی کتاب پڑھتا ہے', words: ['دل', 'گھر', 'پھول', 'کتاب', 'چاند'], a: 'ب جیسے بلی میں', ah: 'بھ جیسے بھائی میں', ans: 'گیند' },
  en: { s1: 'Sam has a red ball\nHe plays at school', s2: 'Sam reads a book', words: ['sun', 'cat', 'dog', 'hat', 'pen'], a: 'b as in ball', ah: 'b as in bat', ans: 'ball' },
};
const task = (id, label) => ({ id, kind: 'read_aloud', label_en: label, label_ur: label, instruction_en: 'Read', instruction_ur: 'پڑھیں', marks: 1, scoring: 'each', rubric: [{ marks: 1, en: 'x', ur: 'x' }] });
const reviewed = { checked_by: 'panel: urdu, psychometrics, structured-pedagogy', date: '2026-12-08', open: [] };
const unreviewed = { checked_by: '', date: '', open: [] };

/** One reading form. `form` A-D sets the round; the script note carries placeholders the pack must fill. */
function litSet({ lang = 'ur', band = 'G1-2', form = 'A', review = reviewed, tag = form } = {}) {
  const t = T[lang];
  const n1 = t.s1.split(/\s+/).length;
  const p1 = Math.ceil(0.8 * n1);
  const c1 = { id: 't1', rung: 'R1', n: n1, pass: p1, stop: n1 - p1 + 1, q_n: 2, q_pass: 2, first_n: t.s1.split('\n')[0].split(' ').length, script: `${t.s1} ${tag}`.replace(/ [A-D]$/, ''), items: [1, 2].map(() => ({ ask: t.s2, answer: t.ans, accept: [t.ans], reject: [t.s2] })) };
  const c2 = { id: 't2', rung: 'R2', n: 5, pass: 4, stop: 2, items: [1, 2, 3, 4, 5].map(() => ({ ask: t.s2, answer: t.s2, tol: 1 })) };
  const c3 = { id: 't3', rung: 'R3', n: 5, pass: 4, stop: 2, items: t.words.map((w) => ({ ask: w, answer: w })) };
  const c4 = { id: 't4', rung: 'R4', n: 5, pass: 4, early_stop: 5, items: [t.ah, t.a, t.a, t.a, t.a].map((a, i) => ({ ask: lang === 'ur' ? ['بھ', 'م', 'ک', 'ج', 'ر'][i] : 'b', answer: a, kind: i ? 'plain' : 'aspirate' })) };
  return {
    id: `${lang}-${band.toLowerCase()}-m1-${form}`, round: 'AB'.includes(form) ? 1 : 2, form, slo: ['x'], questionCount: 4,
    examJson: { seen: {}, unseen: {}, _oral: { title_en: 'Oral', title_ur: 'زبانی', note_en: `Form ${form}: passage of {R1_WORDS} words, stop at {R1_STOP}, early stop {R4_EARLY}.`, note_ur: `فارم ${form}: کہانی میں {R1_WORDS} الفاظ، رک جائیں {R1_STOP}۔`, marks: 4, cardClass: `fln-${lang}`, cardSize: band === 'G1-2' ? 'lg' : 'md', tasks: [task('t1', 'Story'), task('t2', 'Sentences'), task('t3', 'Words'), task('t4', 'Letters')], content: [c1, c2, c3, c4] } },
    review,
  };
}

const mItem = (i, digits) => {
  const f = (s) => (digits === 'ur' ? s.replace(/\d/g, (d) => String.fromCharCode(0x06F0 + Number(d))) : s);
  return { question: f(`${i} + ${i} = ____`), marks: 1, answer: f(String(2 * i)), slo: 'NCP', item_no: i };
};
function mathsSet({ grade = 3, digits = 'ur', round = 1, review = reviewed } = {}) {
  const its = Array.from({ length: 10 }, (_, i) => mItem(i + 1, digits));
  return { id: `ma-g${grade}-m${round}-${digits}`, round, form: 'A', digits, lang: digits, grade, subject: 'maths', slo: ['x'], questionCount: 10, examJson: { seen: {}, unseen: { a: { t1: its.slice(0, 5) }, b: { t2: its.slice(5) } }, _bands: [[0, 4], [5, 6], [7, 8], [9, 10]] }, review };
}

module.exports = { litSet, mathsSet, reviewed, unreviewed, T };
