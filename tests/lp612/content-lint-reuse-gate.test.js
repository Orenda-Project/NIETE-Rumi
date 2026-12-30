/**
 * A REUSED LESSON MUST PASS THE READING-TIME AND POEM-PARAPHRASE CHECKS — bd-zrdvmi.75.
 *
 * ICT sheet, Lesson Plan rows 528 and 535 ("there is no reading time in it"). The author ladder checks
 * every reading lesson for a timed reading step (readingStepDefects, bd-zrdvmi.39) and every poem
 * reading lesson for an in-class paraphrase (poemParaphraseDefects, bd-zrdvmi.44.1). The reuse lane
 * (`reuseFromPreviousVersion`) runs BEFORE the ladder and never called either, so a template bump
 * re-rendered a stored plan written before those checks into a fresh row — a permanent cache hit
 * serving the plan the teacher already complained about. The lane must refuse such a document.
 */
const mockAuthorLessonPlan = jest.fn();
const mockOverlayLessonPlan = jest.fn();
const mockRenderLessonPlan = jest.fn();
const mockUploadBuffer = jest.fn();
const mockDownloadFromR2 = jest.fn();
const mockDeliverRender = jest.fn();
const mockReadFile = jest.fn();
const mockLogEvent = jest.fn();

jest.mock('../../bot/shared/services/lp612-author.service', () => ({
  authorLessonPlan: (...a) => mockAuthorLessonPlan(...a),
  overlayLessonPlan: (...a) => mockOverlayLessonPlan(...a),
}));
jest.mock('../../bot/shared/services/lp612-render.service', () => ({
  renderLessonPlan: (...a) => mockRenderLessonPlan(...a),
}));
jest.mock('../../bot/shared/storage/r2', () => ({
  uploadBuffer: (...a) => mockUploadBuffer(...a),
  downloadFromR2: (...a) => mockDownloadFromR2(...a),
}));
jest.mock('../../bot/shared/services/lp612-serving.service', () => {
  const real = jest.requireActual('../../bot/shared/services/lp612-serving.service');
  return { ...real, deliverRender: (...a) => mockDeliverRender(...a) };
});
jest.mock('../../bot/shared/services/whatsapp.service', () => ({ sendMessage: jest.fn() }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: (...a) => mockLogEvent(...a) }));
jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  promises: { ...jest.requireActual('fs').promises, readFile: (...a) => mockReadFile(...a) },
}));

const mockDbCalls = [];
const mockDbResults = [];
function mockBuilder(table) {
  const state = { table, op: null, payload: null, filters: [] };
  const settle = () => {
    mockDbCalls.push({ ...state });
    if (state.op === 'update') {
      const idFilter = state.filters.find((f) => f[0] === 'id');
      return Promise.resolve({ data: { id: idFilter ? idFilter[1] : 'row' }, error: null });
    }
    return Promise.resolve(mockDbResults.length ? mockDbResults.shift() : { data: null, error: null });
  };
  const b = {
    update: (p) => { state.op = 'update'; state.payload = p; return b; },
    select: () => b,
    eq: (c, v) => { state.filters.push([c, v]); return b; },
    single: settle,
    maybeSingle: settle,
    then: (res, rej) => settle().then(res, rej),
  };
  return b;
}
const WAITERS = [{ user_id: 'u1', phone: '923001111111' }];
const mockRpc = jest.fn(() => Promise.resolve({ data: WAITERS, error: null }));
jest.mock('../../bot/shared/config/supabase', () => ({
  from: jest.fn((t) => mockBuilder(t)),
  rpc: (...a) => mockRpc(...a),
}));

const path = require('path');
const Worker = require('../../bot/workers/lp612-author.worker');
const { SEG_ID, SEGMENT, SHAPED, storedUrduDoc, storedAt } = require('./helpers/overlay-chrome');

const JOB = { renderId: 'render-1', segmentId: SEG_ID, lang: 'en', templateVersion: 'v9.6', correlationId: 'corr-1' };
const READING = { ...SEGMENT, skill_type: 'reading_comprehension', subtopic_title: 'Reading: The Indus cities' };
const POEM = { ...SEGMENT, skill_type: 'reading_comprehension', subtopic_title: 'Poem: Travel' };

const PRACTICE = { type: 'practice', text: 'Answer questions 1-4 on page 6 in your copies.' };
const TIMED_READING = { type: 'teacher_says', text: 'Reading (8 minutes): read page 5 aloud, then pupils read page 6 and mark each city.' };
const UNTIMED_READING = { type: 'teacher_says', text: 'Read page 5 aloud, then pupils read page 6.' };

function storedDoc(sections) {
  const doc = storedUrduDoc({ chrome: true });
  doc.sections = sections;
  return doc;
}

function seed(seg) {
  mockDbResults.push({ data: { id: 'render-1', status: 'authoring', waiters: WAITERS }, error: null });
  mockDbResults.push({ data: seg, error: null });
}

