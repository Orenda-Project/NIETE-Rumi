'use strict';
/**
 * GET /api/portal/me/wrapped (dashboard/routes/portal-teacher-wrapped.routes.js) and the public /w/:token page
 * (dashboard/routes/wrapped-public.routes.js). Signed out 401; portal_teacher_wrapped off for her 404 with nothing read;
 * on, her own Wrapped only; the share link only while portal_wrapped_public is on; the public page dark while off.
 */
require('../fixtures/portal-auth-live').installLivePortalAccounts();

const ME = '6f1c2a7e-0b8d-4c55-9a51-2d7f0e3b9c10';
const OTHER = '7a1c2a7e-0b8d-4c55-9a51-2d7f0e3b9c11';
let flagOn; let publicOn; let built;
const WRAPPED = (id) => ({ year: 2026, firstName: id === ME ? 'Ayesha' : 'Sana', empty: false, busiestMonth: 3, cards: [{ kind: 'plans', n: 4 }], peer: null, share: { firstName: 'Ayesha', counts: [{ kind: 'plans', n: 4 }] } });

beforeEach(() => {
  jest.resetModules();
  require('../fixtures/portal-auth-live').installLivePortalAccounts();
  process.env.INTERNAL_API_KEY = 'k'; process.env.SUPABASE_URL = 'https://abc.supabase.co'; process.env.PORTAL_URL = 'https://p.example.org';
  process.env.WHATSAPP_BOT_NUMBER = '+10000000000';
  flagOn = new Set([ME, OTHER]); publicOn = false; built = [];
  jest.doMock('../../dashboard/config/supabase', () => ({}));
  jest.doMock('../../dashboard/lib/lp-app-switches', () => ({ isTeacherWrappedOn: async (_s, id) => flagOn.has(id) }));
  jest.doMock('../../dashboard/lib/feature-flags', () => ({ isFlagEnabled: async () => publicOn }));
  jest.doMock('../../dashboard/services/teacher-wrapped.service', () => ({ buildWrapped: async (_s, id) => { built.push(id); return WRAPPED(id); } }));
});

async function call(path, { userId = ME, query = {}, params = {}, body = {} } = {}) {
  const router = require('../../dashboard/routes/portal-teacher-wrapped.routes');
  const layer = router.stack.find((l) => l.route && l.route.path === path && l.route.methods.get);
  const req = { session: userId ? { portalUserId: userId } : null, query, params, body };
  let status = 200; let payload;
  const res = { set() { return this; }, status(c) { status = c; return this; }, json(b) { payload = b; return this; } };
  for (const s of layer.route.stack) {
    let next = false;
    // eslint-disable-next-line no-await-in-loop
    await s.handle(req, res, () => { next = true; });
    if (!next) break;
  }
  return { status, payload };
}

test('signed out is 401, nothing built', async () => {
  expect((await call('/me/wrapped', { userId: null })).status).toBe(401);
  expect(built).toEqual([]);
});
test('switch off for her → 404, nothing built', async () => {
  flagOn.delete(ME);
  expect(await call('/me/wrapped')).toEqual({ status: 404, payload: { success: false, error: 'Not found' } });
  expect(built).toEqual([]);
});
test('on → her own Wrapped; an id in the query, params or body is ignored', async () => {
  const out = await call('/me/wrapped', { query: { user: OTHER }, params: { id: OTHER }, body: { userId: OTHER } });
  expect(out.status).toBe(200);
  expect(out.payload.success).toBe(true);
  expect(built).toEqual([ME]);
});
test('no share link while the public page switch is off', async () => {
  expect((await call('/me/wrapped')).payload.shareUrl).toBeNull();
});
test('the share link appears once the public page switch is on, and carries a first name and counts only', async () => {
  publicOn = true;
  const { payload } = await call('/me/wrapped');
  expect(payload.shareUrl).toMatch(/^https:\/\/p\.example\.org\/w\//);
  const tok = payload.shareUrl.split('/w/')[1];
  const v = require('../../dashboard/services/wrapped-share-token').verifyWrappedShare(tok);
  expect(v).toMatchObject({ ok: true, name: 'Ayesha', counts: [{ kind: 'plans', n: 4 }] });
});

describe('public page', () => {
  async function get(path, { on = true } = {}) {
    const { createWrappedPublicRouter } = require('../../dashboard/routes/wrapped-public.routes');
    const router = createWrappedPublicRouter({ isOn: async () => on });
    const express = require('express');
    const app = express(); app.use(router); app.use((req, res) => res.status(418).send('fell through'));
    const http = require('http');
    const server = http.createServer(app); await new Promise((r) => server.listen(0, r));
    const out = await new Promise((resolve) => http.get({ port: server.address().port, path }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b })); }));
    server.close();
    return out;
  }
  const token = () => require('../../dashboard/services/wrapped-share-token').signWrappedShare({ firstName: 'Ayesha Khan', counts: [{ kind: 'plans', n: 40 }, { kind: 'taught', n: 12 }] }, 2026);

  test('off → falls through, the page is not there', async () => {
    expect((await get(`/w/${token()}`, { on: false })).status).toBe(418);
  });
  test('on → first name, counts, a Try Rumi button; no family name', async () => {
    const out = await get(`/w/${token()}`);
    expect(out.status).toBe(200);
    expect(out.body).toContain('Ayesha');
    expect(out.body).not.toContain('Khan');
    expect(out.body).toContain('40');
    expect(out.body).toContain('Try Rumi');
    expect(out.headers['x-robots-tag']).toMatch(/noindex/);
    expect(out.body).toMatch(/hreflang="ur"[^>]*>اردو</);
  });
  test('Urdu on request', async () => {
    const out = await get(`/w/${token()}?lang=ur`);
    expect(out.body).toContain('dir="rtl"');
    expect(out.body).toContain('رومی آزمائیں');
    expect(out.body).toMatch(/hreflang="en"[^>]*>English</); // the switch names the OTHER language
  });
  test('a bad token is the not-available page, no data', async () => {
    const out = await get('/w/not-a-token');
    expect(out.status).toBe(404);
    expect(out.body).not.toContain('Ayesha');
  });
  test('Try goes to the chat with this deployment\'s number', async () => {
    const out = await get(`/w/${token()}/try`);
    expect(out.status).toBe(302);
    expect(out.headers.location).toMatch(/^https:\/\/wa\.me\/10000000000\?text=/);
  });
});
