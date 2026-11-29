/**
 * bd-gwk7wf.1 / bd-dl0c2y — the Unseen half of a G1-5 paper carries exactly the types she asked for.
 *
 * The 18 Nov sandbox run (bd-gwk7wf, one question per type) came back with types dropped
 * (Urdu G1 MCQs, Urdu G1 Brief Answers), relabelled (English G1 Rewriting printed as "Rewrite
 * Sentences", Urdu G1 Story Completion printed as "Story Writing") and over-counted (Urdu G1/G4
 * Listening, Speaking and Reading x2; GK G1 Fill in the blanks and True/False x2). The fixture is
 * the first stored version of each of those 20 papers, read from the sandbox database.
 */

const FIXTURE = require('./fixtures/type-fit/sandbox-2026-11-18.json');
const Fit = require('../../bot/shared/services/assessment/unseen-type-fit');

const clone = (o) => JSON.parse(JSON.stringify(o));
const find = (grade, subject, firstType) => FIXTURE.papers.find((p) => p.grade === grade
  && p.subject === subject && p.asked[0].id === firstType);
const typesOf = (exam) => {
  const out = {};
  for (const cat of ['objective', 'subjective']) {
    for (const [t, list] of Object.entries((exam.unseen || {})[cat] || {})) {
      if (Array.isArray(list) && list.length) out[t] = (out[t] || 0) + list.length;
    }
  }
  return out;
};
const run = (paper) => {
  const exam = { unseen: clone(paper.unseen) };
  const result = Fit.fitUnseen(exam, paper.asked);
  return { exam, result, types: typesOf(exam) };
};

describe('fitUnseen on the 18 Nov sandbox papers', () => {
  test('English G1: "Rewrite Sentences" written for Rewriting is filed as Rewriting', () => {
    const { types, result } = run(find(1, 'english', 'Brief Answers'));
    expect(types.Rewriting).toBe(1);
    expect(types['Rewrite Sentences']).toBeUndefined();
    expect(result.relabelled).toEqual([{ from: 'Rewrite Sentences', to: 'Rewriting' }]);
    expect(result.missing).toEqual([]);
  });

  test('Urdu G1: "Story Writing" written for Story Completion is filed as Story Completion', () => {
    const { types, result } = run(find(1, 'urdu', 'Story Completion'));
    expect(types).toEqual({ 'Story Completion': 1, 'Simple Writing': 1 });
    expect(result.relabelled).toEqual([{ from: 'Story Writing', to: 'Story Completion' }]);
  });

  test('Urdu G1: Listening, Speaking and Reading x2 are cut to the one she asked for each', () => {
    const { types, result } = run(find(1, 'urdu', 'Brief Answers'));
    expect(types.Listening).toBe(1);
    expect(types.Speaking).toBe(1);
    expect(types.Reading).toBe(1);
    expect(result.removed).toBe(3);
  });

  test('Urdu G1: the dropped Brief Answers is reported missing, nothing else', () => {
    const { result } = run(find(1, 'urdu', 'Brief Answers'));
    expect(result.missing).toEqual([{ id: 'Brief Answers', count: 1, category: 'objective' }]);
  });

  test('Urdu G1: the dropped MCQs is reported missing', () => {
    const { result } = run(find(1, 'urdu', 'MCQs'));
    expect(result.missing).toEqual([{ id: 'MCQs', count: 1, category: 'objective' }]);
  });

  test('Urdu G4: 11 questions for 8 asked come back as 8', () => {
    const { types } = run(find(4, 'urdu', 'Brief Answers'));
    expect(Object.values(types).reduce((a, b) => a + b, 0)).toBe(8);
  });

  test('GK G1: 10 questions for 8 asked come back as 8, one of each', () => {
    const { types } = run(find(1, 'general_knowledge', 'MCQs'));
    expect(Object.values(types).reduce((a, b) => a + b, 0)).toBe(8);
    expect(Object.values(types).every((n) => n === 1)).toBe(true);
  });

  test('every paper: no asked type over its count, no more questions than asked', () => {
    for (const paper of FIXTURE.papers) {
      const { types, result } = run(paper);
      const total = Object.values(types).reduce((a, b) => a + b, 0);
      expect({ id: paper.request_id, over: total > paper.question_count }).toEqual({ id: paper.request_id, over: false });
      for (const t of paper.asked) {
        const got = Object.entries(types).filter(([k]) => Fit.sameType(k, t.id)).reduce((s, [, n]) => s + n, 0);
        expect(got).toBeLessThanOrEqual(t.count);
        if (!got) expect(result.missing.map((m) => m.id)).toContain(t.id);
      }
    }
  });

  test('a loose spelling of an asked type ("Fill in the blanks", "Long Questions") is kept under its own key', () => {
    const { exam, result } = run(find(1, 'islamiat', 'MCQs'));
    expect(exam.unseen.objective['Fill in the blanks']).toHaveLength(1);
    expect(exam.unseen.subjective['Long Questions']).toHaveLength(1);
    expect(result.relabelled).toEqual([]);
  });
});

