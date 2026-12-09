'use strict';
/**
 * Queue #444 (bd-edo026) — the focused Digital Coach report, design v1 (prompt id sd_focus_report_v1): ONE indicator,
 * the teacher's focus skill, and nothing else of the 11. A new template, a new prompt, new files; the live hero report
 * and its narrative prompt are not edited (focus-isolation*.test.js pins them byte for byte).
 */
jest.mock('../../bot/shared/config/supabase', () => ({
  from: jest.fn(() => {
    const b = { select: () => b, eq: () => b, in: () => b, then: (r) => r({ data: [], error: null }) };
    return b;
  }),
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn(), logEvent: jest.fn() }));
jest.mock('jsonrepair', () => ({ jsonrepair: (s) => s }), { virtual: true });
jest.mock('dotenv', () => ({ config: () => ({}) }), { virtual: true });

const fw = require('../../bot/shared/services/coaching/frameworks/fico17-v6-framework');
const v6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
const DIR = '../../bot/shared/services/coaching/report-v2/focus-report';

function dc11(levels = {}) {
  const lv = {};
  for (const c of v6.DC_CODES) {
    const r = levels[c] !== undefined ? levels[c] : 3;
    lv[c] = { result: r, because: 'the teacher asked mostly closed questions', evidence: r === 'IE' ? [] : [{ time: '00:15', quote: "Ali, what is half of ten?" }] };
  }
  return { ...fw.dc11Variant().computeScores({ levels: lv, topic: 'Halves', subject: 'maths' }, false), framework: 'fico17_v6' };
}
const OTHERS = v6.DC_CODES.filter((c) => c !== 'C1').map((c) => v6.indicator(c).name);

describe('buildFocusView', () => {
  const { buildFocusView } = require(`${DIR}/view`);

  test('the focus indicator at its level, with the next level in the rubric\'s own words', () => {
    const view = buildFocusView(dc11({ C1: 2 }), 'C1', 'en');
    expect(view.name).toBe('Quality of Questions Asked by the Teacher');
    expect(view.level).toBe(2);
    expect(view.levelName).toBe('Developing');
    expect(view.nextLevel).toBe('Teacher asks at least two open questions and waits for students to answer.');
    expect(view.status).toBe('levelled');
    expect(view.ladder.map((s) => s.name)).toEqual(['Not Observed', 'Developing', 'Proficient', 'Highly Effective']);
    expect(view.ladder.filter((s) => s.here).length).toBe(1);
  });

  test('the top level has no next level', () => {
    const view = buildFocusView(dc11({ C1: 4 }), 'C1', 'en');
    expect(view.level).toBe(4);
    expect(view.nextLevel).toBeNull();
  });

  test('a lesson that did not cover the skill is "not covered", never a low level', () => {
    const view = buildFocusView(dc11({ C1: 'IE' }), 'C1', 'en');
    expect(view.status).toBe('not_covered');
    expect(view.level).toBeNull();
  });

  test('Urdu names and level labels', () => {
    const view = buildFocusView(dc11({ C1: 3 }), 'C1', 'ur');
    expect(view.levelName).toBe('ماہر');
  });
});

describe('the v1 prompt', () => {
  const { buildFocusReportPrompt, PROMPT_ID } = require(`${DIR}/prompt.v1`);
  const { buildFocusView } = require(`${DIR}/view`);
  const make = (language = 'en', levels = { C1: 2 }) => buildFocusReportPrompt({
    view: buildFocusView(dc11(levels), 'C1', language), transcript: '[00:10] Teacher (ur): Ali, what is half of ten?', language, teacherName: 'Rabia',
  });

  test('has its own id', () => { expect(PROMPT_ID).toBe('sd_focus_report_v1'); });

  test('is about the focus skill only: none of the other ten indicators, no code, no percentage, no other section', () => {
    const p = make();
    expect(p).toContain('Quality of Questions Asked by the Teacher');
    for (const name of OTHERS) expect(p).not.toContain(name);
    expect(p).not.toMatch(/\b[CDF][1-8]\b/);
    expect(p).not.toMatch(/\d+\s*%/);
    expect(p).not.toMatch(/overall|domain_whys|strength_name|horizon_title/i);
  });

  test('hands the model the current level, its evidence and the next level to point at', () => {
    const p = make();
    expect(p).toContain('Developing');
    expect(p).toContain('Teacher asks at least two open questions and waits for students to answer.');
    expect(p).toMatch(/Return STRICT JSON/);
  });

  test('says the report is written to the teacher, never in the third person, in both languages', () => {
    expect(make('en')).toMatch(/"you"/);
    expect(make('ur')).toMatch(/Urdu/);
  });
});

describe('the v1 template', () => {
  const { buildFocusReportHtml } = require(`${DIR}/template.v1`);
  const { buildFocusView } = require(`${DIR}/view`);
  const content = { topic: 'Halves', heard: 'You asked what half of ten was and waited.', quotes: [{ quote: 'Ali, what is half of ten?', note: 'A closed question.' }], try_this: 'Ask one why question.', encouragement: 'Keep going.' };
  const vm = (language = 'en', levels = { C1: 2 }) => ({ language, brand: 'niete', teacherName: 'Rabia', date: '2026-12-09', view: buildFocusView(dc11(levels), 'C1', language), content });

  test('shows the one skill, where she is on it, what was heard and the one thing to try', () => {
    const html = buildFocusReportHtml(vm());
    expect(html).toContain('Quality of Questions Asked by the Teacher');
    expect(html).toContain('Developing');
    expect(html).toContain('You asked what half of ten was and waited.');
    expect(html).toContain('Ask one why question.');
    expect(html).toContain('Ali, what is half of ten?');
  });

  test('never draws the other ten indicators, a percentage, marks or a score bar', () => {
    const html = buildFocusReportHtml(vm()).replace(/url\(data:[^)]*\)/g, 'url()'); // the embedded fonts are base64
    for (const name of OTHERS) expect(html).not.toContain(name);
    expect(html).not.toMatch(/\d+\s*%/);
    expect(html).not.toMatch(/marks/i);
    expect(html).not.toMatch(/\b[CDF][1-8]\b/);
  });

  test('a lesson that did not cover the skill says so once and draws no ladder position', () => {
    const html = buildFocusReportHtml(vm('en', { C1: 'IE' }));
    expect(html).toContain("The recording didn't cover this part of the lesson.");
    expect(html).not.toContain('class="here"');
  });

  test('Urdu renders right to left', () => {
    expect(buildFocusReportHtml(vm('ur'))).toMatch(/dir="rtl"/);
  });
});

describe('the report versions', () => {
  test('config and the report folder agree on which versions exist', () => {
    const { REPORT_VERSIONS } = require('../../bot/shared/services/teacher-development/focus-config');
    const { VERSIONS } = require(`${DIR}/versions`);
    expect(Object.keys(VERSIONS).sort()).toEqual([...REPORT_VERSIONS].sort());
  });
});
