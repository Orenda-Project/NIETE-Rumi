'use strict';
/**
 * bd-wpqqk8 — carrying a slide script onto a re-printed lesson version only when the
 * re-printed pages still say what the quiz would be written from.
 */
const Carry = require('../../shared/services/quiz/lp-source-carry');

const script = (over = {}) => ({
  meta: { topic: 'Nouns around us', chapterTitle: 'Naming words', sloDescriptions: ['Children name things they see'] },
  goal: 'Children find naming words in sentences',
  sloFull: 'Identify common nouns in simple sentences',
  sloCode: 'ENG-5-1', // never printed on the page: not part of the check
  iDo: {
    keyFact: 'A noun is a naming word for a person, place or thing',
    worked: { problem: 'The cat sat on the mat', work: ['cat is a thing', 'mat is a thing'], answer: 'cat, mat' },
    misconception: { slip: 'Children underline the verb sat', why: 'it is the action', fix: 'ask who or what' },
  },
  youDo: { problems: [{ prompt: 'Underline the nouns in: Ali kicked the ball', answer: 'Ali, ball' }] },
  wrap: { keyFacts: ['Nouns name people, places and things'], exitOptions: ['never printed check'] },
  ...over,
});

describe('quizText — the words a quiz is written from', () => {
  test('takes the fields the quiz digest reads, and nothing it never reads', () => {
    const t = Carry.quizText(script());
    ['Nouns around us', 'naming word', 'cat sat on the mat', 'underline the verb', 'kicked the ball', 'Nouns name people']
      .forEach((s) => expect(t.toLowerCase()).toContain(s.toLowerCase()));
    expect(t).not.toContain('ENG-5-1');
    expect(t).not.toContain('never printed check'); // exit options are never quiz material
    expect(t).not.toContain('Ali, ball');           // practice answers are never quiz material
  });

  test('a script with no plan text gives an empty string', () => {
    expect(Carry.quizText({})).toBe('');
    expect(Carry.quizText(null)).toBe('');
  });
});

describe('wordsOf', () => {
  test('lower-cases, splits on anything that is not a letter or digit, drops short Latin words', () => {
    expect([...Carry.wordsOf('The Cat, sat; on a MAT!')].sort()).toEqual(['cat', 'mat', 'sat', 'the']);
  });

  test('keeps numbers and Urdu words, ignoring zero-width joiners and tatweel', () => {
    const w = Carry.wordsOf('بچے ۲۳ گنتے ہیں‌ ـ 45 + 12');
    ['بچے', 'گنتے', 'ہیں', '۲۳', '45', '12'].forEach((x) => expect(w.has(x)).toBe(true));
  });

  test('a line broken with a hyphen on the page is joined again', () => {
    expect(Carry.wordsOf('nam-\ning word').has('naming')).toBe(true);
  });
});

describe('compare / decide', () => {
  const page = `TODAY Nouns around us. Naming words. Children name things they see.
    Children find naming words in sentences. Identify common nouns in simple sentences.
    I DO A noun is a naming word for a person, place or thing. The cat sat on the mat.
    cat is a thing mat is a thing cat, mat. Children underline the verb sat — it is the action; ask who or what.
    YOU DO Underline the nouns in: Ali kicked the ball. Nouns name people, places and things.`;

  test('the same plan on the page: every quiz word found, carried', () => {
    const c = Carry.compare(script(), page);
    expect(c.ratio).toBe(1);
    expect(c.missing).toEqual([]);
    expect(Carry.decide(c)).toBe('carry');
  });

  test('a page whose plan changed: the missing words are named and it is not carried', () => {
    const changed = page.replace('The cat sat on the mat', 'The dog ran in the park')
      .replace('cat is a thing mat is a thing cat, mat', 'dog is an animal park is a place')
      .replace('Ali kicked the ball', 'Sara drank some milk');
    const c = Carry.compare(script(), changed);
    expect(c.ratio).toBeLessThan(Carry.MIN_RATIO);
    expect(c.missing).toEqual(expect.arrayContaining(['cat', 'mat', 'kicked', 'ball']));
    expect(Carry.decide(c)).toBe('mismatch');
  });

  test('a page with no text layer is never a match', () => {
    expect(Carry.decide(Carry.compare(script(), ''))).toBe('no_page_text');
  });

  test('a script with too few words to prove anything is not carried', () => {
    const tiny = { goal: 'Count to ten' };
    expect(Carry.decide(Carry.compare(tiny, 'count to ten and more words on the page here'))).toBe('too_little_script');
  });

  test('the bar is the one the module names', () => {
    expect(Carry.MIN_RATIO).toBeGreaterThanOrEqual(0.9);
    expect(Carry.MIN_RATIO).toBeLessThanOrEqual(1);
  });
});
