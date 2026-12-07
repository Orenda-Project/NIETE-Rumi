#!/usr/bin/env node
/* test_telemetry_capture.js — the web lane's portal keeps its telemetry on the laptop, where a driver can read it
 * (bd-kbo9h0.31.15).
 *
 * Run: node .claude/qa/web/test_telemetry_capture.js
 *
 * The portal's semantic events (dashboard/services/telemetry.service.js logEvent: web_quiz.art_edge, the page funnel)
 * go to Axiom ONLY and print no console line, so on the lane they were unreadable and WQ184 was BLOCKED. The lane now
 * starts the portal with telemetry-capture.cjs preloaded: the Axiom ingest is answered locally and its ndjson appended
 * to TELEMETRY_CAPTURE_FILE. Nothing leaves the laptop. Pinned here against the REAL telemetry.service:
 *   1. with the shim, logEvent + flush writes the event to the capture file, and no socket is opened;
 *   2. the service sees a 200 (it writes no "ingest returned" line to stderr);
 *   3. any other https host is left to the real https.request.
 * Red-first: fails before telemetry-capture.cjs exists.
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tcap-')), 'portal-telemetry.ndjson');
process.env.TELEMETRY_CAPTURE_FILE = file;
process.env.AXIOM_DATASET = 'lane-local';
process.env.AXIOM_TOKEN = 'lane-local';

const https = require('https');
const realRequest = https.request;
require(path.join(__dirname, 'telemetry-capture.cjs'));
assert.notStrictEqual(https.request, realRequest, 'the shim did not take over https.request');

const net = require('net');
let sockets = 0;
const realConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...a) { sockets += 1; return realConnect.apply(this, a); };
let stderr = '';
const realWrite = process.stderr.write.bind(process.stderr);
process.stderr.write = (s, ...r) => { stderr += String(s); return realWrite(s, ...r); };

const T = require(path.join(ROOT, 'dashboard', 'services', 'telemetry.service.js'));
T.logEvent('web_quiz.art_edge', { kind: 'card', held: true, ms: 3, fetcher: 'whatsapp' });
T.flush();

setTimeout(() => {
  process.stderr.write = realWrite;
  net.Socket.prototype.connect = realConnect;
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.strictEqual(lines.length, 1, 'expected one captured event, got ' + lines.length);
  assert.strictEqual(lines[0].event, 'web_quiz.art_edge');
  assert.strictEqual(lines[0].kind, 'card');
  assert.strictEqual(sockets, 0, 'a socket was opened for the Axiom ingest');
  assert.ok(!/ingest returned|ingest failed|transport error/.test(stderr), 'the service saw a failure: ' + stderr);
  // any other host goes to the real https.request (checked by which function the shim hands it to; nothing is sent)
  const shim = require(path.join(__dirname, 'telemetry-capture.cjs'));
  assert.strictEqual(shim.realRequest, realRequest, 'the shim does not keep the real https.request for other hosts');
  assert.strictEqual(shim.isAxiom({ hostname: 'api.axiom.co' }), true);
  assert.strictEqual(shim.isAxiom({ hostname: 'example.com' }), false);
  assert.strictEqual(shim.isAxiom('https://example.com/x'), false);
  console.log('ok  telemetry-capture: art_edge captured locally, no socket, service saw 200, other hosts untouched');
}, 50);
