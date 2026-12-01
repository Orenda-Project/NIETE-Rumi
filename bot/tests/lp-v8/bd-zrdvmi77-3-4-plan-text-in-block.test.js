/**
 * bd-zrdvmi.77.3.4 — the chat's lesson block carries the served plan's own text, not just its heading.
 *
 * Staging 29 Nov: G5 Maths ch3 day 1 had no move list and no voice-note transcript for its served version, so the block
 * was a heading only (lp_context.built blockChars 2793, ~2600 of it framing) and the bot invented a generic outline.
 * Order now: the served plan's text → (none) the move list, as before. The voice note still rides along.
 */
/* eslint-disable global-require */

let mockShelf = [];
jest.mock('../../shared/services/lp-shelf.service', () => ({ getShelf: jest.fn(async () => mockShelf) }));

let mockScripts = {};
jest.mock('../../shared/services/lp-voicenote-script.service', () => ({
  getVoicenoteScript: jest.fn(async (entry) => mockScripts[entry.r2_key] ?? null),
}));

let mockMoveLists = {};
jest.mock('../../shared/services/coaching/fidelity/lp-fidelity-store', () => ({
  resolveMoveList: jest.fn(async (key) => {
    const moves = mockMoveLists[key.lesson_id];
    return moves ? { moves, resolved: 'exact' } : null;
  }),
}));

let mockPlanTexts = {};
const mockPlanCalls = [];
jest.mock('../../shared/services/lp-context-plan-text', () => ({
  planTextFor: jest.fn(async (entry, opts) => {
    mockPlanCalls.push({ lesson_id: entry.lesson_id, maxChars: opts.maxChars });
    const t = mockPlanTexts[entry.lesson_id];
    return t ? t.slice(0, opts.maxChars) : null;
  }),
}));

jest.mock('../../shared/config/supabase', () => {
  const b = {
    select: () => b, eq: () => b, gte: () => b, order: () => b, in: () => b,
    limit: () => Promise.resolve({ data: [], error: null }),
    maybeSingle: () => Promise.resolve({ data: null, error: null }),
    then: (f, r) => Promise.resolve({ data: [], error: null }).then(f, r),
  };
  return { from: jest.fn(() => b) };
});
jest.mock('../../shared/services/quiz/lp-app-opens.store', () => ({ teacherViewerOpens: jest.fn(async () => []) }));
jest.mock('../../shared/services/lp-v8-catalog.service', () => ({ lessonById: jest.fn(() => null) }));
jest.mock('../../shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

const { buildLpContext } = require('../../shared/services/lp-context.service');

const minsAgo = (m) => new Date(Date.now() - m * 60000).toISOString();
const entry = (lessonId, m, over = {}) => ({
  lesson_id: lessonId, grade: 5, subject: 'maths', subject_label: 'Mathematics', chapter_number: 3,
  chapter_title: 'Multiply and Divide', topic: 'Multiply 5-digit by 1-digit', pages_label: 'p. 43–44',
  r2_key: `lp/${lessonId}.pdf`, content_hash: 'b5f6bf584244', version_stamp: 'ch37_2Oct', delivered_at: minsAgo(m), ...over,
});
const G5 = 'g5_ch3_Maths_seg1';
const PLAN = 'Topic: Multiply 5-digit by 1-digit\nLearning goal: multiply each place.\nOpening (6 min):\n'
  + 'Ask: Open p.43. Bunty needs 10,000 balloons, and each balloon costs Rs. 4.';

beforeEach(() => {
  mockShelf = []; mockScripts = {}; mockMoveLists = {}; mockPlanTexts = {}; mockPlanCalls.length = 0;
});

test('no move list, no voice note: the block carries the served plan text, not a bare heading', async () => {
  mockShelf = [entry(G5, 2)];
  mockPlanTexts[G5] = PLAN;
  const ctx = await buildLpContext('u1');
  expect(ctx.fullBlock).toMatch(/<lesson_reference>\nThe lesson plan she has \(as written\):\nTopic: Multiply 5-digit/);
  expect(ctx.fullBlock).toContain('Bunty needs 10,000 balloons, and each balloon costs Rs. 4.');
});

test('plan text found: the move list is not added on top of it; the voice note still rides', async () => {
  mockShelf = [entry(G5, 2)];
  mockPlanTexts[G5] = PLAN;
  mockMoveLists[G5] = [{ phase: 'hook', text: 'Recall multiplication facts', bucket: 'must_happen' }];
  mockScripts[`lp/${G5}.pdf`] = 'Today we multiply big numbers.';
  const ctx = await buildLpContext('u1');
  expect(ctx.fullBlock).not.toContain('Recall multiplication facts');
  expect(ctx.fullBlock).toContain('Today we multiply big numbers.');
});

test('no stored plan for the version: the move list is used exactly as before', async () => {
  mockShelf = [entry(G5, 2)];
  mockMoveLists[G5] = [{ phase: 'hook', text: 'Recall multiplication facts', bucket: 'must_happen' }];
  const ctx = await buildLpContext('u1');
  expect(ctx.fullBlock).toContain("The lesson's steps:\n- hook · Recall multiplication facts");
  expect(ctx.fullBlock).not.toContain('The lesson plan she has');
});

test('budget: the newest plan gets the room, the earlier one a short text, and both fit the 4 KB body', async () => {
  const OLD = 'g5_ch2_Maths_seg9';
  mockShelf = [entry(OLD, 90, { chapter_number: 2 }), entry(G5, 2)]; // shelf is oldest → newest
  mockPlanTexts[G5] = `${PLAN}\n${'x'.repeat(5000)}`;
  mockPlanTexts[OLD] = `Topic: Divide\n${'y'.repeat(5000)}`;
  mockScripts[`lp/${G5}.pdf`] = 'v'.repeat(3000);
  const ctx = await buildLpContext('u1');
  const newest = mockPlanCalls.find((c) => c.lesson_id === G5).maxChars;
  const older = mockPlanCalls.find((c) => c.lesson_id === OLD).maxChars;
  expect(newest).toBeGreaterThan(older);
  const body = ctx.fullBlock.slice(ctx.fullBlock.indexOf('### '));
  expect(body.length).toBeLessThanOrEqual(4096);
  expect(body).toContain('Bunty needs 10,000 balloons');
  expect(body).toContain('Ch 2: Multiply and Divide'); // the earlier lesson is still named, not dropped
});
