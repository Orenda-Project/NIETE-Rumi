/**
 * bd-ehz254.20 — THE LADDER KNOWS WHAT TIME IT IS.
 *
 * Prod niete-logs 15-29 Nov: 4 grade 6-12 lessons ended AUTHOR_TIMEOUT (420 s) with nothing sent.
 * 28 Nov 17:39Z grade_9_biology pp123-124: round 2's targeted patch was rejected at 110 s into the
 * job, the same round then started a full rewrite, and no reply came back before the 420 s clock
 * fired — no "LLM call failed" line in between, because one call may wait 180 s x 2 SDK attempts,
 * then callWithRetry asks again. The ladder had no idea a clock existed. The document it was
 * holding (schema-valid, 5 blocking defects) is the kind the ladder hands back every day when its
 * rounds run out; here it was dropped instead.
 *
 * The fix: given `deadlineAt`, the ladder
 *   • does not START a revision round or a fallback rewrite that cannot finish with room left for
 *     the final render — it keeps the document it has and returns it, exactly like a ladder whose
 *     rounds ran out;
 *   • bounds every model call by the time left (and lets no SDK retry hide inside it);
 *   • does not make a second attempt that cannot finish.
 * With no `deadlineAt` the calls are byte-identical to before.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const mockLogEvent = jest.fn();

jest.mock('../../bot/shared/services/llm-client', () => {
  const create = jest.fn();
  return { getClient: () => ({ chat: { completions: { create } } }),
    getClientForModel: (m) => ({ client: { chat: { completions: { create } } }, model: String(m || '') }),
    __create: create };
});
jest.mock('../../bot/shared/utils/logger', () => ({
  logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn(),
}));
jest.mock('../../bot/shared/utils/structured-logger', () => ({
  logEvent: (...a) => mockLogEvent(...a),
  getCurrentCorrelationId: () => undefined,
}));

const create = require('../../bot/shared/services/llm-client').__create;
const {
  authorLessonPlan, DEADLINE_RENDER_RESERVE_MS, DEADLINE_MIN_CALL_MS,
} = require('../../bot/shared/services/lp612-author.service');
const CLEAN_DOC = require('./__fixtures__/v9_gate_base.lp.json');

const named = (name) => mockLogEvent.mock.calls.filter((c) => c[0] === name);

const BOOK = { title: 'Biology 9', publisher: 'PCTB', subject: 'biology', grade: 9, medium: 'en', language: 'English', offset: 4 };
const TOC = { chapters: [{ number: 1, title: 'The Biological Method', printed_start: 9 }] };
const SEGMENT = {
  segment_id: 'seg-1', book_stem: 'grade_9_biology', grade: 9, subject: 'biology',
  medium: 'en', language: 'English', chapter_number: 1, chapter_title: 'The Biological Method',
  chapter_key: 'g9-bio-ch1', subtopic_title: 'Observation and hypothesis',
  menu_title: 'Observation & hypothesis', printed_page_start: 11, printed_page_end: 12,
  pages_covered: [11, 12], order_index: 3, lp_type: 'SCI-9-10', yt: null, notes: null,
};

const reply = (obj) => ({
  choices: [{ message: { content: JSON.stringify(obj) } }],
  usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
});
const CLIPPED = 'OVERFLOW on s2: content is 40px taller than the page. Offending: exam_bank (+40px)';

// A clock the test moves. Every model call "takes" the time the test says it takes.
let now;
const T0 = 1_800_000_000_000;
const BUDGET = 420_000;
const after = (ms, value) => () => { now += ms; return Promise.resolve(value); };
const failAfter = (ms) => () => { now += ms; return Promise.reject(new Error('Request timed out.')); };

let dir;
beforeEach(() => {
  jest.clearAllMocks();
  create.mockReset();
  now = T0;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lp612-deadline-'));
  const d = path.join(dir, SEGMENT.book_stem);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, '_book.json'), JSON.stringify(BOOK));
  fs.writeFileSync(path.join(d, '_toc.json'), JSON.stringify(TOC));
  for (const n of [11, 12]) {
    fs.writeFileSync(path.join(d, `pg_${String(n).padStart(3, '0')}.json`), JSON.stringify({
      printed_page_number: n, pdf_page_index: n + 4, page_type: 'content',
      blocks: [{ t: 'heading', text: `1.${n} Observation` }],
    }));
  }
  process.env.LP612_PAGE_TRUTH_DIR = dir;
});
afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.LP612_PAGE_TRUTH_DIR;
});

const run = (opts, renderCheck, rounds = 3) => authorLessonPlan({
  segment: SEGMENT, lang: 'en', model: 'test/model', rounds, renderCheck, correlationId: 'c',
  targetedRevision: true, ...opts,
});

describe('the reserve is a real number', () => {
  test('room for one call plus the final render is well inside the 420 s budget', () => {
    expect(DEADLINE_RENDER_RESERVE_MS).toBeGreaterThan(0);
    expect(DEADLINE_MIN_CALL_MS).toBeGreaterThan(0);
    expect(DEADLINE_RENDER_RESERVE_MS + DEADLINE_MIN_CALL_MS).toBeLessThan(BUDGET / 2);
  });
});

describe('a rejected patch late in the budget does not start a rewrite that cannot finish', () => {
  test('no fallback call; the held document comes back and the stop is a named event', async () => {
    const renderCheck = jest.fn().mockResolvedValue([CLIPPED]);
    const tooLate = BUDGET - (DEADLINE_RENDER_RESERVE_MS + DEADLINE_MIN_CALL_MS) + 1000;
    create
      .mockImplementationOnce(after(60_000, reply(CLEAN_DOC)))                                       // round 0
      .mockImplementationOnce(after(tooLate - 60_000, reply({ replace: { '/page2/nope': ['x'] } }))); // round 1 patch

    const out = await run({ deadlineAt: T0 + BUDGET }, renderCheck);

    expect(create).toHaveBeenCalledTimes(2);               // no fallback rewrite
    expect(named('lp612.author.patch_rejected')).toHaveLength(1);
    const stops = named('lp612.author.deadline_stop');
    expect(stops.length).toBeGreaterThanOrEqual(1);
    expect(stops[0][1]).toMatchObject({ segmentId: 'seg-1', at: 'fallback' });
    expect(out.lpDoc.lesson_id).toBe(CLEAN_DOC.lesson_id);
  });
});

describe('a revision round that cannot finish is not started', () => {
  test('round 0 used nearly everything: no revision call, the document is returned', async () => {
    const renderCheck = jest.fn().mockResolvedValue([CLIPPED]);
    create.mockImplementationOnce(after(BUDGET - DEADLINE_RENDER_RESERVE_MS, reply(CLEAN_DOC)));

    const out = await run({ deadlineAt: T0 + BUDGET }, renderCheck);

    expect(create).toHaveBeenCalledTimes(1);
    expect(out.rounds).toBe(0);
    expect(named('lp612.author.deadline_stop')[0][1]).toMatchObject({ at: 'round' });
  });
});

describe('the 28 Nov shape: the fallback call stalls', () => {
  test('no second attempt past the deadline; the ladder returns the held document in time', async () => {
    const renderCheck = jest.fn().mockResolvedValue([CLIPPED]);
    create
      .mockImplementationOnce(after(70_000, reply(CLEAN_DOC)))                         // round 0
      .mockImplementationOnce(after(40_000, reply({ replace: { '/page2/nope': ['x'] } }))) // patch, 110 s in
      .mockImplementationOnce(failAfter(200_000));                                     // fallback stalls

    const out = await run({ deadlineAt: T0 + BUDGET }, renderCheck);

    expect(create).toHaveBeenCalledTimes(3);       // no second attempt of the stalled call
    expect(now - T0).toBeLessThanOrEqual(BUDGET - DEADLINE_RENDER_RESERVE_MS);
    expect(out.lpDoc.lesson_id).toBe(CLEAN_DOC.lesson_id);
  });
});

describe('every call is bounded by the time left', () => {
  test('timeout never runs past the reserve, and no SDK retry hides inside it', async () => {
    const renderCheck = jest.fn().mockResolvedValue([]);
    create.mockImplementationOnce(after(1000, reply(CLEAN_DOC)));

    await run({ deadlineAt: T0 + BUDGET }, renderCheck);

    const opts = create.mock.calls[0][1];
    expect(opts).toMatchObject({ maxRetries: 0 });
    expect(opts.timeout).toBeGreaterThan(0);
    expect(opts.timeout).toBeLessThanOrEqual(BUDGET - DEADLINE_RENDER_RESERVE_MS);
  });

  test('without a deadline the call is sent exactly as before (no options)', async () => {
    const renderCheck = jest.fn().mockResolvedValue([]);
    create.mockImplementationOnce(after(1000, reply(CLEAN_DOC)));

    await run({}, renderCheck);

    expect(create.mock.calls[0][1]).toBeUndefined();
    expect(named('lp612.author.deadline_stop')).toHaveLength(0);
  });
});
