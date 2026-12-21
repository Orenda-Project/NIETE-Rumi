'use strict';
/**
 * The web lane's file store behind https, so the portal relays a plan's file itself (bd-kbo9h0.31.30).
 *
 * TL09 stayed BLOCKED: "her open is recorded as surveyed in the app" is written by the portal only after it has relayed
 * the plan's PDF itself (portal.routes /lp612/file → LpReader.recordOpen), and the relay takes only an https link to the
 * configured bucket (dashboard/lib/lesson-plan-file.js), while the lane's store is plain http — so it answered 502 and
 * no open row was ever written. .claude/qa/web/store-tls.cjs is an https front on that store; dev-portal.sh
 * (DEV_PORTAL_STORE_TLS=1, set by e2e-web.sh for the features in E2E_WEB_STORE_TLS) points the bot's presigning at it
 * and has the bot and the portal trust its per-run certificate. Pinned here (no stack, so CI runs it):
 *   1. the front passes a request (path and query) to the http store and its bytes back, over a certificate a client
 *      trusts through that one cert file (what NODE_EXTRA_CA_CERTS gives the portal);
 *   2. the portal's relay accepts the https link the bot now presigns (same host, same bucket) and still refuses the
 *      plain-http one, with the portal's own R2_ENDPOINT left as the lane's http store;
 *   3. e2e-web.sh turns the front on for teacher-lessons and leaves it off for another feature.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const TLS = require('../../.claude/qa/web/store-tls.cjs');

describe('web lane: the file store behind https (bd-kbo9h0.31.30)', () => {
  test('the front passes path, query and bytes through, on a certificate trusted by its own file', async () => {
    const seen = [];
    const store = http.createServer((req, res) => { seen.push(req.url); res.writeHead(200, { 'content-type': 'application/pdf' }); res.end('%PDF-1.7 plan'); });
    await new Promise((r) => store.listen(0, '127.0.0.1', r));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'store-tls-'));
    const front = await TLS.startStoreTls({ targetPort: store.address().port, certDir: dir });
    try {
      const ca = fs.readFileSync(path.join(dir, 'cert.pem'));
      const body = await new Promise((resolve, reject) => {
        https.get({ host: '127.0.0.1', port: front.address().port, path: '/digital-coach-audio/lp612/a.pdf?X-Amz-Signature=x', ca }, (res) => {
          const parts = []; res.on('data', (c) => parts.push(c)); res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(parts).toString() }));
        }).on('error', reject);
      });
      expect(body).toEqual({ status: 200, text: '%PDF-1.7 plan' });
      expect(seen).toEqual(['/digital-coach-audio/lp612/a.pdf?X-Amz-Signature=x']);
    } finally {
      front.close(); store.close(); fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('the relay accepts the https link on the same host and bucket, and still refuses the http one', () => {
    const { isLessonPlanStorageUrl } = require('../../dashboard/lib/lesson-plan-file');
    const keep = { e: process.env.R2_ENDPOINT, b: process.env.R2_BUCKET_NAME };
    process.env.R2_ENDPOINT = 'http://127.0.0.1:54619';   // the portal's .env keeps the lane's http store
    process.env.R2_BUCKET_NAME = 'digital-coach-audio';
    try {
      expect(isLessonPlanStorageUrl('https://127.0.0.1:55619/digital-coach-audio/lp612/v9.7/en/g9.pdf?X-Amz-Signature=x')).toBe(true);
      expect(isLessonPlanStorageUrl('http://127.0.0.1:54619/digital-coach-audio/lp612/v9.7/en/g9.pdf?X-Amz-Signature=x')).toBe(false);
    } finally {
      if (keep.e === undefined) delete process.env.R2_ENDPOINT; else process.env.R2_ENDPOINT = keep.e;
      if (keep.b === undefined) delete process.env.R2_BUCKET_NAME; else process.env.R2_BUCKET_NAME = keep.b;
    }
  });

  test('e2e-web.sh turns the front on for teacher-lessons only (by default)', () => {
    const tls = (out) => (out.match(/^STORE_TLS=(.*)$/m) || [])[1];
    const env = { ...process.env }; delete env.E2E_WEB_STORE_TLS;
    expect(tls(execFileSync('bash', [path.join(ROOT, 'scripts/qa/e2e-web.sh'), 'teacher-lessons', '--print-plan', '--slot', '9'], { cwd: ROOT, encoding: 'utf8', env }))).toBe('1');
    expect(tls(execFileSync('bash', [path.join(ROOT, 'scripts/qa/e2e-web.sh'), 'portal-login', '--print-plan', '--slot', '9'], { cwd: ROOT, encoding: 'utf8', env }))).toBe('0');
  });
});
