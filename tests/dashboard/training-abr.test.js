/**
 * bd-lbqlym (queue #425) — adaptive-bitrate training videos, the backend half.
 *
 * What is pinned, in order of how much it matters:
 *   1. The switch is FAIL CLOSED: no row, a bad value, a failed read, or a module not listed → no HLS fields at all,
 *      so the page renders exactly as before.
 *   2. The playlist route needs no login (the player is a <video>/hls.js with no auth header), so the HMAC token is
 *      the whole gate: tampered, wrong-secret and expired tokens are refused, and the token can only ever reach
 *      files under the ONE prefix it was minted for.
 *   3. A playlist's media file is swapped for a fresh presigned URL; a stale link means re-asking for the playlist.
 */
const abr = require('../../dashboard/lib/training-abr');

const SECRET = 'test-secret';
const NOW = 1_800_000_000_000;

function supabaseWith(value, { error = null, missing = false } = {}) {
  return {
    from: jest.fn(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: missing ? null : { value }, error }),
        }),
      }),
    })),
  };
}

// Each test gets its own client, so the flag cache (keyed by client) never leaks between cases.
describe('the per-video switch', () => {
  test.each([
    ['listed module', { modules: [128] }, 128, true],
    ['listed as a string id', { modules: ['128'] }, 128, true],
    ['another module', { modules: [7] }, 128, false],
    ['"all"', 'all', 128, true],
    ['modules: "all"', { modules: 'all' }, 128, true],
    ['JSON string of a list', JSON.stringify({ modules: [128] }), 128, true],
    ['empty list', { modules: [] }, 128, false],
    ['true is not "all"', true, 128, false],
    ['a bare number', 128, 128, false],
    ['a bare array', [128], 128, false],
    ['garbage string', 'yes please', 128, false],
    ['modules is a number', { modules: 128 }, 128, false],
    ['null', null, 128, false],
  ])('%s', async (_name, value, moduleId, expected) => {
    expect(await abr.isAbrOnFor(supabaseWith(value), moduleId)).toBe(expected);
  });

  test('no row reads as off', async () => {
    expect(await abr.isAbrOnFor(supabaseWith(null, { missing: true }), 128)).toBe(false);
  });

  test('a failed read reads as off', async () => {
    expect(await abr.isAbrOnFor(supabaseWith(null, { error: { message: 'boom' } }), 128)).toBe(false);
  });

  test('a throwing client reads as off', async () => {
    const throwing = { from: () => { throw new Error('down'); } };
    expect(await abr.isAbrOnFor(throwing, 128)).toBe(false);
  });
});

describe('key layout (must match scripts/training-abr/encode.py)', () => {
  test('the folder sits under training/abr/ beside the original', () => {
    expect(abr.abrPrefixForKey('training/TALEEMABAD/128/6f6c.mp4')).toBe('training/abr/TALEEMABAD/128/6f6c/');
    expect(abr.abrPrefixForKey('training/rehosted/ISAPS/9/x.mp4')).toBe('training/abr/rehosted/ISAPS/9/x/');
  });

  test.each(['reports/a.mp4', 'training/abr/a/b.mp4', 'training/a.pdf', 'training/../a.mp4', ''])('%s is not an original', (k) => {
    expect(abr.abrPrefixForKey(k)).toBeNull();
  });
});

