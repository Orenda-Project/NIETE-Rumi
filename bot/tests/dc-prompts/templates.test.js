'use strict';
/**
 * q484 — the templates (the focused report, the voice note, the debrief, the v6 lesson prompt): the code TEMPLATE, filled
 * with the slots code computes, equals the golden; a stored body with different words is used; a body that cannot render
 * falls back to the code template.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { tableDouble } = require('../helpers/table-double');
const { VIEWS, TRANSCRIPT, META, GAPS, CONTENT } = require('./fixtures');

let mockDb;
jest.mock('../../shared/config/supabase', () => ({ from: (...a) => mockDb.from(...a) }));
jest.mock('../../shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));

const store = require('../../shared/services/prompts/prompt-store');
const { renderTemplate, slotNames } = require('../../shared/services/prompts/template');
const report = require('../../shared/services/coaching/report-v2/focus-report/prompt.v1');
const voice = require('../../shared/services/coaching/report-v2/focus-report/voice.v1');
const debrief = require('../../shared/services/observe/focus-debrief/prompt.v1');
const v6 = require('../../shared/services/coaching/frameworks/fico17-v6-framework');

const golden = (n) => fs.readFileSync(path.join(__dirname, '__goldens__', `${n}.txt`), 'utf8');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

describe('a stored template equal to the code template renders the golden', () => {
  test('focus report', () => {
    expect(report.buildFocusReportPrompt({ view: VIEWS['coach-reason-lines'], transcript: TRANSCRIPT, language: 'ur', teacherName: 'Ayesha', promptBody: report.TEMPLATE })).toBe(golden('focus-report/coach-reason-lines.ur'));
  });
  test('voice note', () => {
    expect(voice.buildFocusVoicePrompt({ view: VIEWS['self-reason-lines'], content: CONTENT, transcript: TRANSCRIPT, language: 'en', promptBody: voice.TEMPLATE })).toBe(golden('focus-voice/self-reason-lines.en'));
  });
  test('debrief', () => {
    expect(debrief.buildFocusDebriefPrompt({ view: VIEWS['top-step'], transcript: TRANSCRIPT, language: 'ur', promptBody: debrief.TEMPLATE })).toBe(golden('focus-debrief/top-step.ur'));
  });
  test('v6 lesson prompt, full and 11-only', () => {
    expect(v6.renderUserPrompt(v6.USER_TEMPLATE, TRANSCRIPT, { ...META, transcriptQuality: GAPS })).toBe(golden('v6-user/partial-gaps'));
    expect(v6.renderUserPrompt(v6.USER_TEMPLATE, TRANSCRIPT, { ...META, transcriptQuality: GAPS, retry: true }, { dc11: true })).toBe(golden('v6-user-dc11/partial-gaps-retry'));
  });
});

describe('what a stored template may change', () => {
  test('the words around the slots change; the slot values (decided in code) do not', () => {
    const body = report.TEMPLATE.replace('a warm, perceptive instructional coach', 'a calm coach');
    const out = report.buildFocusReportPrompt({ view: VIEWS['self-reason-lines'], transcript: TRANSCRIPT, language: 'en', teacherName: 'Ayesha', promptBody: body });
    expect(out).toContain('a calm coach');
    expect(out).toContain(`THE SKILL: "${VIEWS['self-reason-lines'].name}"`);
    expect(out).toContain('She asked one question and took the first answer.');
  });
  test('every slot the templates use is one code fills', () => {
    expect(slotNames(report.TEMPLATE).sort()).toEqual(Object.keys(report.focusReportSlots({ view: VIEWS['self-bare'] })).sort());
    expect(slotNames(voice.TEMPLATE).sort()).toEqual(Object.keys(voice.focusVoiceSlots({ view: VIEWS['self-bare'] })).sort());
    expect(slotNames(debrief.TEMPLATE).sort()).toEqual(Object.keys(debrief.focusDebriefSlots({ view: VIEWS['self-bare'] })).sort());
    expect(slotNames(v6.USER_TEMPLATE).sort()).toEqual(['context', 'gaps', 'transcript']);
  });
  test('a body naming a slot code does not fill will not render', () => {
    expect(() => report.buildFocusReportPrompt({ view: VIEWS['self-bare'], transcript: TRANSCRIPT, promptBody: `${report.TEMPLATE} {{nope}}` })).toThrow(/nope/);
  });
});

describe('buildWithStore', () => {
  const key = store.KEYS.FOCUS_REPORT;
  const world = (body, settings = [{ key: 'dc_prompt_source', value: 'production' }]) => {
    mockDb = tableDouble({
      app_settings: settings,
      prompt_versions: [{ id: 'v', key, version: 1, body, slots: [], sha256: sha(body), code_stamp: null, rubric_sha8: null, created_by: 'seed' }],
      prompt_labels: [{ id: 'l', key, label: 'production', version: 1, updated_by: 'seed' }],
      users: [{ id: 'u1', role: 'teacher', region: 'sihala' }],
    });
    store._resetCache();
    require('../../shared/services/coaching/fico-rubric-switch')._resetCache();
  };
  const build = (promptBody) => report.buildFocusReportPrompt({ view: VIEWS['self-reason-lines'], transcript: TRANSCRIPT, language: 'en', teacherName: 'Ayesha', ...(promptBody ? { promptBody } : {}) });

  test('switch off: the code template, no source', async () => {
    world(report.TEMPLATE, []);
    expect(await store.buildWithStore(key, { userId: 'u1' }, build)).toEqual({ prompt: golden('focus-report/self-reason-lines.en'), source: null });
  });
  test('switch on: the stored template, naming its version and sha', async () => {
    world(report.TEMPLATE);
    const out = await store.buildWithStore(key, { userId: 'u1' }, build);
    expect(out.prompt).toBe(golden('focus-report/self-reason-lines.en'));
    expect(out.source).toEqual({ key, version: 1, label: 'production', sha8: sha(report.TEMPLATE).slice(0, 8) });
  });
  test('a stored body that will not render: the code template, no source', async () => {
    world(`${report.TEMPLATE} {{nope}}`);
    expect(await store.buildWithStore(key, { userId: 'u1' }, build)).toEqual({ prompt: golden('focus-report/self-reason-lines.en'), source: null });
  });
});
