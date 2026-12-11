/**
 * TASK-399 (bd-zf49au): the FLN set validator, on fixtures built here (the shipped data is walked by
 * fln-set-content.test.js). Each rule has a clean case and a hand-broken case.
 */
const C = require('../../bot/shared/services/assessment/fln-set-check');
const U = require('../../bot/shared/services/assessment/fln-set-check.urdu');

const clone = (x) => JSON.parse(JSON.stringify(x));
const T = {
  ur: { s1: 'علی کے پاس ایک بڑی گیند ہے\nوہ روز سکول جاتا ہے', s2: 'علی کتاب پڑھتا ہے', words: ['دل', 'گھر', 'پھول', 'کتاب', 'چاند'], a: 'ب جیسے بلی میں', ah: 'بھ جیسے بھائی میں', ans: 'گیند' },
  en: { s1: 'Sam has a red ball\nHe plays at school', s2: 'Sam reads a book', words: ['sun', 'cat', 'dog', 'hat', 'pen'], a: 'b as in ball', ah: 'b as in bat', ans: 'ball' },
};
const task = (id, rung, label) => ({ id, kind: 'read_aloud', label_en: label, label_ur: label, instruction_en: 'Read', instruction_ur: 'Read', marks: 1, scoring: 'each', rubric: [{ marks: 1, en: 'x', ur: 'x' }] });

function litSet(lang = 'ur', band = 'G1-2', over = {}) {
  const t = T[lang];
  const n1 = t.s1.split(/\s+/).length;
  const c1 = { id: 't1', rung: 'R1', n: n1, pass: Math.ceil(0.8 * n1), stop: n1 - Math.ceil(0.8 * n1) + 1, q_n: 2, q_pass: 2, first_n: t.s1.split('\n')[0].split(' ').length, script: t.s1, items: [1, 2].map(() => ({ ask: t.s2, answer: t.ans, accept: [t.ans], reject: [t.s2] })) };
  const c2 = { id: 't2', rung: 'R2', n: 5, pass: 4, stop: 2, items: [1, 2, 3, 4, 5].map(() => ({ ask: t.s2, answer: t.s2, tol: 1 })) };
  const c3 = { id: 't3', rung: 'R3', n: 5, pass: 4, stop: 2, items: t.words.map((w) => ({ ask: w, answer: w })) };
  const c4 = { id: 't4', rung: 'R4', n: 5, pass: 4, early_stop: 5, items: [t.ah, t.a, t.a, t.a, t.a].map((a, i) => ({ ask: lang === 'ur' ? ['بھ', 'م', 'ک', 'ج', 'ر'][i] : 'b', answer: a, kind: i ? 'plain' : 'aspirate' })) };
  const set = {
    id: `${lang}-g1-2-m1-A`, round: 1, form: 'A', slo: ['x'], questionCount: 4,
    examJson: { seen: {}, unseen: {}, _oral: { title_en: 'Oral', title_ur: 'زبانی', note_en: 'n', note_ur: 'ن', marks: 4, cardClass: `fln-${lang}`, cardSize: band === 'G1-2' ? 'lg' : 'md', tasks: [task('t1', 'R1', 'Story'), task('t2', 'R2', 'Sentences'), task('t3', 'R3', 'Words'), task('t4', 'R4', 'Letters')], content: [c1, c2, c3, c4] } },
    review: { checked_by: '', date: '', open: [] },
  };
  return Object.assign(set, over);
}
const lit = (set, lang = 'ur', band = 'G1-2') => C.checkFile({ version: 'fln-v1', lang, band, sets: [set] }, { lang, band });
const has = (probs, code) => probs.some((p) => p.includes(code));
const oralOf = (s) => s.examJson._oral;
const contentOf = (s, id) => oralOf(s).content.find((c) => c.id === id);

