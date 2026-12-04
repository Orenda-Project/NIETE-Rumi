/**
 * bd-o4anj2 — an edited or re-served paper is cleaned too.
 *
 * bd-firpy.5 strips a Bloom's label, a "(Based on …)" tag and a pasted recipe from a question, but only
 * when the writer makes the paper. A paper written before 1 Dec still carries them, and three roads copy
 * it without the writer: re-serving it to another teacher (paper-reuse `findDonor`, and the fixed set
 * through the same `clean`), editing it into a new version (`buildVersion`), and the edit screens that
 * load it (`loadVersion`, `_loadOwnedPaper` → `saveEdit` / `rerender`). Prod, 3 Dec: 184b4503 and
 * 9c855235 (versions of add0a909) and b917eb0e (re-served from 982a1a5f) still printed the tags.
 */
jest.mock('../../bot/shared/utils/constants', () => ({
  ...jest.requireActual('../../bot/shared/utils/constants'),
  WHATSAPP_TOKEN: 'test-token',
  PHONE_NUMBER_ID: 'test-phone-id',
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));

const { makeFakeDb } = require('./helpers/fake-postgrest');
let mockDb;
jest.mock('../../bot/shared/config/supabase', () => ({ from: (t) => mockDb.client.from(t) }));
const mockRenders = [];
jest.mock('../../bot/shared/storage/r2', () => ({
  uploadExamBuffer: jest.fn(async ({ userId, examId, filename }) => `exams/${userId}/${examId}/${filename}`),
  buildR2PublicUrl: (k) => `https://r2.example/${k}`,
  getPresignedUrl: jest.fn(async (u) => `${u}?signed`),
}));
jest.mock('../../bot/shared/services/assessment/assessment-format', () => ({
  rendererFor: () => ({ ext: 'pdf', render: async (html) => { mockRenders.push(html); return Buffer.from('pdf'); } }),
}));
jest.mock('../../bot/shared/services/assessment/book-content.service', () => ({
  listChapters: jest.fn(async () => [{ chapterNumber: 2, title: 'Fractions' }]),
}));

const axios = require('axios');
const { sanitizePaper } = require('../../bot/shared/services/assessment/paper-sanitize');
const Reuse = require('../../bot/shared/services/assessment/paper-reuse');
const Revision = require('../../bot/shared/services/assessment/assessment-revision.service');
const Selection = require('../../bot/shared/services/assessment/assessment-selection');

const TAGS = /\((?:Based on|Remember|Understand|Apply|Analy[sz]e|Evaluate|Create)\b/;

/** The shape of 184b4503: a pre-1-Dec paper, tags still in its questions. */
const tagged = () => ({
  seen: {
    objective: {
      MCQs: [{ question: '1 metre is equal to how many centimetres? (Based on the chapter/concept: Length)',
        options: ['A) 10', 'B) 100'], answer: 'B) 100', marks: 1, blooms: 'Remember' }],
      'True/False': [{ question: 'In the fraction 5/6, 5 is the denominator. (Remember)', answer: 'False', marks: 1 }],
    },
    subjective: {
      'Long Questions': { Explain: [{ main_question: 'Explain division. (Understand)', marks: 4,
        sub_questions: [{ question: 'Share 12 sweets among 3 children. (Apply)', marks: 2 }] }] },
    },
  },
  unseen: { subjective: { 'Short Questions': [{ question: '(Based on the concept: Unitary Method) 3 pens cost 30. One pen?', answer: '10', marks: 2 }] } },
  _reuse: { key: 'K', page_reference: '1-20' },
});

describe('sanitizePaper with no walker', () => {
  test('cleans every question, main question and sub-question in seen and unseen', () => {
    const exam = tagged();
    expect(sanitizePaper(exam)).toBe(5);
    expect(JSON.stringify(exam)).not.toMatch(TAGS);
    expect(exam.seen.objective.MCQs[0].question).toBe('1 metre is equal to how many centimetres?');
    expect(exam.unseen.subjective['Short Questions'][0].question).toBe('3 pens cost 30. One pen?');
    expect(exam.seen.objective.MCQs[0].blooms).toBe('Remember'); // the level itself stays in its field
  });

  test('a clean paper is left byte for byte', () => {
    const exam = { seen: { objective: { MCQs: [{ question: 'Pick one (longer / shorter)  ', marks: 1 }] } } };
    expect(sanitizePaper(exam)).toBe(0);
    expect(exam.seen.objective.MCQs[0].question).toBe('Pick one (longer / shorter)  ');
  });
});

describe('re-serving a paper', () => {
  test('clean() hands the next teacher a paper without the tags', () => {
    const out = Reuse.clean(tagged());
    expect(JSON.stringify(out)).not.toMatch(TAGS);
    expect(out._reuse).toBeUndefined();
  });

  test('findDonor returns the donor cleaned', async () => {
    const row = { id: 'p1', exam_json: tagged(), question_count: 5, model: 'm' };
    const b = {
      select: () => b, eq: () => b, is: () => b, gte: () => b, order: () => b, limit: () => b,
      then: (ok, ko) => Promise.resolve({ data: b.mine ? [] : [row], error: null }).then(ok, ko),
    };
    let n = 0;
    const db = { from: () => { b.mine = n === 0; n += 1; return b; } };
    const got = await Reuse.findDonor({ db, key: 'K', userId: 'u1' });
    expect(got.id).toBe('p1');
    expect(JSON.stringify(got.examJson)).not.toMatch(TAGS);
  });
});

const U = 'u1';
const REQ = {
  id: 'r1', user_id: U, grade_code: 'grade_5', subject_code: 'maths', chapter_number: 2,
  page_ranges: null, output_format: 'pdf', has_answer_lines: false, textbook_id: 't1',
};
const paperRow = (over = {}) => ({
  id: 'v1', request_id: 'r1', attempt: 1, status: 'ready', edited_from: null, exam_json: tagged(),
  selected_question_ids: null, created_at: '2026-11-24T09:00:00.000Z', file_r2_key: 'exams/u1/v1/p.pdf',
  answer_key_r2_key: 'exams/u1/v1/k.pdf', question_count: 5, total_marks: 10, ...over,
});

describe('editing a paper', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRenders.length = 0;
    process.env.ASSESSMENT_REVIEW_FLOW_ID = 'REVIEW_FLOW';
    axios.post.mockResolvedValue({ data: { messages: [{ id: 'wamid.x' }] } });
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ messages: [{ id: 'wamid.t' }] }) }));
    mockDb = makeFakeDb({
      assessment_requests: [REQ],
      assessment_papers: [paperRow()],
      users: [{ id: U, phone_number: '923000000000', school_name: 'School', preferred_language: 'en' }],
      app_settings: [{ key: 'assessment_editing_enabled', value: true }],
    });
  });

  test('loadVersion hands the edit screens a clean tree (the stored row is not rewritten)', async () => {
    const { paper } = await Revision.loadVersion({ paperId: 'v1', userId: U });
    expect(JSON.stringify(paper.exam_json)).not.toMatch(TAGS);
    expect(mockDb.writes.filter((w) => w.op === 'update')).toEqual([]);
  });

  test('a new version made from a tagged draft is stored and printed clean', async () => {
    const draft = Selection.setRemoved(tagged(), 'seen.objective.True/False.0', true);
    const out = await Revision.createVersion({ parentId: 'v1', userId: U, tree: draft, user: { id: U, preferred_language: 'en' } });
    expect(out.status).toBe('ready');
    const ins = mockDb.writes.find((w) => w.op === 'insert' && w.table === 'assessment_papers');
    expect(JSON.stringify(ins.rows[0].exam_json)).not.toMatch(TAGS);
    expect(mockRenders.join('')).not.toMatch(TAGS);
  });

  test('saving one edited question stores the rest of the paper clean too', async () => {
    const res = await Revision.saveEdit({ paperId: 'v1', userId: U, questionId: 'seen.objective.MCQs.0', edit: { marks: 2 } });
    expect(res.status).toBe('ok');
    const row = mockDb.tables.assessment_papers.find((p) => p.id === 'v1');
    expect(JSON.stringify(row.exam_json)).not.toMatch(TAGS);
  });

  test('re-sending her ticked paper prints it clean', async () => {
    const res = await Revision.rerender({ paperId: 'v1', userId: U, selectedIds: null });
    expect(res.status).not.toBe('failed');
    expect(mockRenders.join('')).not.toMatch(TAGS);
  });
});
