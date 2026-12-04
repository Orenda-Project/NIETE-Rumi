/**
 * bd-rxwtrd — the level CAPSTONE's written answers must be marked against the
 * question's own rubric, on WhatsApp and on the portal.
 *
 * bd-bos0ki fixed the module-exam CRQ paths. The two capstone paths still
 * selected `id, question_text, order_index` only, so scoreAnswer() never saw a
 * rubric and every capstone answer was marked by the generic prompt.
 *
 *   WhatsApp: loadCapstoneQuestions rows carry `rubric` (projection-aware stub).
 *   Portal: the bot's /training/capstone-score looks the rubric up by question
 *   id (tests/routes/internal-training-api.test.js), so portal.routes.js keeps
 *   no rubric select (bd-bos0ki guard).
 */
const RUBRIC = { total_marks: 10, criteria: [{ name: 'A', marks: 10, bands: { 10: 'all' } }] };
const ROWS = [
  { id: 1, question_text: 'Explain concept one', order_index: 1, is_active: true, rubric: RUBRIC },
  { id: 2, question_text: 'Explain concept two', order_index: 2, is_active: true, rubric: RUBRIC },
];

/** Projection-aware stub: a row only carries the columns that were selected. */
function from(table) {
  const q = { cols: null };
  q.select = (cols) => { q.cols = cols.split(',').map(s => s.trim()); return q; };
  q.eq = () => q;
  q.order = () => q;
  q.then = (res) => {
    const rows = table === 'training_questions'
      ? ROWS.map((r) => Object.fromEntries(q.cols.filter(c => c in r).map(c => [c, r[c]])))
      : [];
    return Promise.resolve({ data: rows, error: null }).then(res);
  };
  return q;
}

describe('bd-rxwtrd capstone rubric reaches the grader', () => {
  test('(a) WhatsApp capstone questions carry the rubric', async () => {
    jest.resetModules();
    jest.doMock('../../bot/shared/config/supabase', () => ({ from, rpc: jest.fn() }));
    jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));
    jest.doMock('dotenv', () => ({ config: () => ({ parsed: {} }) }), { virtual: true });
    const svc = require('../../bot/shared/services/training/capstone-delivery.service');
    const qs = await svc.loadCapstoneQuestions(36);
    expect(qs).toHaveLength(2);
    qs.forEach((q) => {
      expect(q.question_text).toBeTruthy();
      expect(q.rubric).toEqual(RUBRIC);
    });
  });
});
