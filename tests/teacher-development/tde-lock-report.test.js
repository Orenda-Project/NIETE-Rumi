'use strict';
/**
 * Queue #472 (16 Dec, the operator's "Focused DC report lock") — for a teacher the Teacher Development Engine has a focus for, the DC
 * report is TODAY'S FULL REPORT plus three changes, and nothing else:
 *   1. a Focus banner under the hero: "Your focus · <Skill> · since <Date>" (name + day from the TDE),
 *   2. the horizon and "One thing to try next class" are one step on the focus skill (the generator already pins both to the
 *      focus indicator; the one-skill card used to intercept before they were drawn),
 *   3. the report shows the last action item and checks it against THIS recording's evidence on the focus skill (no verdict pill).
 * A teacher on the sd_focus row only (not TDE's), a coach visit, and everyone with no focus keep exactly what they had.
 */
const U = 'user-tde';

const FOCUS_TDE = { indicator: 'D5', reportVersion: 'v1', debriefVersion: 'v1', since: '2026-12-11', sinceSource: 'tde' };
const FOCUS_SD = { indicator: 'C1', reportVersion: 'v1', debriefVersion: 'v1', since: '2026-12-09', sinceSource: 'row_created' };

describe('hero template: the banner and the check block', () => {
  const { buildHeroReportHtml } = require('../../bot/shared/services/coaching/report-v2/hero-report.template');
  const base = () => ({
    language: 'en', brand: 'niete', teacherName: 'Rabia', topic: 'Halves', date: '2026-12-18', source: 'DC observation',
    score: { overall: 75, marks: 30, max: 40 }, groups: [], narrative: { affirmation: 'You waited.', horizon_title: 'Ask', horizon_note: 'Note' }, tryNext: 'Ask one why.', trend: null,
  });

  test('no banner key → no banner markup and no banner CSS (the default report stays byte-identical)', () => {
    const html = buildHeroReportHtml(base());
    expect(html).not.toMatch(/fstrip|focus-banner/);
  });

  test('a banner → label, skill and since sit between the hero and the first section; the dark hero is not touched', () => {
    const html = buildHeroReportHtml({ ...base(), focusBanner: { label: 'Your focus', skill: 'Children Questioning', since: 'since 11 Dec' } });
    const at = html.indexOf('fstrip');
    expect(at).toBeGreaterThan(-1);
    expect(html).toContain('Children Questioning');
    expect(html).toContain('since 11 Dec');
    expect(html.indexOf('class="fstrip')).toBeGreaterThan(html.indexOf('class="hero"'));
    expect(html.indexOf('class="fstrip')).toBeLessThan(html.indexOf('class="cols"'));
  });

  test('Urdu banner is right-to-left and carries the Urdu label', () => {
    const html = buildHeroReportHtml({ ...base(), language: 'ur', focusBanner: { label: 'آپ کا فوکس', skill: 'بچوں کا سوال پوچھنا', since: '11 دسمبر سے' } });
    expect(html).toMatch(/class="fstrip[^"]*rtl/);
    expect(html).toContain('آپ کا فوکس');
  });

  test('a check block with no verdict draws the ask and the line, and no status pill', () => {
    const html = buildHeroReportHtml({ ...base(), uptake: { asked: 'Pause and wait for a question.', line: 'In this recording: "Why?"', check: true } });
    expect(html).toContain('Pause and wait for a question.');
    expect(html).toContain('In this recording');
    expect(html).not.toMatch(/class="upill/);
  });

  test('a loop block (a status) still draws its pill exactly as before', () => {
    const html = buildHeroReportHtml({ ...base(), uptake: { asked: 'x', line: 'y', status: 'partial' } });
    expect(html).toMatch(/class="upill partial"/);
  });
});