describe('placement forms: a clean fixture passes', () => {
  test.each([['ur', 'G1-2'], ['ur', 'G3'], ['en', 'G4-5']])('%s %s', (lang, band) => {
    expect(lit(litSet(lang, band), lang, band)).toEqual([]);
  });
  test('a file with no version or no sets fails', () => {
    expect(C.checkFile({})).toEqual(['file version-not-fln-v1']);
    expect(C.checkFile({ version: 'fln-v1', lang: 'ur', band: 'G3', sets: [] })).toContain('file sets-missing');
  });
});

describe('placement forms: thresholds (SPEC-scoring)', () => {
  test('pass must be ceil(0.8 n)', () => { const s = litSet(); contentOf(s, 't3').pass = 3; expect(has(lit(s), 'pass-not-ceil')).toBe(true); });
  test('stop must be n - pass + 1 on R1-R3 (a hand-edited stop fails)', () => {
    for (const id of ['t1', 't2', 't3']) { const s = litSet(); contentOf(s, id).stop += 1; expect(has(lit(s), 'stop-not-n-minus-pass-plus-1')).toBe(true); }
  });
  test('R4 carries early_stop 5 and no stop; early_stop is R4 only', () => {
    let s = litSet(); delete contentOf(s, 't4').early_stop; expect(has(lit(s), 'r4-early_stop-not-5')).toBe(true);
    s = litSet(); contentOf(s, 't4').stop = 2; expect(has(lit(s), 'r4-has-stop')).toBe(true);
    s = litSet(); contentOf(s, 't2').early_stop = 5; expect(has(lit(s), 'early_stop-only-on-r4')).toBe(true);
  });
  test('R2 tol is 1 up to 7 words and 2 beyond', () => {
    let s = litSet(); contentOf(s, 't2').items[0].tol = 2; expect(has(lit(s), 'tol-wrong')).toBe(true);
    s = litSet(); const it = contentOf(s, 't2').items[0]; it.ask = 'علی کی بڑی کتاب بہت اچھی ہے اور نئی ہے'; it.answer = it.ask; it.tol = 1;
    expect(has(lit(s), 'tol-wrong')).toBe(true);
  });
  test('R1 first_n is the first line, 5-9 words; n is the script word count; q_pass is at least 3 of 4 or 4 of 5 (SPEC-scoring)', () => {
    let s = litSet(); contentOf(s, 't1').first_n = 4; expect(has(lit(s), 'first_n-wrong')).toBe(true);
    s = litSet(); contentOf(s, 't1').n += 1; expect(has(lit(s), 'n-not-script-words')).toBe(true);
    s = litSet(); contentOf(s, 't1').q_pass = 1; expect(has(lit(s), 'q_pass-not')).toBe(true);
    s = litSet(); const c = contentOf(s, 't1'); c.q_n = 4; c.q_pass = 3; c.items.push(c.items[0], c.items[0]);
    expect(has(lit(s), 'q_pass-not')).toBe(false); // 3 of 4 is the English G1-2 cut
    c.q_pass = 2; expect(has(lit(s), 'q_pass-not')).toBe(true);
  });
  test('an oral part with no marks total is not a mismatch; a wrong one is', () => {
    let s = litSet(); delete oralOf(s).marks; expect(has(lit(s), 'marks-total-mismatch')).toBe(false);
    s = litSet(); oralOf(s).marks = 9; expect(has(lit(s), 'marks-total-mismatch')).toBe(true);
  });
});

