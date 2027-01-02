'use strict';
/**
 * What was said in a lesson goes out of the report data; the scores, the advice and the shape stay.
 * All names and sentences here are made up.
 */
const { wordsOut } = require('../../bot/shared/services/seven-day-cleanup/words-out');

const LESSON = 'Teacher: Open your books at page twelve. What do plants need to grow? Student: Plants need water and sunlight to grow. '
  + 'Teacher: Very good, sit down. پودوں کو بڑھنے کے لیے پانی اور دھوپ چاہیے';
const out = (value, extra = {}) => wordsOut(value, { heard: [LESSON], ...extra });

describe('places that always hold what somebody said', () => {
  test('quotes, evidence, moments, answers and transcripts are emptied, whatever they hold', () => {
    const given = {
      quote: 'Anything', source_quote: 'Anything', evidence: 'Anything', rumi_evidence: 'Anything', evidence_sw: 'Anything', evidence_translation: 'Anything',
      what_happened: 'Anything', what_hened: 'Anything', visible_text: 'Anything', transcript: 'Anything', examples: ['One', 'Two'], ev_C3: 'Anything', fid_e_2: 'Anything',
      questions: [{ answer: 'Anything' }], moment: { text: 'Anything' },
    };
    const { value } = out(given);
    expect(value).toEqual({
      quote: '', source_quote: '', evidence: '', rumi_evidence: '', evidence_sw: '', evidence_translation: '',
      what_happened: '', what_hened: '', visible_text: '', transcript: '', examples: ['', ''], ev_C3: '', fid_e_2: '',
      questions: [{ answer: '' }], moment: { text: '' },
    });
  });

  test('a list of evidence keeps its times and where each piece came from', () => {
    const { value } = out({ levels: { C1: { level: 3, set_by: 'ai', evidence: [{ quote: 'Plants need water', time: '[04:10]', source: 'audio' }] } } });
    expect(value).toEqual({ levels: { C1: { level: 3, set_by: 'ai', evidence: [{ quote: '', time: '[04:10]', source: 'audio' }] } } });
  });

  test('evidence filed under a section code is emptied too', () => {
    expect(out({ obs612: { evidence: { B2: 'Anything', C1: ['One'] }, levels: { B2: '3' } } }).value)
      .toEqual({ obs612: { evidence: { B2: '', C1: [''] }, levels: { B2: '3' } } });
  });
});

describe('every other text', () => {
  test('goes when it repeats five words of the lesson in a row, in either script and whatever the punctuation', () => {
    const { value } = out({ strength_note: 'Children said plants need water, and sunlight to grow!', note: 'بچے نے کہا بڑھنے کے لیے پانی اور دھوپ' });
    expect(value).toEqual({ strength_note: '', note: '' });
  });

  test('stays when it only shares a few words', () => {
    const given = { area: 'Ask what plants need before you tell them', because: 'Most children answered', growth: 'Open your books slowly next time' };
    expect(out(given).value).toEqual(given);
  });

  test('a short quotation of the lesson inside a sentence of ours takes the sentence with it; a phrase to try does not', () => {
    const { value } = out({ seen: 'You closed it with "sit down" and moved on', try_this: 'Ask "how do you know that?" and wait', urdu: 'آپ نے کہا «دھوپ چاہیے» پھر رکے' });
    expect(value).toEqual({ seen: '', try_this: 'Ask "how do you know that?" and wait', urdu: '' });
  });

  test('a summary of evidence goes as soon as it quotes anybody: a translated quote is a quote', () => {
    const { value } = out({ evidence_summary: 'The teacher asked "what does a tree eat"', evidence_summary_2: 'Asked three open questions' });
    expect(value).toEqual({ evidence_summary: '', evidence_summary_2: 'Asked three open questions' });
  });

  test('the topic of the lesson stays even if the teacher read it out', () => {
    const given = { topic: 'What do plants need to grow', title: 'Plants need water and sunlight to grow', lesson_label: 'plants need water and sunlight to grow' };
    expect(out(given).value).toEqual(given);
  });

  test('without the lesson text only the places that always hold words are emptied', () => {
    expect(wordsOut({ quote: 'x', note: 'Plants need water and sunlight to grow' }, {}).value).toEqual({ quote: '', note: 'Plants need water and sunlight to grow' });
  });
});

describe('links to files that are gone', () => {
  test('are emptied wherever they stand; other links stay', () => {
    const gone = new Set(['audio/u1/answer.ogg', 'https://files.example/b/reports/r1.png']);
    const given = { questions: [{ audio_url: 'audio/u1/answer.ogg', asked_at: '2027-01-02' }], teacher_delivery: { report_key: 'https://files.example/b/reports/r1.png', status: 'sent' }, plan: 'lesson_plans/p.pdf' };
    expect(out(given, { gone }).value).toEqual({ questions: [{ audio_url: '', asked_at: '2027-01-02' }], teacher_delivery: { report_key: '', status: 'sent' }, plan: 'lesson_plans/p.pdf' });
  });
});

describe('a quiz made from the lesson', () => {
  test('loses the quotes, examples and people it was made from and keeps what the class gets', () => {
    const given = {
      digest: { slos: [{ statement: 'Plants need water and sunlight to grow', evidence_quote: 'x' }], examples_used: ['x'], people: [{ ur: 'x', en: 'y' }], key_terms: [{ term: 'sunlight', as_spoken: 'x' }] },
      author_attempts: [{ attempt: '1', errors: ['x'] }], source_fidelity: { items: [{ quote: 'x', ok: true }], teaching_errors: [{ said: 'x' }] }, lesson_summary: 'Plants need water and sunlight to grow', link: 'https://example.org/q',
    };
    expect(out(given, { rules: 'quiz' }).value).toEqual({
      digest: { slos: [{ statement: 'Plants need water and sunlight to grow', evidence_quote: '' }], examples_used: [''], people: [{ ur: '', en: '' }], key_terms: [{ term: 'sunlight', as_spoken: '' }] },
      author_attempts: [{ attempt: '1', errors: [''] }], source_fidelity: { items: [{ quote: '', ok: true }], teaching_errors: [{ said: '' }] }, lesson_summary: 'Plants need water and sunlight to grow', link: 'https://example.org/q',
    });
  });
});

describe('what never changes', () => {
  test('numbers, yes or no, empty places, the order and the names of fields', () => {
    const given = { scores: { total: 31, max: 40, pct: 77.5 }, ok: true, none: null, list: [], deep: { a: { b: [1, { c: 2 }] } } };
    expect(out(given)).toEqual({ value: given, emptied: 0 });
  });

  test('what it was given is left alone, and it says how many texts it emptied', () => {
    const given = { quote: 'x', list: [{ evidence: 'y' }, { evidence: '' }] };
    const copy = JSON.parse(JSON.stringify(given));
    expect(out(given).emptied).toBe(2);
    expect(given).toEqual(copy);
  });

  test('nothing, a number or a plain text in place of report data', () => {
    for (const v of [null, undefined, 7, 'free text']) expect(out(v)).toEqual({ value: v, emptied: 0 });
  });
});
