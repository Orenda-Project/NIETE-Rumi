// telemetry-capture — preloaded into the web lane's TEST portal only (scripts/qa/e2e-web.sh: NODE_OPTIONS --require),
// never into a deployed service. The portal's semantic events (dashboard/services/telemetry.service.js logEvent) are
// shipped to Axiom only and print no console line, so on the lane a scenario that asserts one (WQ184 web_quiz.art_edge)
// could not read it. Here the Axiom ingest is answered locally with a 200 and its ndjson body is appended to
// TELEMETRY_CAPTURE_FILE: nothing leaves the laptop, and a driver reads the file (web-quiz-child-page lib portalEvents).
// Every other https host goes to the real https.request untouched. Test: .claude/qa/web/test_telemetry_capture.js
'use strict';
const https = require('https');
const fs = require('fs');
const { EventEmitter } = require('events');

const realRequest = https.request;
const HOST = 'api.axiom.co';

function isAxiom(opts) {
  if (!opts) return false;
  if (typeof opts === 'string' || opts instanceof URL) { try { return new URL(String(opts)).hostname === HOST; } catch (_) { return false; } }
  return (opts.hostname || opts.host) === HOST;
}

function captured(opts, cb) {
  const req = new EventEmitter();
  const chunks = [];
  req.write = (c) => { chunks.push(Buffer.from(c)); return true; };
  req.setTimeout = () => req;
  req.destroy = () => req;
  req.end = (c) => {
    if (c) chunks.push(Buffer.from(c));
    const body = Buffer.concat(chunks).toString('utf8').trim();
    try { if (process.env.TELEMETRY_CAPTURE_FILE && body) fs.appendFileSync(process.env.TELEMETRY_CAPTURE_FILE, body + '\n'); } catch (_) { /* capture never fails the portal */ }
    const res = new EventEmitter(); res.statusCode = 200;
    setImmediate(() => { if (cb) cb(res); res.emit('end'); });
    return req;
  };
  return req;
}

https.request = function request(opts, ...rest) {
  if (isAxiom(opts)) { const cb = rest.find((x) => typeof x === 'function'); return captured(opts, cb); }
  return realRequest.call(this, opts, ...rest);
};

module.exports = { realRequest, isAxiom };
