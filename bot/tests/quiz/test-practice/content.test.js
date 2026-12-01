'use strict';
/**
 * Practice door content checks (bd-ek4vxb.5.1). A child practises alone, so each question must stand on its own, carry
 * its own worked answer, and read at the child's grade. Fixtures are the bad items found on prod (v4 content review),
 * with names and wording kept, plus invented good ones. Pure.
 */
const C = require('../../../shared/services/quiz/test-practice/content');

const LRI = '⁦';
const FSI = '⁨';
const PDI = '⁩';
const item = (o = {}) => ({ text: 'Which word names a thing?', options: { A: 'cat', B: 'run', C: 'red' }, correct: 'A',
  worked: 'A naming word names a person, place or thing.', ...o });

describe('workedOf: the question\'s own answer for the child', () => {
  test('the right-answer feedback, without the praise opener', () => {
    expect(C.workedOf({ option_feedback: { correct: "That's right! 'Faster' compares two things." } })).toBe("'Faster' compares two things.");
    expect(C.workedOf({ option_feedback: { correct: 'Exactly! Ali is the fastest.' } })).toBe('Ali is the fastest.');
    expect(C.workedOf({ option_feedback: { correct: 'Correct! A protector guards.' } })).toBe('A protector guards.');
    expect(C.workedOf({ option_feedback: { correct: 'Yes, a hen is a bird.' } })).toBe('a hen is a bird.');
    expect(C.workedOf({ option_feedback: { correct: 'Well done! Cats run.' } })).toBe('Cats run.');
    expect(C.workedOf({ option_feedback: { correct: 'شاباش! بلی جانور ہے۔' } })).toBe('بلی جانور ہے۔');
  });
  test('a word like "Great" that starts the answer itself stays', () => {
    expect(C.workedOf({ option_feedback: { correct: 'Great means very big.' } })).toBe('Great means very big.');
  });
  test('no feedback → the explanation; neither → null', () => {
    expect(C.workedOf({ option_feedback: { wrong: {} }, explanation: ' Two things: add -er. ' })).toBe('Two things: add -er.');
    expect(C.workedOf({ option_feedback: { correct: 'Correct!' }, explanation: 'Use -est for three.' })).toBe('Use -est for three.');
    expect(C.workedOf({ option_feedback: null, explanation: '  ' })).toBeNull();
    expect(C.workedOf({})).toBeNull();
    expect(C.workedOf(null)).toBeNull();
  });
});

describe('lessonBound: needs the lesson to answer', () => {
  test.each([
    ["Which of these activities from the 'Report Inspector' task requires you to use ALL the new words?"],
    ['The teacher said, "Afraid was standing in FRONT of cat." What kind of word is afraid?'],
    ["Fatima's story ended with 'Finally, home.' Which of these could also be a good ending word?"],
    ['Which new word is on p.126?'],
    ['Which word did we learn in the lesson?'],
    ['Look at the textbook. Which word is a noun?'],
    ['استاد نے کیا کہا؟'],
    ['سبق میں کون سا لفظ آیا؟'],
  ])('%s', (text) => { expect(C.lessonBound(item({ text }))).toBe(true); });
  test('a lesson word in an option or the worked answer counts too', () => {
    expect(C.lessonBound(item({ options: { A: 'Songwriter', B: 'The Report Inspector', C: 'Comic' } }))).toBe(true);
    expect(C.lessonBound(item({ worked: 'A protector guards, as explained in the lesson.' }))).toBe(true);
  });
  test('a question that stands on its own passes', () => {
    expect(C.lessonBound(item())).toBe(false);
    expect(C.lessonBound(item({ text: 'We say thank you to show our ___.', options: { A: 'protector', B: 'gratitude', C: 'shelter' } }))).toBe(false);
    expect(C.lessonBound(item({ text: 'Which word is a pager?' }))).toBe(false);
  });
});

describe('tooHard: language for the grade', () => {
  test('G1-2: English inside Urdu with no isolate is garbled', () => {
    expect(C.tooHard(item({ text: 'اگر پنکی پوچھے «کیا do you like doing?» تو کیا جواب دیا جائے گا؟' }), '1')).toBe(true);
    expect(C.tooHard(item({ options: { A: '‏«I like to ___۔»', B: 'x', C: 'y' } }), '2')).toBe(true);
  });
  test('G1-2: English kept inside an isolate is fine', () => {
    const text = `پنکی پوچھتی ہے: ${LRI}"What do you like doing?"${PDI} تم کیا کہو گے؟`;
    expect(C.tooHard(item({ text, options: { A: `${LRI}I like drawing.${PDI}`, B: `${FSI}Pinky.${PDI}`, C: 'نہیں' },
      worked: `بتاؤ تمہیں کیا اچھا لگتا ہے: ${LRI}I like drawing.${PDI}` }), '1')).toBe(false);
  });
  test('G1-2: a hard word anywhere is too hard', () => {
    expect(C.tooHard(item({ options: { A: 'پڑھنے سے پہلے ایک معقول خیال', B: 'x', C: 'y' } }), '1')).toBe(true);
    expect(C.tooHard(item({ text: 'Which is a linking verb?' }), '2')).toBe(true);
    expect(C.tooHard(item({ worked: 'Big has one syllable.' }), 'Grade 1')).toBe(true);
  });
  test('G3-5: a hard word in the worked answer is too hard; in the question it is fine', () => {
    expect(C.tooHard(item({ worked: 'We use the superlative form here.' }), '4')).toBe(true);
    expect(C.tooHard(item({ worked: 'The comparative is faster.' }), '5')).toBe(true);
    expect(C.tooHard(item({ text: 'Which is the superlative of fast?' }), '4')).toBe(false);
    expect(C.tooHard(item({ text: 'کیا do you like?' }), '3')).toBe(false);
  });
  test('plain items and pure English at G1 pass', () => {
    expect(C.tooHard(item(), '1')).toBe(false);
    expect(C.tooHard(item({ text: 'کون سا جانور ہے؟', options: { A: 'بلی', B: 'میز', C: 'کرسی' }, worked: 'بلی جانور ہے۔' }), '1')).toBe(false);
  });
});

describe('fitFor: what the round builder accepts', () => {
  test('needs a worked answer, no lesson link and the grade\'s language', () => {
    expect(C.fitFor(item(), '3')).toBe(true);
    expect(C.fitFor(item({ worked: null }), '3')).toBe(false);
    expect(C.fitFor(item({ text: 'The teacher said so. Which is right?' }), '3')).toBe(false);
    expect(C.fitFor(item({ worked: 'A linking verb.' }), '4')).toBe(false);
  });
});

describe('targetOf / wordsOf: the word a question teaches', () => {
  test('the right option, as plain words', () => {
    expect(C.targetOf(item({ options: { A: "'Generations'!", B: 'x', C: 'y' } }))).toBe('generations');
    expect(C.targetOf(item({ correct: 'D' }))).toBe('');
    expect(C.wordsOf("What does the word 'generations' refer to?")).toBe(' what does the word generations refer to ');
  });
});
