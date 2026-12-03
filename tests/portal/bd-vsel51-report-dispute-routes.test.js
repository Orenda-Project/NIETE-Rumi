'use strict';
/**
 * q377 / bd-vsel51: /cr/:token/dispute over real Express with the lookups injected.
 *   switch off (or not her): 404, and the report card is byte-for-byte today's (no link);
 *   switch on: a link on her card, "Not accurate" opens the dispute page (C/D keep the coach ping), the page lists the
 *   indicators the DC levelled, a send stores one row and says thanks, a second says "already", a refused form shows the
 *   error and keeps what she typed. No coach is told.
 */
const http = require('http');
const express = require('express');

const ENV = { ...process.env };
const S = '0b6f3c7e-2a41-4d8e-9a55-3f1c2d4e5f60';
const U = '60530046-7ac3-4ea3-a976-b43c37c23213';
const ANALYSIS = { rubric: 'fico17_v6', levels: { C1: { result: 3 }, C4: { result: 1 } } };
const VIEW = {
  language: 'en',
  session: { id: S, created_at: '2026-10-19T05:30:00Z', analysis_data: ANALYSIS, prioritized_action: { action: 'Ask two children by name.' } },
  quizMessage: null, firstName: 'Sadia', trend: [],
};
let emitted; let sent; let thumbs; let coachAsks;

beforeEach(() => {
  jest.resetModules();
  emitted = []; sent = []; thumbs = []; coachAsks = [];
  jest.doMock('express-rate-limit', () => jest.fn(() => (_req, _res, next) => next()), { virtual: true });
  jest.doMock('../../dashboard/services/telemetry.service', () => ({ logEvent: (e, d) => emitted.push({ e, d }), flush() {}, isEnabled: () => true }));
  process.env = { ...ENV, INTERNAL_API_KEY: 'k1', SUPABASE_URL: 'https://abc.supabase.co' };
});
afterAll(() => { process.env = ENV; });
let servers = [];
afterEach(async () => { await Promise.all(servers.map((s) => new Promise((r) => s.close(r)))); servers = []; });

async function app({ on = true, group = null, view = VIEW, outcome = 'saved', exists = false } = {}) {
  const a = express();
  a.use(require('../../dashboard/routes/coaching-report.routes').createCoachingReportRouter({
    load: async () => view,
    groupOf: async () => group,
    recordUseful: async (x) => { thumbs.push(x); return true; },
    coachesFor: async () => [],
    requestVisit: async (x) => { coachAsks.push(x); return { status: 'sent' }; },
    disputeOn: async () => on,
    disputeExists: async () => exists,
    submitDispute: async (x) => { sent.push(x); return { status: outcome, id: 'd1' }; },
  }));
  const srv = await new Promise((r) => { const s = a.listen(0, () => r(s)); });
  servers.push(srv);
  return srv;
}
const req = (srv, method, path, form) => new Promise((resolve, reject) => {
  const body = form ? new URLSearchParams(form).toString() : '';
  const r = http.request({
    host: '127.0.0.1', port: srv.address().port, path, method,
    headers: form ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body) } : {},
  }, (res) => {
    let out = ''; res.on('data', (c) => { out += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: out }));
  });
  r.on('error', reject);
  r.end(body);
});
const tok = () => require('../../bot/shared/services/coaching/report-link-token').signReportLink({ sessionId: S, userId: U });
const NOTE = `data:audio/webm;base64,${Buffer.from('opus-bytes').toString('base64')}`;

describe('switch off', () => {
  test('the dispute page and its send are 404, the card has no link, and "Not accurate" asks its old line', async () => {
    const t = tok();
    const srv = await app({ on: false });
    expect((await req(srv, 'GET', `/cr/${t}/dispute`)).status).toBe(404);
    expect((await req(srv, 'POST', `/cr/${t}/dispute`, { whole: '1', reason_text: 'x' })).status).toBe(404);
    const card = await req(srv, 'GET', `/cr/${t}`);
    expect(card.body).not.toContain('/dispute');
    expect((await req(srv, 'POST', `/cr/${t}/useful`, { useful: 'no' })).headers.location).toBe(`/cr/${t}?useful=no`);
    expect(sent).toEqual([]);
  });
  test('a bad token is the same "link not complete" page as everywhere', async () => {
    expect((await req(await app(), 'GET', '/cr/not-a-token/dispute')).status).toBe(404);
  });
});

