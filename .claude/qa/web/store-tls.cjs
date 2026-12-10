#!/usr/bin/env node
// store-tls — an https front for a web-lane stack's local file store (bot/scripts/e2e/local-r2.js), bd-kbo9h0.31.30.
//
// WHY. The portal relays a lesson plan's PDF only from an https link to the configured bucket
// (dashboard/lib/lesson-plan-file.js isLessonPlanStorageUrl), and records the teacher's open (niete_lp_opens, source
// 'viewer', and the survey decision) only AFTER it has relayed that file itself (portal.routes /lp612/file,
// /curriculum/lp/:id/file). The lane's store is plain http, so every relay answered 502 and those rows were never
// written (TL09 BLOCKED). With DEV_PORTAL_STORE_TLS=1, scripts/dev-portal.sh starts this front, gives the bot
// R2_ENDPOINT=https://127.0.0.1:<port> (so the links it presigns are https to the same host and bucket) and gives the bot
// and the portal NODE_EXTRA_CA_CERTS=<certDir>/cert.pem (a per-run self-signed certificate for 127.0.0.1), so the portal
// streams the file itself. Nothing in the product changes; the bytes still come from the same local store.
//
//   node store-tls.cjs <targetPort> <certDir>   → listens on a free port, writes it to <certDir>/port, runs until killed
'use strict';
const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');
const { execFileSync } = require('child_process');

// A self-signed certificate for 127.0.0.1 / localhost, made once per run dir (2 days: a run never outlives that).
function ensureCert(certDir) {
  fs.mkdirSync(certDir, { recursive: true });
  const key = path.join(certDir, 'key.pem'), cert = path.join(certDir, 'cert.pem');
  if (!fs.existsSync(key) || !fs.existsSync(cert)) {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2',
      '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost',
      '-addext', 'basicConstraints=critical,CA:TRUE'], { stdio: 'ignore' });
  }
  return { key, cert };
}

// Every request is passed to the http store unchanged (method, path with its query, headers, body), and its answer
// streamed back unchanged. The store does not check signatures, so the Host the client signed (this port) is fine.
function startStoreTls({ targetPort, certDir, port = 0, host = '127.0.0.1' }) {
  const { key, cert } = ensureCert(certDir);
  const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
    const up = http.request({ host: '127.0.0.1', port: targetPort, method: req.method, path: req.url, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    up.on('error', (e) => { if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' }); res.end('store-tls: ' + e.message); });
    req.pipe(up);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}

module.exports = { ensureCert, startStoreTls };

if (require.main === module) {
  const [targetPort, certDir] = process.argv.slice(2);
  if (!targetPort || !certDir) { console.error('usage: store-tls.cjs <targetPort> <certDir>'); process.exit(2); }
  startStoreTls({ targetPort: Number(targetPort), certDir }).then((s) => {
    fs.writeFileSync(path.join(certDir, 'port'), String(s.address().port));
    console.log('store-tls: https://127.0.0.1:' + s.address().port + ' -> http://127.0.0.1:' + targetPort);
  }, (e) => { console.error('store-tls: ' + e.message); process.exit(1); });
}
