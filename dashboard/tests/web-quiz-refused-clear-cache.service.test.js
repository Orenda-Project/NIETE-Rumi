/**
 * The edge, when the bot refuses a sitting's token on the answers or the finish (401): the answer also says
 * `Clear-Site-Data: "cache"` (bd-ehz254.58, queue #661).
 *
 * Production, 28 Nov - 21 Dec: one computer on class YN7UTQ reopened two quiz tabs at every browser start (restored
 * background tabs, never looked at) from its own cached copy of the page, made before 7 Dec. That copy has neither
 * guard bd-7rnfvn added (drop an expired sitting at boot, drop a refused sitting on a 401), so it retried the refused
 * result every minute; the page served today drops it (web-quiz-pending-401.service.test.js). A stale copy cannot be
 * changed, but every request it makes reaches this edge: telling the browser to drop its cached files there makes the
 * next open fetch today's page. Only the browser's HTTP cache goes: the child's saved quiz (localStorage) stays, and
 * today's page drops it itself. Any other status, and any other route, answers as before.
 */
const http = require('http');
const express = require('express');
const { createWebQuizRouter } = require('../routes/web-quiz.routes');

const jsonRes = (status, body) => ({
  status, ok: status >= 200 && status < 300,
  headers: { get: (h) => (h.toLowerCase() === 'content-type' ? 'application/json' : null) },
  text: async () => JSON.stringify(body),
});
const start = (app) => new Promise((resolve) => { const srv = app.listen(0, '127.0.0.1', () => resolve(srv)); });
const post = (srv, path, body) => new Promise((resolve, reject) => {
  const data = JSON.stringify(body);
  const r = http.request({ host: '127.0.0.1', port: srv.address().port, method: 'POST', path,
    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
    let out = '';
    res.on('data', (c) => { out += c; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: out }));
  });
  r.on('error', reject);
  r.write(data);
  r.end();
});

let srv; let next;
beforeEach(async () => {
  const app = express();
  app.use(createWebQuizRouter({ botUrl: 'http://bot.test', apiKey: 'k', fetchImpl: async () => next }));
  srv = await start(app);
});
afterEach(() => new Promise((r) => srv.close(r)));

const ANSWERS = { st: 'tok.sig', a: [{ qid: 'q1', slot: 'A', ms: 900 }] };

test.each([['/api/wq/answers', ANSWERS], ['/api/wq/finish', { st: 'tok.sig' }]])('%s refused (401): the browser is told to drop its cached files', async (path, body) => {
  next = jsonRes(401, { error: 'bad_token' });
  const r = await post(srv, path, body);
  expect(r.status).toBe(401);
  expect(r.headers['clear-site-data']).toBe('"cache"');
  expect(JSON.parse(r.body)).toEqual({ error: 'bad_token' });
});

test.each([[200, { recorded: ['q1'], dup: [], unknown: [] }], [400, { error: 'bad_request' }], [409, { error: 'too_few' }], [503, { error: 'web_quiz_off' }]])('answers %s: no Clear-Site-Data', async (status, b) => {
  next = jsonRes(status, b);
  const r = await post(srv, '/api/wq/answers', ANSWERS);
  expect(r.status).toBe(status);
  expect(r.headers['clear-site-data']).toBeUndefined();
});

test('another route refused (401) answers as before: no Clear-Site-Data', async () => {
  next = jsonRes(401, { error: 'bad_token' });
  const r = await post(srv, '/api/wq/session', { code: 'AB12CD' });
  expect(r.headers['clear-site-data']).toBeUndefined();
});
