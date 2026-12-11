'use strict';
/**
 * bd-83qvad.1 — the teacher app offered "Answer key" on every grades 1-5 plan, but only 233 of 3,289 plans have one
 * (NIETE prod, 4 Dec). 66 of 69 'not found' answers on /curriculum/lp/:id/file in 48h came seconds after the same
 * phone opened that plan fine, and none of those 56 plans has a key: each was a dead Answer key tap. The lesson list
 * now says, per lesson, whether a current answer key exists, so the app can show the button only then.
 */

jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));
jest.mock('../../bot/shared/services/lp-v8-delivery.service', () => ({
  availableLessonIds: jest.fn(), downloadedLessonIds: jest.fn(async () => new Set()),
}));
jest.mock('../../bot/shared/services/lp-v8-catalog.service', () => ({ chapterFor: jest.fn() }));
jest.mock('../../bot/shared/services/lp-ab-ch310.service', () => ({
  groupFor: jest.fn(async () => null), augustListable: jest.fn(async () => null),
}));

const V8Delivery = require('../../bot/shared/services/lp-v8-delivery.service');
const V8Catalog = require('../../bot/shared/services/lp-v8-catalog.service');
const Browse = require('../../bot/shared/services/lp-v8-browse.service');

const lesson = (id, i) => ({ lesson_id: id, segment_index: i, lp_type: 'core' });

beforeEach(() => {
  jest.clearAllMocks();
  V8Catalog.chapterFor.mockReturnValue({ lessons: [lesson('g3_math_ch1_seg1', 1), lesson('g3_math_ch1_seg2', 2)] });
  V8Delivery.availableLessonIds.mockImplementation(async (_v, kind = 'lesson') => (kind === 'answer_key'
    ? new Set(['g3_math_ch1_seg2'])
    : new Set(['g3_math_ch1_seg1', 'g3_math_ch1_seg2'])));
});

test('each lesson says whether it has a current answer key', async () => {
  const out = await Browse.listLessons(3, 'math', 1, 'u1');
  expect(out.map((l) => [l.lesson_id, l.answer_key])).toEqual([
    ['g3_math_ch1_seg1', false],
    ['g3_math_ch1_seg2', true],
  ]);
  expect(V8Delivery.availableLessonIds).toHaveBeenCalledWith('v8', 'answer_key');
});

test('a failed answer-key read (empty set) lists no keys, never a dead button', async () => {
  V8Delivery.availableLessonIds.mockImplementation(async (_v, kind = 'lesson') => (kind === 'answer_key'
    ? new Set() : new Set(['g3_math_ch1_seg1', 'g3_math_ch1_seg2'])));
  const out = await Browse.listLessons(3, 'math', 1, 'u1');
  expect(out.every((l) => l.answer_key === false)).toBe(true);
});

test('availableLessonIds reads the asked asset kind (default: the plan itself)', () => {
  const src = require('fs').readFileSync(require.resolve('../../bot/shared/services/lp-v8-delivery.service.js'), 'utf8');
  expect(src).toMatch(/async function availableLessonIds\(catalogVersion = 'v8', assetKind = 'lesson'\)/);
  expect(src).toMatch(/\.eq\('asset_kind', assetKind\)/);
});
