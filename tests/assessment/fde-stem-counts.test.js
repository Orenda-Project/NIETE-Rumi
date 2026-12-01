'use strict';
// A question's own wording must ask for the number the paper's pattern prints and marks. Seen on G5 English
// (Sonnet, 1 Dec 2026): "Pick five nouns… Three of them will be marked." under "Choose three nouns and three
// verbs", and "Write the four pairs of rhyming words you find (two pairs)." under "Write down FOUR rhyming words".
const { stemCounts } = require('../../bot/shared/services/assessment/fde-stem-counts');

const COMP = {
  slot: 'english.B.Q2',
  parts_spec: [
    { key: 'questions', n: 5 },
    { key: 'pick', instruction_en: 'Choose three nouns and three verbs from the given passage.', pick: { Nouns: 3, Verbs: 3 } },
  ],
};
const RHYME = { slot: 'english.C.Q5', instruction_en: 'Write down FOUR rhyming words from the poem “{q}”' };
const exam = (unseen, slots = [COMP, RHYME]) => ({ _layout: { sections: [{ id: 'B', slots }] }, unseen });
const comp = (questions) => ({ subjective: { 'Comprehension Passage': [{ slot: 'english.B.Q2', parts: [
  { key: 'questions', questions: [{ question: 'Why did he pick five apples?' }] },
  { key: 'pick', questions },
] }] } });
const rhyme = (main_question) => ({ subjective: { 'Rhyming Words': [{ slot: 'english.C.Q5', main_question }] } });

describe('stemCounts', () => {
  it('puts the pattern count into a pick stem and drops the "will be marked" sentence', () => {
    const out = stemCounts(exam(comp([
      { question: 'Pick five nouns from the passage and write them exactly as they appear. Three of them will be marked.' },
      { question: 'Pick five verbs from the passage. Write them exactly as they appear.' },
    ])));
    const qs = out.examJson.unseen.subjective['Comprehension Passage'][0].parts[1].questions;
    expect(qs[0].question).toBe('Pick three nouns from the passage and write them exactly as they appear.');
    expect(qs[1].question).toBe('Pick three verbs from the passage. Write them exactly as they appear.');
    expect(out.notes).toHaveLength(2);
  });

  it('leaves the other comprehension parts alone', () => {
    const out = stemCounts(exam(comp([{ question: 'Pick three nouns from the passage.' }])));
    const parts = out.examJson.unseen.subjective['Comprehension Passage'][0].parts;
    expect(parts[0].questions[0].question).toBe('Why did he pick five apples?');
    expect(parts[1].questions[0].question).toBe('Pick three nouns from the passage.');
    expect(out.notes).toHaveLength(0);
  });

  it('makes a rhyming stem ask for the pairs the instruction counts, once', () => {
    const out = stemCounts(exam(rhyme('Read the poem lines. Write the four pairs of rhyming words you find (two pairs).')));
    expect(out.examJson.unseen.subjective['Rhyming Words'][0].main_question)
      .toBe('Read the poem lines. Write the two pairs of rhyming words you find.');
    expect(out.notes).toHaveLength(1);
  });

  it('does not touch a rhyming stem that already agrees', () => {
    const q = 'Read the poem and write two pairs of rhyming words from it.';
    const out = stemCounts(exam(rhyme(q)));
    expect(out.examJson.unseen.subjective['Rhyming Words'][0].main_question).toBe(q);
    expect(out.notes).toHaveLength(0);
  });

  it('reads digits as well as words', () => {
    const out = stemCounts(exam(rhyme('Write 4 pairs of rhyming words.')));
    expect(out.examJson.unseen.subjective['Rhyming Words'][0].main_question).toBe('Write two pairs of rhyming words.');
  });

  it('never throws on a paper without a layout', () => {
    expect(stemCounts({}).notes).toEqual([]);
    expect(stemCounts(null).examJson).toBeNull();
  });
});

describe('keyFixes runs stemCounts', () => {
  it('a G5 English rhyming stem leaves the key fixes asking for two pairs', () => {
    const { keyFixes } = require('../../bot/shared/services/assessment/fde-g5-key-fixes');
    const out = keyFixes(exam(rhyme('Write the four pairs of rhyming words you find (two pairs).')));
    expect(out.examJson.unseen.subjective['Rhyming Words'][0].main_question).toBe('Write the two pairs of rhyming words you find.');
  });
});
