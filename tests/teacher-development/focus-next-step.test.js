'use strict';
/**
 * Queue #444 (bd-edo026) — the report's ONE next step (coaching/next-step.js) follows the focus skill for a focused
 * teacher, so the "try this" card, the stored focus_area and the uptake loop name the same skill as the focused report.
 * Not covered in the lesson (no numeric level) → null: the caller keeps its normal pick. selectNextStep is not edited.
 */
jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn(() => { const b = { select: () => b, eq: () => b, in: () => b, then: (r) => r({ data: [], error: null }) }; return b; }) }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn(), logEvent: jest.fn() }));
jest.mock('jsonrepair', () => ({ jsonrepair: (s) => s }), { virtual: true });
jest.mock('dotenv', () => ({ config: () => ({}) }), { virtual: true });

const fw = require('../../bot/shared/services/coaching/frameworks/fico17-v6-framework');
const v6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
const { selectNextStep, selectFocusStep, focusPatch } = require('../../bot/shared/services/coaching/next-step');

function dc11(levels = {}, def = 3) {
  const lv = {};
  for (const c of v6.DC_CODES) lv[c] = { result: levels[c] !== undefined ? levels[c] : def, because: 'b', evidence: [{ time: '00:15', quote: 'q' }] };
  return { ...fw.dc11Variant().computeScores({ levels: lv, topic: 'Halves', subject: 'maths' }, false), framework: 'fico17_v6' };
}

describe('selectFocusStep', () => {
  test('the focus indicator is the step, even when another indicator is lower', () => {
    const a = dc11({ C1: 3, D5: 1 });
    expect(selectNextStep(a, null).target.indicator).toBe('D5'); // today: the lowest row
    const s = selectFocusStep(a, 'C1');
    expect(s.target.indicator).toBe('C1');
    expect(s).toMatchObject({ fallback: false, reason: 'sd_focus' });
  });

  test('not covered in this lesson: null, so the caller keeps its own pick', () => {
    expect(selectFocusStep(dc11({ C1: 'IE' }), 'C1')).toBeNull();
    expect(selectFocusStep(dc11({ C1: 'NA' }), 'C1')).toBeNull();
    expect(selectFocusStep(null, 'C1')).toBeNull();
    expect(selectFocusStep(dc11(), '')).toBeNull();
  });

  test('the stored focus_area is rewritten to the focus skill, the scorer\'s own pick kept beside it', () => {
    const a = dc11({ C1: 3, D5: 1 });
    a.focus_area = { domain: 'v6_children', indicator: 'D5', title: 'x' };
    const patch = focusPatch(a, selectFocusStep(a, 'C1').target);
    expect(patch.focus_area.indicator).toBe('C1');
    expect(patch.focus_area_scorer.indicator).toBe('D5');
  });

  test('selectNextStep for everyone else is unchanged', () => {
    const a = dc11({ C1: 3, D5: 1 });
    expect(selectNextStep(a, null).target.indicator).toBe('D5');
  });
});