describe('the token', () => {
  const prefix = 'training/abr/TALEEMABAD/128/6f6c/';

  test('round trip gives back the prefix', () => {
    const t = abr.signToken({ prefix, ttlSeconds: 600, secret: SECRET, now: NOW });
    expect(abr.verifyToken(t, { secret: SECRET, now: NOW + 1000 })).toBe(prefix);
  });

  test('it is URL-path safe', () => {
    const t = abr.signToken({ prefix, ttlSeconds: 600, secret: SECRET, now: NOW });
    expect(t).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  });

  test('expired is refused', () => {
    const t = abr.signToken({ prefix, ttlSeconds: 600, secret: SECRET, now: NOW });
    expect(abr.verifyToken(t, { secret: SECRET, now: NOW + 601 * 1000 })).toBeNull();
  });

  test('wrong secret is refused', () => {
    const t = abr.signToken({ prefix, ttlSeconds: 600, secret: SECRET, now: NOW });
    expect(abr.verifyToken(t, { secret: 'other', now: NOW })).toBeNull();
  });

  test('a tampered payload is refused (swap in another module\'s prefix)', () => {
    const t = abr.signToken({ prefix, ttlSeconds: 600, secret: SECRET, now: NOW });
    const [, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ p: 'training/abr/TALEEMABAD/999/x/', e: Math.floor(NOW / 1000) + 600 })).toString('base64url');
    expect(abr.verifyToken(`${forged}.${sig}`, { secret: SECRET, now: NOW })).toBeNull();
  });

  test.each(['', 'abc', 'a.b.c', '.', null, undefined, 42])('junk %p is refused', (junk) => {
    expect(abr.verifyToken(junk, { secret: SECRET, now: NOW })).toBeNull();
  });

  test('a token that names a prefix outside training/abr/ is refused even with a valid signature', () => {
    const t = abr.signToken({ prefix: 'training/TALEEMABAD/128/', ttlSeconds: 600, secret: SECRET, now: NOW });
    expect(abr.verifyToken(t, { secret: SECRET, now: NOW })).toBeNull();
  });

  test('no secret configured: cannot mint (fail closed)', () => {
    expect(() => abr.signToken({ prefix, ttlSeconds: 600, secret: '', now: NOW })).toThrow();
  });
});

describe('playlist rewrite', () => {
  const media = [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    '#EXT-X-TARGETDURATION:10',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    '#EXT-X-MAP:URI="360p-hls.mp4",BYTERANGE="1374@0"',
    '#EXTINF:4.000000,',
    '#EXT-X-BYTERANGE:3593998@1374',
    '360p-hls.mp4',
    '#EXTINF:4.000000,',
    '#EXT-X-BYTERANGE:3660872@3595372',
    '360p-hls.mp4',
    '#EXT-X-ENDLIST',
    '',
  ].join('\n');

  test('every mention of the media file becomes the signed URL; byte ranges are untouched', () => {
    const out = abr.rewritePlaylist(media, '360p-hls.mp4', 'https://r2.test/x?sig=1&a=b');
    expect(out).toContain('#EXT-X-MAP:URI="https://r2.test/x?sig=1&a=b",BYTERANGE="1374@0"');
    expect(out.split('\n').filter((l) => l === 'https://r2.test/x?sig=1&a=b')).toHaveLength(2);
    expect(out).toContain('#EXT-X-BYTERANGE:3593998@1374');
    expect(out).not.toMatch(/^360p-hls\.mp4$/m);
  });

  test('other lines are byte-for-byte the same', () => {
    const out = abr.rewritePlaylist(media, '360p-hls.mp4', '@@URL@@');
    expect(out.split('@@URL@@').join('360p-hls.mp4')).toBe(media);
  });

  test('a playlist that does not mention the file is refused rather than served broken', () => {
    expect(() => abr.rewritePlaylist('#EXTM3U\n', '360p-hls.mp4', 'U')).toThrow();
  });
});

