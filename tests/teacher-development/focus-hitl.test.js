'use strict';
/**
 * Queue #444 (bd-edo026), operator 11 Dec: "the hitl's end report to send to the teacher is the non-focused one. that needs
 * to be the focused one as well". A coach visit (HITL) of a teacher on the skill focus ends in the SAME focused report the
 * DC recording gets (one skill, the ladder, what was heard, one step), but the level and the words are the COACH's: what the
 * coach submitted, never Rumi's own evidence. Both visit shapes: /observe (a v6 review of the DC read: no indicator_set,
 * analysis.fico17_v6_review) and /observe2 (analysis.observe2, rubric fico17_v6).
 *
 * Real path: processTeacherReport's call, generateHeroReport, with the real switch reader (app_settings mocked) and the real
 * focus pages; only the model call and the image renderer are faked. Everyone else's report is untouched (second block).
 */
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn(), logEvent: jest.fn() }));
jest.mock('jsonrepair', () => ({ jsonrepair: (s) => s }), { virtual: true });
jest.mock('dotenv', () => ({ config: () => ({}) }), { virtual: true });

const U = '60530046-7ac3-4ea3-a976-b43c37c23213';
const OTHER = 'someone-else';

const RUMI_C1 = 'Why does a plant need water?';
const COACH_C1 = 'She asked why twice and followed up on the answer.';
const COACH_C1_EDIT = 'At 03:10 she asked why a plant needs water, then asked Sara how she knew.';
const MOMENT_C1 = 'Why did the ice melt?';

function reviewedAnalysis() {
  const V6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
  const fw = require('../../bot/shared/services/coaching/frameworks/fico17-v6-framework');
  const O6 = require('../../bot/shared/services/observe/observe-fico17-v6');
  const levels = {};
  for (const c of V6.DC_CODES) levels[c] = { result: 2, because: `Rumi heard ${c}`, evidence: [{ time: '03:10', quote: c === 'C1' ? RUMI_C1 : 'Okay.' }] };
  const raw = {
    levels,
    combined_evidence: {
      C3: { result: null, items: [] }, C5: { result: null, items: [] }, D3: { result: 'NA', items: [] }, D4: { result: 'IE', items: [] },
      D2: { student_turns_first_half: 30, student_turns_second_half: 12 },
    },
  };
  const v2 = { ...fw.computeScores(raw), framework: fw.name };
  const v1 = JSON.parse(JSON.stringify(v2));
  const edits = { r_C1: '3', chg_C: COACH_C1, ev_C1: COACH_C1_EDIT, r_C2: '2', r_C4: '2', r_C6: '2', r_C8: '2', r_C3: '3', why_C3: 'Named children.', r_C5: '2', why_C5: 'Quick.', r_C7: 'NA', why_C7: 'No group task.',
    r_D1: '2', r_D5: '2', d2_children: '4', d2_quiet_later: '0', r_D2: '3', why_D2: 'Four answered.', r_D3: 'NA', why_D3: 'None.', r_D4: '2', why_D4: 'Only when sure.', r_F1: '2', r_F2: '2', r_F3: '2', r_F4: '2' };
  for (const l of ['C', 'D', 'F']) {
    const pre = O6.buildScreenPrefill(v2, l);
    for (const code of V6.SECTIONS[l].codes) if (!V6.isCombined(code) && edits[`ev_${code}`] === undefined) edits[`ev_${code}`] = pre[`e_${code}`];
  }
  O6.applyReview(v2, O6.buildReview(v2, edits), edits, v1);
  return v2;
}

function observe2Analysis(rubric = 'fico17_v6') {
  const { buildAnalysis } = require('../../bot/shared/services/observe/observe2/analysis');
  return buildAnalysis({
    id: 'f1', rubric_version: rubric, answers: { priority: 'C1' },
    final_levels: { C1: '3', C2: '2', C3: '3', C4: '2', C5: '2', C6: '2', C7: 'NA', C8: '3', D1: '2', D2: '3', D3: 'NA', D4: '2', D5: '2', F1: '3', F2: '2', F3: '2', F4: '3' },
    rumi_moments: { moments: [{ id: 'm1', type: 'probe', minute: '04:10', quote: MOMENT_C1 }, { id: 'm2', type: 'probe', minute: '06:00', quote: 'Is everyone listening?' }] },
    evidence_review: {
      heard_m1: 'yes', heard_m2: 'no', priority_final: 'C1',
      v6_levels: { C1: { level: 3, set_by: 'coach', source: 'coach', because: COACH_C1, rubric: 'fico17_v6' } },
    },
  }, {});
}

