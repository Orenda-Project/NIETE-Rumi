/**
 * bd-ehz254.25 — a big recording's join must finish inside the time the portal waits for it.
 *
 * Production, 30 Nov (NIETE, Axiom niete-logs, after bd-41yza2 went live): one teacher's 75-piece 34 MB m4a. The bot's
 * join began 15:19:41Z and read the pieces back ONE AT A TIME (0.5-1.5 s each, one 2-minute gap); `🧩 pieces.joined`
 * logged ms=239423 at 15:23:42Z. Meanwhile the phone's join ask failed (dc_upload.failed, status 502, piece -1) at
 * 15:20:10, 15:20:44 and 15:21:36: each about 30 s after it was sent, which is the portal's default budget for any route
 * not on its long list (dashboard/middleware/timeout.js). Every production join over ~40 pieces takes longer than 30 s
 * (30 Nov: 52.7 s for 76 pieces, 44.4 s for 17), so the teacher's first ask could not succeed. The recording was
 * processed only when she came back 30 min later and the phone asked again (begin → joined:true).
 *
 * Two fixes, each tested here:
 *   1. the bot reads the pieces several at a time (the file is still joined in order, byte-identical);
 *   2. the portal gives both join routes (teacher and coach/principal) a budget longer than its own wait on the bot,
 *      so the bot's answer, not the portal's timeout, is what the phone gets.
 */

const crypto = require('crypto');

const SVC = '../../bot/shared/services/coaching/portal-upload-pieces.service';
const UID = '11111111-2222-3333-4444-555555555555';
const KEY = `classroom_audio/${UID}/2026-11/portal_abc-123.m4a`;
const SIZE = 65536;

/** An in-memory R2 that counts how many piece downloads are running at once. */
function fakeR2() {
  const objects = new Map();
  const tick = () => new Promise((r) => setTimeout(r, 2));
  const r2 = {
    objects,
    running: 0,
    peak: 0,
    headObject: jest.fn(async (key) => (objects.has(key) ? { exists: true, sizeBytes: objects.get(key).length } : { exists: false })),
    listObjects: jest.fn(async (prefix) => [...objects.keys()].filter((k) => k.startsWith(prefix))
      .map((key) => ({ key, size: objects.get(key).length, lastModified: null }))),
    downloadFromR2: jest.fn(async (key) => {
      r2.running += 1;
      r2.peak = Math.max(r2.peak, r2.running);
      try {
        await tick();
        if (!objects.has(key)) throw new Error('The specified key does not exist.');
        return Buffer.from(objects.get(key));
      } finally {
        r2.running -= 1;
      }
    }),
    uploadBuffer: jest.fn(async (buf, key) => { objects.set(key, Buffer.from(buf)); return `https://r2.test/${key}`; }),
    deleteKey: jest.fn(async (key) => { objects.delete(key); return true; }),
  };
  return r2;
}

const deps = (r2) => ({ r2, now: () => new Date('2026-11-30T00:00:00Z'), newId: () => 'abc-123', log: jest.fn() });

function putPieces(r2, svc, bytes) {
  const id = svc.uploadIdOf(UID, KEY);
  for (let n = 0, at = 0; at < bytes.length; n += 1, at += SIZE) {
    r2.objects.set(svc.pieceKey(UID, id, n), bytes.subarray(at, Math.min(at + SIZE, bytes.length)));
  }
}

describe('bd-ehz254.25 — the bot joins a big recording fast enough', () => {
  let svc;
  beforeEach(() => { jest.resetModules(); svc = require(SVC); });

  test('a 75-piece join reads several pieces at a time, never more than its cap', async () => {
    const r2 = fakeR2();
    const bytes = crypto.randomBytes(74 * SIZE + 1234);
    putPieces(r2, svc, bytes);
    const out = await svc.joinPieces({ userId: UID, key: KEY, sizeBytes: bytes.length, pieceBytes: SIZE }, deps(r2));
    expect(out).toMatchObject({ status: 'ok', key: KEY, sizeBytes: bytes.length });
    expect(r2.downloadFromR2).toHaveBeenCalledTimes(75);
    expect(r2.peak).toBeGreaterThan(1);
    expect(r2.peak).toBeLessThanOrEqual(svc.JOIN_READS_AT_ONCE);
  });

  test('read out of order, the file is still the phone\'s bytes in order', async () => {
    const r2 = fakeR2();
    // later pieces come back first
    const slow = r2.downloadFromR2.getMockImplementation();
    r2.downloadFromR2.mockImplementation(async (key) => {
      const n = Number(String(key).slice(-4));
      await new Promise((r) => setTimeout(r, 20 - n));
      return slow(key);
    });
    const bytes = crypto.randomBytes(12 * SIZE + 77);
    putPieces(r2, svc, bytes);
    const digests = [];
    for (let at = 0; at < bytes.length; at += SIZE) {
      digests.push(crypto.createHash('sha256').update(bytes.subarray(at, Math.min(at + SIZE, bytes.length))).digest('hex'));
    }
    const out = await svc.joinPieces({ userId: UID, key: KEY, sizeBytes: bytes.length, pieceBytes: SIZE, digests }, deps(r2));
    expect(out.status).toBe('ok');
    expect(Buffer.compare(r2.objects.get(KEY), bytes)).toBe(0);
    expect(out.sha256).toBe(crypto.createHash('sha256').update(bytes).digest('hex'));
  });

  test('a piece that differs is still named (and only it), with several read at once', async () => {
    const r2 = fakeR2();
    const bytes = crypto.randomBytes(10 * SIZE);
    putPieces(r2, svc, bytes);
    const digests = [];
    for (let at = 0; at < bytes.length; at += SIZE) {
      digests.push(crypto.createHash('sha256').update(bytes.subarray(at, at + SIZE)).digest('hex'));
    }
    digests[7] = 'f'.repeat(64);
    const out = await svc.joinPieces({ userId: UID, key: KEY, sizeBytes: bytes.length, pieceBytes: SIZE, digests }, deps(r2));
    expect(out).toEqual({ status: 'invalid', reason: 'pieces_mismatch', bad: [7] });
    expect(r2.objects.has(KEY)).toBe(false);
  });
});

describe('bd-ehz254.25 — the portal waits for the join as long as it waits on the bot', () => {
  const { getTimeoutForRoute } = require('../../dashboard/middleware/timeout');
  const { PIECES_JOIN_TIMEOUT_MS } = require('../../dashboard/services/portal-coaching.client');

  test.each([
    '/api/portal/coaching-upload/pieces/join',
    '/api/portal/leader/observe-upload/pieces/join',
  ])('%s outlasts the relay\'s wait on the bot', (path) => {
    expect(PIECES_JOIN_TIMEOUT_MS).toBeGreaterThanOrEqual(120000);
    expect(getTimeoutForRoute(path)).toBeGreaterThan(PIECES_JOIN_TIMEOUT_MS);
  });

  test('begin and sign keep the default budget', () => {
    expect(getTimeoutForRoute('/api/portal/coaching-upload/pieces/begin')).toBe(30000);
    expect(getTimeoutForRoute('/api/portal/leader/observe-upload/pieces/sign')).toBe(30000);
  });
});
