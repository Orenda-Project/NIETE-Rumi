'use strict';
/**
 * Queue #444 (bd-edo026) — the portal report page for a skill-focus teacher, through the real GET /coaching-session/:id.
 * The harness is the one in tests/portal/rubric-label-api.test.js (bd-ra8xu.43): the route's own handler stack, a table-fake supabase.
 */
require('../fixtures/portal-auth-live').installLivePortalAccounts();

let tableRows;
let tableErrors;
let selects;

const VR = '../../bot/shared/services/coaching/video-reco';

function makeChain(table) {
  const tests = [];
  const run = () => (tableRows[table] || []).filter((r) => tests.every((t) => t(r))).map((r) => ({ ...r }));
  const result = () => (tableErrors[table] ? { data: null, error: { message: tableErrors[table] } } : { data: run()[0] || null, error: null });
  const chain = {
    select: (c) => { (selects[table] = selects[table] || []).push(c || ''); return chain; },
    eq: (c, v) => { tests.push((r) => r[c] === v); return chain; },
    in: (c, vs) => { tests.push((r) => vs.includes(r[c])); return chain; },
    order: () => chain,
    limit: () => chain,
    maybeSingle: async () => result(),
    then: (res, rej) => Promise.resolve({ data: run(), error: null }).then(res, rej),
  };
  chain.single = chain.maybeSingle;
  return chain;
}

function findRoute(router, method, path) {
  for (const layer of router.stack) {
    if (layer.route && layer.route.path === path && layer.route.methods[method]) return layer.route.stack.map((s) => s.handle);
  }
  throw new Error(`no ${method.toUpperCase()} ${path}`);
}

async function getSession(userId, id) {
  const routes = require('../../dashboard/routes/portal.routes');
  const stack = findRoute(routes, 'get', '/coaching-session/:id');
  const req = { session: { portalUserId: userId, id: 'sess-1' }, params: { id }, body: {}, query: {}, method: 'GET', headers: {}, get: () => undefined };
  let statusCode = 200;
  let payload = null;
  const res = { status(c) { statusCode = c; return this; }, json(b) { payload = b; return this; } };
  for (const handler of stack) {
    let next = false;
    // eslint-disable-next-line no-await-in-loop
    await handler(req, res, () => { next = true; });
    if (!next) break;
  }
  return { statusCode, payload };
}

const UID = '0b9c3f1e-1111-4222-8333-444444444444';
const SID = '7a1d2c3b-2222-4333-8444-555555555555';
beforeEach(() => {
  jest.resetModules();
  tableRows = {
    app_settings: [],
    coaching_sessions: [{ id: SID, user_id: UID, status: 'completed', created_at: '2026-10-20T09:00:00Z', analysis_data: null, report_pdf_url: 'https://r2.example/r.png' }],
    video_recommendations: [],
    training_modules: [{ id: 3, title: 'Module three' }],
  };
  tableErrors = {};
  selects = {};
  jest.doMock('../../dashboard/services/telemetry.service', () => ({ logEvent: jest.fn(), flush: jest.fn(), isEnabled: () => false }));
  jest.doMock('../../dashboard/services/portal-coaching.client', () => ({}));
  jest.doMock('../../dashboard/config/supabase', () => ({ from: (t) => makeChain(t), rpc: jest.fn() }));
  jest.doMock('../../dashboard/services/r2.service', () => ({
    generatePresignedUrl: jest.fn().mockResolvedValue(null),
    generatePresignedUrls: jest.fn().mockResolvedValue([]),
    isValidR2Url: jest.fn().mockReturnValue(true),
  }));
  jest.doMock('../../dashboard/services/coaching-breakdown.service', () => ({ breakdown: jest.fn().mockResolvedValue(null) }));
  jest.doMock('bcryptjs', () => ({ hash: jest.fn(), compare: jest.fn(), genSalt: jest.fn() }), { virtual: true });
  jest.doMock('express-rate-limit', () => jest.fn(() => (_req, _res, next) => next()), { virtual: true });
  jest.doMock('@aws-sdk/client-s3', () => ({ S3Client: jest.fn(), GetObjectCommand: jest.fn() }), { virtual: true });
});
afterEach(() => jest.resetModules());


const setAnalysis = (analysis_data, extra = {}) => { Object.assign(tableRows.coaching_sessions[0], { analysis_data, ...extra }); };

const SDKEY = 'sd_focus';
const FOCUSED = '0b9c3f1e-1111-4222-8333-444444444444';
const OTHER = '9f9f9f9f-9999-4999-8999-999999999999';
const fullAnalysis = () => ({
  framework: 'fico17_v6', indicator_set: 'dc11', topic: 'Halves', subject: 'maths',
  executive_summary: 'A calm lesson with good routines.',
  strengths: [{ title: 'Clear routines' }], growth_opportunities: [{ area: 'Group work' }], recommendations: ['Try pair work'],
  notable_moments: [{ text: 'a moment' }],
  sd_focus_report: { prompt_id: 'sd_focus_report_v1', indicator: 'C1' },
  report_narrative: { headline: 'All about the lesson', _language: 'en' },
  domains: {
    v6_teacher: { indicators: [
      { id: 'C1', result: 2, because: 'Most questions were closed.', evidence_items: [{ time: '00:15', quote: 'Ali, what is half of ten?' }] },
      { id: 'C2', result: 4, because: 'Clear.', evidence_items: [{ time: '01:00', quote: 'quote about another skill' }] },
    ] },
  },
});
const setRow = (value) => { tableRows.app_settings = value === undefined ? [] : [{ key: SDKEY, value }]; };

