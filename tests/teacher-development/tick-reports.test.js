'use strict';
// queue #489 — turning a coaching_sessions row into an engine report. Mirrors the T2 export (bd-epxj54.2 export_reports.sql): the same
// frameworks, the same level rules, the same dc / hitl split. Red first.
const src = require('../../bot/shared/services/teacher-development/tick-reports');

const v6 = { domains: { a: { indicators: [{ id: 'D5', result: '3' }, { id: 'C1', result: 'NA' }, { id: 'C2', result: '4' }] } } };
const legacy = { domains: { x: { indicators: [{ id: 'B6', score: '2', applicable: true }, { id: 'D7', score: '3', applicable: false }, { id: 'C9', score: 'IE' }] } } };
const fico_s = { levels: { M1: { result: '2' }, H1: { result: 'x' } } };

describe('extractLevels', () => {
  test('fico17_v6: indicator id -> result 1-4, anything else null', () => {
    expect(src.extractLevels('fico17_v6', v6)).toEqual({ D5: 3, C1: null, C2: 4 });
  });
  test('legacy fico: score, and a not-applicable indicator is null', () => {
    expect(src.extractLevels('fico', legacy)).toEqual({ B6: 2, D7: null, C9: null });
  });
  test('fico_s_v1_2: levels.<id>.result', () => {
    expect(src.extractLevels('fico_s_v1_2', fico_s)).toEqual({ M1: 2, H1: null });
  });
  test('no analysis, or a framework it does not know: null (the row is not a report)', () => {
    expect(src.extractLevels('fico17_v6', null)).toBeNull();
    expect(src.extractLevels('something_else', v6)).toBeNull();
  });
  test('missing domains / indicators never throw', () => {
    expect(src.extractLevels('fico17_v6', { domains: { a: {} } })).toEqual({});
    expect(src.extractLevels('fico17_v6', {})).toEqual({});
  });
});

describe('toReport', () => {
  const row = (over = {}) => ({ id: 's1', user_id: 'u1', framework: 'fico17_v6', observer_user_id: null, analysis_data: v6, analysis_completed_at: '2026-11-02T10:00:00Z', completed_at: '2026-11-02T09:00:00Z', created_at: '2026-11-02T08:00:00Z', ...over });

  test('a DC report: source dc, rubric fico_v6, report_at = analysis completed', () => {
    expect(src.toReport(row())).toEqual({ report_id: 's1', source: 'dc', rubric: 'fico_v6', report_at: '2026-11-02T10:00:00.000Z', levels: { D5: 3, C1: null, C2: 4 } });
  });
  test('an observer on the session makes it a coach (hitl) report', () => {
    expect(src.toReport(row({ observer_user_id: 'c1' })).source).toBe('hitl');
  });
  test('report_at falls back to completed_at, then created_at', () => {
    expect(src.toReport(row({ analysis_completed_at: null })).report_at).toBe('2026-11-02T09:00:00.000Z');
    expect(src.toReport(row({ analysis_completed_at: null, completed_at: null })).report_at).toBe('2026-11-02T08:00:00.000Z');
  });
  test('rubrics: fico -> fico_legacy, fico_s_v1_2 -> fico_s_mh', () => {
    expect(src.toReport(row({ framework: 'fico', analysis_data: legacy })).rubric).toBe('fico_legacy');
    expect(src.toReport(row({ framework: 'fico_s_v1_2', analysis_data: fico_s })).rubric).toBe('fico_s_mh');
  });
  test('a row that is not a genuine report (no analysis, a duplicate) is null', () => {
    expect(src.toReport(row({ analysis_data: null }))).toBeNull();
    expect(src.toReport(row({ duplicate_of_session_id: 'other' }))).toBeNull();
  });
});

describe('the read filter is the T2 one', () => {
  test('frameworks and statuses', () => {
    expect(src.FRAMEWORKS).toEqual(['fico', 'fico17_v6', 'fico_s_v1_2']);
    expect(src.STATUSES).toEqual(['completed', 'observer_review_complete']);
  });
});