describe('placement forms: shape and answers', () => {
  test.each([
    ['task ids', (s) => { oralOf(s).tasks[3].id = 't9'; }, 'task-ids-not-t1-t4'],
    ['a task with no content', (s) => { oralOf(s).content.pop(); }, 't4 content-missing'],
    ['marks total', (s) => { oralOf(s).marks = 9; }, 'marks-total-mismatch'],
    ['seen not empty', (s) => { s.examJson.seen = { a: 1 }; }, 'seen-unseen-not-empty'],
    ['questionCount', (s) => { s.questionCount = 3; }, 'questionCount-not-4'],
    ['cardClass', (s) => { oralOf(s).cardClass = 'fln-en'; }, 'cardClass-wrong'],
    ['cardSize', (s) => { oralOf(s).cardSize = 'md'; }, 'cardSize-wrong'],
    ['round and form', (s) => { s.form = 'C'; }, 'form-not-in-round'],
    ['review missing', (s) => { delete s.review; }, 'review-missing'],
    ['answer missing', (s) => { delete contentOf(s, 't3').items[0].answer; }, 'answer-missing'],
    ['R1 accept missing', (s) => { delete contentOf(s, 't1').items[0].accept; }, 'r1-accept-reject-missing'],
    ['Urdu answer in Latin', (s) => { contentOf(s, 't3').items[0].answer = 'dil'; }, 'answer-not-urdu-script'],
    ['aspirate not letter + do-chashmi', (s) => { contentOf(s, 't4').items[0].ask = 'بہ'; }, 'aspirate-not-letter-plus-do-chashmi'],
    ['rung name in a label', (s) => { oralOf(s).tasks[0].label_en = 'R1 story'; }, 'rung-name-in-child-text'],
  ])('%s', (_n, mutate, code) => { const s = clone(litSet()); mutate(s); expect(has(lit(s), code)).toBe(true); });
  test('an English set may answer in Latin', () => { expect(lit(litSet('en', 'G3'), 'en', 'G3')).toEqual([]); });
});

describe('placement forms: Urdu text rules reach the data', () => {
  test.each([
    ['Arabic kaf', 'كتاب', 'banned-codepoint'],
    ['a diacritic', 'کِتاب', 'diacritic'],
    ['Arabic-Indic digit', 'کتاب ٣', 'arabic-indic-digit'],
    ['a homograph word', 'ملک', 'homograph'],
  ])('R3 word with %s is rejected', (_n, word, code) => {
    const s = litSet(); contentOf(s, 't3').items[0].ask = word; expect(has(lit(s), code)).toBe(true);
  });
  test('R1 and R2 sentences may use اس and ان, R3 words may not', () => {
    let s = litSet(); contentOf(s, 't2').items[0].ask = 'اس کا نام علی ہے'; contentOf(s, 't2').items[0].answer = 'اس کا نام علی ہے';
    expect(has(lit(s), 'homograph')).toBe(false);
    s = litSet(); contentOf(s, 't3').items[0].ask = 'اس'; expect(has(lit(s), 'homograph')).toBe(true);
  });
  test('izafat hamza and medial ں and a run-on token', () => {
    let s = litSet(); contentOf(s, 't3').items[0].ask = 'خانۂ'; expect(has(lit(s), 'izafat-hamza')).toBe(true);
    s = litSet(); contentOf(s, 't3').items[0].ask = 'انگںور'; expect(has(lit(s), 'medial-noon-ghunna')).toBe(true);
    s = litSet(); contentOf(s, 't3').items[0].ask = 'کتابکتابکتابک'; expect(has(lit(s), 'run-on')).toBe(true);
  });
  test('English sets are not held to the Urdu rules', () => { const s = litSet('en', 'G3'); contentOf(s, 't3').items[0].ask = 'ملک'; expect(has(lit(s, 'en', 'G3'), 'homograph')).toBe(false); });
});

