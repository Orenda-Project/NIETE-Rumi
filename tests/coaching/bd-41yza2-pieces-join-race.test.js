/**
 * bd-41yza2 — two joins of ONE upload at once must both come back ok.
 *
 * Production, 30 Nov (NIETE, Axiom niete-logs): 9 "❌ Portal coaching request threw — pieces-join — The specified key
 * does not exist." in 4 hours (the DC-pipeline-failures monitor went red). Every one sat beside a `🧩 pieces.joined` for
 * the same upload, and the next `pieces.begin` said joined:true: the recording DID land. A join of a 20–40 MB recording
 * takes 40–57 s (it reads every piece back, then writes the whole file); the phone asked again while the first was still
 * running. The first join finished and deleted the pieces under the second, whose download threw NoSuchKey → 502.
 *
 * Two fixes, each tested here:
 *   1. one process: a second join of the same upload waits for the first and gets its answer (no second download/upload);
 *   2. two replicas (the in-flight map is per process): a join whose piece vanished because the file was joined meanwhile
 *      answers ok/already instead of throwing.
 */

const crypto = require('crypto');

const SVC = '../../bot/shared/services/coaching/portal-upload-pieces.service';
const UID = '11111111-2222-3333-4444-555555555555';
const KEY = `classroom_audio/${UID}/2026-11/portal_abc-123.webm`;
const SIZE = 65536;

/** An in-memory R2 whose downloads take a tick, so two joins really overlap. */
function fakeR2() {
  const objects = new Map();
  const tick = () => new Promise((r) => setImmediate(r));
  return {
    objects,
    headObject: jest.fn(async (key) => (objects.has(key) ? { exists: true, sizeBytes: objects.get(key).length } : { exists: false })),
    listObjects: jest.fn(async (prefix) => [...objects.keys()].filter((k) => k.startsWith(prefix))
      .map((key) => ({ key, size: objects.get(key).length, lastModified: null }))),
    downloadFromR2: jest.fn(async (key) => {
      await tick();
      if (!objects.has(key)) { const e = new Error('The specified key does not exist.'); e.name = 'NoSuchKey'; throw e; }
      return Buffer.from(objects.get(key));
    }),
    uploadBuffer: jest.fn(async (buf, key) => { await tick(); objects.set(key, Buffer.from(buf)); return `https://r2.test/${key}`; }),
    deleteKey: jest.fn(async (key) => { objects.delete(key); return true; }),
  };
}

const deps = (r2) => ({ r2, now: () => new Date('2026-11-26T00:00:00Z'), newId: () => 'abc-123', log: jest.fn() });

function putPieces(r2, svc, bytes) {
  const id = svc.uploadIdOf(UID, KEY);
  for (let n = 0, at = 0; at < bytes.length; n += 1, at += SIZE) {
    r2.objects.set(svc.pieceKey(UID, id, n), bytes.subarray(at, Math.min(at + SIZE, bytes.length)));
  }
}

describe('bd-41yza2 — joining the same upload twice at once', () => {
  let svc;
  beforeEach(() => { jest.resetModules(); svc = require(SVC); });

  test('two overlapping joins both answer ok, and the file is built once', async () => {
    const r2 = fakeR2();
    const bytes = crypto.randomBytes(4 * SIZE + 5);
    putPieces(r2, svc, bytes);
    const ask = () => svc.joinPieces({ userId: UID, key: KEY, sizeBytes: bytes.length, pieceBytes: SIZE }, deps(r2));
    const [a, b] = await Promise.all([ask(), ask()]);
    expect(a).toMatchObject({ status: 'ok', key: KEY, sizeBytes: bytes.length });
    expect(b).toMatchObject({ status: 'ok', key: KEY, sizeBytes: bytes.length });
    expect(r2.uploadBuffer).toHaveBeenCalledTimes(1);
    expect(r2.objects.get(KEY).equals(bytes)).toBe(true);
  });

  test('the wait ends with the join: a later join of the same upload starts fresh (answers already)', async () => {
    const r2 = fakeR2();
    const bytes = crypto.randomBytes(2 * SIZE);
    putPieces(r2, svc, bytes);
    const ask = () => svc.joinPieces({ userId: UID, key: KEY, sizeBytes: bytes.length, pieceBytes: SIZE }, deps(r2));
    await ask();
    await expect(ask()).resolves.toMatchObject({ status: 'ok', already: true });
  });

  test('a failed join is not remembered: the next ask runs again', async () => {
    const r2 = fakeR2();
    const bytes = crypto.randomBytes(2 * SIZE);
    putPieces(r2, svc, bytes);
    const real = r2.uploadBuffer.getMockImplementation();
    r2.uploadBuffer.mockImplementationOnce(async () => { throw new Error('R2 down'); });
    const ask = () => svc.joinPieces({ userId: UID, key: KEY, sizeBytes: bytes.length, pieceBytes: SIZE }, deps(r2));
    await expect(ask()).rejects.toThrow('R2 down');
    r2.uploadBuffer.mockImplementation(real);
    await expect(ask()).resolves.toMatchObject({ status: 'ok', key: KEY });
  });

  test('another replica joined it meanwhile (its pieces vanish under this join): ok/already, not a throw', async () => {
    const r2 = fakeR2();
    const bytes = crypto.randomBytes(3 * SIZE);
    putPieces(r2, svc, bytes);
    const id = svc.uploadIdOf(UID, KEY);
    // The other replica finishes between this join's listing and its download of piece 1: file written, pieces deleted.
    const real = r2.downloadFromR2.getMockImplementation();
    r2.downloadFromR2.mockImplementation(async (key) => {
      if (key === svc.pieceKey(UID, id, 1)) {
        r2.objects.set(KEY, Buffer.from(bytes));
        for (let n = 0; n < 3; n += 1) r2.objects.delete(svc.pieceKey(UID, id, n));
      }
      return real(key);
    });
    const out = await svc.joinPieces({ userId: UID, key: KEY, sizeBytes: bytes.length, pieceBytes: SIZE }, deps(r2));
    expect(out).toMatchObject({ status: 'ok', key: KEY, sizeBytes: bytes.length, already: true });
  });

  test('a piece that is really gone (nobody joined) still throws, so the failure stays visible', async () => {
    const r2 = fakeR2();
    const bytes = crypto.randomBytes(3 * SIZE);
    putPieces(r2, svc, bytes);
    const id = svc.uploadIdOf(UID, KEY);
    const real = r2.downloadFromR2.getMockImplementation();
    r2.downloadFromR2.mockImplementation(async (key) => {
      if (key === svc.pieceKey(UID, id, 1)) r2.objects.delete(key);
      return real(key);
    });
    await expect(svc.joinPieces({ userId: UID, key: KEY, sizeBytes: bytes.length, pieceBytes: SIZE }, deps(r2)))
      .rejects.toThrow('The specified key does not exist.');
  });
});
