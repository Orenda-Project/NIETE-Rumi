/**
 * bd-jphyet (queue #474) — GET /coach/brief?teacher=&school= : the pre-visit brief on the coach app's visit page.
 * The brief itself is built by the bot (internal API); this route only says WHO is asking (the session user, never the
 * request) and passes the answer through. A read that fails is a 5xx the page swallows (no card), never a fake brief.
 */
const express = require('express');
const http = require('http');
const { createCoachBriefRouter } = require('../routes/coach-brief.routes');

const COACH = '11111111-1111-4111-8111-111111111111';

function get(path, deps, session = { portalUserId: COACH }) {
  const app = express();
  app.use((req, _res, next) => { req.session = session; next(); });
  app.use(createCoachBriefRouter({ guards: [], ...deps }));
  return new Promise((resolve) => {
    const srv = app.listen(0, () => {
      http.get({ port: srv.address().port, path }, (res) => {
        let b = '';
        res.on('data', (c) => { b += c; });
        res.on('end', () => { srv.close(); resolve({ status: res.statusCode, cache: res.headers['cache-control'], json: b ? JSON.parse(b) : null }); });
      });
    });
  });
}

test('asks the bot for the SESSION user\'s brief of the named teacher, and passes it through', async () => {
  const brief = jest.fn(async () => ({ strength_text: 's', focus_text: '' }));
  const r = await get('/coach/brief?teacher=name:fixture-teacher&school=niete:401', { brief });
  expect(r.status).toBe(200);
  expect(brief).toHaveBeenCalledWith({ leaderUserId: COACH, teacherExtId: 'name:fixture-teacher', schoolExtId: 'niete:401' });
  expect(r.json).toEqual({ success: true, brief: { strength_text: 's', focus_text: '' } });
  expect(r.cache).toMatch(/no-store/);
});

test('the coach id is never taken from the query', async () => {
  const brief = jest.fn(async () => ({}));
  await get(`/coach/brief?teacher=t&leaderUserId=22222222-2222-4222-8222-222222222222`, { brief });
  expect(brief.mock.calls[0][0].leaderUserId).toBe(COACH);
});

test('no teacher → 400 and nothing is asked', async () => {
  const brief = jest.fn();
  const r = await get('/coach/brief', { brief });
  expect(r.status).toBe(400);
  expect(brief).not.toHaveBeenCalled();
});

test('the bot is down → 502, no brief', async () => {
  const r = await get('/coach/brief?teacher=t', { brief: async () => { throw new Error('ECONNREFUSED'); } });
  expect(r.status).toBe(502);
  expect(r.json.brief).toBeUndefined();
});

test('no session user → 401, nothing asked', async () => {
  const brief = jest.fn();
  const r = await get('/coach/brief?teacher=t', { brief }, {});
  expect(r.status).toBe(401);
  expect(brief).not.toHaveBeenCalled();
});
