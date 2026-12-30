'use strict';
/**
 * queue #500 — the observer portal-walkthrough videos (Rifat's two films, FICO Primary Grades 1-5 and FICO M/H Grades 6-12),
 * served from the "?" tray beside the observer manual: GET /api/portal/help/walkthrough/:band (portal-help.routes.js).
 *
 *   signed in  → { success, band, url (a short-lived signed link to ONE fixed R2 key), seconds, bytes }
 *   signed out → 401        unknown band → 404        presign failed → 503
 *   Not behind portal_help_videos: the "?" tray is already behind the v6 switch (coachFlowV2 / principalFlowV2) in the app.
 *   The R2 key is fixed server-side per band and is never sent to the browser; the browser gets only the signed URL.
 */
const http = require('http');
const express = require('express');

let presigned;
let presignAnswer;

beforeEach(() => {
  jest.resetModules();
  presigned = [];
  presignAnswer = 'https://r2.example/signed?X-Amz-Signature=abc';
  jest.doMock('../../dashboard/config/supabase', () => ({ from: () => { throw new Error('the walkthrough route must not read the database'); } }));
  jest.doMock('../../dashboard/lib/portal-auth', () => ({
    requirePortalAuth: (req, res, next) => (req.session && req.session.portalUserId ? next() : res.status(401).json({})),
  }));
  jest.doMock('../../dashboard/lib/teacher-app', () => ({ teacherAppOnFor: async () => false }));
  jest.doMock('../../dashboard/lib/feature-flags', () => ({
    PORTAL_TEACHER_V2_KEY: 'portal_teacher_v2', PORTAL_HELP_VIDEOS_KEY: 'portal_help_videos', isFlagEnabledForUser: async () => false,
  }));
});

let srv;
afterEach(async () => { if (srv) await new Promise((r) => srv.close(r)); srv = null; });

async function start(session = { portalUserId: 'u-1' }) {
  const { buildRouter } = require('../../dashboard/routes/portal-help.routes');
  const router = buildRouter({
    helpVideos: { videosFor: async () => [] },
    presignKey: async (key, secs) => { presigned.push({ key, secs }); return presignAnswer; },
  });
  const a = express();
  a.use((req, _res, next) => { req.session = session; next(); });
  a.use('/api/portal', router);
  srv = await new Promise((r) => { const s = a.listen(0, () => r(s)); });
}

const get = (path) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port: srv.address().port, path, agent: false }, (res) => {
    let s = '';
    res.on('data', (c) => { s += c; });
    res.on('end', () => resolve({ status: res.statusCode, body: s ? JSON.parse(s) : null }));
  }).on('error', reject);
});

test('the two films are NEW keys under help/observe-walkthrough/, one per band, labelled by level', () => {
  const W = require('../../dashboard/lib/observe-walkthroughs');
  expect(Object.keys(W.WALKTHROUGHS).sort()).toEqual(['1-5', '6-12']);
  expect(W.WALKTHROUGHS['1-5'].key).toBe('help/observe-walkthrough/fico-primary-g1-5.v1.mp4');
  expect(W.WALKTHROUGHS['6-12'].key).toBe('help/observe-walkthrough/fico-mh-g6-12.v1.mp4');
  for (const w of Object.values(W.WALKTHROUGHS)) {
    expect(w.seconds).toBeGreaterThan(300);
    expect(w.bytes).toBeGreaterThan(1e6);
  }
});

test.each([['1-5', 'help/observe-walkthrough/fico-primary-g1-5.v1.mp4'], ['6-12', 'help/observe-walkthrough/fico-mh-g6-12.v1.mp4']])(
  'band %s: a signed link to that band\'s film, and not the key', async (band, key) => {
    await start();
    const r = await get(`/api/portal/help/walkthrough/${band}`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ success: true, band, url: presignAnswer });
    expect(r.body.seconds).toBeGreaterThan(300);
    expect(r.body.bytes).toBeGreaterThan(1e6);
    expect(JSON.stringify(r.body)).not.toContain('observe-walkthrough');
    expect(presigned).toEqual([{ key, secs: 3600 }]);
  });

test('works with the help-videos switch and the teacher app off (the "?" tray has its own switch in the app)', async () => {
  await start();
  expect((await get('/api/portal/help/walkthrough/1-5')).status).toBe(200);
});

test('signed out: 401, nothing signed', async () => {
  await start({});
  expect((await get('/api/portal/help/walkthrough/1-5')).status).toBe(401);
  expect(presigned).toEqual([]);
});

test('any other band, or a path-looking one: 404, nothing signed', async () => {
  await start();
  for (const b of ['3-4', 'all', '..%2Fsecret', '1-5.mp4']) expect((await get(`/api/portal/help/walkthrough/${b}`)).status).toBe(404);
  expect(presigned).toEqual([]);
});

test('storage cannot sign: 503, not a broken link', async () => {
  presignAnswer = null;
  await start();
  const r = await get('/api/portal/help/walkthrough/6-12');
  expect(r.status).toBe(503);
  expect(r.body.success).toBe(false);
});
