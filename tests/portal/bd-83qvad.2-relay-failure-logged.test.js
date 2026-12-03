'use strict';
/**
 * bd-83qvad.2 — a lesson plan that fails to open in the app must leave its reason in Axiom.
 *
 * NIETE prod, 2 Dec 09:07 and 10:48: 15 opens of grades 1-5 plans answered 502 (each tried twice by the app), and
 * nothing said why: the relay wrote its reason with console.error, and the portal ships only telemetry events to
 * niete-logs. Each failure now also goes out as one `lp.file.relay_failed` event with its reason and storage status,
 * never the signed link (it is a credential).
 */

const events = [];
jest.mock('../../dashboard/services/telemetry.service', () => ({
  logEvent: (event, data) => events.push({ event, data }), flush() {}, isEnabled: () => true,
}));

const { relayLessonPlanPdf } = require('../../dashboard/lib/lesson-plan-file');

const ACCOUNT = '0123456789abcdef0123456789abcdef';
const BUCKET = 'niete-bucket';
const SIGNED = `https://${BUCKET}.${ACCOUNT}.r2.cloudflarestorage.com/lp-cache/v8/grade_4_english_ch1_seg2/899e.pdf?X-Amz-Signature=abc`;

function fakeRes() {
  const res = { statusCode: 200, headersSent: false, body: null, headers: {} };
  res.status = (s) => { res.statusCode = s; return res; };
  res.json = (b) => { res.body = b; res.headersSent = true; return res; };
  res.setHeader = (k, v) => { res.headers[k] = v; };
  return res;
}

let saved;
beforeEach(() => {
  events.length = 0;
  saved = { e: process.env.R2_ENDPOINT, b: process.env.R2_BUCKET_NAME };
  process.env.R2_ENDPOINT = `https://${ACCOUNT}.r2.cloudflarestorage.com`;
  process.env.R2_BUCKET_NAME = BUCKET;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  process.env.R2_ENDPOINT = saved.e;
  process.env.R2_BUCKET_NAME = saved.b;
  jest.restoreAllMocks();
});

const only = () => {
  expect(events).toHaveLength(1);
  expect(events[0].event).toBe('lp.file.relay_failed');
  expect(JSON.stringify(events[0].data)).not.toContain('X-Amz-Signature');
  return events[0].data;
};

test('storage answering non-200: 502, and the event names the storage status', async () => {
  const res = fakeRes();
  await relayLessonPlanPdf(SIGNED, res, { fetchImpl: async () => ({ status: 403, body: null, headers: new Map() }) });
  expect(res.statusCode).toBe(502);
  expect(only()).toEqual(expect.objectContaining({ reason: 'storage_status', storageStatus: 403, answered: 502 }));
});

test('storage unreachable: 502 with the error message', async () => {
  const res = fakeRes();
  await relayLessonPlanPdf(SIGNED, res, { fetchImpl: async () => { throw new Error('ECONNRESET'); } });
  expect(res.statusCode).toBe(502);
  expect(only()).toEqual(expect.objectContaining({ reason: 'unreachable', error: 'ECONNRESET', answered: 502 }));
});

test('storage timing out: 504, reason timeout', async () => {
  const res = fakeRes();
  const err = Object.assign(new Error('timed out'), { name: 'TimeoutError' });
  await relayLessonPlanPdf(SIGNED, res, { fetchImpl: async () => { throw err; } });
  expect(res.statusCode).toBe(504);
  expect(only()).toEqual(expect.objectContaining({ reason: 'timeout', answered: 504 }));
});

test('a link that is not lesson plan storage: 502, reason refused_host, the host only', async () => {
  const res = fakeRes();
  await relayLessonPlanPdf('https://evil.example.com/x.pdf?X-Amz-Signature=abc', res, { fetchImpl: async () => { throw new Error('never'); } });
  expect(res.statusCode).toBe(502);
  expect(only()).toEqual(expect.objectContaining({ reason: 'refused_host', host: 'evil.example.com' }));
});

test('the object key (no query) is on the event, so the plan can be found', async () => {
  const res = fakeRes();
  await relayLessonPlanPdf(SIGNED, res, { fetchImpl: async () => ({ status: 404, body: null, headers: new Map() }) });
  expect(only().key).toBe('lp-cache/v8/grade_4_english_ch1_seg2/899e.pdf');
});
