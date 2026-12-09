'use strict';
/**
 * bd-lbqlym (queue #425) — adaptive-bitrate (HLS) training videos, backend half.
 *
 * The originals on R2 are untouched. scripts/training-abr/encode.py writes a 360p and a repackaged full-quality copy
 * under `training/abr/<original path minus .mp4>/` (master.m3u8, 360p.m3u8, full.m3u8, 360p.mp4, 360p-hls.mp4,
 * full-hls.mp4). This module decides WHEN a module is offered them and serves them.
 *
 *   - The per-video switch is an app_settings row `training_video_abr`: {"modules":[128]}, {"modules":"all"} or "all".
 *     FAIL CLOSED like every flag here: no row, a bad value, a failed read → off, and the module route adds nothing,
 *     so the page renders exactly as it always did.
 *   - The player is a <video> or hls.js and cannot send an auth header, so the playlist URL carries an HMAC token that
 *     names the ONE folder it may read and an expiry. It can reach only the six allow-listed file names under it.
 *   - bd-q431 (queue #431): the legacy TALEEMABAD_LEGACY videos sit on Taleemabad core's asset-manager-approved S3, where its
 *     Lambda already built an HLS ladder (asset-manager-variants/<uuid>/main-manifest.m3u8, public, CORS open to the portal).
 *     They are switched by their own row, `training_video_abr_legacy`, and get the public master URL directly: no token,
 *     no signing, no 360p MP4 (the original video_url stays the fallback). See legacyHlsUrlFor / abrFieldsFor.
 *   - A media playlist's file name is swapped for a fresh presigned R2 URL (6 h), so hls.js reads byte ranges straight
 *     from R2. Where R2's CORS does not allow the portal's origin (the sandbox portal), TRAINING_ABR_PROXY=1 streams the
 *     ranges through this backend instead.
 */
const crypto = require('crypto');
const { readFlagRow } = require('./feature-flags');

const ABR_SWITCH_KEY = 'training_video_abr';
const LEGACY_SWITCH_KEY = 'training_video_abr_legacy';
const ABR_ROOT = 'training/abr/';
const TOKEN_TTL_SECONDS = 6 * 60 * 60;
const SIGNED_URL_TTL_SECONDS = 6 * 60 * 60;
const PLAYLIST_TYPE = 'application/vnd.apple.mpegurl';

/** Files a token may reach, and what each is. Names are fixed by encode.py; nothing else is ever served. */
const FILES = Object.freeze({
  'master.m3u8': { kind: 'master' },
  '360p.m3u8': { kind: 'media', media: '360p-hls.mp4' },
  'full.m3u8': { kind: 'media', media: 'full-hls.mp4' },
  '360p.mp4': { kind: 'file', type: 'video/mp4' },
  '360p-hls.mp4': { kind: 'file', type: 'video/mp4' },
  'full-hls.mp4': { kind: 'file', type: 'video/mp4' },
});

const nowMs = (n) => (typeof n === 'function' ? n() : (typeof n === 'number' ? n : Date.now()));

// ------------------------------------------------------------------ switch

/** Parse the app_settings value into { all, modules:Set<string> }; anything unrecognised is "nothing". */
function parseSwitch(value) {
  let v = value;
  if (typeof v === 'string') {
    const t = v.trim();
    if (t.toLowerCase() === 'all') return { all: true, modules: new Set() };
    try { v = JSON.parse(t); } catch (_) { return { all: false, modules: new Set() }; }
  }
  if (typeof v === 'string' && v.trim().toLowerCase() === 'all') return { all: true, modules: new Set() };
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { all: false, modules: new Set() };
  const m = v.modules;
  if (typeof m === 'string' && m.trim().toLowerCase() === 'all') return { all: true, modules: new Set() };
  if (Array.isArray(m)) {
    return { all: false, modules: new Set(m.filter((x) => typeof x === 'number' || typeof x === 'string').map(String)) };
  }
  return { all: false, modules: new Set() };
}

