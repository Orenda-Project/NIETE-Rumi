'use strict';
/**
 * The saved files that hold a voice, a photo or a report quoting a lesson, and how they are deleted.
 *
 * The bucket also holds lesson plans, story pictures and training files, and may be shared with another app. So nothing
 * is deleted because we do not know it: a file goes only if a row of ours links to it, or if it is named after a lesson
 * of ours, and only from the folders below.
 */
const PERSONAL = [
  'classroom_audio/', 'audio/', 'voice_debriefs/', 'reports/', 'images/', 'observe\\d*/', 'observe_debrief_audio/', 'observe-reports/',
  'reflection_questions/', 'reflection_closers/', 'reflection_audio/', 'upload_pieces/', 'report-dispute-notes/', 'child-test/(?!stimulus/)[^/]+/[^/]+/',
].map((folder) => new RegExp(`^${folder}\\S`));
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MAX_LINK = 1000;

/** The month of a date and the next one, as folder names: a repaired copy may be saved a few days after the lesson. */
function months(at) {
  const d = new Date(at);
  return [0, 1].map((n) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)).toISOString().slice(0, 7));
}

/** Every link or key in a column, whatever its shape. The type of a file ({ url, mime: 'image/jpeg' }) is not one. */
function linksIn(v, field = '') {
  if (typeof v === 'string') return v.includes('/') && !/mime|type/i.test(field) ? [v] : [];
  if (!v || typeof v !== 'object') return [];
  return Object.entries(v).flatMap(([k, x]) => linksIn(x, Array.isArray(v) ? field : k));
}

function filesOf(r2) {
  /** The key of a file of ours that a link or a key points to, else null. */
  function keyOf(link) {
    if (typeof link !== 'string' || link.length > MAX_LINK || /\s/.test(link) || !link.includes('/')) return null;
    let key;
    try { key = r2.extractKeyFromUrl(link); } catch (_) { return null; }
    return PERSONAL.some((rx) => rx.test(key)) ? key : null;
  }

  /** True when every one of them is gone. A file that was not there counts as gone. */
  async function remove(keys) {
    let gone = true;
    for (const key of new Set(keys)) if (!(await r2.deleteKey(key))) gone = false;
    return gone;
  }

  /** Files no row links to: a repaired or damaged recording, a report drawn twice, a question read aloud. */
  async function namedAfter({ id, user_id: user, created_at: at }) {
    if (!UUID.test(id || '')) return [];
    const prefixes = [`observe_debrief_audio/${id}/`, `observe-reports/${id}.`];
    if (UUID.test(user || '')) {
      prefixes.push(`reports/${user}/${id}_`, `voice_debriefs/${user}/${id}_`, `images/${user}/${id}-`, `reflection_questions/${user}/${id}_`,
        `reflection_closers/${user}/${id}_`, ...months(at).map((m) => `classroom_audio/${user}/${m}/${id}`));
    }
    return (await Promise.all(prefixes.map((p) => r2.listKeys(p)))).flat();
  }

  /**
   * Recordings sent in the app or kept from WhatsApp that never became a lesson, spoken answers to our questions, and
   * pieces of an upload that was never finished: no row knows them, so age decides. Only files of `ourUsers`, and none of
   * the recordings a lesson still `held`.
   */
  async function withoutARow({ ourUsers, from, until, held }) {
    const found = [];
    for (const folder of ['classroom_audio/', 'reflection_audio/', 'upload_pieces/']) {
      for (const { key, lastModified } of await r2.listObjects(folder)) {
        const [, user, , name] = key.split('/');
        const at = +new Date(lastModified || NaN);
        if (!ourUsers.has(user) || !(at >= from && at < until) || held.has(key)) continue;
        if (folder === 'upload_pieces/' || /^portal_/.test(name || '')) found.push(key);
      }
    }
    return found;
  }

  return { keyOf, remove, namedAfter, withoutARow };
}

module.exports = { filesOf, linksIn };
