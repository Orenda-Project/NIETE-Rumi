/**
 * bd-snkn32.4 — where a grades 1–5 Make my own starts (lp-k5-own-source): the day's book (its language) and the plan
 * she is served today, by its exact version. Worksheets, revisions and days with no stored plan have nothing to rewrite.
 */
const { createK5Source } = require('../../bot/shared/services/lp-k5-own-source');

const BOOKS = {
  grade_3_urdu_ch1_seg2: { lesson: { lesson_id: 'grade_3_urdu_ch1_seg2', lp_type: 'content' }, book: { grade: 3, subject_key: 'urdu', subject: 'Urdu', language: 'ur' } },
  grade_3_math_ch1_seg1: { lesson: { lesson_id: 'grade_3_math_ch1_seg1', lp_type: 'content' }, book: { grade: 3, subject_key: 'math', subject: 'Math', language: 'en' } },
  grade_3_math_ch1_seg990: { lesson: { lesson_id: 'grade_3_math_ch1_seg990', lp_type: 'assessment' }, book: { grade: 3, subject_key: 'math', subject: 'Math', language: 'en' } },
};
const SCRIPT = { goal: 'x', iDo: { steps: [] } };

function src(over = {}) {
  const deps = {
    lessonById: (id) => BOOKS[id] || null,
    currentAsset: jest.fn(async () => ({ version_stamp: 'v8-1', content_hash: 'h1' })),
    resolveSlideScript: jest.fn(async () => ({ slideScript: SCRIPT })),
    ...over,
  };
  return { s: createK5Source(deps), deps };
}

test('an Urdu book\'s day: Urdu, its grade and subject key, and the script of the CURRENT asset by exact version', async () => {
  const { s, deps } = src();
  expect(await s.loadK5('grade_3_urdu_ch1_seg2')).toEqual({
    lessonId: 'grade_3_urdu_ch1_seg2', lang: 'ur', grade: 3, subject: 'urdu', subjectName: 'Urdu', script: SCRIPT,
  });
  expect(deps.resolveSlideScript).toHaveBeenCalledWith({ lessonId: 'grade_3_urdu_ch1_seg2', versionStamp: 'v8-1', contentHash: 'h1' });
  expect(await s.k5Lesson('grade_3_math_ch1_seg1')).toEqual({ lessonId: 'grade_3_math_ch1_seg1', lang: 'en', grade: 3, subject: 'math', subjectName: 'Math' });
});

test('nothing to rewrite: unknown day, a worksheet, no current asset, no stored script', async () => {
  expect(await src().s.k5Lesson('nope')).toBeNull();
  expect(await src().s.k5Lesson('grade_3_math_ch1_seg990')).toBeNull();
  expect(await src({ currentAsset: async () => null }).s.k5Lesson('grade_3_math_ch1_seg1')).toBeNull();
  expect(await src({ resolveSlideScript: async () => null }).s.k5Lesson('grade_3_math_ch1_seg1')).toBeNull();
});

describe('bd-snkn32.12 — a v9/v10 day starts from its whole document, not the quiz digest', () => {
  const { EN } = require('./fixtures/k5-own-v10-html');
  const { missingGrr } = require('../../bot/shared/services/lp-k5-own');
  const DIGEST = { meta: { source: 'v9_html' }, goal: 'g', iDo: { keyFact: 'k', worked: null }, youDo: { problems: [] }, wrap: { exitOptions: [] } };
  const v9 = (over = {}) => src({
    resolveSlideScript: jest.fn(async () => ({ slideScript: DIGEST, verified: 'v9_html', sourceUrl: 'lp/v9/html/grade_3_math_ch1_seg1/abc.html' })),
    readHtml: jest.fn(async () => EN),
    ...over,
  });

  it('reads the stored HTML of that exact version and returns every gradual-release part', async () => {
    const { s, deps } = v9();
    const day = await s.loadK5('grade_3_math_ch1_seg1');
    expect(deps.readHtml).toHaveBeenCalledWith('lp/v9/html/grade_3_math_ch1_seg1/abc.html');
    expect(missingGrr(day.script)).toEqual([]);
    expect(day.script.meta.lessonId).toBe('grade_3_math_ch1_seg1');
  });

  it('the request check stays cheap: k5Lesson never downloads the document', async () => {
    const { s, deps } = v9();
    expect(await s.k5Lesson('grade_3_math_ch1_seg1')).toEqual(expect.objectContaining({ lessonId: 'grade_3_math_ch1_seg1' }));
    expect(deps.readHtml).not.toHaveBeenCalled();
  });

  it('a v9 row with no stored document has nothing to start from; a v8 script is used as stored', async () => {
    expect(await v9({ resolveSlideScript: async () => ({ slideScript: DIGEST, verified: 'v9_html', sourceUrl: null }) }).s.loadK5('grade_3_math_ch1_seg1')).toBeNull();
    const { s, deps } = src({ readHtml: jest.fn() });
    expect((await s.loadK5('grade_3_math_ch1_seg1')).script).toBe(SCRIPT);
    expect(deps.readHtml).not.toHaveBeenCalled();
  });
});

describe('bd-9ebg86 — a day whose current version has no stored script starts from the newest version that has one', () => {
  const HISTORY = [
    { version_stamp: 'v10card_phone_q372_27Nov', content_hash: 'phone', is_current: true },
    { version_stamp: 'v10card_14Oct', content_hash: 'card', is_current: false },
    { version_stamp: 'v8-1', content_hash: 'h1', is_current: false },
  ];
  const OLD = { goal: 'old', iDo: { steps: [] } };
  const byHash = { card: { slideScript: SCRIPT }, h1: { slideScript: OLD } };
  const fb = (over = {}) => src({
    currentAsset: jest.fn(async () => HISTORY[0]),
    assetHistory: jest.fn(async () => HISTORY),
    resolveSlideScript: jest.fn(async (k) => byHash[k.contentHash] || null),
    ...over,
  });

  it('falls back to the newest older version with a script (the phone re-print keeps the plan of 14 Oct)', async () => {
    const { s, deps } = fb();
    expect((await s.loadK5('grade_3_math_ch1_seg1')).script).toBe(SCRIPT);
    expect(await s.k5Lesson('grade_3_math_ch1_seg1')).toEqual(expect.objectContaining({ lessonId: 'grade_3_math_ch1_seg1' }));
    expect(deps.resolveSlideScript).toHaveBeenCalledWith({ lessonId: 'grade_3_math_ch1_seg1', versionStamp: 'v10card_14Oct', contentHash: 'card' });
    expect(deps.resolveSlideScript).not.toHaveBeenCalledWith(expect.objectContaining({ contentHash: 'h1' }));
  });

  it('skips an older version whose script is not a day plan (no I-Do) and takes the next', async () => {
    const { s } = fb({ resolveSlideScript: jest.fn(async (k) => ({ card: { slideScript: { goal: 'digest' } }, h1: { slideScript: OLD } }[k.contentHash] || null)) });
    expect((await s.loadK5('grade_3_math_ch1_seg1')).script).toBe(OLD);
  });

  it('the current version is still used when it has a script: history is never read', async () => {
    const { s, deps } = fb({ resolveSlideScript: jest.fn(async () => ({ slideScript: SCRIPT })) });
    expect((await s.loadK5('grade_3_math_ch1_seg1')).script).toBe(SCRIPT);
    expect(deps.assetHistory).not.toHaveBeenCalled();
  });

  it('no version with a script at all: still nothing to rewrite', async () => {
    expect(await fb({ resolveSlideScript: async () => null }).s.k5Lesson('grade_3_math_ch1_seg1')).toBeNull();
  });
});
