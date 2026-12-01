'use strict';
/**
 * bd-snkn32.58.13 — the matrix's `days` (assessment_topics.days) count the book as it was before lp_splits.json split
 * a day in two. Every split adds a part-2 row ("<id>b", part: 2), so a positional all[d - 1] lands one row early per
 * split before it. Live: G5 English ch13 "Survival Haiku" (days 115–116) landed on ch13_seg5, a grammar day. Matrix
 * days are counted over the book without part-2 rows; a goal may still land on part 2 when its words fit it.
 */
const G = require('../../bot/shared/services/lp-k5-own-goal');
const catalog = require('../../bot/data/lp_catalog.json');

const lesson = (id, type, extra = {}) => ({ lesson_id: id, lp_type: type, pages: [], ...extra });
/** Chapter 1 has a split day 2 (2 + 2b); chapter 2 follows. Unsplit, ch2_seg1 is day 5, ch2_seg2 day 6. */
const BOOK = {
  chapters: [
    { number: 1, lessons: [lesson('c1_s1', 'content'), lesson('c1_s2', 'content', { part: 1, topic: 'Connectors' }), lesson('c1_s2b', 'content', { part: 2, topic: 'Verbs in action' }), lesson('c1_s3', 'content'), lesson('c1_s995', 'assessment')] },
    { number: 2, lessons: [lesson('c2_s1', 'content', { topic: 'Haiku' }), lesson('c2_s2', 'content', { topic: 'Formal letter' })] },
  ],
};
const topic = (o) => ({ chapter_number: 2, pages: [], days: [], ...o });

describe('matrix days count the book before its split days', () => {
  it('a day after a split lands on the day the matrix means, not one early', () => {
    expect(G.dayFor(topic({ days: [5] }), BOOK).lesson_id).toBe('c2_s1');
    expect(G.dayFor(topic({ days: [6] }), BOOK).lesson_id).toBe('c2_s2');
  });
  it('the split day itself is part 1; a goal whose words fit part 2 lands on part 2', () => {
    expect(G.dayFor(topic({ chapter_number: 1, days: [2] }), BOOK).lesson_id).toBe('c1_s2');
    expect(G.dayForGoal(topic({ chapter_number: 1, days: [2] }), BOOK, 'Use verbs in action').lesson_id).toBe('c1_s2b');
    expect(G.dayForGoal(topic({ chapter_number: 1, days: [2] }), BOOK, 'Choose connectors').lesson_id).toBe('c1_s2');
  });
  it('goal rows order by the real day', () => {
    const [row] = G.k5GoalRows([topic({ name: 'Letter', days: [6] })], BOOK);
    expect(row.segment_id).toBe('c2_s2');
  });
});

describe('the real catalogue: G5 English ch13 (two split days before it)', () => {
  const book = catalog.books.find((b) => Number(b.grade) === 5 && b.subject_key === 'english');
  const ch13 = (o) => ({ chapter_number: 13, ...o });
  it('the matrix rows land on their own days (staging matrix, 29 Nov)', () => {
    expect(G.dayFor(ch13({ days: [110], pages: [165, 166] }), book).lesson_id).toBe('grade_5_english_ch13_seg1');
    expect(G.dayFor(ch13({ days: [113], pages: [169] }), book).lesson_id).toBe('grade_5_english_ch13_seg4');
    expect(G.dayFor(ch13({ days: [115, 116], pages: [172, 173, 174] }), book).lesson_id).toBe('grade_5_english_ch13_seg6');
  });
  it('Survival Haiku: the haiku goal on the haiku day, the letter goal on the letter day', () => {
    const haiku = ch13({ days: [115, 116], pages: [172, 173, 174] });
    expect(G.dayForGoal(haiku, book, 'Write a haiku about survival').lesson_id).toBe('grade_5_english_ch13_seg6');
    expect(G.dayForGoal(haiku, book, 'Write a formal letter on preparedness').lesson_id).toBe('grade_5_english_ch13_seg7');
  });
  it('Connector Choices + Verbs in Action: a verbs goal reaches the split day\'s part 2 (where the split has landed)', () => {
    const grammar = ch13({ days: [114], pages: [170, 171, 172] });
    const split = book.chapters.some((c) => c.lessons.some((l) => l.lesson_id === 'grade_5_english_ch13_seg5b'));
    expect(G.dayForGoal(grammar, book, 'Use regular and irregular verbs').lesson_id).toBe(split ? 'grade_5_english_ch13_seg5b' : 'grade_5_english_ch13_seg5');
    expect(G.dayForGoal(grammar, book, 'Use choice connectors').lesson_id).toBe('grade_5_english_ch13_seg5');
  });
});
