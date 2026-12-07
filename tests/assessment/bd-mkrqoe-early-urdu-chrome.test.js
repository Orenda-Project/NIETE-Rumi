/**
 * bd-mkrqoe — a G1-5 paper in an Urdu-medium subject (Urdu, Islamiat, GK, Social Studies) printed its
 * student box, instructions, section headings and marks in English ("FILL IN THE BLANKS", "[2 marks]",
 * "Read all questions carefully…"), which a Grade 1 child cannot read. It now gets the same Urdu chrome a
 * G6-12 Urdu paper gets (free-secondary-chrome): the reviewed Urdu labels, no English instruction line
 * (their Urdu is design_pending), and a heading only where one has Urdu wording — the model's Urdu lead
 * under each heading already says what to do. English-medium G1-5 papers are unchanged.
 */
const R = require('../../bot/shared/services/assessment/assessment-paper.renderer');

const exam = () => ({ unseen: { objective: {
  'Fill in the blanks': [{ main_question: 'حروف جوڑ کر الفاظ بنائیں', question: 'م + ٹر = ___', answer: 'مٹر', marks: 2 }],
  MCQs: [{ main_question: 'درست جواب کا انتخاب کریں', question: 'سوال؟', options: ['الف) ایک', 'ب) دو'], answer: 'الف) ایک', marks: 1 }],
  'Match the Column': [{ question: 'ملائیں', column_a: ['چمن'], column_b: ['باغ'], answer: 'چمن: باغ', marks: 1 }],
} } });

describe('a G1-5 Urdu-medium paper', () => {
  for (const subject of ['urdu', 'islamiat', 'general_knowledge', 'social_studies']) {
    it(`prints ${subject} with Urdu chrome and no English labels`, () => {
      const html = R.renderPaper({ examJson: exam(), grade: 1, subject }).split('<body>')[1];
      ['نام طالب علم', 'رول نمبر', 'کل نمبر', 'حاصل کردہ نمبر', 'خالی جگہ پُر کریں', 'کثیرالانتخابی سوالات', '[2 نمبر]',
        'حروف جوڑ کر الفاظ بنائیں', 'کالم الف', 'کالم ب'].forEach((s) => expect(html).toContain(s));
      ['Student Name', 'Total Marks', '>Instructions<', 'Read all questions carefully', 'Fill in the blanks', '>MCQs<',
        'marks]', 'mark]', '>Match the Column<', 'Column A', 'Column B'].forEach((s) => expect(html).not.toContain(s));
    });
  }

  it('leaves the empty instructions box off', () => {
    expect(R.renderPaper({ examJson: exam(), grade: 3, subject: 'urdu' })).not.toContain('class="instructions"');
  });

  it('does not change what the stored paper says', () => {
    const e = exam();
    R.renderPaper({ examJson: e, grade: 2, subject: 'urdu' });
    expect(e._paperLang).toBeUndefined();
  });
});

describe('papers this does not touch', () => {
  it('keeps a G1-5 English-medium paper in English', () => {
    const html = R.renderPaper({ examJson: exam(), grade: 3, subject: 'english' });
    ['Student Name', 'Read all questions carefully', '[2 marks]', 'Column A'].forEach((s) => expect(html).toContain(s));
  });
  it('keeps a G6-12 paper without the language flag as before', () => {
    expect(R.renderPaper({ examJson: exam(), grade: 8, subject: 'urdu' })).toContain('Student Name');
  });
});
