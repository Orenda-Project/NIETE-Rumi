/**
 * Queue #472 — the WhatsApp Flow's BRIEF screen for a focus teacher: growth_text IS "🎯 Working on <Skill> since <Date>"
 * (it replaces "Where your support helps most"). The Flow's field set is unchanged (no republish of the Flow asset), a teacher
 * with no focus gets exactly today's screen, and a focus lookup that fails changes nothing.
 */
const mockBrief = { teacher: null };
const mockFocus = jest.fn();

jest.mock('../../shared/config/supabase', () => ({}));
jest.mock('../../shared/services/observe/assignment/leader-source', () => ({
  buildBrief: jest.fn(async () => ({
    teacher: mockBrief.teacher, strengthLabel: 'Student engagement', growthLabel: 'Questioning',
    moves: [{ areaKey: 'x', text: 'm1' }], trend: [], noData: false,
  })),
  leaderLang: jest.fn(async () => 'en'),
}));
jest.mock('../../shared/services/observe/observe-brief-focus', () => ({ readBriefFocus: (...a) => mockFocus(...a) }));
jest.mock('../../shared/services/observe/observe-state.service', () => ({
  setState: jest.fn(async () => {}), getState: jest.fn(async () => null), clearState: jest.fn(async () => {}),
}));
jest.mock('../../shared/services/observe/observe-gate', () => ({ getObserveArm: jest.fn(() => 'functional') }));
jest.mock('../../shared/utils/logger', () => ({ logToFile: jest.fn() }));

const handler = require('../../shared/handlers/observe-visit-flow.handler');

const PICK = { step: 'teacher', teacher_ext_id: '923331234567', school_ext_id: 'niete:401' };
const pick = () => handler.handle('leader-1', 'data_exchange', 'SELECT_TEACHER', PICK, 'leader-1');
const FOCUS = { skillName: 'Children Questioning', skillNameUr: null, since: '2026-12-11', source: 'tde', indicator: 'D5' };

beforeEach(() => {
  mockFocus.mockReset();
  mockBrief.teacher = { teacher_name: 'Abid Ullah', school_name: 'IMCB', preferred_language: 'en', grade: 2, user_id: 'teacher-1' };
});

test('a focus teacher: growth_text is the focus line, asked for THIS teacher\'s user id', async () => {
  mockFocus.mockResolvedValue(FOCUS);
  const res = await pick();
  expect(res.screen).toBe('BRIEF');
  expect(mockFocus).toHaveBeenCalledWith(expect.anything(), 'teacher-1');
  expect(res.data.growth_text).toBe('🎯 Working on Children Questioning since 11 Dec');
  expect(res.data.growth_text).not.toMatch(/Where your support helps most/);
});

test('the Flow field set is the same with and without a focus (the published Flow asset needs no change)', async () => {
  mockFocus.mockResolvedValue(null);
  const plain = await pick();
  mockFocus.mockResolvedValue(FOCUS);
  const focused = await pick();
  expect(Object.keys(focused.data).sort()).toEqual(Object.keys(plain.data).sort());
  expect(plain.data.growth_text).toMatch(/Where your support helps most/);
  for (const k of Object.keys(plain.data).filter((k) => k !== 'growth_text')) expect(focused.data[k]).toEqual(plain.data[k]);
});

test('no focus → exactly today\'s screen', async () => {
  mockFocus.mockResolvedValue(null);
  const res = await pick();
  expect(res.data.growth_text).toMatch(/Questioning/);
});

test('a teacher with no Rumi user (no user_id) → no focus read at all, today\'s screen', async () => {
  mockBrief.teacher = { teacher_name: 'Abid', preferred_language: 'en', user_id: null };
  const res = await pick();
  expect(mockFocus).not.toHaveBeenCalled();
  expect(res.data.growth_text).toMatch(/Where your support helps most/);
});

test('a focus lookup that rejects changes nothing and never fails the screen', async () => {
  mockFocus.mockRejectedValue(new Error('boom'));
  const res = await pick();
  expect(res.screen).toBe('BRIEF');
  expect(res.data.growth_text).toMatch(/Where your support helps most/);
});
