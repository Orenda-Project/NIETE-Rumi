'use strict';
/**
 * WRAPPED SHARE LINK (pure) — queue #499. The public "Teacher Wrapped" page a teacher shares from her own card:
 * `/w/<token>`. The token CARRIES what the page may show — her first name and her three biggest counts, nothing else —
 * and is signed, so nobody can make a page with another name or number; no database row, no id of hers inside.
 *
 * TOKEN: base64url(JSON {k:'wr', y: year, n: first name, c: [[kind, count] x1..3], exp}) "." base64url(HMAC-SHA256)[:22].
 * 90 days. KEY: from INTERNAL_API_KEY, bound to the environment's Supabase host (the coach-card-token pattern, its own
 * label and kind, so no other link ever opens a Wrapped page). No key or host → no link.
 */
const crypto = require('crypto');

const DERIVE_LABEL = 'wrapped-share-link-v1';
const KIND = 'wr';
const TTL_S = 90 * 24 * 60 * 60;
const SIG_LEN = 22;
const MAX_LEN = 600;
const SHARE_PATH = '/w';
const KINDS = Object.freeze(['plans', 'taught', 'coached', 'quizzes', 'papers']);
const BAD = Object.freeze({ ok: false });

function key() {
  const k = process.env.INTERNAL_API_KEY;
  let host = null;
  try { host = new URL(String(process.env.SUPABASE_URL || '').trim()).host.toLowerCase() || null; } catch (_) { host = null; }
  if (!k || !host) return null;
  return crypto.createHmac('sha256', k).update(`${DERIVE_LABEL}\u0000${host}`).digest();
}

const sign = (k, payload) => crypto.createHmac('sha256', k).update(payload).digest('base64url').slice(0, SIG_LEN);
const nowS = () => Math.floor(Date.now() / 1000);

/** The shape a card may carry: a short first name (or none), 1-3 known kinds with whole counts. */
function cleanShare(share) {
  if (!share || typeof share !== 'object') return null;
  const name = typeof share.firstName === 'string' ? share.firstName.trim().split(/\s+/)[0].slice(0, 30) : '';
  const counts = (Array.isArray(share.counts) ? share.counts : [])
    .filter((c) => c && KINDS.includes(c.kind) && Number.isInteger(c.n) && c.n > 0 && c.n < 1e6)
    .slice(0, 3).map((c) => [c.kind, c.n]);
  return counts.length ? { name, counts } : null;
}

function signWrappedShare(share, year, { now = nowS() } = {}) {
  const clean = cleanShare(share);
  const k = key();
  if (!clean || !k || !Number.isInteger(year)) return null;
  const payload = Buffer.from(JSON.stringify({ k: KIND, y: year, n: clean.name, c: clean.counts, exp: now + TTL_S })).toString('base64url');
  return `${payload}.${sign(k, payload)}`;
}

function verifyWrappedShare(token, { now = nowS() } = {}) {
  if (typeof token !== 'string' || token.length > MAX_LEN) return BAD;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || parts[1].length !== SIG_LEN) return BAD;
  const k = key();
  if (!k) return BAD;
  const want = Buffer.from(sign(k, parts[0]));
  const got = Buffer.from(parts[1]);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return BAD;
  let p;
  try { p = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')); } catch (_) { return BAD; }
  if (!p || p.k !== KIND || !Number.isFinite(p.exp) || p.exp < now || !Number.isInteger(p.y)) return BAD;
  const clean = cleanShare({ firstName: p.n, counts: (Array.isArray(p.c) ? p.c : []).map((x) => ({ kind: x && x[0], n: x && x[1] })) });
  return clean ? { ok: true, year: p.y, name: clean.name, counts: clean.counts.map(([kind, n]) => ({ kind, n })) } : BAD;
}

/** The full link, or null when PORTAL_URL, the key or a usable share is missing. */
function wrappedShareUrl(share, year) {
  const base = String(process.env.PORTAL_URL || '').trim().replace(/\/+$/, '');
  const token = base ? signWrappedShare(share, year) : null;
  return token ? `${base}${SHARE_PATH}/${token}` : null;
}

module.exports = { signWrappedShare, verifyWrappedShare, wrappedShareUrl, SHARE_PATH, KINDS };
