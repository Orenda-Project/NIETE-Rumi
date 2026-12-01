'use strict';
/**
 * The video after a practice round (A/B test ict-quiz-practice-door, arm B; bd-ek4vxb.5.2). A round's topics are
 * free-form lesson titles, so the reviewed table video-match.json matches them by grade and pattern, first match wins.
 * A row with vid null blocks a video for that topic (no video teaches it well enough). No match, no video.
 */
const TABLE = require('../../../shared/services/quiz/test-practice/video-match.json');
const V = require('../../../shared/services/quiz/test-practice/videos');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ADJ3 = { vid: '434359d2-7cdb-4366-8477-c07be166faea', title: 'Words That Describe Nouns' };

describe('the table', () => {
  test('every row: a grade 1-5, a pattern that compiles, a video id and its title, or null to block', () => {
    expect(TABLE.rows.length).toBeGreaterThan(40);
    TABLE.rows.forEach((r) => {
      expect([1, 2, 3, 4, 5]).toContain(r.grade);
      expect(() => new RegExp(r.pattern, 'i')).not.toThrow();
      if (r.vid === null) expect(r.title).toBeUndefined();
      else { expect(r.vid).toMatch(UUID); expect(typeof r.title).toBe('string'); }
    });
  });
  test('never the G2 Socratic adjectives video (it has no ready quiz)', () => {
    expect(JSON.stringify(TABLE)).not.toMatch(/c4594bad/);
  });
});

describe('videoFor(grade, topics)', () => {
  test('a real lesson topic finds its video', () => {
    expect(V.videoFor('3', ['Drafting and Editing Sentences with Adjectives'])).toEqual(ADJ3);
    expect(V.videoFor(4, ['WH-Questions'])).toEqual({ vid: '89b365ca-d14d-4a9a-9147-7eb5687c6a24', title: expect.any(String) });
  });
  test('a blocked topic gets no video even when a later row would match it', () => {
    expect(V.videoFor('3', ['Comparative and Superlative Adjectives'])).toBeNull();
    expect(V.videoFor('3', ['Present Perfect and Contractions'])).toBeNull();
  });
  test('no match, another grade, or nothing to match → null', () => {
    expect(V.videoFor('3', ['Naming words'])).toBeNull();
    expect(V.videoFor('4', ['Invitation writing'])).toBeNull();
    expect(V.videoFor('1', ['Pronouncing one-syllable words and naming objects'])).toBeNull();
    expect(V.videoFor('3', [])).toBeNull();
    expect(V.videoFor(null, ['Adjectives'])).toBeNull();
    expect(V.videoFor('3', [null, ''])).toBeNull();
  });
  test('the first topic with a video wins; a blocked or unmatched one is passed over', () => {
    expect(V.videoFor('3', ['Naming words', 'Comparative and Superlative Adjectives', 'Adjectives', 'Adverbs'])).toEqual(ADJ3);
  });
});

describe('forRound(grade, items, result)', () => {
  const items = [
    { qid: 'a1', topic: 'Adverbs' }, { qid: 'a2', topic: 'Adverbs' },
    { qid: 'j1', topic: 'Adjectives' }, { qid: 'j2', topic: 'Adjectives' }, { qid: 'j3', topic: 'Adjectives' },
  ];
  const res = (wrong) => ({ items: items.map((i) => ({ qid: i.qid, right: !wrong.includes(i.qid) })) });
  test('the topic the child missed most comes first', () => {
    expect(V.forRound('3', items, res(['a1', 'j1', 'j2']))).toEqual(ADJ3);
    expect(V.forRound('3', items, res(['a1', 'a2', 'j1'])).vid).toBe('ca9b6d2b-5648-44c3-aeb4-67e413a86d27');
  });
  test('all right: the round\'s own topics, in order', () => {
    expect(V.forRound('3', items, res([])).vid).toBe('ca9b6d2b-5648-44c3-aeb4-67e413a86d27');
  });
  test('an old round stored without topics, or nothing at all → null', () => {
    expect(V.forRound('3', [{ qid: 'x' }], { items: [{ qid: 'x', right: false }] })).toBeNull();
    expect(V.forRound('3', null, null)).toBeNull();
  });
});
