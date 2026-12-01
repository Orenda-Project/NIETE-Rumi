'use strict';
/**
 * bd-ylyr8f (queue #473) — the editor's half of a teacher's own picture: its switch, storing the
 * upload, and checking that every picture an edit points at is HERS. The picture itself (keys,
 * file types, printing) is question-picture.js.
 *
 * Switch: app_settings assessment_teacher_pictures_enabled. Absent, unreadable or anything but
 * true / "true" is OFF, so nothing changes for anyone until the row is written.
 */
const Picture = require('./question-picture');
const supabase = require('../../config/supabase');

const SWITCH_KEY = 'assessment_teacher_pictures_enabled';
// The phone sends ~150-400 KB after shrinking; 1.5 MB leaves room for a PNG and refuses a raw camera file.
const PICTURE_MAX_BYTES = 1.5 * 1024 * 1024;
const PICTURES_OFF = 'Adding pictures is not available right now.';

async function isEnabled() {
  try {
    const { data, error } = await supabase.from('app_settings').select('value').eq('key', SWITCH_KEY).maybeSingle();
    if (error || !data) return false;
    let value = data.value;
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch (_) { /* keep the raw string */ }
    }
    if (value === true) return true;
    return typeof value === 'string' && value.trim().toLowerCase() === 'true';
  } catch (_) {
    return false;
  }
}

/**
 * Store her picture for a paper she owns. `loadVersion` is the revision service's owner check;
 * `isPattern` says whether the paper is a board pattern (its pictures are the board's own).
 */
async function save({ userId, paperId, buffer, loadVersion, isPattern }) {
  if (!(await isEnabled())) return { code: 'PICTURES_DISABLED' };
  if (!Buffer.isBuffer(buffer) || !buffer.length) return { code: 'NOT_A_PICTURE' };
  if (buffer.length > PICTURE_MAX_BYTES) return { code: 'PICTURE_TOO_BIG' };
  const ext = Picture.sniff(buffer);
  if (!ext) return { code: 'NOT_A_PICTURE' };
  const loaded = await loadVersion({ paperId, userId });
  if (!loaded.paper) return { code: loaded.code };
  if (isPattern(loaded.paper)) return { code: 'PATTERN_NO_EDIT' };
  const r2 = require('../../storage/r2');
  const key = Picture.keyFor({ userId, paperId, ext });
  await r2.uploadBuffer(buffer, key, Picture.MIME[ext]);
  return { key, url: await r2.getPresignedGetUrl(key, 3600) };
}

/** Why a picture in this one edit cannot be used, or null. '' (take it away) is always fine. */
function refusal(edit, userId, enabled) {
  const key = edit && edit.picture;
  if (typeof key !== 'string' || !key) return edit && edit.picture != null && edit.picture !== '' ? Picture.BAD_KEY : null;
  if (!enabled) return PICTURES_OFF;
  return Picture.isOwnKey(key, userId) ? null : Picture.BAD_KEY;
}

/** The refusals in a whole list of changes, shaped the way saveVersion reports errors. */
function changeErrors(changes, userId, enabled) {
  const errors = [];
  for (const e of (changes && changes.edits) || []) {
    const message = refusal(e && e.edit, userId, enabled);
    if (message) errors.push({ id: e.id, message });
  }
  ((changes && changes.added) || []).forEach((a, addedIndex) => {
    const message = refusal(a && a.edit, userId, enabled);
    if (message) errors.push({ addedIndex, message });
  });
  return errors;
}

/** Each item whose question has a picture gets a short-lived link the editor can show. */
async function withLinks(items) {
  const r2 = require('../../storage/r2');
  await Promise.all(items.map(async (item) => {
    const key = item.fields && item.fields.picture;
    if (!key || !Picture.isPictureKey(key)) return;
    try { item.fields.picture_url = await r2.getPresignedGetUrl(key, 3600); } catch (_) { /* shown without a preview */ }
  }));
  return items;
}

module.exports = { SWITCH_KEY, PICTURE_MAX_BYTES, PICTURES_OFF, isEnabled, save, refusal, changeErrors, withLinks };