describe('placement forms: one script per round (bd-zf49au.9)', () => {
  test.each([
    ['Latin in an Urdu script', (s) => { contentOf(s, 't1').script += ' (Graduate)'; }],
    ['Latin in an Urdu ask', (s) => { contentOf(s, 't2').items[0].ask = 'علی book پڑھتا ہے'; }],
    ['Latin in an Urdu accept', (s) => { contentOf(s, 't1').items[0].accept.push('ball'); }],
  ])('%s', (_n, mutate) => { const s = clone(litSet()); mutate(s); expect(has(lit(s), 'round-mixed-script')).toBe(true); });
  test.each([
    ['Urdu in an English ask', (s) => { contentOf(s, 't3').items[0].ask = 'گیند'; }],
    ['Urdu in an English answer', (s) => { contentOf(s, 't3').items[0].answer = 'گیند'; }],
    ['Urdu in an English script', (s) => { contentOf(s, 't1').script += ' گیند'; }],
  ])('%s', (_n, mutate) => { const s = clone(litSet('en', 'G3')); mutate(s); expect(has(lit(s, 'en', 'G3'), 'round-mixed-script')).toBe(true); });
  test('clean sets pass, and the English oral title and note stay exempt', () => {
    expect(lit(litSet())).toEqual([]);
    const s = litSet(); oralOf(s).note_en = 'Teacher note'; oralOf(s).title_en = 'Oral reading';
    expect(has(lit(s), 'round-mixed-script')).toBe(false);
    expect(lit(litSet('en', 'G3'), 'en', 'G3')).toEqual([]);
  });
});

describe('Urdu teacher script: level names in Urdu only (bd-zf49au.8)', () => {
  test('a Latin level label in an Urdu teacher script is flagged; placeholders are not', () => {
    const s = litSet(); oralOf(s).teacher_script = 'گریجویٹ \u2066(Graduate)\u2069 {R1_STOP} {Q_PASS}';
    expect(has(lit(s), 'teacher-script-latin')).toBe(true);
    const ok = litSet(); oralOf(ok).teacher_script = 'گریجویٹ {R1_STOP} {Q_PASS} {R4_EARLY}';
    expect(has(lit(ok), 'teacher-script-latin')).toBe(false);
  });
});

describe('practice files and word lists', () => {
  const pieces = () => ['R1', 'R2', 'R3', 'R4'].flatMap((r, i) => [1, 2].map((k) => ({ id: `ur-g1-2-p-${r}-${k}`, rung: r, group: ['Green', 'Blue', 'Yellow', 'Orange'][i], title: 'کہانی', teacher_note: 'note', child_text: r === 'R4' ? ['ب  پ  ت', 'ژ  ث  ڈ'][k - 1] : `بچہ ${k} کتاب پڑھتا ہے`, questions: [{ ask: 'کون پڑھتا ہے؟', answer: 'بچہ' }], review: { checked_by: '', date: '', open: [] } })));
  const prac = (p) => ({ version: 'fln-v1', lang: 'ur', band: 'G1-2', pieces: p, review: { checked_by: '', date: '' } });
  const run = (f, ctx = {}) => C.checkFile(f, { lang: 'ur', ...ctx });
  test('a clean file passes; eight pieces, two per rung, group names only', () => {
    expect(run(prac(pieces()))).toEqual([]);
    expect(has(run(prac(pieces().slice(1))), 'pieces-not-8')).toBe(true);
    const p = pieces(); p[0].group = 'Yellow'; expect(has(run(prac(p)), 'group-wrong')).toBe(true);
    const q = pieces(); q[0].title = 'R1 story'; expect(has(run(prac(q)), 'rung-name-in-child-text')).toBe(true);
  });
  test('review sits on each piece (data contract); a file-level review is the fallback for a piece with none', () => {
    const f = prac(pieces()); delete f.review; expect(run(f)).toEqual([]);
    const g = prac(pieces()); delete g.review; delete g.pieces[0].review; expect(has(run(g), 'review-missing')).toBe(true);
    const h = prac(pieces()); delete h.pieces[0].review; expect(run(h)).toEqual([]);
    const k = prac(pieces()); k.pieces[0].review = 'x'; expect(run(k).length).toBeGreaterThan(0);
  });
  test('practice text may not use a test-reserved word or share a 4-gram with a form sentence', () => {
    expect(has(run(prac(pieces()), { testWords: new Set(['کتاب']) }), 'uses-test-word:کتاب')).toBe(true);
    expect(has(run(prac(pieces()), { formTexts: ['بچہ ۱ کتاب پڑھتا ہے'] }), 'shares-4gram')).toBe(true);
    expect(run(prac(pieces()), { testWords: new Set(['چاند']), formTexts: ['علی کے پاس ایک گیند'] })).toEqual([]);
  });
  const list = (n, m) => ({ version: 'fln-v1', lang: 'ur', grade: 1, test: Array.from({ length: n }, (_, i) => `دل${'ا'.repeat(i % 3)}${i < 20 ? 'ب'.repeat(i % 5) : 'پ'.repeat(i % 7)}م${'ن'.repeat(i)}`), practice: Array.from({ length: m }, (_, i) => `سر${'ر'.repeat(i)}`), review: { checked_by: '', date: '' } });
  test('sizes are 44 + 36 for Urdu and 40 + 40 for English; test and practice are disjoint', () => {
    expect(run(list(44, 36)).filter((x) => x.includes('sizes'))).toEqual([]);
    expect(has(run(list(40, 40)), 'sizes-not-44+36')).toBe(true);
    const l = list(44, 36); l.practice[0] = l.test[0]; expect(has(run(l), 'test-practice-overlap')).toBe(true);
    expect(has(C.checkFile({ version: 'fln-v1', lang: 'en', test: Array(40).fill('a').map((a, i) => a + i), practice: Array(39).fill('b').map((a, i) => a + i) }, { lang: 'en' }), 'sizes-not-40+40')).toBe(true);
  });
  test('a gol-he list carries no do-chashmi and an aspirate list carries one', () => {
    const l = list(44, 36); l.gol_he = ['کہا', 'شھر']; l.aspirate = ['بہائی'];
    expect(run(l).filter((x) => /gol-he-has|aspirate-missing/.test(x))).toHaveLength(2);
  });
});

