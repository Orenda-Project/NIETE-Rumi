/**
 * bd-q8wt5e.35 — one slow static asset must never take the portal process down.
 *
 * Seen in a web-lane load run (parallel-20261130-105649, teacher-assessment's portal): under DB
 * starvation the timeout middleware fired on GET /assets/*.js while express.static was already
 * streaming the file. send() sets its headers with setHeader and pipes a ReadStream into the
 * response; until the first chunk is written res.headersSent is still false, so the middleware's
 * `!res.headersSent` check let it answer 503 and end the response. The next chunk from the file
 * then hit res.write → ERR_STREAM_WRITE_AFTER_END, emitted as an 'error' event on the
 * ServerResponse with no listener → unhandled → the Node process exited, and every later page
 * load got ERR_CONNECTION_REFUSED.
 *
 * The test runs the real middleware in a child process (a crash there is the failure we are
 * looking for, and must not take jest down with it). Its timers are scaled down 100x so the
 * 10 s static budget is 100 ms. The static route is a stand-in for send(): headers set, a
 * stream piped in, and its next chunk read in the window between res.end() and 'finish'.
 */

const { spawn } = require('child_process');
const http = require('http');
const path = require('path');

const EXPRESS = require.resolve('express', { paths: [path.join(__dirname, '../../dashboard')] });
const MIDDLEWARE = path.join(__dirname, '../../dashboard/middleware/timeout');

const CHILD = `
const realSetTimeout = global.setTimeout;
// Scale the middleware's budgets down: 10 s static -> 100 ms, 30 s default -> 300 ms.
global.setTimeout = (fn, ms, ...a) => realSetTimeout(fn, ms >= 10000 ? Math.round(ms / 100) : ms, ...a);
const express = require(${JSON.stringify(EXPRESS)});
const { Readable } = require('stream');
const { timeoutMiddleware } = require(${JSON.stringify(MIDDLEWARE)});
const app = express();
app.use(timeoutMiddleware);
app.get('/assets/slow.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  const file = new Readable({ read() {} });
  file.pipe(res);
  // The file's next chunk is read while the timeout is answering: it lands after res.end() but before
  // 'finish' (which is what unpipes the file), exactly the window the load run hit.
  const end = res.end;
  res.end = function endThenChunk(...args) {
    const out = end.apply(this, args);
    file.push('console.log(1);');
    return out;
  };
});
app.get('/api/portal/slow', (req, res) => {
  realSetTimeout(() => { if (!res.headersSent) res.json({ late: true }); }, 600);
});
app.get('/health', (req, res) => res.json({ ok: true }));
const srv = app.listen(0, '127.0.0.1', () => console.log('PORT ' + srv.address().port));
`;

function startChild() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', CHILD], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/PORT (\d+)/);
      if (m) resolve({ child, port: Number(m[1]), stderr: () => err });
    });
    child.on('exit', (code) => reject(new Error(`child exited early (${code}): ${err}`)));
  });
}

function get(port, p) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: p }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
      res.on('error', (e) => resolve({ error: e.code || e.message }));
    });
    req.on('error', (e) => resolve({ error: e.code || e.message }));
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

describe('timeout middleware vs a static file that is still streaming', () => {
  let ctx;
  beforeEach(async () => { ctx = await startChild(); });
  afterEach(() => { if (ctx && ctx.child.exitCode === null) ctx.child.kill(); });

  it('the timeout fires mid-stream: the request ends, the process stays up and still serves', async () => {
    const first = await get(ctx.port, '/assets/slow.js');
    expect(first.error).toBeUndefined();
    await wait(600); // past the moment the late chunk lands on the ended response

    expect(ctx.stderr()).not.toMatch(/Unhandled 'error' event/);
    expect(ctx.stderr()).toMatch(/Response error after it ended: GET \/assets\/slow\.js \(ERR_STREAM_WRITE_AFTER_END\)/);
    expect(ctx.child.exitCode).toBeNull();
    const health = await get(ctx.port, '/health');
    expect(health).toEqual({ status: 200, body: JSON.stringify({ ok: true }) });
  });

  it('an API request still gets the middleware\'s 503 timeout answer', async () => {
    const out = await get(ctx.port, '/api/portal/slow');
    expect(out.status).toBe(503);
    expect(JSON.parse(out.body)).toEqual(expect.objectContaining({ error: 'Request Timeout' }));
    await wait(400);
    expect(ctx.child.exitCode).toBeNull();
  });
});
