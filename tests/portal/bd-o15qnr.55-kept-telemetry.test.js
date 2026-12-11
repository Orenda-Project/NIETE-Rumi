/**
 * bd-o15qnr.55 (queue #363) — the phone tells the server what it did with a recording that belongs to no visit:
 *   POST /funnel/recording-kept
 *     k:'uploaded'  → recording.unlinked_uploaded   the copy reached R2 (the join answered): recording id, user, age in days, bytes, R2 key, link fields
 *     k:'deleted'   → recording.unlinked_deleted    the copy left the phone (30+ days old and confirmed)
 *     k:'listed'    → recording.kept_listed         once per Needs you load: counts by state and age bucket, ids only
 * The user is the SESSION's. The R2 key is believed only when it is this user's own portal key. No audio, no names.
 */
const http = require('http');
const express = require('express');

const USER = '60530046-7ac3-4ea3-a976-b43c37c23213';
const KEY = `classroom_audio/${USER}/2026-12/portal_0f1e2d3c-aaaa-bbbb-cccc-1234567890ab.webm`;

describe('POST /funnel/recording-kept', () => {
  let emitted;
  let servers = [];
  beforeEach(() => {
    jest.resetModules();
    emitted = [];
    jest.doMock('../../dashboard/services/telemetry.service', () => ({ logEvent: (e, d) => emitted.push({ e, d }), flush() {}, isEnabled: () => true }));
  });
  afterEach(async () => { await Promise.all(servers.map((s) => new Promise((r) => s.close(r)))); servers = []; });

  async function app(session = { id: 'sess-1', portalUserId: USER }) {
    const a = express();
    a.use((req, _res, next) => { req.session = session; next(); });
    a.use('/api/portal', require('../../dashboard/routes/app-funnel.routes').createAppFunnelRouter({}));
    const srv = await new Promise((r) => { const s = a.listen(0, () => r(s)); });
    servers.push(srv);
    return srv;
  }
  const post = (srv, body) => new Promise((resolve, reject) => {
    const data = typeof body === 'string' ? body : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port: srv.address().port, path: '/api/portal/funnel/recording-kept', method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8', 'Content-Length': Buffer.byteLength(data) } }, (res) => {
      res.resume(); res.on('end', () => resolve({ status: res.statusCode }));
    });
    req.on('error', reject); req.write(data); req.end();
  });

  const UP = { k: 'uploaded', rid: 'rec-abc123', ageDays: 12, bytes: 5400000, ms: 1080000, key: KEY, src: 'unknown', link: null };

  test('uploaded → recording.unlinked_uploaded with the ids, age, size and R2 key, the user from the session', async () => {
    const res = await post(await app(), UP);
    expect(res.status).toBe(204);
    expect(emitted).toHaveLength(1);
    expect(emitted[0].e).toBe('recording.unlinked_uploaded');
    expect(emitted[0].d).toEqual(expect.objectContaining({
      userId: USER, recordingId: 'rec-abc123', ageDays: 12, bytes: 5400000, elapsedMs: 1080000, r2Key: KEY, source: 'unknown', feature: 'observe',
    }));
  });

  test('deleted → recording.unlinked_deleted', async () => {
    await post(await app(), { ...UP, k: 'deleted', ageDays: 31 });
    expect(emitted[0].e).toBe('recording.unlinked_deleted');
    expect(emitted[0].d).toEqual(expect.objectContaining({ recordingId: 'rec-abc123', ageDays: 31, r2Key: KEY }));
  });

  test('the link fields it carries are checked ids only (a half-link is kept as said)', async () => {
    await post(await app(), { ...UP, link: { kind: 'obs', visitId: 'visit-1234', teacherExtId: 'niete:t1', observationId: null, name: 'Ayesha' } });
    const d = emitted[0].d;
    expect(d).toEqual(expect.objectContaining({ linkKind: 'obs', visitId: 'visit-1234', teacherExtId: 'niete:t1', observationId: null }));
    expect(JSON.stringify(d)).not.toMatch(/Ayesha/); // no names
  });

  test("another user's R2 key is refused (400) and logs nothing", async () => {
    const res = await post(await app(), { ...UP, key: 'classroom_audio/someone-else-0000/2026-12/portal_x1234567.webm' });
    expect(res.status).toBe(400);
    expect(emitted).toEqual([]);
  });

  test('an upload with no R2 key is not a confirmed upload: 400', async () => {
    expect((await post(await app(), { ...UP, key: null })).status).toBe(400);
    expect(emitted).toEqual([]);
  });

  test('listed → recording.kept_listed: counts by state and age bucket, nothing else', async () => {
    const res = await post(await app(), {
      k: 'listed', total: 9, linked: 3, unlinked: 6, paused: 1, notSent: 2, onPhone: 4, unconfirmed: 1,
      age: { d0_3: 2, d3_7: 2, d7_30: 1, d30p: 1 }, name: 'secret',
    });
    expect(res.status).toBe(204);
    expect(emitted[0].e).toBe('recording.kept_listed');
    expect(emitted[0].d).toEqual(expect.objectContaining({
      userId: USER, total: 9, linked: 3, unlinked: 6, paused: 1, notSent: 2, onPhone: 4, unconfirmed: 1, ageD0to3: 2, ageD3to7: 2, ageD7to30: 1, ageD30plus: 1,
    }));
    expect(JSON.stringify(emitted[0].d)).not.toMatch(/secret/);
  });

  test('a made-up kind, a bad recording id, or no session: refused, nothing logged', async () => {
    const srv = await app();
    expect((await post(srv, { ...UP, k: 'anything' })).status).toBe(400);
    expect((await post(srv, { ...UP, rid: 'a b' })).status).toBe(400);
    expect((await post(srv, 'not json')).status).toBe(400);
    expect((await post(await app({ id: 's' }), UP)).status).toBe(401);
    expect(emitted).toEqual([]);
  });
});
