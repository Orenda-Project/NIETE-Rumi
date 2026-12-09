'use strict';
/**
 * Queue #444 (bd-edo026) — generateHeroReport hands a focused teacher the focused report and nobody else.
 * Real path: the hero service, the real switch reader (app_settings mocked), the real focus pages; only the model call and
 * the image renderer are faked.
 */
const U = '60530046-7ac3-4ea3-a976-b43c37c23213';
const OTHER = 'someone-else';

describe('generateHeroReport and the skill-focus switch', () => {
  let rows; let htmlToImage; let generateHeroReport; let narrativeCalls; let focusModelCalls; let persisted;
  beforeEach(() => {
    jest.resetModules();
    rows = [{ key: 'sd_focus', value: { [`user:${U}`]: true } }];
    narrativeCalls = 0; focusModelCalls = []; persisted = [];
    htmlToImage = jest.fn(async (html) => Buffer.from(String(html)));
    jest.doMock('../../bot/shared/config/supabase', () => ({
      from: jest.fn((table) => {
        const b = {
          select: () => b, eq: () => b, neq: () => b, in: () => b, limit: () => b, order: () => b,
          single: async () => ({ data: { analysis_data: {} }, error: null }),
          update: (v) => { persisted.push(v); return { eq: async () => ({ error: null }) }; },
          then: (r) => r({ data: table === 'app_settings' ? rows : [], count: 0, error: null }),
        };
        return b;
      }),
    }));
    jest.doMock('../../bot/shared/services/coaching/report-v2/narrative.service', () => ({
      ...jest.requireActual('../../bot/shared/services/coaching/report-v2/narrative.service'),
      generateReportNarrative: async () => { narrativeCalls += 1; return { topic: 'Halves', affirmation: 'A', strength_name: 'S', strength_note: 'n', horizon_title: 'H', horizon_note: 'n', moments: [], domain_whys: {} }; },
    }));
    jest.doMock('../../bot/shared/services/gpt5-mini.service', () => ({
      openai: { chat: { completions: { create: async (req) => {
        focusModelCalls.push(req);
        return { choices: [{ message: { content: JSON.stringify({ topic: 'Halves', heard: 'You asked what half of ten is and waited for Ali.', quotes: [{ quote: 'Ali, what is half of ten?', note: 'A closed question.' }], try_this: 'Ask one why question.', encouragement: 'Well done.' }) } }] };
      } } } },
    }));
    jest.doMock('../../bot/shared/utils/html-to-pdf', () => ({ htmlToImage: (...a) => htmlToImage(...a) }));
    jest.doMock('../../bot/shared/services/coaching/coaching-trend.service', () => ({ loadTrendData: jest.fn(async () => []) }));
    jest.doMock('../../bot/shared/storage/r2', () => ({ downloadFromR2: jest.fn(), extractKeyFromUrl: jest.fn() }));
    jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn(), logEvent: jest.fn() }));
    jest.doMock('jsonrepair', () => ({ jsonrepair: (s) => s }), { virtual: true });
    jest.doMock('dotenv', () => ({ config: () => ({}) }), { virtual: true });
    ({ generateHeroReport } = require('../../bot/shared/services/coaching/report-v2/hero-report.service'));
  });

  function dc11(levels = {}) {
    const fw = require('../../bot/shared/services/coaching/frameworks/fico17-v6-framework');
    const v6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
    const lv = {};
    for (const c of v6.DC_CODES) lv[c] = { result: levels[c] !== undefined ? levels[c] : 3, because: 'asked mostly closed questions', evidence: [{ time: '00:15', quote: 'Ali, what is half of ten?' }] };
    return { ...fw.dc11Variant().computeScores({ levels: lv, topic: 'Halves', subject: 'maths' }, false), framework: 'fico17_v6' };
  }
  const session = (uid) => ({ id: 'cs-1', user_id: uid, created_at: '2026-12-09T10:00:00Z', transcript_text: '[00:10] Teacher (ur): Ali, what is half of ten?' });

  test('a focused teacher gets the focused page: her skill, no other indicator, no full-report narrative call', async () => {
    const out = await generateHeroReport(session(U), dc11({ C1: 2 }), { language: 'en', teacherName: 'Hataf' });
    const html = out.png.toString();
    expect(html).toContain('Quality of Questions Asked by the Teacher');
    expect(html).toContain('Ask one why question.');
    expect(html).not.toContain('Helping when a child is wrong');
    expect(html).not.toMatch(/\d+\s*%/);
    expect(narrativeCalls).toBe(0);
    expect(htmlToImage.mock.calls[0][1]).toMatchObject({ selector: '.report', width: 480 });
    expect(out.caption).toMatch(/focus report/i);
    expect(out.focus).toEqual({ indicator: 'C1', prompt_id: 'sd_focus_report_v1' });
  });

  test('the model is told the focus skill only', async () => {
    await generateHeroReport(session(U), dc11({ C1: 2 }), { language: 'en', teacherName: 'Hataf' });
    expect(focusModelCalls).toHaveLength(1);
    const prompt = focusModelCalls[0].messages[0].content;
    expect(prompt).toContain('Quality of Questions Asked by the Teacher');
    expect(prompt).not.toContain('Helping when a child is wrong');
  });

  test('what it said is stored beside the analysis, with the prompt id', async () => {
    await generateHeroReport(session(U), dc11({ C1: 2 }), { language: 'en', teacherName: 'Hataf' });
    const rec = persisted.map((p) => p.analysis_data && p.analysis_data.sd_focus_report).find(Boolean);
    expect(rec).toMatchObject({ prompt_id: 'sd_focus_report_v1', indicator: 'C1', level: 2, written_by_model: true });
  });

  test('another teacher gets the normal report: the focus page is never built, the normal narrative runs', async () => {
    const out = await generateHeroReport(session(OTHER), dc11({ C1: 2 }), { language: 'en', teacherName: 'Rabia' });
    expect(narrativeCalls).toBe(1);
    expect(focusModelCalls).toHaveLength(0);
    expect(out.png.toString()).not.toContain('YOUR FOCUS SKILL');
    expect(out.focus).toBeUndefined();
  });

  test('no sd_focus row at all: the normal report for everyone', async () => {
    rows = [];
    await generateHeroReport(session(U), dc11(), { language: 'en', teacherName: 'Hataf' });
    expect(narrativeCalls).toBe(1);
    expect(focusModelCalls).toHaveLength(0);
  });

  test('a V3 recording of a focused teacher is the normal report', async () => {
    await generateHeroReport(session(U), { framework: 'fico', scores: {} }, { language: 'en', teacherName: 'Hataf' });
    expect(focusModelCalls).toHaveLength(0);
    expect(narrativeCalls).toBe(1);
  });

  test('the model failing twice still sends the focus page, from the rubric words', async () => {
    jest.resetModules();
    jest.doMock('../../bot/shared/services/gpt5-mini.service', () => ({ openai: { chat: { completions: { create: async () => { throw new Error('down'); } } } } }));
    const { generateHeroReport: gen } = require('../../bot/shared/services/coaching/report-v2/hero-report.service');
    const out = await gen(session(U), dc11({ C1: 2 }), { language: 'en', teacherName: 'Hataf' });
    expect(out.png.toString()).toContain('Quality of Questions Asked by the Teacher');
    expect(out.png.toString()).toContain('Teacher asks at least two open questions and waits for students to answer.');
  });

  test('the focused page failing to render sends the normal report instead', async () => {
    htmlToImage.mockRejectedValueOnce(new Error('chromium'));
    await generateHeroReport(session(U), dc11({ C1: 2 }), { language: 'en', teacherName: 'Hataf' });
    expect(narrativeCalls).toBe(1);
  });
});
