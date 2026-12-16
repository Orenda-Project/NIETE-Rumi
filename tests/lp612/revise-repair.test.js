/**
 * bd-ehz254.45 — reviseLessonPlan repairs a mechanically broken rewrite instead of refusing it, and a round
 * whose reply could not be read does not count as "her edit is applied". Live 15 Dec 2026 (G10 chemistry,
 * refused 4 times): round 1's reply did not parse, so round 2 was sent the REPAIR note ("a teacher's edit has
 * ALREADY been applied") over her untouched lesson — her request never reached the model again.
 * Setup mirrors revise.test.js (page-truth on disk, the llm client mocked).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

jest.mock('../../bot/shared/services/llm-client', () => {
  const create = jest.fn();
  return { getClient: () => ({ chat: { completions: { create } } }),
    getClientForModel: (m) => ({ client: { chat: { completions: { create } } }, model: String(m || '') }),
    __create: create };
});

const create = require('../../bot/shared/services/llm-client').__create;
const { reviseLessonPlan } = require('../../bot/shared/services/lp612-author.service');

const CLEAN_DOC = require('./__fixtures__/v9_gate_base.lp.json');
const SEGMENT = {
  segment_id: 'seg-1', book_stem: 'grade_9_biology', grade: 9, subject: 'biology', medium: 'en', language: 'English',
  chapter_number: 1, chapter_title: 'The Biological Method', chapter_key: 'g9-bio-ch1',
  subtopic_title: 'Observation and hypothesis', menu_title: 'Observation & hypothesis', section_ref: '1.2',
  printed_page_start: 11, printed_page_end: 12, pages_covered: [11, 12], lp_type: 'SCI-9-10', day_number: 1,
  skill_type: 'concept', slo_text: 'Describe the steps of the biological method.', yt: null, notes: null,
};
const INSTRUCTION = 'make the homework shorter';
const clone = (d) => JSON.parse(JSON.stringify(d));
const reply = (obj) => ({
  choices: [{ message: { content: typeof obj === 'string' ? obj : JSON.stringify(obj) } }],
  usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
});
function edited() { const d = clone(CLEAN_DOC); d.one_screen = `${d.one_screen} (adjusted)`; return d; }

let dir;
beforeEach(() => {
  jest.clearAllMocks();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lp612-revise-repair-'));
  const d = path.join(dir, SEGMENT.book_stem);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, '_book.json'), JSON.stringify({ title: 'Biology 9', publisher: 'PCTB', subject: 'biology', grade: 9, medium: 'en', language: 'English', offset: 4 }));
  fs.writeFileSync(path.join(d, '_toc.json'), JSON.stringify({ chapters: [{ number: 1, title: 'The Biological Method', printed_start: 9 }] }));
  for (const n of [11, 12]) {
    fs.writeFileSync(path.join(d, `pg_${String(n).padStart(3, '0')}.json`), JSON.stringify({
      printed_page_number: n, pdf_page_index: n + 4, page_type: 'content',
      blocks: [{ t: 'heading', text: `1.${n} Observation` }, { t: 'prose', text: `Body text of page ${n}.` }],
    }));
  }
  process.env.LP612_PAGE_TRUTH_DIR = dir;
  delete process.env.LP_AUTHOR_MODEL;
});
afterEach(() => { delete process.env.LP612_PAGE_TRUTH_DIR; fs.rmSync(dir, { recursive: true, force: true }); });

const revise = (over = {}) => reviseLessonPlan({
  doc: CLEAN_DOC, instruction: INSTRUCTION, segment: SEGMENT, lang: 'en', model: 'test/model', ...over,
});

test('a rewrite that dropped lesson_id / schema_version / provenance is repaired and ACCEPTED in round 1', async () => {
  const partial = edited();
  delete partial.lesson_id; delete partial.schema_version; delete partial.provenance;
  create.mockResolvedValue(reply(partial));
  const out = await revise({ rounds: 1 });
  expect(out.accepted).toBe(true);
  expect(out.lpDoc.one_screen).toBe(partial.one_screen);
  expect(out.lpDoc.lesson_id).toBe(CLEAN_DOC.lesson_id);
});

test('a rewrite whose next_period came back as a list is repaired and ACCEPTED', async () => {
  const d = edited();
  d.page2.next_period = ['Next: the determinant (p.26).', 'Same entry addresses.'];
  create.mockResolvedValue(reply(d));
  const out = await revise({ rounds: 1 });
  expect(out.accepted).toBe(true);
  expect(typeof out.lpDoc.page2.next_period).toBe('string');
});

test('her original is never touched by the repair', async () => {
  const before = JSON.stringify(CLEAN_DOC);
  const partial = edited(); delete partial.provenance;
  create.mockResolvedValue(reply(partial));
  const out = await revise({ rounds: 1 });
  out.lpDoc.provenance.book_stem = 'mutated';
  expect(JSON.stringify(CLEAN_DOC)).toBe(before);
});

test('when round 1 could not be read, round 2 carries HER REQUEST again, not the "already applied" note', async () => {
  create
    .mockResolvedValueOnce(reply('{ broken'))   // round 1, attempt 1
    .mockResolvedValueOnce(reply('{ broken'))   // round 1, attempt 2 (callWithRetry)
    .mockResolvedValue(reply(edited()));
  const out = await revise({ rounds: 2 });
  const last = create.mock.calls[create.mock.calls.length - 1][0].messages[1].content;
  expect(last).toContain(INSTRUCTION);
  expect(last).not.toMatch(/already been applied/i);
  expect(out.accepted).toBe(true);
});

test('a skeletal reply is NOT completed from her lesson and accepted as if her change were made', async () => {
  create.mockResolvedValue(reply({ one_screen: 'shorter homework' }));
  const out = await revise({ rounds: 1 });
  expect(out.accepted).toBe(false);
  expect(out.lpDoc).toEqual(CLEAN_DOC);
});
