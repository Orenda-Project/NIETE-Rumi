'use strict';
/**
 * bd-5jmnfj.34 (v42 W-SC3, queue #442) — G5 Science key points no word rule can separate (Q3(a) "weather patterns",
 * a K5 point paying "thoroughly", the needle/iron magnetic pairing, the vaccine mechanism) are judged by a model of
 * another family than the writer. Behind the app_settings switch assessment_g5_science_key_judge_enabled (off).
 */
const J = require('../../bot/shared/services/assessment/fde-science-key-judge');

const q3 = (question, points, extra = {}) => ({
  slot: 'science.C.Q3a', question, marks: points.length, answer: 'x',
  scheme: { points: points.map((text) => ({ text, marks: 1, kind: 'K' })), accept: [] }, ...extra,
});
const paper = () => ({
  unseen: {
    A: [{ slot: 'science.A.Q1a', question: 'Which is magnetic?', options: ['iron', 'wood'], answer: 'iron' }],
    C: [
      q3('Name two ways the weather affects farmers.', ['Rain waters the crops', 'Weather patterns']),
      q3('How does a vaccine protect a child from polio?', ['The vaccine kills the polio virus in the body', 'It is given as drops']),
      { slot: 'science.B.Q2b', question: 'Answer the questions.', questions: [
        { question: 'Which objects does a magnet pull?', scheme: { points: [{ text: 'Needle and iron nail are magnetic', marks: 1 }] } },
      ] },
    ],
  },
});

describe('entries', () => {
  test('collects every G5 Science written item with marking points, numbered, MCQs left out', () => {
    const e = J.entries(paper());
    expect(e.map((x) => x.slot)).toEqual(['science.C.Q3a', 'science.C.Q3a', 'science.B.Q2b']);
    expect(e.map((x) => x.n)).toEqual([1, 2, 3]);
    expect(e[1].points).toEqual(['The vaccine kills the polio virus in the body', 'It is given as drops']);
  });
  test('ignores other subjects and empty papers', () => {
    expect(J.entries({ unseen: { A: [{ slot: 'english.C.Q3', question: 'q', scheme: { points: [{ text: 'p' }] } }] } })).toEqual([]);
    expect(J.entries(null)).toEqual([]);
  });
});

describe('prompt', () => {
  test('numbers each item and point and names the four faults', () => {
    const p = J.prompt(J.entries(paper()));
    expect(p).toMatch(/1\. Name two ways the weather/);
    expect(p).toMatch(/2\) Weather patterns/);
    for (const f of ['wrong', 'vague', 'filler', 'off_question']) expect(p).toContain(f);
    expect(p).toMatch(/Grade 5/);
  });
});

describe('rows', () => {
  test('a flagged point becomes a key_judge re-ask row on its slot, naming the point and why', () => {
    const e = J.entries(paper());
    const r = J.rows({ flags: [
      { n: 1, point: 2, fault: 'vague', why: 'names no pattern a child could state' },
      { n: 2, point: 1, fault: 'wrong', why: 'a vaccine trains the body; it does not kill the virus' },
    ] }, e);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ slot: 'science.C.Q3a', reason: 'key_judge' });
    expect(r[0].items).toHaveLength(2);
    expect(r[0].items[0]).toMatch(/Weather patterns/);
    expect(r[0].items[0]).toMatch(/too vague/);
    expect(r[0].items[1]).toMatch(/trains the body/);
  });
  test('flags naming no real item, point or fault are dropped; a junk reply gives none', () => {
    const e = J.entries(paper());
    expect(J.rows({ flags: [{ n: 9, point: 1, fault: 'wrong' }, { n: 1, point: 7, fault: 'wrong' }, { n: 1, point: 1, fault: 'style' }] }, e)).toEqual([]);
    expect(J.rows(null, e)).toEqual([]);
    expect(J.rows({ flags: 'none' }, e)).toEqual([]);
  });
});

describe('judge', () => {
  test('asks once and returns the rows', async () => {
    const ask = jest.fn().mockResolvedValue({ flags: [{ n: 3, point: 1, fault: 'wrong', why: 'a needle is steel' }] });
    const r = await J.judge({ examJson: paper(), ask });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(r[0].slot).toBe('science.B.Q2b');
  });
  test('never throws: a failed call gives no rows and is reported', async () => {
    const onError = jest.fn();
    await expect(J.judge({ examJson: paper(), ask: () => Promise.reject(new Error('down')), onError })).resolves.toEqual([]);
    expect(onError).toHaveBeenCalled();
  });
  test('a paper with nothing to judge makes no call', async () => {
    const ask = jest.fn();
    expect(await J.judge({ examJson: { unseen: {} }, ask })).toEqual([]);
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('note', () => {
  test('null without key_judge rows; otherwise names the points and asks for a correct, markable point', () => {
    expect(J.note([{ slot: 's', reason: 'answer', items: ['x'] }])).toBeNull();
    const n = J.note([{ slot: 's', reason: 'key_judge', items: ['Q (point «Weather patterns» is too vague: y)'] }]);
    expect(n).toMatch(/Weather patterns/);
    expect(n).toMatch(/correct/i);
  });
});

describe('shortfall (the switch)', () => {
  const P = {};
  test('off: no call, no rows', async () => {
    const ask = jest.fn();
    expect(await J.shortfall({ key: 'science', P, examJson: paper(), isOn: async () => false, ask })).toEqual([]);
    expect(ask).not.toHaveBeenCalled();
  });
  test('a switch that cannot be read is off', async () => {
    const ask = jest.fn();
    expect(await J.shortfall({ key: 'science', P, examJson: paper(), isOn: () => Promise.reject(new Error('db')), ask })).toEqual([]);
    expect(ask).not.toHaveBeenCalled();
  });
  test('on: G5 Science is judged; other subjects and Grade 3-4 papers are not', async () => {
    const ask = jest.fn().mockResolvedValue({ flags: [{ n: 1, point: 2, fault: 'vague', why: 'v' }] });
    const on = async () => true;
    expect(await J.shortfall({ key: 'science', P, examJson: paper(), isOn: on, ask })).toHaveLength(1);
    expect(await J.shortfall({ key: 'english', P, examJson: paper(), isOn: on, ask })).toEqual([]);
    expect(await J.shortfall({ key: 'science', P: { g5_rules: false }, examJson: paper(), isOn: on, ask })).toEqual([]);
    expect(ask).toHaveBeenCalledTimes(1);
  });
  test('the switch key', () => {
    expect(J.SWITCH_KEY).toBe('assessment_g5_science_key_judge_enabled');
  });
});

describe('reviewer', () => {
  test('a model of another family than the writer', () => {
    const r = J.reviewer('google/gemini-3.1-pro-preview', ['google/gemini-x', 'anthropic/claude-sonnet-5']);
    expect(r).toBe('anthropic/claude-sonnet-5');
    expect(J.reviewer('anthropic/claude-sonnet-5', ['anthropic/claude-sonnet-5'])).toBeNull();
  });
});
