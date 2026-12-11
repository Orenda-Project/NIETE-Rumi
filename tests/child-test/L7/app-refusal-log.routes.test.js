/**
 * The coach app's child-test routes log every refusal (4xx) with its reason and the ids it was about, so a refused
 * save can be traced (prod 8-11 Dec: 12 /sa/outcome 400s and ~1,700 sink 404s a day were logged by status only).
 * Ids are cut to 8 characters; a child's name (/sa/child firstName) is never logged.
 */

const express = require('express');
const http = require('http');

const COACH = '11111111-1111-4111-8111-111111111111';
const CLIENT = 'd9fd54aa-995b-42f1-8ae0-d6eb13001aa6';
const DRAW = '9349164b-e78f-478b-9166-7865323a3e67';

let logger;
let answers;

function appWith() {
  jest.doMock('../../../bot/shared/utils/logger', () => logger);
  jest.doMock('../../../bot/shared/services/child-test/app/sa-api.service', () => ({
    dayOutcome: async () => answers.dayOutcome,
    saBatch: async () => answers.saBatch,
    addChild: async () => answers.addChild,
    saStatus: async () => answers.saStatus,
  }));
  const { createChildTestAppRouter } = require('../../../bot/shared/routes/child-test-app.routes');
  const app = express();
  app.use(express.json());
  app.use('/api/internal/child-test', createChildTestAppRouter({ deps: {} }));
  return app;
}

async function post(app, path, body) {
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/internal/child-test${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'k' }, body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

const refusals = () => logger.logToFile.mock.calls.filter(([msg]) => msg === 'child_test.app.route_refused');

const prevKey = process.env.INTERNAL_API_KEY;
beforeEach(() => {
  jest.resetModules();
  process.env.INTERNAL_API_KEY = 'k';
  logger = { logToFile: jest.fn(), logError: jest.fn() };
  answers = {};
});
afterAll(() => { if (prevKey === undefined) delete process.env.INTERNAL_API_KEY; else process.env.INTERNAL_API_KEY = prevKey; });

test('a refused outcome is logged at warn with its reason, the phone id and the draw', async () => {
  answers.dayOutcome = { status: 'invalid', reason: 'not_on_list' };
  const out = await post(appWith(), '/sa/outcome', { userId: COACH, schoolId: 's1', drawId: DRAW, outcome: 'present', clientSessionId: CLIENT });
  expect(out.status).toBe(400);
  expect(refusals()).toHaveLength(1);
  const [, data, level] = refusals()[0];
  expect(level).toBe('warn');
  expect(data).toEqual({
    route: '/sa/outcome', http: 400, status: 'invalid', reason: 'not_on_list', userId: COACH,
    outcome: 'present', clientSessionId: 'd9fd54aa', drawId: '9349164b',
  });
});

test('a sink call on a session the server does not know is logged with the session id', async () => {
  answers.saBatch = { status: 'not_found', reason: 'unknown_session' };
  const out = await post(appWith(), '/sa/batch', { userId: COACH, sessionId: CLIENT, seqTo: 3, events: [], results: [] });
  expect(out.status).toBe(404);
  expect(out.body.reason).toBe('unknown_session');
  const [, data] = refusals()[0];
  expect(data).toEqual({ route: '/sa/batch', http: 404, status: 'not_found', reason: 'unknown_session', userId: COACH, sessionId: 'd9fd54aa' });
});

test('a refusal with no reason still logs, as reason none', async () => {
  answers.saStatus = { status: 'not_found' };
  await post(appWith(), '/sa/status', { userId: COACH, sessionId: CLIENT });
  expect(refusals()[0][1].reason).toBe('none');
});

test("an added child's refusal never logs the name", async () => {
  answers.addChild = { status: 'invalid', reason: 'bad_name' };
  await post(appWith(), '/sa/child', { userId: COACH, schoolId: 's1', grade: 3, firstName: 'Ayesha', clientChildId: CLIENT });
  expect(JSON.stringify(refusals())).not.toContain('Ayesha');
  expect(refusals()[0][1].reason).toBe('bad_name');
});

test('an answer that went through logs no refusal', async () => {
  answers.saBatch = { status: 'ok', ackedTo: 3 };
  const out = await post(appWith(), '/sa/batch', { userId: COACH, sessionId: CLIENT, seqTo: 3, events: [], results: [] });
  expect(out.status).toBe(200);
  expect(refusals()).toHaveLength(0);
});
