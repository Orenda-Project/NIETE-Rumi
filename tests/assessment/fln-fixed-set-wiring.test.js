/**
 * TASK-399 (bd-zf49au): the FLN fixed sets, wired into the plain path of the orchestrator. With
 * `assessment_fln_fixed_sets` on, a request whose scope.kind is 'fln' is served a round pack as its donor and
 * the writer is not called; with the switch off, or any other scope, nothing changes. The serve logic itself is
 * tested in fln-fixed-set-serve.test.js. The fake database is paper-fixed-set-wiring's.
 */

const mockState = { rows: {}, seq: 0, calls: [] };
function mockFakeDb() {
  const now = () => new Date().toISOString();
  function from(table) {
    const st = { table, op: 'select', payload: null, filters: [], order: null, limit: null };
    const rows = () => (mockState.rows[table] ||= []);
    const match = (r) => st.filters.every(([k, op, v]) => (op === 'is' ? (v === null ? r[k] == null : r[k] === v) : r[k] === v));
    const run = () => {
      mockState.calls.push({ table, op: st.op, payload: st.payload, filters: st.filters.slice() });
      if (st.op === 'insert') {
        const p = st.payload;
        if (table === 'assessment_papers') {
          const clash = rows().find((r) => r.request_id === p.request_id && r.edited_from == null);
          if (clash) return { data: null, error: { code: '23505', message: 'duplicate key' } };
        }
        mockState.seq += 1;
        const row = { id: `paper-${mockState.seq}`, attempt: 1, edited_from: null, created_at: now(), updated_at: now(), ...p };
        rows().push(row);
        return { data: row, error: null };
      }
      if (st.op === 'update') {
        rows().filter(match).forEach((r) => Object.assign(r, JSON.parse(JSON.stringify(st.payload))));
        return { data: null, error: null };
      }
      let hit = rows().filter(match);
      if (st.limit != null) hit = hit.slice(0, st.limit);
      return { data: hit, error: null };
    };
    const b = {
      insert: (p) => { st.op = 'insert'; st.payload = p; return b; },
      update: (p) => { st.op = 'update'; st.payload = p; return b; },
      select: () => b,
      eq: (k, v) => { st.filters.push([k, 'eq', v]); return b; },
      is: (k, v) => { st.filters.push([k, 'is', v]); return b; },
      in: () => b,
      order: () => b,
      limit: (n) => { st.limit = n; return b; },
      single: async () => { const r = run(); if (r.error) return r; const d = Array.isArray(r.data) ? r.data[0] : r.data; return { data: d || null, error: d ? null : { message: 'no rows' } }; },
      maybeSingle: async () => { const r = run(); if (r.error) return r; const d = Array.isArray(r.data) ? r.data[0] : r.data; return { data: d || null, error: null }; },
      then: (ok, ko) => Promise.resolve(run()).then(ok, ko),
    };
    return b;
  }
  return { from };
}

jest.mock('../../bot/shared/config/supabase', () => mockFakeDb());

const mockLoadContent = jest.fn();
const mockGenerateExam = jest.fn();
const mockHtmlToPdf = jest.fn();
const mockUpload = jest.fn();
const mockListSets = jest.fn();

jest.mock('../../bot/shared/services/assessment/book-content.service', () => ({
  loadChapterContent: (...a) => mockLoadContent(...a),
  loadPageRangeContent: (...a) => mockLoadContent(...a),
}));
jest.mock('../../bot/shared/services/assessment/assessment-generation.service', () => ({
  generateExam: (...a) => mockGenerateExam(...a),
  generatePatternExam: jest.fn(),
}));
jest.mock('../../bot/shared/utils/html-to-pdf', () => ({ htmlToPdf: (...a) => mockHtmlToPdf(...a) }));
jest.mock('../../bot/shared/storage/r2', () => ({
  uploadExamBuffer: (...a) => mockUpload(...a),
  buildR2PublicUrl: (k) => `https://r2/${k}`,
  getPresignedUrl: async (u) => `${u}?signed`,
}));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({ sendDocumentByLink: jest.fn(), sendMessage: jest.fn(), sendFlow: jest.fn() }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));
jest.mock('../../bot/shared/services/assessment/repeat-guard', () => ({
  ...jest.requireActual('../../bot/shared/services/assessment/repeat-guard'),
  previousQuestions: async () => [],
}));
jest.mock('../../bot/shared/services/assessment/fln-fixed-set', () => ({
  ...jest.requireActual('../../bot/shared/services/assessment/fln-fixed-set'),
  listSets: (...a) => mockListSets(...a),
}));