describe('generateHeroReport for a coach visit and the skill-focus switch', () => {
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
      generateReportNarrative: async () => { narrativeCalls += 1; return { topic: 'Plants', affirmation: 'A', strength_name: 'S', strength_note: 'n', horizon_title: 'H', horizon_note: 'n', moments: [], domain_whys: {} }; },
    }));
    jest.doMock('../../bot/shared/services/gpt5-mini.service', () => ({
      openai: { chat: { completions: { create: async (req) => {
        focusModelCalls.push(req);
        return { choices: [{ message: { content: JSON.stringify({ topic: 'Plants', heard: 'The coach saw you ask why a plant needs water and ask Sara how she knew.', quotes: [], try_this: 'Ask one more why after an answer.', encouragement: 'Well done.' }) } }] };
      } } } },
    }));
    jest.doMock('../../bot/shared/utils/html-to-pdf', () => ({ htmlToImage: (...a) => htmlToImage(...a) }));
    jest.doMock('../../bot/shared/services/coaching/coaching-trend.service', () => ({ loadTrendData: jest.fn(async () => []) }));
    jest.doMock('../../bot/shared/storage/r2', () => ({ downloadFromR2: jest.fn(), extractKeyFromUrl: jest.fn() }));
    ({ generateHeroReport } = require('../../bot/shared/services/coaching/report-v2/hero-report.service'));
  });
  const session = (uid) => ({ id: 'cs-1', user_id: uid, created_at: '2026-12-11T08:00:00Z', transcript_text: '[00:10] Teacher (ur): Why does a plant need water?' });
  const OTHERS = () => require('../../bot/shared/services/coaching/frameworks/fico17-v6').DC_CODES.filter((c) => c !== 'C1')
    .map((c) => require('../../bot/shared/services/coaching/frameworks/fico17-v6').indicator(c).name);

  const shapes = [['/observe v6 review', reviewedAnalysis], ['/observe2 v6 visit', observe2Analysis]];
  describe.each(shapes)('%s', (_name, make) => {
    test('the teacher gets the focused report at the COACH\'s level: one skill, no other, no number, no full narrative call', async () => {
      const out = await generateHeroReport(session(U), make(), { language: 'en', teacherName: 'Hataf', requireNarrative: true });
      const html = out.png.toString();
      expect(out.focus).toEqual({ indicator: 'C1', prompt_id: 'sd_focus_report_v1' });
      expect(html).toContain('YOUR FOCUS SKILL');
      expect(html).toContain('Quality of Questions Asked by the Teacher');
      expect(html).toMatch(/class="here step"><i><\/i><span>Proficient/); // the coach's level 3, not Rumi's 2
      for (const name of OTHERS()) expect(html).not.toContain(name);
      expect(html).not.toMatch(/\d+\s*%/);
      expect(narrativeCalls).toBe(0);
      expect(out.narrative).toBeNull();
      expect(htmlToImage.mock.calls[0][1]).toMatchObject({ selector: '.report', width: 480 });
    });

    test('the model is shown the coach\'s words as the coach\'s, the one skill only, and never Rumi\'s own evidence', async () => {
      await generateHeroReport(session(U), make(), { language: 'en', teacherName: 'Hataf' });
      expect(focusModelCalls).toHaveLength(1);
      const prompt = focusModelCalls[0].messages[0].content;
      expect(prompt).toMatch(/coach who visited/i);
      expect(prompt).toContain(COACH_C1);
      for (const name of OTHERS()) expect(prompt).not.toContain(name);
      expect(prompt).not.toMatch(/\b[CDF][1-8]\b/);
    });

    test('the model failing twice still gives the focused page, from the coach\'s words', async () => {
      jest.resetModules();
      jest.doMock('../../bot/shared/services/gpt5-mini.service', () => ({ openai: { chat: { completions: { create: async () => { throw new Error('down'); } } } } }));
      const { generateHeroReport: gen } = require('../../bot/shared/services/coaching/report-v2/hero-report.service');
      const out = await gen(session(U), make(), { language: 'en', teacherName: 'Hataf' });
      expect(out.png.toString()).toContain('Quality of Questions Asked by the Teacher');
      expect(out.png.toString()).toContain(COACH_C1);
    });

    test('the focused page failing to render falls back to the normal report', async () => {
      htmlToImage.mockRejectedValueOnce(new Error('chromium'));
      await generateHeroReport(session(U), make(), { language: 'en', teacherName: 'Hataf' });
      expect(narrativeCalls).toBe(1);
    });

    test('another teacher\'s coach visit, and a visit with no sd_focus row, are the normal report (the focus path is never entered)', async () => {
      const out = await generateHeroReport(session(OTHER), make(), { language: 'en', teacherName: 'Rabia' });
      expect(out.focus).toBeUndefined();
      expect(out.png.toString()).not.toContain('YOUR FOCUS SKILL');
      expect(narrativeCalls).toBe(1);
      expect(focusModelCalls).toHaveLength(0);
      rows = [];
      jest.resetModules();
    });
  });

  test('layout: a coach visit\'s report is the same page as the DC recording\'s focused report (same template: style, cards, ladder)', async () => {
    const fw = require('../../bot/shared/services/coaching/frameworks/fico17-v6-framework');
    const V6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
    const lv = {};
    for (const c of V6.DC_CODES) lv[c] = { result: 3, because: 'asked open questions', evidence: [{ time: '00:15', quote: 'Why does a plant need water?' }] };
    const dc = { ...fw.dc11Variant().computeScores({ levels: lv, topic: 'Plants', subject: 'science' }, false), framework: 'fico17_v6' };
    const dcOut = (await generateHeroReport(session(U), dc, { language: 'en', teacherName: 'Hataf' })).png.toString();
    const visitOut = (await generateHeroReport(session(U), reviewedAnalysis(), { language: 'en', teacherName: 'Hataf' })).png.toString();
    const skeleton = (h) => h.replace(/<style>[\s\S]*?<\/style>/, (m) => m).replace(/>[^<]+</g, '><');
    expect(skeleton(visitOut)).toBe(skeleton(dcOut));
    expect(visitOut.match(/<style>[\s\S]*?<\/style>/)[0]).toBe(dcOut.match(/<style>[\s\S]*?<\/style>/)[0]);
  });

  test('a coach visit on v5 (not FICO17 v6) is the normal report even for a focused teacher', async () => {
    const out = await generateHeroReport(session(U), observe2Analysis('fico-ict-17-2026-09'), { language: 'en', teacherName: 'Hataf' });
    expect(out.focus).toBeUndefined();
    expect(focusModelCalls).toHaveLength(0);
  });

  test('isolation: the normal report of a non-focused coach visit is the same page whether or not an sd_focus row exists', async () => {
    const a = await generateHeroReport(session(OTHER), reviewedAnalysis(), { language: 'en', teacherName: 'Rabia' });
    jest.resetModules();
    rows = [];
    ({ generateHeroReport } = require('../../bot/shared/services/coaching/report-v2/hero-report.service'));
    const b = await generateHeroReport(session(OTHER), reviewedAnalysis(), { language: 'en', teacherName: 'Rabia' });
    expect(String(a.png)).toBe(String(b.png));
    expect(a.caption).toBe(b.caption);
  });

  test('what the focused report said is stored beside the analysis with the coach as its source', async () => {
    await generateHeroReport(session(U), reviewedAnalysis(), { language: 'en', teacherName: 'Hataf' });
    const rec = persisted.map((p) => p.analysis_data && p.analysis_data.sd_focus_report).find(Boolean);
    expect(rec).toMatchObject({ prompt_id: 'sd_focus_report_v1', indicator: 'C1', level: 3, written_by_model: true, source: 'coach' });
  });
});