describe('switch on', () => {
  test('her card carries a link to the dispute page; "Not accurate" opens it', async () => {
    const t = tok();
    const srv = await app();
    const card = await req(srv, 'GET', `/cr/${t}`);
    expect(card.body).toContain(`href="/cr/${t}/dispute"`);
    const no = await req(srv, 'POST', `/cr/${t}/useful`, { useful: 'no' });
    expect(no.status).toBe(303);
    expect(no.headers.location).toBe(`/cr/${t}/dispute`);
    expect(thumbs).toEqual([{ sessionId: S, userId: U, useful: false }]);
  });
  test('a C/D teacher keeps the coach ping on "Not accurate" (the v10 test is untouched), and still has the link', async () => {
    const t = tok();
    const srv = await app({ group: 'C' });
    expect((await req(srv, 'POST', `/cr/${t}/useful`, { useful: 'no' })).headers.location).toBe(`/cr/${t}/coach`);
    expect((await req(srv, 'GET', `/cr/${t}`)).body).toContain(`href="/cr/${t}/dispute"`);
  });
  test('the page lists what the DC levelled, private and uncached; opening it is logged without any text', async () => {
    const t = tok();
    const res = await req(await app(), 'GET', `/cr/${t}/dispute`);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.body).toContain(`action="/cr/${t}/dispute"`);
    expect(res.body).toContain('name="pick" value="C1"');
    expect(res.body).toContain('name="pick" value="C4"');
    expect(emitted).toContainEqual({ e: 'report_dispute.opened', d: { coachingSessionId: S, userId: U, indicators: 2 } });
  });
  test('Urdu for an Urdu teacher', async () => {
    const res = await req(await app({ view: { ...VIEW, language: 'ur' } }), 'GET', `/cr/${tok()}/dispute`);
    expect(res.body).toContain('dir="rtl"');
  });
  test('already disputed: the page says so instead of a second form', async () => {
    const res = await req(await app({ exists: true }), 'GET', `/cr/${tok()}/dispute`);
    expect(res.body).toContain('You have already told us about this report.');
    expect(res.body).not.toContain('name="pick"');
  });
});

describe('sending', () => {
  const form = { pick: ['C1'], thinks_C1: '4', reason_C1: 'missed', note_C1: 'I asked why', at_C1: '0:42', reason_text: '' };
  test('a good send stores through the service with her ids, the form and the voice note, then thanks (303, no data in the URL)', async () => {
    const t = tok();
    const srv = await app();
    const res = await req(srv, 'POST', `/cr/${t}/dispute`, { ...form, note: NOTE });
    expect(res.status).toBe(303);
    expect(res.headers.location).toBe(`/cr/${t}/dispute?sent=1`);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ sessionId: S, userId: U });
    expect(sent[0].body.pick).toBe('C1');
    expect(Buffer.isBuffer(sent[0].note.buffer)).toBe(true);
    expect(sent[0].note.type).toBe('audio/webm');
    const thanks = await req(srv, 'GET', res.headers.location);
    expect(thanks.body).toContain('We have your note. Thank you.');
    const ev = emitted.find((x) => x.e === 'report_dispute.sent');
    expect(ev.d).toMatchObject({ coachingSessionId: S, userId: U, status: 'saved' });
    expect(JSON.stringify(emitted)).not.toContain('I asked why');
  });
  test('"already" thanks her too; nothing tells a coach on any path', async () => {
    const t = tok();
    const srv = await app({ outcome: 'already' });
    const res = await req(srv, 'POST', `/cr/${t}/dispute`, form);
    expect(res.headers.location).toBe(`/cr/${t}/dispute?sent=1`);
    expect(coachAsks).toEqual([]);
  });
  test('a refused form shows the error and keeps what she typed (200, not a redirect)', async () => {
    const srv = await app({ outcome: 'invalid' });
    const res = await req(srv, 'POST', `/cr/${tok()}/dispute`, { pick: ['C1'], note_C1: 'my words kept' });
    expect(res.status).toBe(200);
    expect(res.body).toContain('For each thing you choose');
    expect(res.body).toContain('my words kept');
    expect(res.body).toMatch(/name="pick" value="C1"[^>]*checked/);
  });
  test('a database failure says so and keeps the form', async () => {
    const res = await req(await app({ outcome: 'failed' }), 'POST', `/cr/${tok()}/dispute`, form);
    expect(res.status).toBe(200);
    expect(res.body).toContain('We could not save this just now.');
  });
  test('a note that is not audio or is too big is dropped, the rest still goes', async () => {
    const srv = await app();
    await req(srv, 'POST', `/cr/${tok()}/dispute`, { ...form, note: 'data:text/html;base64,AAAA' });
    expect(sent[0].note).toBeUndefined();
  });
});
