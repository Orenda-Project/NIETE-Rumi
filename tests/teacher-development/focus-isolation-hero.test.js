'use strict';
/**
 * Queue #444 (bd-edo026) — the DEFAULT hero report (no focus config for the teacher) renders byte-identical HTML.
 * Golden recorded from sandbox code before any focus code existed (GOLDEN_WRITE=1). The focus switch is read for a
 * teacher with no row: this proves that read changes nothing on the page.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const GOLDEN = path.join(__dirname, 'fixtures', 'focus-isolation-hero.golden.json');
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

describe('the default hero report is byte-identical', () => {
  let htmlToImage;
  let generateHeroReport;
  let narrativeCalls;
  beforeEach(() => {
    jest.resetModules();
    narrativeCalls = [];
    htmlToImage = jest.fn(async (html) => Buffer.from(String(html)));
    jest.doMock('../../bot/shared/config/supabase', () => ({
      from: jest.fn(() => {
        const b = { select: () => b, eq: () => b, neq: () => b, in: () => b, limit: () => b, order: () => b, maybeSingle: async () => ({ data: null, error: null }), single: async () => ({ data: null, error: null }), then: (r) => r({ data: [], count: 0, error: null }) };
        return b;
      }),
    }));
    jest.doMock('../../bot/shared/services/coaching/report-v2/narrative.service', () => ({
      ...jest.requireActual('../../bot/shared/services/coaching/report-v2/narrative.service'),
      generateReportNarrative: async (a, o) => { narrativeCalls.push(o); return { topic: 'Halves', affirmation: 'You waited for answers.', strength_name: 'Wait time', strength_note: 'You waited.', horizon_title: 'Name one moment', horizon_note: 'Quote it.', moments: [], domain_whys: {} }; },
    }));
    jest.doMock('../../bot/shared/utils/html-to-pdf', () => ({ htmlToImage: (...a) => htmlToImage(...a) }));
    jest.doMock('../../bot/shared/services/coaching/coaching-trend.service', () => ({ loadTrendData: jest.fn(async () => []) }));
    jest.doMock('../../bot/shared/storage/r2', () => ({ downloadFromR2: jest.fn(), extractKeyFromUrl: jest.fn() }));
    jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn(), logEvent: jest.fn() }));
    jest.doMock('jsonrepair', () => ({ jsonrepair: (s) => s }), { virtual: true });
    jest.doMock('dotenv', () => ({ config: () => ({}) }), { virtual: true });
    ({ generateHeroReport } = require('../../bot/shared/services/coaching/report-v2/hero-report.service'));
  });

  function dc11() {
    const fw = require('../../bot/shared/services/coaching/frameworks/fico17-v6-framework');
    const v6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
    const lv = {};
    for (const c of v6.DC_CODES) lv[c] = { result: c === 'C1' ? 2 : 3, because: `because ${c}`, evidence: [{ time: '00:15', quote: 'Five.' }] };
    return { ...fw.dc11Variant().computeScores({ levels: lv, topic: 'Halves', subject: 'maths' }, false), framework: 'fico17_v6' };
  }
  const session = { id: 'cs-1', user_id: 'user-no-focus', created_at: '2026-12-09T10:00:00Z', transcript_text: '[00:10] Teacher (ur): Ali, what is half of ten?' };

  test('en and ur, dc11 analysis', async () => {
    const out = {};
    for (const language of ['en', 'ur']) {
      const r = await generateHeroReport(session, dc11(), { language, teacherName: 'Rabia', commitmentAction: 'Ask one why question.' });
      out[`hero.dc11.${language}`] = sha(r.png.toString());
      out[`caption.dc11.${language}`] = sha(r.caption);
    }
    if (process.env.GOLDEN_WRITE === '1') { fs.writeFileSync(GOLDEN, `${JSON.stringify(out, null, 1)}\n`); return; }
    expect(out).toEqual(JSON.parse(fs.readFileSync(GOLDEN, 'utf8')));
  });
});
