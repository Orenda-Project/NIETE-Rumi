'use strict';
/**
 * Some of the portal's addresses are a key: whoever has the address gets in.
 *
 *   /go/<token>             signs a teacher into the whole app, for 7 days, as often as it is opened
 *   /portal/setup/<token>   sets an account's password
 *   /r/<token> and others   open a report, a class or a quiz without signing in
 *
 * The portal's log names such a page (/go/:token) and never holds the token. The pages are opened on a real server with
 * the portal's own request log and time limit in front; only the log store is replaced.
 */
const { EventEmitter } = require('events');
const express = require('express');
const fs = require('fs');
const http = require('http');
const path = require('path');
const util = require('util');

const PORTAL = path.join(__dirname, '..', '..', 'dashboard');
const TOKEN = 'made-up-token_'.repeat(5);
const SETUP = '22222222-2222-4222-8222-222222222222';

let stored; // what reached the log store
let printed; // what reached the console
const written = () => [...printed, ...stored.map((e) => JSON.stringify(e))].join('\n');
const pathsOf = (event) => stored.filter((e) => e.event === event).map((e) => e.data.path);

beforeEach(() => {
  jest.resetModules();
  stored = [];
  printed = [];
  jest.doMock('../../dashboard/services/telemetry.service', () => ({
    logEvent: (event, data) => stored.push({ event, data }), flush: () => {}, isEnabled: () => true,
  }));
  for (const method of ['log', 'info', 'warn', 'error']) {
    jest.spyOn(console, method).mockImplementation((...args) => {
      printed.push(args.map((a) => (typeof a === 'string' ? a : util.inspect(a, { depth: 6 }))).join(' '));
    });
  }
});
afterEach(() => {
  delete global.logEvent;
  jest.useRealTimers();
  jest.restoreAllMocks();
  jest.resetModules();
});

async function open(address, { slow = false } = {}) {
  const { createLatencyLogger } = require('../../dashboard/middleware/latency-logger');
  const { timeoutMiddleware } = require('../../dashboard/middleware/timeout');
  const { createAppLoginRouter } = require('../../dashboard/routes/app-login.routes');
  const app = express();
  app.use(createLatencyLogger(slow ? { slowThreshold: 1 } : {}));
  app.use(timeoutMiddleware);
  if (slow) app.use((_req, _res, next) => setTimeout(next, 20));
  app.use(createAppLoginRouter({ findUser: async () => null }));
  app.use((_req, res) => res.send('the page'));
  const server = await new Promise((done) => { const s = app.listen(0, '127.0.0.1', () => done(s)); });
  try {
    return await new Promise((done, failed) => {
      http.get({ host: '127.0.0.1', port: server.address().port, path: address }, (res) => {
        res.resume();
        res.on('end', () => done(res.statusCode));
      }).on('error', failed);
    });
  } finally {
    await new Promise((done) => server.close(done));
  }
}

describe('opening a link', () => {
  test.each([
    ['the one-tap sign-in link', `/go/${TOKEN}`, '/go/:token', TOKEN],
    ['the link that sets a password', `/portal/setup/${SETUP}`, '/portal/setup/:token', SETUP],
    ['a button on a report page', `/r/${TOKEN}/queue`, '/r/:token/queue', TOKEN],
    ['a link typed in capitals, which opens too', `/GO/${TOKEN}`, '/GO/:token', TOKEN],
  ])('%s: the page is named, the token is not in the log', async (_what, address, named, token) => {
    expect(await open(address)).toBe(200);
    expect(written()).not.toContain(token);
    expect(pathsOf('http.request.completed')).toEqual([named]);
    expect(printed.join('\n')).toContain(`GET ${named} `);
  });

  test('a slow one too', async () => {
    await open(`/go/${TOKEN}`, { slow: true });
    expect(written()).not.toContain(TOKEN);
    expect(pathsOf('http.request.slow')).toEqual(['/go/:token']);
  });

  test.each([
    ['/go/', '', '/go/:token'],
    ['/api/portal/training/abr/', '/video.m3u8', '/api/portal/training/abr/:token/video.m3u8'],
    ['/api/portal/leader/child-test/sa/link/', '/session/1/state', '/api/portal/leader/child-test/sa/link/:token/session/1/state'],
  ])('one that runs into the time limit, or breaks off: %s', (start, end, named) => {
    jest.useFakeTimers();
    global.logEvent = (event, data) => stored.push({ event, data });
    const { timeoutMiddleware, DEFAULT_TIMEOUT } = require('../../dashboard/middleware/timeout');
    const res = Object.assign(new EventEmitter(), { status: () => res, json: () => res });
    timeoutMiddleware({ method: 'GET', path: start + TOKEN + end, setTimeout: () => {}, get: () => 'jest' }, res, () => {});
    jest.advanceTimersByTime(DEFAULT_TIMEOUT);
    res.emit('error', new Error('write after end'));
    expect(written()).not.toContain(TOKEN);
    expect(printed.filter((line) => line.startsWith('[TIMEOUT]') && line.includes(`GET ${named} `))).toHaveLength(2);
    expect(pathsOf('request.timeout')).toEqual([named]);
  });

  test.each(['/portal/training', '/portal/setup', '/go', '/q/AB12CD', `/coaching-session/${SETUP}`])(
    '%s has no token in it and is logged as it is', async (address) => {
      await open(address);
      expect(pathsOf('http.request.completed')).toEqual([address]);
    },
  );
});