describe('the HLS fields the module route adds', () => {
  const key = 'training/TALEEMABAD/128/6f6c.mp4';
  const url = `https://acct.r2.cloudflarestorage.com/bkt/${key}`;
  const deps = () => ({
    secret: SECRET,
    now: NOW,
    keyFromUrl: (u) => u.split('/bkt/')[1],
    presignKey: jest.fn(async (k) => `https://signed.test/${k}`),
    exists: jest.fn(async () => true),
  });

  beforeEach(() => abr._resetEncodedCache());

  test('off → nothing added', async () => {
    const f = await abr.abrFieldsFor(supabaseWith({ modules: [7] }), { id: 128, video_url: url }, deps());
    expect(f).toEqual({});
  });

  test('on → a same-origin master URL carrying a token, and a signed 360p fallback', async () => {
    const d = deps();
    const f = await abr.abrFieldsFor(supabaseWith({ modules: [128] }), { id: 128, video_url: url }, d);
    expect(f.video_hls).toMatch(/^\/api\/portal\/training\/abr\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\/master\.m3u8$/);
    expect(f.video_360p).toBe('https://signed.test/training/abr/TALEEMABAD/128/6f6c/360p.mp4');
    const token = f.video_hls.split('/')[5];
    expect(abr.verifyToken(token, { secret: SECRET, now: NOW })).toBe('training/abr/TALEEMABAD/128/6f6c/');
  });

  test('on but no video → nothing', async () => {
    expect(await abr.abrFieldsFor(supabaseWith('all'), { id: 128, video_url: null }, deps())).toEqual({});
  });

  test('on but the video is not one of ours (third-party URL) → nothing', async () => {
    const d = deps();
    d.keyFromUrl = () => { throw new Error('bucket mismatch'); };
    expect(await abr.abrFieldsFor(supabaseWith('all'), { id: 128, video_url: 'https://other.example/v.mp4' }, d)).toEqual({});
  });

  test('on but no secret configured → nothing (never a broken link)', async () => {
    const d = deps();
    d.secret = '';
    expect(await abr.abrFieldsFor(supabaseWith('all'), { id: 128, video_url: url }, d)).toEqual({});
  });

  test('anything that throws inside → nothing; the page must keep working', async () => {
    const d = deps();
    d.presignKey = jest.fn(async () => { throw new Error('r2 down'); });
    expect(await abr.abrFieldsFor(supabaseWith('all'), { id: 128, video_url: url }, d)).toEqual({});
  });
});

describe('only offered once the video is encoded (so switching it on for everyone is safe)', () => {
  const key = 'training/TALEEMABAD/200/aaaa.mp4';
  const url = `https://acct.r2.cloudflarestorage.com/bkt/${key}`;
  const base = () => ({
    secret: SECRET,
    keyFromUrl: (u) => u.split('/bkt/')[1],
    presignKey: jest.fn(async (k) => `https://signed.test/${k}`),
    exists: jest.fn(async () => true),
  });
  const ask = (d, n = 0) => abr.abrFieldsFor(supabaseWith('all'), { id: 200, video_url: url }, { ...d, now: NOW + n });

  beforeEach(() => abr._resetEncodedCache());

  test('switched on but master.m3u8 is not there (skipped, failed or not yet encoded) → nothing; the page plays the original', async () => {
    const d = base();
    d.exists = jest.fn(async () => false);
    expect(await ask(d)).toEqual({});
  });

  test('it asks for the master playlist of that very video, the done marker the encoder uploads last', async () => {
    const d = base();
    await ask(d);
    expect(d.exists).toHaveBeenCalledWith('training/abr/TALEEMABAD/200/aaaa/master.m3u8');
  });

  test('encoded → offered, as before', async () => {
    const f = await ask(base());
    expect(f.video_hls).toMatch(/\/master\.m3u8$/);
    expect(f.video_360p).toBe('https://signed.test/training/abr/TALEEMABAD/200/aaaa/360p.mp4');
  });

  test('a yes is remembered, so a busy page does not ask R2 on every view', async () => {
    const d = base();
    await ask(d); await ask(d, 60 * 1000); await ask(d, 9 * 60 * 1000);
    expect(d.exists).toHaveBeenCalledTimes(1);
    await ask(d, 11 * 60 * 1000);
    expect(d.exists).toHaveBeenCalledTimes(2);
  });

  test('a no is remembered for a shorter while, so a video that has just been encoded turns up within a minute', async () => {
    const d = base();
    d.exists = jest.fn(async () => false);
    await ask(d); await ask(d, 30 * 1000);
    expect(d.exists).toHaveBeenCalledTimes(1);
    d.exists = jest.fn(async () => true);
    const f = await ask(d, 61 * 1000);
    expect(d.exists).toHaveBeenCalledTimes(1);
    expect(f.video_hls).toBeTruthy();
  });

  test('the check itself failing → nothing (fail closed), and it asks again soon', async () => {
    const d = base();
    d.exists = jest.fn(async () => { throw new Error('r2 down'); });
    expect(await ask(d)).toEqual({});
    d.exists = jest.fn(async () => true);
    expect((await ask(d, 31 * 1000)).video_hls).toBeTruthy();
  });

  test('the switch is read first: off → R2 is not asked at all', async () => {
    const d = base();
    await abr.abrFieldsFor(supabaseWith({ modules: [7] }), { id: 200, video_url: url }, { ...d, now: NOW });
    expect(d.exists).not.toHaveBeenCalled();
  });
});

