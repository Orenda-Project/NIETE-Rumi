'use strict';
/**
 * bd-mg0vld — an empty lesson list must say WHY in the logs.
 *
 * Sandbox 10 Nov: the portal's "Make my own" step 1 sometimes got lessons:[] for G3 Maths ch1 and showed
 * "Nothing yet"; a reload fixed it. The logs had nothing from that path, so which branch emptied the list
 * could not be told. Each empty return in listLessons now writes one line naming its branch and the counts.
 */

jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));
jest.mock('../../bot/shared/services/lp-v8-delivery.service', () => ({
  availableLessonIds: jest.fn(), downloadedLessonIds: jest.fn(async () => new Set()),
}));
jest.mock('../../bot/shared/services/lp-v8-catalog.service', () => ({ chapterFor: jest.fn() }));
jest.mock('../../bot/shared/services/lp-ab-ch310.service', () => ({
  groupFor: jest.fn(async () => null), augustListable: jest.fn(async () => null),
}));

const { logWarn } = require('../../bot/shared/utils/logger');
const V8Delivery = require('../../bot/shared/services/lp-v8-delivery.service');
const V8Catalog = require('../../bot/shared/services/lp-v8-catalog.service');
const LpAb = require('../../bot/shared/services/lp-ab-ch310.service');
const Browse = require('../../bot/shared/services/lp-v8-browse.service');

const lesson = (id, i) => ({ lesson_id: id, segment_index: i, lp_type: 'core' });

beforeEach(() => {
  jest.clearAllMocks();
  LpAb.groupFor.mockResolvedValue(null);
  LpAb.augustListable.mockResolvedValue(null);
});

test('no chapter for her books: logged as no_chapter', async () => {
  V8Delivery.availableLessonIds.mockResolvedValue(new Set(['a']));
  V8Catalog.chapterFor.mockReturnValue(null);
  expect(await Browse.listLessons(3, 'math', 1, 'u1', ['k1', 'k2'])).toEqual([]);
  expect(logWarn).toHaveBeenCalledWith('lp.v8.lessons_empty', expect.objectContaining({
    reason: 'no_chapter', grade: 3, subjectKey: 'math', chapterNumber: 1, userId: 'u1', available: 1, bookKeys: 2,
  }));
});

test('chapter found but nothing servable: logged as none_available with the set size', async () => {
  V8Delivery.availableLessonIds.mockResolvedValue(new Set());
  V8Catalog.chapterFor.mockReturnValue({ lessons: [lesson('a', 1), lesson('b', 2)] });
  expect(await Browse.listLessons(3, 'math', 1, 'u1')).toEqual([]);
  expect(logWarn).toHaveBeenCalledWith('lp.v8.lessons_empty', expect.objectContaining({
    reason: 'none_available', available: 0, inChapter: 2, bookKeys: null,
  }));
});

test('servable lessons all held back by the A/B group: logged as ab_filtered', async () => {
  V8Delivery.availableLessonIds.mockResolvedValue(new Set(['a']));
  V8Catalog.chapterFor.mockReturnValue({ lessons: [lesson('a', 1)] });
  LpAb.groupFor.mockResolvedValue('A');
  LpAb.augustListable.mockResolvedValue(new Set());
  expect(await Browse.listLessons(3, 'math', 1, 'u1')).toEqual([]);
  expect(logWarn).toHaveBeenCalledWith('lp.v8.lessons_empty', expect.objectContaining({
    reason: 'ab_filtered', group: 'A', listed: 1,
  }));
});

test('a normal list writes no line', async () => {
  V8Delivery.availableLessonIds.mockResolvedValue(new Set(['a']));
  V8Catalog.chapterFor.mockReturnValue({ lessons: [lesson('a', 1)] });
  expect(await Browse.listLessons(3, 'math', 1, 'u1')).toHaveLength(1);
  expect(logWarn).not.toHaveBeenCalled();
});