describe('generateHeroReport: the lock path', () => {
  let generateHeroReport; let htmlToImage; let generateFocusReport; let focusState; let readBriefFocus; let priorRows;

  function load({ focusAnalysis = FOCUS_TDE, focusVisit = null } = {}) {
    jest.resetModules();
    htmlToImage = jest.fn(async (html) => Buffer.from(String(html)));
    generateFocusReport = jest.fn(async () => ({ png: Buffer.from('ONE-SKILL-CARD'), caption: 'card', narrative: null, partialNote: null }));
    readBriefFocus = jest.fn(async () => ({ skillName: 'Children Questioning', skillNameUr: 'بچوں کا سوال پوچھنا', since: '2026-12-11', source: 'tde', indicator: 'D5' }));
    focusState = { analysis: focusAnalysis, visit: focusVisit };
    jest.doMock('../../bot/shared/config/supabase', () => ({
      from: jest.fn(() => {
        const b = { select: () => b, eq: () => b, neq: () => b, lt: () => b, not: () => b, in: () => b, limit: () => b, order: () => b, maybeSingle: async () => ({ data: null, error: null }), single: async () => ({ data: null, error: null }), then: (r) => r({ data: priorRows, count: 0, error: null }) };
        return b;
      }),
    }));
    jest.doMock('../../bot/shared/services/teacher-development/focus-config', () => ({
      ...jest.requireActual('../../bot/shared/services/teacher-development/focus-config'),
      focusForAnalysis: async () => focusState.analysis,
      focusForCoachVisit: async () => focusState.visit,
    }));
    jest.doMock('../../bot/shared/services/observe/observe-brief-focus', () => ({ readBriefFocus: (...a) => readBriefFocus(...a) }));
    jest.doMock('../../bot/shared/services/coaching/report-v2/focus-report', () => ({ generateFocusReport: (...a) => generateFocusReport(...a) }));
    jest.doMock('../../bot/shared/services/coaching/report-v2/narrative.service', () => ({
      ...jest.requireActual('../../bot/shared/services/coaching/report-v2/narrative.service'),
      generateReportNarrative: async () => ({ topic: 'Halves', affirmation: 'You waited for answers.', strength_name: 'Wait time', strength_note: 'You waited.', horizon_title: 'Children asking', horizon_note: 'Next: their own question.', moments: [], domain_whys: {} }),
    }));
    jest.doMock('../../bot/shared/utils/html-to-pdf', () => ({ htmlToImage: (...a) => htmlToImage(...a) }));
    jest.doMock('../../bot/shared/services/coaching/coaching-trend.service', () => ({ loadTrendData: jest.fn(async () => []) }));
    jest.doMock('../../bot/shared/storage/r2', () => ({ downloadFromR2: jest.fn(), extractKeyFromUrl: jest.fn() }));
    jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn(), logEvent: jest.fn() }));
    jest.doMock('jsonrepair', () => ({ jsonrepair: (s) => s }), { virtual: true });
    jest.doMock('dotenv', () => ({ config: () => ({}) }), { virtual: true });
    ({ generateHeroReport } = require('../../bot/shared/services/coaching/report-v2/hero-report.service'));
  }

  function dc11() {
    const fw = require('../../bot/shared/services/coaching/frameworks/fico17-v6-framework');
    const v6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
    const lv = {};
    for (const c of v6.DC_CODES) lv[c] = { result: 2, because: `because ${c}`, evidence: [{ time: '00:15', quote: c === 'D5' ? 'Why is it a verb?' : 'Five.' }] };
    return { ...fw.dc11Variant().computeScores({ levels: lv, topic: 'Halves', subject: 'maths' }, false), framework: 'fico17_v6' };
  }
  const session = { id: 'cs-2', user_id: U, created_at: '2026-12-18T10:00:00Z', transcript_text: '[00:10] Teacher: Ali, what is half of ten?' };
  const opts = (o = {}) => ({ language: 'en', teacherName: 'Rabia', commitmentAction: 'After one answer, wait for a child\'s question.', ...o });

  beforeEach(() => { priorRows = []; });

  test('a TDE teacher gets the FULL report (not the one-skill card) with the banner, the TDE skill and the enrolment day', async () => {
    load();
    const r = await generateHeroReport(session, dc11(), opts());
    expect(generateFocusReport).not.toHaveBeenCalled();
    const html = r.png.toString();
    expect(html).toContain('Following the lesson plan');
    expect(html).toMatch(/class="fstrip/);
    expect(html).toContain('Children Questioning');
    expect(html).toContain('since 11 Dec');
    expect(html).toContain("After one answer, wait for a child&#39;s question.".replace('&#39;', "'")) ;
    expect(readBriefFocus).toHaveBeenCalledWith(expect.anything(), U);
  });

  test('the stored record carries the banner (in her language) for the app report page', async () => {
    load();
    const r = await generateHeroReport(session, dc11(), opts());
    expect(r.tdeReport).toEqual(expect.objectContaining({ v: 1, banner: { label: 'Your focus', skill: 'Children Questioning', since: 'since 11 Dec' } }));
  });

  test('Urdu: the Urdu skill name and the Urdu label', async () => {
    load();
    const r = await generateHeroReport(session, dc11(), opts({ language: 'ur' }));
    expect(r.tdeReport.banner.skill).toBe('بچوں کا سوال پوچھنا');
    expect(r.tdeReport.banner.label).toBe('آپ کا فوکس');
    expect(r.png.toString()).toContain('11 دسمبر سے');
  });

  test('the first report has no "last time" block (nothing was asked on this skill yet)', async () => {
    load();
    const r = await generateHeroReport(session, dc11(), opts());
    expect(r.tdeReport.last).toBeNull();
    expect(r.png.toString()).not.toContain('Last time we asked');
  });

  test('the next report shows the last action item on this skill and checks it against this recording (no pill)', async () => {
    load();
    priorRows = [{ id: 'cs-1', created_at: '2026-12-11T10:00:00Z', prioritized_action: { indicator: 'D5', action: 'Pause after one answer and wait for a child to ask.' } }];
    const r = await generateHeroReport(session, dc11(), opts());
    const html = r.png.toString();
    expect(html).toContain('Last time we asked');
    expect(html).toContain('Pause after one answer and wait for a child to ask.');
    expect(html).toContain('Why is it a verb?');
    expect(html).not.toMatch(/class="upill/);
    expect(r.tdeReport.last).toEqual(expect.objectContaining({ asked: 'Pause after one answer and wait for a child to ask.', from_session: 'cs-1' }));
    expect(r.tdeReport.last.line).toContain('Why is it a verb?');
  });

  test('a last action on a DIFFERENT skill is not shown as this skill\'s action', async () => {
    load();
    priorRows = [{ id: 'cs-1', created_at: '2026-12-11T10:00:00Z', prioritized_action: { indicator: 'C4', action: 'Use wait time.' } }];
    const r = await generateHeroReport(session, dc11(), opts());
    expect(r.tdeReport.last).toBeNull();
    expect(r.png.toString()).not.toContain('Use wait time.');
  });

  test('a teacher on the sd_focus row only (not TDE) keeps today\'s one-skill card', async () => {
    load({ focusAnalysis: FOCUS_SD });
    const r = await generateHeroReport(session, dc11(), opts());
    expect(generateFocusReport).toHaveBeenCalledTimes(1);
    expect(r.png.toString()).toBe('ONE-SKILL-CARD');
    expect(readBriefFocus).not.toHaveBeenCalled();
  });

  test('a coach visit for a TDE teacher keeps the visit card (the lock is the DC recording\'s report)', async () => {
    load({ focusAnalysis: null, focusVisit: FOCUS_TDE });
    const r = await generateHeroReport(session, dc11(), opts());
    expect(generateFocusReport).toHaveBeenCalledTimes(1);
    expect(r.png.toString()).toBe('ONE-SKILL-CARD');
  });

  test('no skill name can be read → still her full report, with no banner (a report is never withheld)', async () => {
    load();
    readBriefFocus.mockResolvedValue(null);
    const r = await generateHeroReport(session, dc11(), opts());
    expect(r.png.toString()).toContain('Following the lesson plan');
    expect(r.png.toString()).not.toMatch(/class="fstrip/);
    expect(r.tdeReport.banner).toBeNull();
  });

  test('no focus → no tdeReport at all', async () => {
    load({ focusAnalysis: null });
    const r = await generateHeroReport(session, dc11(), opts());
    expect(r.tdeReport).toBeUndefined();
  });
});
