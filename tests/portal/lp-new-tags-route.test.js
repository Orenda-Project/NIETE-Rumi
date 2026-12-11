'use strict';
/**
 * GET /api/portal/lp/new-tags (dashboard/routes/portal-lp-new-tags.routes.js): has this teacher used each new kind of
 * lesson plan yet? { success, fln: { used }, own: { used } }. The portal draws the kind loud ("New") until it is used.
 *   switch portal_lp_new_tags off for her → 404 (the portal draws today's plain cards)
 *   FLN used  = a niete_lp_opens row of hers with plan_kind 'fln'
 *   own used  = a niete_lp612_own_plans row of hers that did not fail
 *   a failed read → 500 (the portal draws plain cards)
 * The user is ALWAYS the session's; the query string is ignored.
 */
const http = require('http');
const express = require('express');

let flags;
let rows;
let fail;
let reads;

function fakeSupabase() {
  return {
    from(table) {
      const q = { table, eq: {}, neq: {} };
      const chain = {
        select() { return chain; },
        eq(col, val) { q.eq[col] = val; return chain; },
        neq(col, val) { q.neq[col] = val; return chain; },
        limit() {
          reads.push(q);
          if (fail === table) return Promise.resolve({ data: null, error: { message: 'boom' } });
          const data = (rows[table] || []).filter((r) => Object.entries(q.eq).every(([k, v]) => r[k] === v)
            && Object.entries(q.neq).every(([k, v]) => r[k] !== v));
          return Promise.resolve({ data: data.slice(0, 1), error: null });
        },
      };
      return chain;
    },
  };
}

beforeEach(() => {
  jest.resetModules();
  flags = { portal_lp_new_tags: true };
  rows = {};
  fail = null;
  reads = [];
  jest.doMock('../../dashboard/config/supabase', () => fakeSupabase());
  jest.doMock('../../dashboard/lib/portal-auth', () => ({
    requirePortalAuth: (req, res, next) => (req.session && req.session.portalUserId ? next() : res.status(401).json({})),
  }));
  jest.doMock('../../dashboard/lib/feature-flags', () => ({
    PORTAL_LP_NEW_TAGS_KEY: 'portal_lp_new_tags',
    isFlagEnabledForUser: async (_s, key) => {
      if (flags[key] instanceof Error) throw flags[key];
      return flags[key] === true;
    },
  }));
});

let srv;
afterEach(async () => { if (srv) await new Promise((r) => srv.close(r)); srv = null; });

async function start(session = { portalUserId: 'u-me' }) {
  const a = express();
  a.use((req, _res, next) => { req.session = session; next(); });
  a.use('/api/portal', require('../../dashboard/routes/portal-lp-new-tags.routes'));
  srv = await new Promise((r) => { const s = a.listen(0, () => r(s)); });
}

const get = (path) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port: srv.address().port, path, agent: false }, (res) => {
    let s = '';
    res.on('data', (c) => { s += c; });
    res.on('end', () => { let b = null; try { b = s ? JSON.parse(s) : null; } catch { b = s; } resolve({ status: res.statusCode, body: b }); });
  }).on('error', reject);
});

describe('GET /api/portal/lp/new-tags', () => {
  test('signed out → 401', async () => {
    await start({});
    expect((await get('/api/portal/lp/new-tags')).status).toBe(401);
  });

  test('switch off → 404, nothing read', async () => {
    flags.portal_lp_new_tags = false;
    await start();
    expect((await get('/api/portal/lp/new-tags')).status).toBe(404);
    expect(reads).toHaveLength(0);
  });

  test('switch read fails → 404 (fail closed)', async () => {
    flags.portal_lp_new_tags = new Error('db down');
    await start();
    expect((await get('/api/portal/lp/new-tags')).status).toBe(404);
  });

  test('neither used yet → both false', async () => {
    await start();
    const r = await get('/api/portal/lp/new-tags');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ success: true, fln: { used: false }, own: { used: false } });
  });

  test('an FLN open of hers → fln used; another kind or another teacher does not count', async () => {
    rows.niete_lp_opens = [
      { user_id: 'u-other', plan_kind: 'fln' },
      { user_id: 'u-me', plan_kind: 'k5' },
    ];
    await start();
    expect((await get('/api/portal/lp/new-tags')).body.fln.used).toBe(false);
    rows.niete_lp_opens.push({ user_id: 'u-me', plan_kind: 'fln' });
    expect((await get('/api/portal/lp/new-tags')).body.fln.used).toBe(true);
  });

  test('an own plan of hers → own used; a failed one or another teacher\'s does not count', async () => {
    rows.niete_lp612_own_plans = [
      { user_id: 'u-other', status: 'ready' },
      { user_id: 'u-me', status: 'failed' },
    ];
    await start();
    expect((await get('/api/portal/lp/new-tags')).body.own.used).toBe(false);
    rows.niete_lp612_own_plans.push({ user_id: 'u-me', status: 'pending' });
    expect((await get('/api/portal/lp/new-tags')).body.own.used).toBe(true);
  });

  test('the user is the session\'s, never the query string', async () => {
    rows.niete_lp_opens = [{ user_id: 'u-other', plan_kind: 'fln' }];
    await start();
    const r = await get('/api/portal/lp/new-tags?userId=u-other');
    expect(r.body.fln.used).toBe(false);
    expect(reads.every((q) => q.eq.user_id === 'u-me')).toBe(true);
  });

  test('a failed read → 500, no flags', async () => {
    fail = 'niete_lp612_own_plans';
    await start();
    const r = await get('/api/portal/lp/new-tags');
    expect(r.status).toBe(500);
    expect(r.body.fln).toBeUndefined();
  });
});