function r2Holding(map) {
  mockDownloadFromR2.mockImplementation(async (key) => {
    if (Object.prototype.hasOwnProperty.call(map, key)) return Buffer.from(map[key], 'utf8');
    throw Object.assign(new Error(`NoSuchKey: ${key}`), { name: 'NoSuchKey' });
  });
}

const lastPatch = () => mockDbCalls.filter((c) => c.op === 'update').pop();
const eventsNamed = (name) => mockLogEvent.mock.calls.filter((c) => c[0] === name);

beforeEach(() => {
  jest.clearAllMocks();
  mockDbCalls.length = 0;
  mockDbResults.length = 0;
  delete process.env.LP_612_TEMPLATE_FALLBACK;
  mockRpc.mockReset().mockImplementation(() => Promise.resolve({ data: WAITERS, error: null }));
  mockReadFile.mockResolvedValue(Buffer.from('%PDF-1.7 fake'));
  mockUploadBuffer.mockResolvedValue('ok');
  mockDownloadFromR2.mockRejectedValue(Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' }));
  mockAuthorLessonPlan.mockResolvedValue({
    lpDoc: { lesson_id: 'freshly-authored', one_screen: SHAPED, sections: [] },
    lintClean: true, fails: [], warns: [], rounds: 3, model: 'anthropic/claude-sonnet-5',
  });
  mockOverlayLessonPlan.mockResolvedValue({
    overlay: { '/provenance/topic': 'وادیِ سندھ کی تہذیب' }, coverage: 1, usage: { total_tokens: 1 },
  });
  mockRenderLessonPlan.mockResolvedValue({
    pdfPath: '/tmp/x.pdf', htmlPath: '/tmp/x.html', pageCount: 9, warnings: [],
    pagesByPart: { teach: 5, support: 4 }, overlayApplied: ['/provenance/topic'],
  });
});

afterEach(() => {
  delete process.env.LP_612_TEMPLATE_FALLBACK;
  delete process.env.LP_612_TEMPLATE_VERSION;
});

describe('a stored plan the ladder would reject is refused for reuse', () => {
  test.each([
    ['no reading step at all', [{ id: 'development', minutes: 20, blocks: [PRACTICE] }]],
    ['a reading step with no minutes', [{ id: 'development', minutes: 20, blocks: [UNTIMED_READING, PRACTICE] }]],
  ])('reading lesson, %s: authored instead, refusal names READING_TIME', async (_, sections) => {
    r2Holding(storedAt('v9.2', 'en', storedDoc(sections)));
    seed(READING);
    const out = await Worker.process(JOB);

    expect(out.status).toBe('ready');
    expect(mockAuthorLessonPlan).toHaveBeenCalledTimes(1);
    expect(eventsNamed('lp612.render.reused').length).toBe(0);
    const rejected = eventsNamed('lp612.render.reuse_rejected');
    expect(rejected.length).toBe(1);
    expect(rejected[0][1]).toMatchObject({ segmentId: SEG_ID, fromVersion: 'v9.2', reason: 'content_lint' });
    expect(rejected[0][1].defects).toEqual(['READING_TIME']);
  });

  test('poem reading lesson with no paraphrase: refusal names POEM_PARAPHRASE', async () => {
    r2Holding(storedAt('v9.2', 'en', storedDoc([{ id: 'development', minutes: 20, blocks: [TIMED_READING, PRACTICE] }])));
    seed(POEM);
    await Worker.process(JOB);
    expect(mockAuthorLessonPlan).toHaveBeenCalledTimes(1);
    const rejected = eventsNamed('lp612.render.reuse_rejected');
    expect(rejected[0][1].defects).toEqual(['POEM_PARAPHRASE']);
  });

  test('the Urdu copy is refused the same way (row 535 is an Urdu plan)', async () => {
    r2Holding(storedAt('v9.2', 'ur', storedDoc([{ id: 'development', minutes: 20, blocks: [PRACTICE] }])));
    seed(READING);
    await Worker.process({ ...JOB, lang: 'ur' });
    expect(mockAuthorLessonPlan).toHaveBeenCalledTimes(1);
    expect(eventsNamed('lp612.render.reuse_rejected')[0][1].reason).toBe('content_lint');
  });
});

describe('the saving the lane exists for is kept', () => {
  test('reading lesson WITH a timed reading step: reused with zero LLM calls', async () => {
    r2Holding(storedAt('v9.2', 'en', storedDoc([{ id: 'development', minutes: 20, blocks: [TIMED_READING, PRACTICE] }])));
    seed(READING);
    await Worker.process(JOB);
    expect(mockAuthorLessonPlan).not.toHaveBeenCalled();
    expect(lastPatch().payload).toMatchObject({ model_used: 'reused:v9.2', rounds_used: 0 });
  });

  test('a non-reading lesson is untouched by these checks', async () => {
    r2Holding(storedAt('v9.2', 'en', storedDoc([{ id: 'development', minutes: 20, blocks: [PRACTICE] }])));
    seed({ ...SEGMENT, skill_type: 'concept' });
    await Worker.process(JOB);
    expect(mockAuthorLessonPlan).not.toHaveBeenCalled();
    expect(lastPatch().payload.model_used).toBe('reused:v9.2');
  });
});
