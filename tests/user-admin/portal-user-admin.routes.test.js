'use strict';
/**
 * /api/portal/user-admin/* — the gate, and what reaches the database and the bot.
 * Switch off = 404 for everyone; on = admins only; the acting admin is always the session's user.
 */
const http = require('http');
const express = require('express');

const ADMIN = '11111111-1111-4111-8111-111111111111';
const SOMEONE = '22222222-2222-4222-8222-222222222222';
const SCHOOL = '33333333-3333-4333-8333-333333333333';
let flag; let role; let roleFails; let query; let bot; let server; let session;

const ROUTES = [
  ['GET', '/users'], ['GET', `/users/${SOMEONE}`], ['GET', '/schools'], ['GET', `/schools/${SCHOOL}`], ['GET', '/areas'],
  ['POST', '/users/check'], ['POST', '/users'], ['POST', `/users/${SOMEONE}/edit`], ['POST', `/users/${SOMEONE}/remove`],
  ['POST', '/schools'], ['POST', `/schools/${SCHOOL}/edit`], ['POST', `/schools/${SCHOOL}/active`],
];

async function call(method, path, body) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/portal/user-admin${path}`, {
    method, headers: { 'Content-Type': 'application/json' }, ...(method === 'POST' ? { body: JSON.stringify(body || {}) } : {}),
  });
  return { status: res.status, body: await res.json() };
}

beforeEach(async () => {
  jest.resetModules();
  process.env.FLAG_CACHE_TTL_MS = '0'; // each step below changes the switch
  flag = true; role = 'admin'; roleFails = false; session = { portalUserId: ADMIN };
  require('../fixtures/portal-auth-live').installLivePortalAccounts();
  jest.doMock('../../dashboard/config/supabase', () => ({
    from: (table) => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => {
        if (table === 'app_settings') return { data: flag === null ? null : { value: flag }, error: null };
        return roleFails ? { data: null, error: { message: 'down' } } : { data: { role, deleted_at: null }, error: null };
      } };
      return q;
    },
  }));
  query = jest.fn(async () => ({ rows: [] }));
  jest.doMock('../../dashboard/config/database', () => ({ query }));
  bot = jest.fn(async () => ({ status: 200, data: { ok: true } }));
  jest.doMock('../../dashboard/services/user-admin.client', () => ({ userAdmin: bot }));
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.session = session; next(); });
  app.use('/api/portal', require('../../dashboard/routes/portal-user-admin.routes'));
  app.use((_req, res) => res.status(418).json({ next: true }));
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
});
afterEach(async () => { delete process.env.FLAG_CACHE_TTL_MS; await new Promise((r) => server.close(r)); jest.resetModules(); });

const nothingRan = () => { expect(query).not.toHaveBeenCalled(); expect(bot).not.toHaveBeenCalled(); };

test.each(ROUTES)('%s %s: closed to everyone but an admin with the switch on', async (method, path) => {
  for (const off of [null, false, 'teachers', [ADMIN], '{bad']) {
    flag = off;
    expect((await call(method, path)).status).toBe(404);
  }
  flag = true;
  for (const r of ['teacher', 'principal', 'coach', 'unregistered', null]) {
    role = r;
    expect((await call(method, path)).status).toBe(403);
  }
  role = 'admin'; roleFails = true;
  expect((await call(method, path)).status).toBe(500);
  roleFails = false; session = {};
  expect((await call(method, path)).status).toBe(401);
  nothingRan();
});

test('it never touches another portal address', async () => {
  session = {};
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/portal/coach/people`);
  expect(res.status).toBe(418);
});

test('writes: the actor is the session user and the id is the address, whatever the body says', async () => {
  await call('POST', `/users/${SOMEONE}/edit`, { actorUserId: SOMEONE, userId: ADMIN, changes: { name: 'A' } });
  expect(bot).toHaveBeenLastCalledWith('users/edit', { actorUserId: ADMIN, userId: SOMEONE, changes: { name: 'A' } });
  await call('POST', '/users', { actorUserId: SOMEONE, role: 'teacher', phone: '1', name: 'A', schoolIds: [SCHOOL], levels: ['HIGH'], extra: 1 });
  expect(bot).toHaveBeenLastCalledWith('users/add', { actorUserId: ADMIN, role: 'teacher', phone: '1', name: 'A', schoolIds: [SCHOOL], levels: ['HIGH'] });
  await call('POST', `/schools/${SCHOOL}/active`, { active: false });
  expect(bot).toHaveBeenLastCalledWith('schools/active', { actorUserId: ADMIN, schoolId: SCHOOL, active: false });
});

test("a refusal reaches the screen as it is; the bot being down is a 502", async () => {
  bot.mockResolvedValueOnce({ status: 200, data: { ok: false, reason: 'taken' } });
  expect(await call('POST', `/users/${SOMEONE}/edit`)).toEqual({ status: 200, body: { ok: false, reason: 'taken' } });
  bot.mockResolvedValueOnce({ status: 502, data: null });
  expect(await call('POST', `/users/${SOMEONE}/edit`)).toEqual({ status: 502, body: { ok: false, reason: 'failed' } });
});

test('a malformed id is refused before anything runs', async () => {
  expect((await call('GET', '/users/nope')).status).toBe(400);
  expect((await call('POST', '/schools/nope/active')).status).toBe(400);
  expect((await call('GET', '/users?schoolId=nope')).status).toBe(400);
  nothingRan();
});

test('the search text is a parameter, never SQL; admins and closed accounts are never listed', async () => {
  const nasty = "x'; drop table users;--%_";
  await call('GET', `/users?q=${encodeURIComponent(nasty)}&role=coach&page=2`);
  const [sql, params] = query.mock.calls[0];
  expect(sql).not.toContain('drop table');
  expect(params).toContain("%x'; drop table users;--\\%\\_%");
  expect(params).toContain('coach');
  expect(sql).toMatch(/deleted_at IS NULL/);
  expect(sql).toMatch(/IS DISTINCT FROM 'admin'/);
});

test('a database failure is a 500 without its message', async () => {
  query.mockRejectedValueOnce(new Error('secret detail'));
  expect(await call('GET', '/schools')).toEqual({ status: 500, body: { ok: false, reason: 'failed' } });
});
