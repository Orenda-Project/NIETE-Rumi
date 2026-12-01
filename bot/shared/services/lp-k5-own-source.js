'use strict';
/**
 * bd-snkn32.4 — where a grades 1–5 "Make my own" starts: the day in the catalogue (its book's grade, subject and
 * LANGUAGE) and the plan she would be served today — the current lesson asset's own slide script, resolved by its
 * exact version (lp-asset-source.store's rule: never "latest"). A day with no current asset or no stored script has
 * nothing to rewrite, so Make my own answers "not found" for it before any row is written.
 *
 * bd-snkn32.12 — a v9/v10 day's stored script is the QUIZ digest (no Opening, no We Do, no I-Do steps), so Make my
 * own reads that version's own authored document (source_url, on R2) in full instead (lp-k5-own-html). A v8 day's
 * stored script is already the full plan and is used as stored. The request check (k5Lesson) never downloads.
 *
 * bd-9ebg86 — a re-print (e.g. the 27 Nov phone pages) can become a day's current version with no stored script of its
 * own. Make my own then starts from the newest older version of that day that has one, instead of answering "not
 * found". This is a Make-my-own rule only: the quiz keeps the store's exact-version rule (a quiz must match the page
 * in her hand; a rewrite starts from the day's plan, which a re-print does not change).
 *
 * Reads only. Dependencies injectable for tests (createK5Source).
 */
const { toK5Script } = require('./lp-k5-own-html');

const isV9 = (src) => src.verified === 'v9_html' || (src.slideScript && src.slideScript.meta && src.slideScript.meta.source === 'v9_html');

const { clampLanguage } = require('../config/ux-strings');
const { dayPages } = require('./lp-k5-own-pages');

function createK5Source(deps) {
  const d = deps;

  /** { lessonId, lang, grade, subject, subjectName, pages? } for a day of the catalogue, or null. */
  function book(lessonId) {
    const hit = lessonId ? d.lessonById(lessonId) : null;
    if (!hit || !hit.book) return null;
    const lpType = hit.lesson && hit.lesson.lp_type;
    if (lpType === 'assessment' || lpType === 'revision') return null; // a worksheet or a revision is not a day plan
    const pages = dayPages(hit.lesson); // bd-snkn32.17 — the day's own book pages, when the catalogue lists them
    return {
      ...(pages ? { pages } : {}),
      lessonId,
      lang: clampLanguage(hit.book.language), // the BOOK's language, through the one clamp
      grade: Number(hit.book.grade),
      subject: hit.book.subject_key,
      subjectName: hit.book.subject,
    };
  }

  /** A stored script that is a day plan: has an I-Do, and a v9/v10 digest has its whole document beside it. */
  function usable(src) {
    const script = src && src.slideScript;
    if (!script || typeof script !== 'object' || !script.iDo) return false;
    return !isV9(src) || Boolean(src.sourceUrl); // the digest alone is not a day plan
  }

  const resolve = (lessonId, a) => d.resolveSlideScript({ lessonId, versionStamp: a.version_stamp, contentHash: a.content_hash });

  /** The current version's script; else (bd-9ebg86) the newest older version's that is usable; else null. */
  async function usableSource(lessonId, current) {
    const src = await resolve(lessonId, current);
    if (usable(src)) return src;
    const history = d.assetHistory ? (await d.assetHistory(lessonId)) || [] : [];
    for (const a of history) {
      if (a.content_hash === current.content_hash && a.version_stamp === current.version_stamp) continue;
      const older = await resolve(lessonId, a); // eslint-disable-line no-await-in-loop
      if (usable(older)) return older;
    }
    return null;
  }

  /** The day's current plan as a slide script, with its book; null when there is none to start from. */
  async function loadK5(lessonId, { full = true } = {}) {
    const b = book(lessonId);
    if (!b) return null;
    const asset = await d.currentAsset(lessonId);
    if (!asset) return null;
    const src = await usableSource(lessonId, asset);
    if (!src) return null;
    let script = src.slideScript;
    if (full && isV9(src)) script = toK5Script(String(await d.readHtml(src.sourceUrl)), { lessonId });
    return { ...b, script };
  }

  /** The request's check: in the catalogue AND a plan stored to rewrite. */
  async function k5Lesson(lessonId) {
    const loaded = await loadK5(lessonId, { full: false });
    if (!loaded) return null;
    const { script: _s, ...rest } = loaded;
    return rest;
  }

  return { loadK5, k5Lesson };
}

let live = null;
const source = () => {
  live = live || createK5Source({
    lessonById: (id) => require('./lp-v8-catalog.service').lessonById(id),
    currentAsset: (id) => require('./lp-v8-delivery.service').currentAssetFor(id, 'lesson'),
    assetHistory: async (id) => { // every stored version of the day's lesson asset, newest first (bd-9ebg86)
      const { data } = await require('../config/supabase').from('niete_lp_assets')
        .select('version_stamp, content_hash, created_at').eq('lesson_id', id).eq('asset_kind', 'lesson')
        .order('created_at', { ascending: false }).limit(20);
      return data || [];
    },
    resolveSlideScript: (key) => require('./quiz/lp-asset-source.store').resolveSlideScript(key),
    readHtml: async (key) => (await require('../storage/r2').downloadFromR2(key)).toString('utf8'),
  });
  return live;
};

module.exports = {
  createK5Source,
  loadK5: (id) => source().loadK5(id),
  k5Lesson: (id) => source().k5Lesson(id),
};