describe('the focus view of a coach visit', () => {
  const view = (a, lang = 'en') => require('../../bot/shared/services/coaching/report-v2/focus-report/view').buildFocusView(a, 'C1', lang);

  test('/observe review: the coach\'s level, the coach\'s text (and reason), the coach\'s kept evidence lines', () => {
    const a = reviewedAnalysis();
    const row = a.domains.v6_teacher.indicators.find((r) => r.id === 'C1');
    row.evidence_review = { items: [
      { time: '03:10', quote: RUMI_C1, source: 'rumi', status: 'kept' },
      { time: '04:00', quote: 'Rumi said this but the coach removed it', source: 'rumi', status: 'removed' },
    ] };
    const v = view(a);
    expect(v).toMatchObject({ status: 'levelled', level: 3, levelName: 'Proficient', source: 'coach' });
    expect(v.because).toContain(COACH_C1_EDIT);
    expect(v.because).toContain(COACH_C1);
    expect(v.evidence).toEqual([{ time: '03:10', quote: RUMI_C1 }]);
  });

  test('/observe review: with no kept lines there are none, and Rumi\'s own evidence is not used in their place', () => {
    const v = view(reviewedAnalysis());
    expect(v.evidence).toEqual([]);
    expect(JSON.stringify(v)).not.toContain('Rumi heard');
  });

  test('/observe review: Rumi\'s pre-filled "· 00:00 \"quote\"" tail of the evidence box is not part of the words (a time is shown only where a line is)', () => {
    const a = reviewedAnalysis();
    const row = a.domains.v6_teacher.indicators.find((r) => r.id === 'C1');
    row.evidence_sw = 'The teacher asks a question but supplies the answer. · 00:00 "Who can tell me what the bird saw first? Yes, very good."';
    row.set_by = 'rumi'; delete row.because;
    expect(view(a).because).toBe('The teacher asks a question but supplies the answer.');
  });

  test('/observe2: the coach\'s final level, the coach\'s reason, the moments the coach confirmed (never one rejected)', () => {
    const v = view(observe2Analysis());
    expect(v).toMatchObject({ status: 'levelled', level: 3, source: 'coach' });
    expect(v.because).toContain(COACH_C1);
    expect(v.evidence).toEqual([{ time: '04:10', quote: MOMENT_C1 }]);
    expect(JSON.stringify(v)).not.toContain('Is everyone listening?');
  });

  test('/observe2: a level the coach could not judge (NA, IE) is "not covered", never a level', () => {
    const a = observe2Analysis();
    a.observe2.final_levels.C1 = 'IE';
    a.domains.high_leverage_practices.indicators.find((r) => r.id === 'C1').score = null;
    expect(view(a).status).toBe('not_covered');
  });

  test('a DC recording\'s view is unchanged: no source, Rumi\'s lines', () => {
    const fw = require('../../bot/shared/services/coaching/frameworks/fico17-v6-framework');
    const V6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
    const lv = {};
    for (const c of V6.DC_CODES) lv[c] = { result: 2, because: 'closed questions', evidence: [{ time: '00:15', quote: 'Ali, what is half of ten?' }] };
    const dc = { ...fw.dc11Variant().computeScores({ levels: lv, topic: 'Halves', subject: 'maths' }, false), framework: 'fico17_v6' };
    const v = view(dc);
    expect(v.source).toBeUndefined();
    expect(v.evidence).toEqual([{ time: '00:15', quote: 'Ali, what is half of ten?' }]);
  });
});

describe('the portal page of a coach visit of a focused teacher', () => {
  test('is one skill too: forSession names the focus for a reviewed /observe and a v6 /observe2 visit, and for nothing else', async () => {
    const { forSession } = require('../../dashboard/services/sd-focus-portal');
    const sb = { from: () => { const b = { select: () => b, eq: () => b, maybeSingle: async () => ({ data: { key: 'sd_focus', value: { [`user:${U}`]: true } }, error: null }), then: (r) => r({ data: { key: 'sd_focus', value: { [`user:${U}`]: true } }, error: null }) }; return b; } };
    process.env.FLAG_CACHE_TTL_MS = '0';
    expect(await forSession(sb, U, { analysis_data: reviewedAnalysis() })).toMatchObject({ indicator: 'C1' });
    expect(await forSession(sb, U, { analysis_data: observe2Analysis() })).toMatchObject({ indicator: 'C1' });
    expect(await forSession(sb, U, { analysis_data: observe2Analysis('fico-ict-17-2026-09') })).toBeNull();
    expect(await forSession(sb, OTHER, { analysis_data: reviewedAnalysis() })).toBeNull();
  });
});