const { litSet } = require('./helpers/fln-fixtures');
const Orchestrator = require('../../bot/shared/services/assessment/assessment-orchestrator.service');

const JOB = {
  userId: 'teacher-1', requestId: 'req-fln', grade: 3, subject: 'urdu', chapterNumber: 2, pageRanges: null, questionTypes: [],
  contentSource: 'unseen', questionCount: 10, outputFormat: 'pdf', deliver: 'none', scope: null,
};
const settings = (...on) => { mockState.rows.app_settings = on.map((key) => ({ key, value: true })); };
const firstPatch = () => mockState.calls.find((c) => c.op === 'update' && c.table === 'assessment_papers' && c.payload?.exam_json).payload;
const build = (over = {}) => Orchestrator.buildPaper({ ...JOB, ...over }, {}).catch(() => null);
const WRITTEN = () => ({ examJson: { seen: {}, unseen: { a: { t: [{ question: 'q', marks: 1, answer: 'a' }] } } }, questionCount: 1, tokenData: { model: 'm', inputTokens: 1, outputTokens: 1 } });

beforeEach(() => {
  mockState.rows = { users: [{ id: 'teacher-1', phone_number: 'wa-teacher-1', preferred_language: 'en', school_name: null }] };
  mockState.seq = 0;
  mockState.calls = [];
  jest.clearAllMocks();
  mockLoadContent.mockResolvedValue({ content: 'page text', pageReference: '10-12', chapterTitle: 'T' });
  mockGenerateExam.mockResolvedValue(WRITTEN());
  mockListSets.mockReturnValue(['A', 'B', 'C', 'D'].map((form) => litSet({ form })));
  mockHtmlToPdf.mockResolvedValue(Buffer.from('%PDF-1.4\n%%EOF'));
  mockUpload.mockResolvedValue({ key: 'k' });
});

test('switch off, fln scope: the sets are not read and the paper is written as before', async () => {
  settings();
  await build({ scope: { kind: 'fln', round: 1 } });
  expect(mockListSets).not.toHaveBeenCalled();
  expect(mockGenerateExam).toHaveBeenCalledTimes(1);
  expect(firstPatch().exam_json._oral).toBeUndefined();
});

test('switch on, a normal chapter request: the sets are not read and the paper is written as before', async () => {
  settings('assessment_fln_fixed_sets');
  await build();
  expect(mockListSets).not.toHaveBeenCalled();
  expect(mockGenerateExam).toHaveBeenCalledTimes(1);
  expect(firstPatch().exam_json._oral).toBeUndefined();
});

test('switch on, scope fln round 1: served from the round pack, the writer is not called', async () => {
  settings('assessment_fln_fixed_sets');
  await build({ scope: { kind: 'fln', round: 1 } });
  expect(mockListSets.mock.calls[0][0]).toBe('fln/ur/g3');
  expect(mockGenerateExam).not.toHaveBeenCalled();
  const p = firstPatch();
  expect(p.exam_json._oral.tasks[0].id).toBe('A-t1');
  expect(p.exam_json._reuse.from).toBe('fln:fln/ur/g3:r1');
  expect(p).toMatchObject({ question_count: 8, model: 'fixed-fln', input_tokens: 0, output_tokens: 0 });
  expect(mockHtmlToPdf).toHaveBeenCalled();
});

test('switch on, scope fln but no reviewed round: falls back to writing the paper', async () => {
  settings('assessment_fln_fixed_sets');
  mockListSets.mockReturnValue([]);
  await build({ scope: { kind: 'fln', round: 1 } });
  expect(mockGenerateExam).toHaveBeenCalledTimes(1);
  expect(firstPatch().exam_json._reuse.from).toBeUndefined();
});