describe('numeracy mock', () => {
  const item = (i) => ({ question: `${i} + ${i} = ____`, marks: 1, answer: String(2 * i), slo: 'NCP', item_no: i });
  const mset = (digits, grade = 3) => {
    const f = (s) => (digits === 'ur' ? s.replace(/\d/g, (d) => String.fromCharCode(0x06F0 + Number(d))) : s);
    const its = Array.from({ length: 10 }, (_, i) => { const x = item(i + 1); return { ...x, question: digits === 'ur' ? `\u2066${f(x.question)}\u2069` : x.question, answer: f(x.answer) }; });
    return { id: `ma-g${grade}-m1-${digits}`, round: 1, form: 'A', digits, lang: digits, grade, subject: 'maths', slo: ['x'], questionCount: 10, examJson: { seen: {}, unseen: { a: { t1: its.slice(0, 5) }, b: { t2: its.slice(5) } }, _bands: C.MATHS_BANDS }, review: { checked_by: '', date: '', open: [] } };
  };
  const file = (sets) => ({ version: 'fln-v1', subject: 'maths', grade: 3, band: 'G3', sets });
  test('a clean pair passes', () => { expect(C.checkFile(file([mset('ur'), mset('en')]))).toEqual([]); });
  test.each([
    ['item count', (a) => { a.examJson.unseen.b.t2.pop(); }, 'item-count-not-10'],
    ['marks', (a) => { a.examJson.unseen.a.t1[0].marks = 2; }, 'marks-not-1'],
    ['item order', (a) => { a.examJson.unseen.a.t1[0].item_no = 7; }, 'item_no-out-of-order'],
    ['bands', (a) => { a.examJson._bands = [[0, 5]]; }, 'bands-wrong'],
    ['an oral part', (a) => { a.examJson._oral = {}; }, 'maths-has-oral'],
    ['western digit on the Urdu paper', (a) => { a.examJson.unseen.a.t1[0].question = '3 + 4'; }, 'western-digit-on-urdu-paper'],
    ['Arabic-Indic digit', (a) => { a.examJson.unseen.a.t1[0].question = '٣ + ٤'; }, 'arabic-indic-digit'],
    ['thousands separator', (a) => { a.examJson.unseen.a.t1[0].question = '۱٬۲۳۴ + ۱'; }, 'thousands-separator'],
    ['a loan term', (a) => { a.examJson.unseen.a.t1[0].question = 'پلس کریں'; }, 'non-glossary-term'],
    ['sub-parts on one line', (a) => { a.examJson.unseen.a.t1[0].question = 'جمع (a) ۲ + ۳ (b) ۴ + ۵'; }, 'subparts-not-on-own-lines'],
  ])('Urdu paper: %s', (_n, mutate, code) => { const a = mset('ur'); mutate(a); expect(has(C.checkFile(file([a, mset('en')])), code)).toBe(true); });
  test('English paper takes no Urdu digits; the pair must be the same items', () => {
    const e = mset('en'); e.examJson.unseen.a.t1[0].question = '۳ + ۴'; expect(has(C.checkFile(file([mset('ur'), e])), 'urdu-on-english-paper')).toBe(true);
    const d = mset('en'); d.examJson.unseen.a.t1[0].answer = '99'; expect(has(C.checkFile(file([mset('ur'), d])), 'ur-en-items-differ')).toBe(true);
    expect(has(C.checkFile(file([mset('ur')])), 'needs-one-ur-and-one-en-set')).toBe(true);
  });
});