describe('fitUnseen rules', () => {
  test('an asked type written under the other category moves to the one she asked in', () => {
    const exam = { unseen: { objective: {}, subjective: { 'Brief Answers': [{ question: 'a' }] } } };
    Fit.fitUnseen(exam, [{ id: 'Brief Answers', count: 1, category: 'objective' }]);
    expect(exam.unseen.objective['Brief Answers']).toHaveLength(1);
    expect(exam.unseen.subjective['Brief Answers']).toBeUndefined();
  });

  test('a synonym is not relabelled when she asked for that type too', () => {
    const exam = { unseen: { objective: { 'Rewrite Sentences': [{ question: 'a' }] }, subjective: {} } };
    const r = Fit.fitUnseen(exam, [{ id: 'Rewrite Sentences', count: 1, category: 'objective' },
      { id: 'Rewriting', count: 1, category: 'subjective' }]);
    expect(r.relabelled).toEqual([]);
    expect(r.missing).toEqual([{ id: 'Rewriting', count: 1, category: 'subjective' }]);
  });

  test('a type she did not ask for only fills what the asked types left short', () => {
    const exam = { unseen: { objective: { MCQs: [{ q: 1 }], Oddity: [{ q: 2 }, { q: 3 }] } } };
    const r = Fit.fitUnseen(exam, [{ id: 'MCQs', count: 1, category: 'objective' },
      { id: 'True/False', count: 1, category: 'objective' }]);
    expect(exam.unseen.objective.Oddity).toHaveLength(1);
    expect(r.removed).toBe(1);
  });

  test('a paper with no unseen half or no asked types is left alone', () => {
    expect(Fit.fitUnseen({ seen: {} }, [{ id: 'MCQs', count: 1 }]).missing).toEqual([]);
    expect(Fit.fitUnseen({ unseen: { objective: { MCQs: [{}] } } }, []).removed).toBe(0);
  });
});

describe('mergeMissing', () => {
  test('takes only the missing types from the second reply, in her category, at her count', () => {
    const exam = { unseen: { objective: { MSQs: [{ q: 'm' }] }, subjective: {} } };
    const second = { unseen: { objective: { 'Multiple Choice Questions': [{ q: 1 }, { q: 2 }], MSQs: [{ q: 'x' }] } } };
    const added = Fit.mergeMissing(exam, second, [{ id: 'MCQs', count: 1, category: 'objective' }]);
    expect(added).toBe(1);
    expect(exam.unseen.objective.MCQs).toEqual([{ q: 1 }]);
    expect(exam.unseen.objective.MSQs).toEqual([{ q: 'm' }]);
  });

  test('a second reply without the type adds nothing', () => {
    const exam = { unseen: { objective: {} } };
    expect(Fit.mergeMissing(exam, { unseen: { objective: {} } }, [{ id: 'MCQs', count: 1, category: 'objective' }])).toBe(0);
    expect(Fit.mergeMissing(exam, null, [{ id: 'MCQs', count: 1, category: 'objective' }])).toBe(0);
  });
});
