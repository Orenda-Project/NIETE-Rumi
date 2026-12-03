'use strict';
/**
 * bd-ylyr8f (queue #473) — a teacher's own picture on a question.
 *
 * ICT feedback sheet, Assessment Generator rows 19 (Javeria Nayyab: a picture-description question
 * printed with no picture, and no way to add one) and 27 (Rabia Javed, point 1: pictures and
 * diagrams to label in Science papers). Amena, 1 Dec: "a teacher can add her own picture to a question".
 *
 * The question stores only where the picture lives: `picture: { key }`, a key under
 * assessment-pictures/<her user id>/<paper id>/. The phone shrinks the photo before it is sent;
 * the bot checks the bytes really are a picture and stores them in R2. When a paper is printed,
 * embed() hands the printer a COPY of the tree with each picture's bytes laid in as a data URI
 * (the headless browser that prints has no network to fetch from), so the paper saved in the
 * database never carries a photo.
 */
const crypto = require('crypto');

const PREFIX = 'assessment-pictures/';
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
// One path segment: letters, digits, '-' and '_' only, so a key can never climb out of her folder.
const SEG = '[A-Za-z0-9_-]+';
const KEY_RE = new RegExp(`^assessment-pictures/(${SEG})/${SEG}/${SEG}\\.(jpg|png|webp)$`);
const SRC_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;

const BAD_KEY = 'That picture could not be found. Please add it again.';
const fail = (message) => { throw Object.assign(new Error(message), { code: 'EDIT_REJECTED' }); };

/** 'jpg' | 'png' | 'webp' read off the file's first bytes, or null. The name and the header say nothing. */
function sniff(buffer) {
  const b = Buffer.isBuffer(buffer) ? buffer : null;
  if (!b || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.slice(0, 4).toString('latin1') === 'RIFF' && b.slice(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

function keyFor({ userId, paperId, ext }) {
  return `${PREFIX}${userId}/${paperId}/${crypto.randomUUID()}.${ext}`;
}

const isPictureKey = (key) => typeof key === 'string' && KEY_RE.test(key);

/** True only for a well-formed key in HER folder. */
function isOwnKey(key, userId) {
  const m = typeof key === 'string' ? key.match(KEY_RE) : null;
  return !!m && m[1] === String(userId);
}

/**
 * Sets (a key) or takes away ('' / null) the question's picture. Mutates and returns `q`.
 * Whose picture it is, is the editor service's check: it knows who is asking.
 */
function applyTo(q, value) {
  if (value === null || value === '') { delete q.picture; return q; }
  if (!isPictureKey(value)) fail(BAD_KEY);
  q.picture = { key: value };
  return q;
}

/** Every picture key a list of changes points at (edits and added questions), in order. */
function keysIn(changes) {
  const out = [];
  const take = (edit) => { if (edit && typeof edit.picture === 'string' && edit.picture) out.push(edit.picture); };
  for (const e of (changes && changes.edits) || []) take(e && e.edit);
  for (const a of (changes && changes.added) || []) take(a && a.edit);
  return out;
}

/** Each question object in the tree that carries a picture (walks any depth: types, sub-types). */
function _withPictures(node, found = []) {
  if (Array.isArray(node)) node.forEach((n) => _withPictures(n, found));
  else if (node && typeof node === 'object') {
    if (node.picture && typeof node.picture === 'object' && isPictureKey(node.picture.key)) found.push(node);
    for (const [k, v] of Object.entries(node)) if (k !== 'picture') _withPictures(v, found);
  }
  return found;
}

/**
 * A copy of the tree with each picture's bytes laid in as picture.src. A picture that cannot be
 * fetched, or is not a picture, prints nothing: the question still prints. The input is untouched.
 */
async function embed(tree, { download } = {}) {
  if (!_withPictures(tree).length) return tree;
  const copy = JSON.parse(JSON.stringify(tree));
  const get = download || ((key) => require('../../storage/r2').downloadFromR2(key));
  await Promise.all(_withPictures(copy).map(async (q) => {
    try {
      const bytes = await get(q.picture.key);
      const ext = sniff(bytes);
      if (ext) q.picture.src = `data:${MIME[ext]};base64,${bytes.toString('base64')}`;
    } catch (_) { /* printed without it */ }
  }));
  return copy;
}

const SIZES = {
  // Big enough to label parts on, small enough to leave room for the answer on the page.
  paper: 'display:block;margin:6px auto;max-width:120mm;max-height:80mm;width:auto;height:auto;border:1px solid #999',
  // The key only needs to say which picture an answer is for.
  key: 'display:block;margin:2px 0 4px;max-width:50mm;max-height:35mm;width:auto;height:auto;border:1px solid #ccc',
};

/** The picture's HTML for the paper ('paper') or the answer key ('key'); '' when there is none to print. */
function html(question, where = 'paper') {
  const src = question && question.picture && question.picture.src;
  if (typeof src !== 'string' || !SRC_RE.test(src)) return '';
  return `<div class="qpic" style="break-inside:avoid;page-break-inside:avoid;text-align:center">`
    + `<img alt="" src="${src}" style="${SIZES[where] || SIZES.paper}"></div>`;
}

module.exports = { PREFIX, MIME, BAD_KEY, sniff, keyFor, isPictureKey, isOwnKey, applyTo, keysIn, embed, html };