describe('the file route', () => {
  const prefix = 'training/abr/TALEEMABAD/128/6f6c/';
  const mediaPl = '#EXTM3U\n#EXT-X-MAP:URI="360p-hls.mp4",BYTERANGE="10@0"\n#EXTINF:4.0,\n#EXT-X-BYTERANGE:100@10\n360p-hls.mp4\n#EXT-X-ENDLIST\n';
  const masterPl = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\n360p.m3u8\n';

  function res() {
    const r = { code: 200, headers: {}, body: null, redirected: null };
    r.status = (c) => { r.code = c; return r; };
    r.set = (k, v) => { r.headers[k.toLowerCase()] = v; return r; };
    r.type = (t) => { r.headers['content-type'] = t; return r; };
    r.send = (b) => { r.body = b; return r; };
    r.json = (b) => { r.body = b; return r; };
    r.end = () => r;
    r.redirect = (c, u) => { r.code = c; r.redirected = u; return r; };
    return r;
  }

  function make(extra = {}) {
    const r2 = {
      presignKey: jest.fn(async (k, ttl) => `https://signed.test/${k}?ttl=${ttl}`),
      getText: jest.fn(async (k) => (k.endsWith('master.m3u8') ? masterPl : mediaPl)),
      openRange: jest.fn(),
    };
    const handler = abr.createFileHandler({ secret: SECRET, r2, now: () => NOW, proxy: false, ...extra });
    const token = abr.signToken({ prefix, ttlSeconds: 21600, secret: SECRET, now: NOW });
    return { r2, handler, token };
  }

  test('master playlist is served as is, never cached', async () => {
    const { handler, token, r2 } = make();
    const out = res();
    await handler({ params: { token, file: 'master.m3u8' }, headers: {} }, out);
    expect(out.code).toBe(200);
    expect(out.body).toBe(masterPl);
    expect(out.headers['content-type']).toBe('application/vnd.apple.mpegurl');
    expect(out.headers['cache-control']).toMatch(/no-store/);
    expect(r2.getText).toHaveBeenCalledWith(`${prefix}master.m3u8`);
  });

  test('a media playlist points at a 6-hour signed URL for the right key', async () => {
    const { handler, token, r2 } = make();
    const out = res();
    await handler({ params: { token, file: '360p.m3u8' }, headers: {} }, out);
    expect(out.code).toBe(200);
    expect(r2.presignKey).toHaveBeenCalledWith(`${prefix}360p-hls.mp4`, 21600);
    expect(out.body).toContain(`https://signed.test/${prefix}360p-hls.mp4?ttl=21600`);
    expect(out.body).not.toMatch(/^360p-hls\.mp4$/m);
  });

  test('in proxy mode the playlist keeps relative names so the media comes back through us', async () => {
    const { handler, token, r2 } = make({ proxy: true });
    const out = res();
    await handler({ params: { token, file: '360p.m3u8' }, headers: {} }, out);
    expect(out.body).toBe(mediaPl);
    expect(r2.presignKey).not.toHaveBeenCalled();
  });

  test('a mp4 is a redirect to a signed URL (the fallback <video> follows it)', async () => {
    const { handler, token } = make();
    const out = res();
    await handler({ params: { token, file: '360p.mp4' }, headers: {} }, out);
    expect(out.code).toBe(302);
    expect(out.redirected).toBe(`https://signed.test/${prefix}360p.mp4?ttl=21600`);
    expect(out.headers['cache-control']).toMatch(/no-store/);
  });

  test('proxy mode streams a byte range through the backend', async () => {
    const piped = [];
    const stream = { pipe: (dest) => { piped.push(dest); } , on: jest.fn() };
    const { handler, token, r2 } = make({ proxy: true });
    r2.openRange.mockResolvedValue({ status: 206, headers: { 'content-range': 'bytes 0-9/100', 'content-length': '10', 'content-type': 'video/mp4', 'accept-ranges': 'bytes' }, body: stream });
    const out = res();
    await handler({ params: { token, file: '360p-hls.mp4' }, headers: { range: 'bytes=0-9' } }, out);
    expect(r2.openRange).toHaveBeenCalledWith(`${prefix}360p-hls.mp4`, 'bytes=0-9');
    expect(out.code).toBe(206);
    expect(out.headers['content-range']).toBe('bytes 0-9/100');
    expect(piped).toHaveLength(1);
  });

  test.each(['original.mp4', '../master.m3u8', 'manifest.json', '360p.m3u8.bak', 'FULL.m3u8', ''])('file %p is not served', async (file) => {
    const { handler, token, r2 } = make();
    const out = res();
    await handler({ params: { token, file }, headers: {} }, out);
    expect(out.code).toBe(404);
    expect(r2.getText).not.toHaveBeenCalled();
    expect(r2.presignKey).not.toHaveBeenCalled();
  });

  test('a bad token is 403 and touches nothing', async () => {
    const { handler, r2 } = make();
    const out = res();
    await handler({ params: { token: 'nope.nope', file: 'master.m3u8' }, headers: {} }, out);
    expect(out.code).toBe(403);
    expect(r2.getText).not.toHaveBeenCalled();
  });

  test('an expired token is 403 (the player asks the module route for a fresh one)', async () => {
    const { r2 } = make();
    const handler = abr.createFileHandler({ secret: SECRET, r2, now: () => NOW + 22000 * 1000, proxy: false });
    const token = abr.signToken({ prefix, ttlSeconds: 21600, secret: SECRET, now: NOW });
    const out = res();
    await handler({ params: { token, file: 'master.m3u8' }, headers: {} }, out);
    expect(out.code).toBe(403);
  });

  test('a playlist missing from R2 is 404, not a 500', async () => {
    const { handler, token, r2 } = make();
    r2.getText.mockRejectedValue(Object.assign(new Error('nope'), { name: 'NoSuchKey' }));
    const out = res();
    await handler({ params: { token, file: 'master.m3u8' }, headers: {} }, out);
    expect(out.code).toBe(404);
  });

  test('any other failure is a 502 with no detail leaked', async () => {
    const { handler, token, r2 } = make();
    r2.getText.mockRejectedValue(new Error('secret internal detail'));
    const out = res();
    await handler({ params: { token, file: 'master.m3u8' }, headers: {} }, out);
    expect(out.code).toBe(502);
    expect(JSON.stringify(out.body)).not.toMatch(/secret internal detail/);
  });
});


