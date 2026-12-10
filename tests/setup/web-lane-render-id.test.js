'use strict';
/**
 * The grades 6–12 render a plan screen shows, read off the app's own calls (bd-kbo9h0.31.30).
 *
 * Run 20261209-102819-teacher-lessons: the grade 9 plan opened (cassette replayed to "ready"), but openG9 read the render
 * id from the page address (?render=), and the plan screen's address (/lessons/plan) carries none — TL09 failed on
 * "asked for this plan's render null" although the bar asked for ref=<that render>, and OWNCH04 opened /preparing with
 * no query. lessons-lib renderIdOf reads it from the app's lp612 calls instead (/status/<id>, /file/<id>); a request's
 * body ({ renderId }) is read too, and nothing else is taken for one.
 */
const L = require('../../.claude/qa/web/flows/lessons-lib.cjs');

describe('web lane: the render a plan screen shows (bd-kbo9h0.31.30)', () => {
  test('renderIdOf reads the id from the app\'s lp612 status and file calls only', () => {
    const id = '1ccc66a8-6047-4ec7-a183-572a243931d0';
    expect(L.renderIdOf('http://localhost:4119/api/portal/lp612/status/' + id)).toBe(id);
    expect(L.renderIdOf('http://localhost:4119/api/portal/lp612/file/' + id + '?download=1')).toBe(id);
    expect(L.renderIdOf('http://localhost:4119/api/portal/lp/feedback?kind=g612&ref=' + id)).toBeNull();
    expect(L.renderIdOf('http://localhost:4119/portal/teacher/lessons/plan')).toBeNull();
  });

  test('watchRenders keeps each id the page asked about, in order, once', () => {
    const handlers = {};
    const page = { on: (ev, fn) => { handlers[ev] = fn; }, off: () => {} };
    const w = L.watchRenders(page);
    const a = '11111111-1111-1111-1111-111111111111', b = '22222222-2222-2222-2222-222222222222';
    for (const u of ['/api/portal/lp612/status/' + a, '/api/portal/lp612/status/' + a, '/api/portal/lp612/file/' + b, '/api/portal/me'])
      handlers.request({ url: () => 'http://localhost:1' + u });
    expect(w.seen).toEqual([a, b]);
    expect(w.last()).toBe(b);
  });
});

// With the store behind https (store-tls.cjs) the portal relays the plan's file itself and answers 200: servePlanFiles
// passes that answer through and still lists the read (by: 'portal'), so a scenario asking "did the viewer read a plan
// file?" is answered either way (PRINT01 failed "the viewer read no plan file" in run 20261209-104402-teacher-lessons).
describe('web lane: servePlanFiles lists the portal\'s own plan file reads (bd-kbo9h0.31.30)', () => {
  test('a 200 PDF from the portal is passed through and listed; a non-PDF 200 is not listed', async () => {
    const fs = require('fs'); const os = require('os'); const path = require('path');
    const run = fs.mkdtempSync(path.join(os.tmpdir(), 'spf-'));
    fs.writeFileSync(path.join(run, 'ports'), '1 2 3 4 5');
    fs.mkdirSync(path.join(run, 'src')); fs.writeFileSync(path.join(run, 'src', '.env'), 'R2_BUCKET_NAME=b\n');
    let handler = null;
    const page = { route: async (re, fn) => { handler = fn; } };
    const served = await L.servePlanFiles(page, { runDir: run, sql: async () => null });
    const answer = (status, body) => ({ status: () => status, body: async () => Buffer.from(body) });
    const route = (url, res) => { const r = { done: null, request: () => ({ url: () => url }), fetch: async () => res, fulfill: async (x) => { r.done = x; } }; return r; };
    const r1 = route('http://x/api/portal/lp612/file/11111111-1111-1111-1111-111111111111', answer(200, '%PDF-1.7 g9'));
    await handler(r1);
    const r2 = route('http://x/api/portal/curriculum/lp/grade_4_math_ch1_seg1/file?kind=lesson', answer(200, '{"x":1}'));
    await handler(r2);
    expect(served).toEqual([{ path: '/api/portal/lp612/file/11111111-1111-1111-1111-111111111111', key: null, bytes: 11, by: 'portal' }]);
    expect(r1.done && r1.done.response).toBeTruthy();
    fs.rmSync(run, { recursive: true, force: true });
  });
});

// A link the bot presigns against the store's https front is read by the driver from the http store itself (the driver
// does not trust the run's certificate): same path, same query. Anything else is left as it is.
describe('web lane: storeUrl (bd-kbo9h0.31.30)', () => {
  test('maps the https front on 127.0.0.1 to the run\'s http store, and leaves other links alone', () => {
    const fs = require('fs'); const os = require('os'); const path = require('path');
    const run = fs.mkdtempSync(path.join(os.tmpdir(), 'su-'));
    fs.writeFileSync(path.join(run, 'ports'), '4029 3119 6409 3220 54619');
    const ctx = { runDir: run };
    expect(L.storeUrl(ctx, 'https://127.0.0.1:55001/digital-coach-audio/lp-cache/a.pdf?X-Amz-Signature=s')).toBe('http://127.0.0.1:54619/digital-coach-audio/lp-cache/a.pdf?X-Amz-Signature=s');
    expect(L.storeUrl(ctx, 'http://127.0.0.1:54619/digital-coach-audio/a.pdf')).toBe('http://127.0.0.1:54619/digital-coach-audio/a.pdf');
    expect(L.storeUrl(ctx, 'https://example.org/a.pdf')).toBe('https://example.org/a.pdf');
    fs.rmSync(run, { recursive: true, force: true });
  });
});