describe('exposure blocklist is injectable', () => {
  test('a form sentence that shares a normalised 4-gram with the blocklist is flagged', () => {
    const block = U.buildBlocklist(['علی کے پاس ایک بڑی گیند']);
    expect(has(C.checkFile({ version: 'fln-v1', lang: 'ur', band: 'G1-2', sets: [litSet()] }, { lang: 'ur', band: 'G1-2', blocklist: block }), 'exposure-4gram')).toBe(true);
    expect(C.checkFile({ version: 'fln-v1', lang: 'ur', band: 'G1-2', sets: [litSet()] }, { lang: 'ur', band: 'G1-2', blocklist: U.buildBlocklist(['کچھ اور ہی بات ہے']) })).toEqual([]);
  });
});

describe('practice file: no next-level notes, R4 pieces differ', () => {
  const R4 = ['s  a  p  i  n  d', 'c  o  g  k  a  t'];
  const piece = (rung, i) => ({ id: `en-p-${rung}-${i}`, rung, group: C.GROUPS[rung], title: 'Practice', teacher_note: 'Point to each one.', child_text: rung === 'R4' ? R4[i - 1] : 'Sam has a red ball', questions: [] });
  const pfile = () => ({ version: 'fln-v1', lang: 'en', grade: 'G1-2', band: 'G1-2', pieces: C.RUNGS.flatMap((r) => [piece(r, 1), piece(r, 2)]), review: { checked_by: 'x', date: '2026-12-11', open: [] } });
  const run = (f) => C.practiceProblems(f, { lang: 'en' });
  test('a clean file passes the two new rules', () => {
    const p = run(pfile());
    expect(has(p, 'teacher-note-next-rung')).toBe(false);
    expect(has(p, 'r4-pieces-share-graphemes')).toBe(false);
  });
  test.each([['(next rung: words)'], ['(اگلا قدم: کہانی)']])('a teacher note saying %s is flagged', (note) => {
    const f = pfile(); f.pieces[0].teacher_note += ` ${note}`;
    expect(has(run(f), 'teacher-note-next-rung')).toBe(true);
  });
  test('two R4 pieces sharing more than one grapheme are flagged', () => {
    const f = pfile(); f.pieces.find((x) => x.id === 'en-p-R4-2').child_text = 's  a  p  k  o  g';
    expect(has(run(f), 'r4-pieces-share-graphemes')).toBe(true);
  });
});