describe('the portal report page, for a teacher on the skill focus (queue #444)', () => {
  beforeEach(() => {
    jest.doMock('../../dashboard/services/coaching-breakdown.service', () => ({
      breakdown: jest.fn().mockResolvedValue({ framework: 'fico17_v6', overall: 61, groups: [{ name: 'All eleven', indicators: [{ id: 'C1' }, { id: 'C2' }] }] }),
    }));
  });

  test('a focused teacher: one skill only: one indicator, its level out of 4, nothing about the others', async () => {
    setRow({ [`user:${FOCUSED}`]: { indicator: 'C1' } });
    setAnalysis(fullAnalysis(), { user_id: FOCUSED });
    const { statusCode, payload } = await getSession(FOCUSED, SID);
    expect(statusCode).toBe(200);
    const s = payload.session;
    expect(s.breakdown.groups).toHaveLength(1);
    expect(s.breakdown.groups[0].indicators.map((i) => i.id)).toEqual(['C1']);
    expect(s.breakdown.groups[0].indicators[0]).toMatchObject({ score: 2, applicable: true });
    expect([s.overallScore, s.maxScore, s.percentage]).toEqual([2, 4, 50]);
    expect(s.focus).toMatchObject({ indicator: 'C1', status: 'levelled', level: 2 });
    expect(s.focusReport).toMatchObject({ prompt_id: 'sd_focus_report_v1' });
    expect(s.reportNarrative).toBeNull();
    expect(s.analysisData).toMatchObject({ executive_summary: null, strengths: [], growth_opportunities: [], recommendations: [], notable_moments: [] });
    const everything = JSON.stringify(payload);
    expect(everything).not.toMatch(/another skill|Clear routines|Group work|pair work|All about the lesson|All eleven/);
  });

  test('a lesson that never covered the skill: the indicator is not applicable, never a zero she lost', async () => {
    setRow({ [`user:${FOCUSED}`]: true });
    const a = fullAnalysis(); a.domains.v6_teacher.indicators[0] = { id: 'C1', result: 'not_covered', because: '', evidence_items: [] };
    setAnalysis(a, { user_id: FOCUSED });
    const { payload } = await getSession(FOCUSED, SID);
    const s = payload.session;
    expect(s.focus).toMatchObject({ indicator: 'C1', status: 'not_covered', level: null });
    expect(s.breakdown.groups[0].indicators[0]).toMatchObject({ id: 'C1', score: null, applicable: false });
    expect(s.breakdown.marks).toBeNull();
  });

  test('everyone else: the response is identical with the sd_focus row there or not (no focus key at all)', async () => {
    setAnalysis(fullAnalysis(), { user_id: OTHER });
    tableRows.coaching_sessions[0].user_id = OTHER;
    setRow(undefined);
    const without = (await getSession(OTHER, SID)).payload;
    setRow({ [`user:${FOCUSED}`]: { indicator: 'C1' } });
    const withRow = (await getSession(OTHER, SID)).payload;
    expect(withRow).toEqual(without);
    expect(withRow.session).not.toHaveProperty('focus');
    expect(withRow.session).not.toHaveProperty('focusReport');
    expect(withRow.session.analysisData.strengths).toEqual(['Clear routines']);
    expect(withRow.session.breakdown.groups[0].name).toBe('All eleven');
  });

  test.each([
    ['a wildcard key', { '*': true }],
    ['a region key', { 'region:ict': true }],
    ['a malformed value', 'not json {'],
    ['an indicator the Digital Coach does not score', { [`user:${FOCUSED}`]: { indicator: 'ZZ9' } }],
  ])('%s puts nobody on the focus', async (_n, value) => {
    setRow(value);
    setAnalysis(fullAnalysis(), { user_id: FOCUSED });
    const { payload } = await getSession(FOCUSED, SID);
    expect(payload.session).not.toHaveProperty('focus');
    expect(payload.session.analysisData.strengths).toEqual(['Clear routines']);
  });

  test('her own recording only: a V3 session or a coach visit is never focused', async () => {
    setRow({ [`user:${FOCUSED}`]: true });
    setAnalysis({ ...fullAnalysis(), indicator_set: undefined, framework: 'fico' }, { user_id: FOCUSED });
    expect((await getSession(FOCUSED, SID)).payload.session).not.toHaveProperty('focus');
    setAnalysis({ ...fullAnalysis(), observe2: { visit: 1 } }, { user_id: FOCUSED });
    expect((await getSession(FOCUSED, SID)).payload.session).not.toHaveProperty('focus');
  });

  test('a failed switch read fails closed: the normal page', async () => {
    tableErrors.app_settings = 'db down';
    setAnalysis(fullAnalysis(), { user_id: FOCUSED });
    const { statusCode, payload } = await getSession(FOCUSED, SID);
    expect(statusCode).toBe(200);
    expect(payload.session).not.toHaveProperty('focus');
  });
});