describe('the page somebody came from', () => {
  const CAME_FROM = `https://portal.example/portal/setup/${SETUP}?from=whatsapp`;
  const request = (referer) => ({
    method: 'GET', path: '/me', headers: {}, get: (name) => (name === 'Referer' ? referer : undefined),
  });

  const refused = (referer) => {
    const { createRequirePortalAuth } = require('../../dashboard/lib/portal-auth');
    const res = { status: (code) => Object.assign(res, { code }), json: () => res };
    createRequirePortalAuth({ accountState: () => 'live' })(request(referer), res, () => {});
    expect(res.code).toBe(401);
    return JSON.parse(written().replace(/^[^{]*/, '')).referer;
  };

  test.each([
    ['the link that sets a password', CAME_FROM, 'https://portal.example/portal/setup/:token'],
    ['a page with a key after the "?"', `https://portal.example/portal/login?t=${TOKEN}`, 'https://portal.example/portal/login'],
    ['another app', 'android-app://com.whatsapp/', 'android-app://com.whatsapp/'],
    ['not an address', 'not an address', 'not an address'],
    ['none', undefined, undefined],
  ])('a refused sign-in names it without its token: %s', (_what, referer, named) => {
    expect(refused(referer)).toBe(named);
  });

  test('so does the session check, and its answer stays as it was', () => {
    for (const [name, made] of Object.entries({
      '../../dashboard/config/supabase': () => ({}),
      '../../dashboard/services/r2.service': () => ({}),
      bcryptjs: () => ({}),
      'express-rate-limit': () => () => (_req, _res, next) => next(),
      '@aws-sdk/client-s3': () => ({}),
    })) jest.doMock(name, made, { virtual: true });
    const router = require('../../dashboard/routes/portal.routes');
    const check = router.stack.find((layer) => layer.route && layer.route.path === '/auth/verify').route.stack.pop().handle;
    let answer;
    check(request(CAME_FROM), { json: (body) => { answer = body; } });
    expect(answer).toMatchObject({ success: true, authenticated: false, referer: CAME_FROM });
    expect(written()).not.toContain(SETUP);
    expect(written()).toContain('https://portal.example/portal/setup/:token');
  });
});

describe('no page of this kind is forgotten', () => {
  const read = (file) => fs.readFileSync(file, 'utf8');
  // `${REPORT_PATH}/:token`: the first part is a constant of the module that makes the link.
  const constant = (file, source, name) => {
    const from = source.match(new RegExp(`\\{[^}]*\\b${name}\\b[^}]*\\}\\s*=\\s*require\\('([^']+)'\\)`));
    return require(path.join(path.dirname(file), from[1]))[name];
  };
  const files = fs.readdirSync(path.join(PORTAL, 'routes')).filter((f) => f.endsWith('.js')).map((f) => path.join(PORTAL, 'routes', f));
  const pages = [...files, path.join(PORTAL, 'index.js')].flatMap((file) => {
    const source = read(file);
    return [...source.matchAll(/\.(?:get|post|put|delete)\(\s*(['`])([^'`]*:token[^'`]*)\1/g)]
      .map(([, , address]) => address.replace(/\$\{([A-Z_]+)\}/g, (_whole, name) => constant(file, source, name)));
  });
  const appPages = [...read(path.join(PORTAL, '..', 'portal', 'src', 'App.tsx')).matchAll(/path="([^"]*:token[^"]*)"/g)].map((m) => m[1]);
  const all = [...new Set([...pages, ...appPages])];

  test('the portal\'s routes are read', () => {
    expect(all).toEqual(expect.arrayContaining(['/go/:token', '/t/:token', '/r/:token', '/cr/:token', '/portal/setup/:token']));
  });

  test.each(all)('%s', (address) => {
    const opened = address.replace(':token', TOKEN).replace(/[:$]\{?\w+\}?/g, 'x');
    const { latencyLogger } = require('../../dashboard/middleware/latency-logger');
    const res = Object.assign(new EventEmitter(), { statusCode: 200 });
    latencyLogger({ method: 'GET', path: opened, get: () => 'jest' }, res, () => {});
    res.emit('finish');
    expect(stored).toHaveLength(1);
    expect(written()).not.toContain(TOKEN);
  });
});