/** Is HLS switched on for this module? Never throws: any doubt is "no". `key` picks the switch row. */
async function isAbrOnFor(supabase, moduleId, key = ABR_SWITCH_KEY) {
  try {
    if (moduleId === undefined || moduleId === null) return false;
    const { data, error } = await readFlagRow(supabase, key);
    if (error || !data) return false;
    const s = parseSwitch(data.value);
    return s.all || s.modules.has(String(moduleId));
  } catch (_) {
    return false;
  }
}

// ------------------------------------------------------------------ key layout (mirror of encode.py abr_prefix)

/** 'training/TALEEMABAD/128/x.mp4' → 'training/abr/TALEEMABAD/128/x/'; null for anything that is not an original video. */
function abrPrefixForKey(key) {
  if (typeof key !== 'string' || key.includes('..')) return null;
  if (!/^training\/(?!abr\/).+\.mp4$/.test(key)) return null;
  return `${ABR_ROOT}${key.slice('training/'.length, -'.mp4'.length)}/`;
}

// ------------------------------------------------------------------ token

const b64 = (buf) => Buffer.from(buf).toString('base64url');
const hmac = (secret, payload) => crypto.createHmac('sha256', `training-abr:v1:${secret}`).update(payload).digest();

function signToken({ prefix, ttlSeconds = TOKEN_TTL_SECONDS, secret, now }) {
  if (!secret) throw new Error('no secret configured for training ABR tokens');
  const payload = b64(JSON.stringify({ p: prefix, e: Math.floor(nowMs(now) / 1000) + ttlSeconds }));
  return `${payload}.${b64(hmac(secret, payload))}`;
}