// ----------------------------------------------------------------------------------------------------------------
// bd-q431 (queue #431) — the legacy TALEEMABAD_LEGACY videos live on Taleemabad core's asset-manager-approved S3. The
// same asset manager already built an HLS ladder for each one (asset-manager-variants/<uuid>/main-manifest.m3u8, public,
// CORS open). They get their own switch (training_video_abr_legacy), off by default, and need no token, no signing and
// no 360p MP4: the stream is public and the original video_url stays the player's fallback.
// ----------------------------------------------------------------------------------------------------------------
describe('legacy S3 videos: the ladder URL', () => {
  const uuid = '4f348588-3b1e-4036-beb2-7b0ffa515fb7';
  const approved = `https://asset-manager-approved.s3.ap-south-1.amazonaws.com/${uuid}.mp4`;

  test('maps an approved-bucket mp4 to its variants master playlist', () => {
    expect(abr.legacyHlsUrlFor(approved)).toBe(`https://asset-manager-variants.s3.ap-south-1.amazonaws.com/${uuid}/main-manifest.m3u8`);
  });

  test.each([
    ['an R2 url', 'https://acct.r2.cloudflarestorage.com/bkt/training/TALEEMABAD/128/x.mp4'],
    ['the in-review bucket (no variants are built there)', `https://asset-manager-in-review.s3.ap-south-1.amazonaws.com/${uuid}.mp4`],
    ['a non-uuid name', 'https://asset-manager-approved.s3.ap-south-1.amazonaws.com/notes.mp4'],
    ['a nested key', `https://asset-manager-approved.s3.ap-south-1.amazonaws.com/a/${uuid}.mp4`],
    ['a pdf', `https://asset-manager-approved.s3.ap-south-1.amazonaws.com/${uuid}.pdf`],
    ['http (not https)', `http://asset-manager-approved.s3.ap-south-1.amazonaws.com/${uuid}.mp4`],
    ['a look-alike host', `https://asset-manager-approved.s3.ap-south-1.amazonaws.com.evil.test/${uuid}.mp4`],
    ['null', null],
    ['garbage', 'not a url'],
  ])('%s → null', (_n, u) => {
    expect(abr.legacyHlsUrlFor(u)).toBeNull();
  });

  test('a video known to have a broken ladder → null, so it plays as the plain MP4', () => {
    const bad = [...abr.LEGACY_BROKEN_LADDERS][0];
    if (bad === undefined) return; // none known
    expect(abr.legacyHlsUrlFor(`https://asset-manager-approved.s3.ap-south-1.amazonaws.com/${bad}.mp4`)).toBeNull();
  });
});

