/**
 * bd-5jmnfj.4.61 — the 30 Nov G1 English paper from main drew a pig (Q3 "p + ig = pig"). Amena, 1 Dec: no ban,
 * "just make sure there arent too many of it all over". Sandbox count (v51 work folder): 14 of 57 G1 English
 * papers carried a pig word, 10 of 14 Word Families questions picked "pig" with its picture. So: the writer is
 * told to keep pig/pork rare and pick big, dig, fig or wig first, and a paper with a second pig item has that
 * item asked again. One pig item stays allowed.
 *
 * Pure. The item shape is a real sandbox paper's Word Families row (paper aedbeeab, 26 Oct).
 */

const Banned = require('../../bot/shared/services/assessment/fde-banned-words');
const Prompt = require('../../bot/shared/services/assessment/fde-early-prompt');
const Fresh = require('../../bot/shared/services/assessment/fde-oral-fresh-words');
const Patterns = require('../../bot/shared/services/assessment/patterns');

const PIG_WF = { slot: 'g1.english.A.Q3', question: 'p + ig = ____', answer: 'pig', scheme: { accept: ['PIG'] }, picture: { kind: 'object', name: 'pig' } };
const HOG_RHYME = { slot: 'g1.english.B.Q6', question: 'dog', answer: 'log', accept: ['fog', 'hog'], picture: { kind: 'object', name: 'dog' } };
const PIG_PICTURE = { slot: 'g1.english.B.Q7', question: '', answer: 'pig', picture: { kind: 'object', name: 'pig' } };
const FIG_WF = { slot: 'g1.english.A.Q3', question: 'f + ig = ____', answer: 'fig', picture: { kind: 'object', name: 'fig' } };
const paper = (a, b) => ({ seen: {}, unseen: { subjective: { 'Word Families': a, 'Rhyming Pairs': b } } });

describe('rareShortfall: at most one pig/pork item a paper', () => {
  test('one pig item is fine', () => {
    expect(Banned.rareShortfall(paper([PIG_WF, FIG_WF], []))).toEqual([]);
  });

  test('a second item with a pig word (text or picture) is asked again; the first stays', () => {
    const out = Banned.rareShortfall(paper([PIG_WF], [HOG_RHYME]));
    expect(out).toEqual([{ slot: 'g1.english.B.Q6', reason: 'rare', items: ['dog → hog'] }]);
    const pics = Banned.rareShortfall({ seen: {}, unseen: { subjective: { 'Word Families': [PIG_WF], 'Name the Picture': [PIG_PICTURE] } } });
    expect(pics.map((r) => r.slot)).toEqual(['g1.english.B.Q7']);
  });

  test('reads Urdu pig words as whole words only (سورج is the sun)', () => {
    const ur = (q) => ({ slot: 'g1.urdu.A.Q1', question: q });
    expect(Banned.rareShortfall({ seen: {}, unseen: { s: { MCQs: [ur('سور'), ur('خنزیر')] } } })).toHaveLength(1);
    expect(Banned.rareShortfall({ seen: {}, unseen: { s: { MCQs: [ur('سورج'), ur('سورج نکلا')] } } })).toEqual([]);
  });

  test('answerShortfall carries it and answerNote asks for other words', () => {
    const P = Patterns.get('fde_g1_2026').subjects.english;
    const short = Prompt.answerShortfall(paper([PIG_WF], [HOG_RHYME]), P);
    expect(short.some((f) => f.reason === 'rare')).toBe(true);
    expect(Prompt.answerNote(short, P)).toMatch(/big, dig, fig or wig/);
  });
});

test('the picture rule tells the writer to keep pig and pork rare', () => {
  expect(Prompt.PICTURE_RULE).toMatch(/pig/i);
  expect(Prompt.PICTURE_RULE).toMatch(/big, dig, fig or wig/);
});

test('the read-aloud fallback words carry no pig', () => {
  expect(Fresh.BANK_EN).not.toContain('pig');
});