/** The folder the token may read, or null (bad shape, bad signature, expired, or a folder outside training/abr/). */
function verifyToken(token, { secret, now } = {}) {
  try {
    if (!secret || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    const expected = hmac(secret, parts[0]);
    const given = Buffer.from(parts[1], 'base64url');
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
    const { p, e } = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (typeof p !== 'string' || !p.startsWith(ABR_ROOT) || !p.endsWith('/') || p.includes('..')) return null;
    if (!Number.isFinite(e) || Math.floor(nowMs(now) / 1000) >= e) return null;
    return p;
  } catch (_) {
    return null;
  }
}

// ------------------------------------------------------------------ playlist

/** Swap every mention of `file` (the EXT-X-MAP URI and each segment line) for `url`. Throws if it is not mentioned. */
function rewritePlaylist(text, file, url) {
  const lines = String(text).split('\n');
  let hits = 0;
  const out = lines.map((line) => {
    if (line === file) { hits += 1; return url; }
    if (line.startsWith('#') && line.includes(`URI="${file}"`)) { hits += 1; return line.split(`URI="${file}"`).join(`URI="${url}"`); }
    return line;
  });
  if (!hits) throw new Error(`playlist does not reference ${file}`);
  return out.join('\n');
}

// ------------------------------------------------------------------ legacy S3 videos (queue #431)

const LEGACY_VIDEO_HOST = 'asset-manager-approved.s3.ap-south-1.amazonaws.com';
const LEGACY_VARIANTS_HOST = 'asset-manager-variants.s3.ap-south-1.amazonaws.com';
const UUID_MP4 = /^\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.mp4$/i;

/**
 * Legacy videos whose master playlist advertises rungs that do not exist (checked 9 Dec 2026: the 144p and 576p
 * sub-playlists answer 403 although 288p, 432p and 720p are complete). hls.js could climb onto a dead rung, so these play
 * as the plain MP4 they always did. Fix is Taleemabad core's to regenerate; remove the id once its ladder is whole.
 */
const LEGACY_BROKEN_LADDERS = Object.freeze(new Set([
  "2a17c020-6e3f-4418-89d6-8f555ec14f83",
  "30de65b3-ba8a-4911-bf51-7aa7af79581f",
  "3166028c-a9e9-4904-9a92-77666fcb7729",
  "379ec39a-aa29-4ba8-bfbf-f82f830f4a1b",
  "64af4646-1c12-4a25-80db-17da201df07a",
  "671b11d9-a311-41d9-8156-3d3763211226",
  "81e9bb51-2ee4-49a3-b637-934ef4fbc9e8",
  "93cb372b-943d-4487-a316-99f9383ac7bb",
  "995fb841-abb3-4855-8780-616742d83514",
  "c07eacb1-2a33-4454-b0f2-e5445d13b835",
  "d89e3393-807b-47ae-912a-e7042c5e1307",
  "ea0ff64b-c0f1-4144-8f2d-5b4bd152c5da"
]));

/**
 * 'https://asset-manager-approved…/<uuid>.mp4' → 'https://asset-manager-variants…/<uuid>/main-manifest.m3u8'.
 * Null for anything else (an R2 URL, the in-review bucket, a nested key, a look-alike host, a known-broken ladder).
 */
function legacyHlsUrlFor(videoUrl) {
  try {
    if (typeof videoUrl !== 'string') return null;
    const u = new URL(videoUrl);
    if (u.protocol !== 'https:' || u.host !== LEGACY_VIDEO_HOST || u.search || u.hash) return null;
    const m = UUID_MP4.exec(u.pathname);
    if (!m) return null;
    const id = m[1].toLowerCase();
    if (LEGACY_BROKEN_LADDERS.has(id)) return null;
    return `https://${LEGACY_VARIANTS_HOST}/${id}/main-manifest.m3u8`;
  } catch (_) {
    return null;
  }
}

// ------------------------------------------------------------------ module route

function defaultSecret() {
  return process.env.TRAINING_ABR_SECRET || process.env.SESSION_SECRET || '';
}

/**
 * Is this video encoded? The encoder uploads `master.m3u8` LAST, so its presence marks a finished video (and a video it
 * skipped or has not reached has none). Remembered for a while so a busy page does not ask R2 on every view: a yes for
 * 10 minutes, a no for 1 minute (a video that has just been encoded turns up within a minute), a failed check for 30 s.
 * A failed check says no: never offer HLS on a doubt.
 */
const ENCODED_YES_MS = 10 * 60 * 1000;
const ENCODED_NO_MS = 60 * 1000;
const ENCODED_ERROR_MS = 30 * 1000;
const encodedCache = new Map(); // key -> { ok, until }

function _resetEncodedCache() { encodedCache.clear(); }

async function isEncoded(masterKey, deps) {
  const at = nowMs(deps.now);
  const hit = encodedCache.get(masterKey);
  if (hit && at < hit.until) return hit.ok;
  const exists = deps.exists || require('../services/r2.service').objectExists;
  let ok = false;
  let ttl = ENCODED_NO_MS;
  try {
    ok = (await exists(masterKey)) === true;
    ttl = ok ? ENCODED_YES_MS : ENCODED_NO_MS;
  } catch (_) {
    ok = false;
    ttl = ENCODED_ERROR_MS;
  }
  encodedCache.set(masterKey, { ok, until: at + ttl });
  return ok;
}

/**
 * What GET /training/module/:id adds when the switch is on for that module:
 *   video_hls  — same-origin master playlist URL, carrying a token
 *   video_360p — a presigned progressive 360p MP4 (the player's first fallback; the original video_url is the last)
 * Returns {} when off or on any doubt — it must never break the page.
 */
async function abrFieldsFor(supabase, mod, deps = {}) {
  try {
    if (!mod || !mod.video_url) return {};
    // A legacy S3 video: its own switch, the public master URL, nothing to sign. (An R2 video never matches this.)
    const legacy = legacyHlsUrlFor(mod.video_url);
    if (legacy) return (await isAbrOnFor(supabase, mod.id, LEGACY_SWITCH_KEY)) ? { video_hls: legacy } : {};
    if (!(await isAbrOnFor(supabase, mod.id))) return {};
    const secret = deps.secret !== undefined ? deps.secret : defaultSecret();
    if (!secret) return {};
    const keyFromUrl = deps.keyFromUrl || require('../services/r2.service').extractKeyFromUrl;
    const presignKey = deps.presignKey || require('../services/r2.service').presignKey;
    const prefix = abrPrefixForKey(keyFromUrl(mod.video_url));
    if (!prefix) return {};
    // On for this module is not enough: only an encoded video has anything to play (switching on "all" must be safe).
    if (!(await isEncoded(`${prefix}master.m3u8`, deps))) return {};
    const token = signToken({ prefix, ttlSeconds: TOKEN_TTL_SECONDS, secret, now: deps.now });
    const video360p = await presignKey(`${prefix}360p.mp4`, SIGNED_URL_TTL_SECONDS);
    if (!video360p) return {};
    return {
      video_hls: `/api/portal/training/abr/${token}/master.m3u8`,
      video_360p: video360p,
    };
  } catch (_) {
    return {};
  }
}

// ------------------------------------------------------------------ file route

const SAFE_RANGE = /^bytes=\d*-\d*$/;

function isMissing(err) {
  const status = err && err.$metadata && err.$metadata.httpStatusCode;
  return status === 404 || (err && (err.name === 'NoSuchKey' || err.name === 'NotFound'));
}

/**
 * GET /training/abr/:token/:file — no login; the token is the gate.
 * @param {{ secret?: string, r2: { presignKey, getText, openRange }, now?: Function, proxy?: boolean }} opts
 *   secret and proxy default to the environment (TRAINING_ABR_SECRET || SESSION_SECRET; TRAINING_ABR_PROXY=1), read per request.
 */
function createFileHandler({ secret, r2, now = Date.now, proxy }) {
  return async function abrFile(req, res) {
    const key0 = secret !== undefined ? secret : defaultSecret(); // read per request: env can be set after load
    const viaBackend = proxy !== undefined ? proxy : process.env.TRAINING_ABR_PROXY === '1';
    const { token, file } = req.params || {};
    const spec = typeof file === 'string' && Object.prototype.hasOwnProperty.call(FILES, file) ? FILES[file] : null;
    if (!spec) return res.status(404).json({ success: false, error: 'Not found' });
    const prefix = verifyToken(token, { secret: key0, now });
    if (!prefix) return res.status(403).json({ success: false, error: 'Link expired' });
    const key = `${prefix}${file}`;
    try {
      res.set('Cache-Control', 'no-store');
      if (spec.kind === 'master' || spec.kind === 'media') {
        const text = await r2.getText(key);
        if (text === null || text === undefined) return res.status(404).json({ success: false, error: 'Not found' });
        let body = text;
        if (spec.kind === 'media' && !viaBackend) {
          const url = await r2.presignKey(`${prefix}${spec.media}`, SIGNED_URL_TTL_SECONDS);
          if (!url) throw new Error('could not sign media url');
          body = rewritePlaylist(text, spec.media, url);
        }
        res.set('Content-Type', PLAYLIST_TYPE);
        return res.status(200).send(body);
      }
      if (viaBackend) {
        const range = typeof req.headers.range === 'string' && SAFE_RANGE.test(req.headers.range) ? req.headers.range : undefined;
        const up = await r2.openRange(key, range);
        if (!up) return res.status(404).json({ success: false, error: 'Not found' });
        res.status(up.status || 200);
        ['content-range', 'content-length', 'content-type', 'accept-ranges'].forEach((h) => { if (up.headers && up.headers[h]) res.set(h, up.headers[h]); });
        res.set('Cache-Control', 'private, max-age=3600');
        up.body.on('error', () => { try { res.end(); } catch (_) { /* socket gone */ } });
        up.body.pipe(res);
        return undefined;
      }
      const url = await r2.presignKey(key, SIGNED_URL_TTL_SECONDS);
      if (!url) throw new Error('could not sign url');
      return res.redirect(302, url);
    } catch (err) {
      if (isMissing(err)) return res.status(404).json({ success: false, error: 'Not found' });
      console.error('training/abr error:', err && err.message);
      return res.status(502).json({ success: false, error: 'Video temporarily unavailable' });
    }
  };
}

module.exports = {
  ABR_SWITCH_KEY,
  LEGACY_SWITCH_KEY,
  LEGACY_BROKEN_LADDERS,
  legacyHlsUrlFor,
  FILES,
  parseSwitch,
  isAbrOnFor,
  abrPrefixForKey,
  signToken,
  verifyToken,
  rewritePlaylist,
  abrFieldsFor,
  _resetEncodedCache,
  createFileHandler,
};