describe('legacy S3 videos: the module route fields', () => {
  const uuid = '4f348588-3b1e-4036-beb2-7b0ffa515fb7';
  const url = `https://asset-manager-approved.s3.ap-south-1.amazonaws.com/${uuid}.mp4`;
  const m = { id: 900, video_url: url };
  const master = `https://asset-manager-variants.s3.ap-south-1.amazonaws.com/${uuid}/main-manifest.m3u8`;
  // The client answers per key, so the two switches are independent.
  function sbByKey(map) {
    return {
      from: jest.fn(() => ({
        select: () => ({
          eq: (_c, key) => ({
            maybeSingle: async () => (key in map ? { data: { value: map[key] }, error: null } : { data: null, error: null }),
          }),
        }),
      })),
    };
  }

  test('legacy switch on → the public master URL, no 360p, no token', async () => {
    const f = await abr.abrFieldsFor(sbByKey({ training_video_abr_legacy: 'all' }), m, { secret: '' });
    expect(f).toEqual({ video_hls: master });
  });

  test('listed ids work like the R2 switch', async () => {
    expect(await abr.abrFieldsFor(sbByKey({ training_video_abr_legacy: { modules: [900] } }), m, {})).toEqual({ video_hls: master });
    expect(await abr.abrFieldsFor(sbByKey({ training_video_abr_legacy: { modules: [901] } }), m, {})).toEqual({});
  });

  test('off by default: no row, bad value or failed read → nothing', async () => {
    expect(await abr.abrFieldsFor(sbByKey({}), m, {})).toEqual({});
    expect(await abr.abrFieldsFor(sbByKey({ training_video_abr_legacy: 'maybe' }), m, {})).toEqual({});
    const broken = { from: () => { throw new Error('db down'); } };
    expect(await abr.abrFieldsFor(broken, m, {})).toEqual({});
  });

  test('the R2 switch does not turn legacy on, and the legacy switch does not turn R2 on', async () => {
    expect(await abr.abrFieldsFor(sbByKey({ training_video_abr: 'all' }), m, { secret: SECRET })).toEqual({});
    const r2 = { id: 128, video_url: 'https://acct.r2.cloudflarestorage.com/bkt/training/TALEEMABAD/128/6f6c.mp4' };
    expect(await abr.abrFieldsFor(sbByKey({ training_video_abr_legacy: 'all' }), r2, { secret: SECRET, keyFromUrl: (u) => u.split('/bkt/')[1], presignKey: async (k) => k })).toEqual({});
  });
});
