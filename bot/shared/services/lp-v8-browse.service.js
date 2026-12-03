// KNOWN DESIGN DEBT (Nov 2026): lesson plans are spread over ~20 tables, one set per product generation
// (K-5 v8/v9, 6-12, GB, legacy). Do NOT add another per-region or per-generation LP table, cache or env
// flag: extend the existing table with the book as the separator, say so in the PR, and ask the operator
// (Hataf) before any new LP table.
// Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
'use strict';
/**
 * The v8 lesson-plan catalogue, in a surface-neutral shape.
 *
 * WHY THIS EXISTS
 * ---------------
 * The WhatsApp Flow and the teacher portal were answering "which
 * lesson plans exist?" from two different corpora:
 *
 *   | Surface | Source                                              |
 *   |---------|-----------------------------------------------------|
 *   | Bot     | data/lp_catalog.json  ∩  niete_lp_assets is_current |
 *   | Portal  | curriculum_lp_ast  +  pre_generated_lps  (direct)   |
 *
 * They are not a superset and a subset — they are unrelated tables. With
 * PORTAL_INCLUDE_CORE_LPS unset on the prod portal service the 2,485
 * curriculum_lp_ast rows were hidden too, so the portal served only the 317
 * pre-generated rows: grade 5 maths showed 0 chapters where the bot showed 8
 * chapters and 87 lessons. A teacher browsing the app and a teacher browsing
 * WhatsApp saw different products.
 *
 * So this module is the ONE place that answers the question, and the portal
 * reaches it over the internal API (see internal-api.routes.js
 * /lp/v8/*) exactly the way it reaches training rules and certificates.
 * The portal holds no LP query logic and touches no LP table.
 *
 * WHY NOT REUSE lp-v8-catalog's build*Items()
 * -------------------------------------------
 * Those return WhatsApp NavigationList rows: titles clipped to 30 CODE POINTS,
 * descriptions to 20, 20 rows per page, each carrying an `on-click-action`
 * data_exchange payload. That is presentation for one surface. Handing it to a
 * browser would cap chapter names at 30 characters and paginate a page that
 * has room for everything — Meta's limits leaking into the web UI.
 *
 * The split: this module owns WHAT EXISTS (catalogue ∩ availability, full
 * untruncated text), each surface owns HOW IT LOOKS. Both read the same
 * catalogue file and the same niete_lp_assets availability set, so they cannot
 * disagree about content — which was the actual bug.
 *
 * AVAILABILITY IS THE MOVING PART
 * -------------------------------
 * The catalogue is static and complete (2,038 K-5 lessons). A lesson is
 * servable iff niete_lp_assets holds an is_current row for it, so a lesson
 * appears the moment its PDF is uploaded — no code change, no deploy. Every
 * function here intersects the two, exactly as the Flow endpoint does.
 */

const V8Catalog = require('./lp-v8-catalog.service');
const V8Delivery = require('./lp-v8-delivery.service');

/*
 * `bookKeys` (bd-97daxo.4): the books her region names, from teacher-books.service via the internal API. Absent
 * or null is today's ICT list — the catalog's own rule (lp-v8-catalog `shelf`), so this surface and the Flow
 * cannot disagree about which books a teacher has.
 */

/** Grades that have at least one servable lesson. */
async function listGrades(bookKeys) {
  const available = await V8Delivery.availableLessonIds();
  const grades = V8Catalog.gradesWithContent(available, bookKeys);
  return grades.map((grade) => ({
    grade,
    subject_count: subjectsFor(grade, available, bookKeys).length,
  }));
}

/** Books for one grade that have at least one servable lesson. */
function subjectsFor(grade, available, bookKeys) {
  const out = [];
  for (const book of V8Catalog.shelf(bookKeys)) {
    if (Number(book.grade) !== Number(grade)) continue;
    const lessons = countAvailable(book, available);
    if (!lessons) continue;
    out.push({
      subject_key: book.subject_key,
      subject: book.subject,
      rtl: !!book.rtl,
      lesson_count: lessons,
    });
  }
  return out.sort(V8Catalog.bySubjectOrder); // same order as the WhatsApp menu (bd-6640j.1.8.8)
}

async function listSubjects(grade, bookKeys) {
  const available = await V8Delivery.availableLessonIds();
  return subjectsFor(grade, available, bookKeys);
}

/**
 * Chapters for one book, with the count of servable lessons in each.
 *
 * Chapters with nothing servable are omitted rather than shown empty — the
 * same rule buildChapterItems applies, so the two surfaces list the same
 * chapters. Titles are FULL here; the Flow clips its own.
 */
async function listChapters(grade, subjectKey, bookKeys) {
  const available = await V8Delivery.availableLessonIds();
  const book = V8Catalog.bookFor(grade, subjectKey, bookKeys);
  if (!book) return [];

  const chapters = [];
  for (const chapter of book.chapters) {
    const lessons = (chapter.lessons || []).filter((l) => available.has(l.lesson_id));
    if (!lessons.length) continue;
    chapters.push({
      chapter_number: chapter.number,
      chapter_title: chapter.title,
      pages_label: chapter.pages_label || null,
      lesson_count: lessons.length,
      // A review chapter (GB 'R1', GB Urdu 101) names itself; the portal shows its title alone.
      ...(chapter.review ? { review: true } : {}),
    });
  }
  // A book with review chapters is listed in its own order: they sit after the unit they review, and 'R1'
  // (or GB Urdu's 101, which comes after chapter 5) would sort to the wrong place or not at all.
  if (book.chapters.some((c) => c.review)) return chapters;
  return chapters.sort((a, b) => a.chapter_number - b.chapter_number);
}

/**
 * Lessons in one chapter.
 *
 * `downloaded` is per-teacher and drives the portal's equivalent of the Flow's
 * ✓/○ tick. It comes from niete_lp_downloads (status='sent'), the same table
 * and the same rule the Flow uses — received in ANY version counts.
 *
 * No pagination: the Flow pages at 20 because Meta caps a NavigationList
 * there. A browser has no such limit and a chapter is a handful of lessons.
 */
async function listLessons(grade, subjectKey, chapterNumber, userId = null, bookKeys = undefined) {
  const [available, downloaded, keys] = await Promise.all([
    V8Delivery.availableLessonIds(),
    userId ? V8Delivery.downloadedLessonIds(userId) : Promise.resolve(new Set()),
    // bd-83qvad.1 — which lessons have an answer key: the app shows Answer key only for these (a failed read: none).
    V8Delivery.availableLessonIds('v8', 'answer_key'),
  ]);

  // bd-mg0vld: sandbox sometimes answered lessons:[] and nothing said which branch emptied it. One line per
  // empty return, naming the branch and the counts, so the next one is a log search, not a guess.
  const empty = (reason, extra = {}) => {
    require('../utils/logger').logWarn('lp.v8.lessons_empty', {
      reason, grade, subjectKey, chapterNumber, userId,
      available: available.size, bookKeys: Array.isArray(bookKeys) ? bookKeys.length : null, ...extra,
    });
    return [];
  };

  const chapter = V8Catalog.chapterFor(grade, subjectKey, chapterNumber, bookKeys);
  if (!chapter) return empty('no_chapter');

  // ch3-10 A/B (bd-5o0ay.10.16): group A never sees a lesson it has no August plan for.
  const LpAb = require('./lp-ab-ch310.service');
  const group = await LpAb.groupFor(userId, { grade: Number(grade), chapter: Number(chapterNumber) });
  const listed = (chapter.lessons || []).filter((l) => available.has(l.lesson_id));
  if (!listed.length) return empty('none_available', { inChapter: (chapter.lessons || []).length });
  const august = await LpAb.augustListable(group, listed.map((l) => l.lesson_id));
  const shown = listed.filter((l) => !august || august.has(l.lesson_id));
  if (!shown.length) return empty('ab_filtered', { group, listed: listed.length });

  return shown
    // A split lesson's two parts share a segment_index; part orders them.
    .sort((a, b) => ((a.segment_index ?? 0) - (b.segment_index ?? 0)) || ((a.part ?? 0) - (b.part ?? 0)))
    .map((l) => ({
      lesson_id: l.lesson_id,
      segment_index: l.segment_index,
      lp_type: l.lp_type,
      day_label: l.day_label || null,
      section: l.section || null,
      topic: l.topic || null,
      pages_label: l.pages_label || null,
      downloaded: downloaded.has(l.lesson_id),
      answer_key: keys.has(l.lesson_id),
    }));
}

/**
 * A signed, time-limited URL for one lesson's PDF (or its answer key).
 *
 * The same two-step the Flow's delivery path uses: the raw R2 endpoint URL
 * 400s for an anonymous fetch, so it MUST be wrapped in getPresignedUrl.
 *
 * Returns null when the lesson has no current asset — a legitimate state
 * ("not rendered yet"), which the caller renders rather than treating as an
 * error. Unknown lesson ids also return null; the portal never invents one.
 */
async function lessonPdfUrl(lessonId, assetKind = 'lesson', userId = null, { reader = null, download = false, paper = false } = {}) {
  const hit = V8Catalog.lessonById(lessonId);
  if (!hit) return null;

  // ch3-10 A/B (bd-5o0ay.10.1): the portal serves the teacher's group, same as WhatsApp.
  // bd-4joiqz — and a leader READING it (`reader: 'leader'`) gets their school's group too: the plan their teachers get.
  // Both groups are read-only lookups by school (no assignment is written); a user with no school gets today's plan.
  const LpAb = require('./lp-ab-ch310.service');
  const group = await LpAb.groupFor(userId, { grade: hit.book.grade, chapter: hit.chapter.number });
  const asset = await LpAb.assetFor({ group, lessonId, assetKind, current: V8Delivery.currentAssetFor });
  if (!asset || !asset.r2_key) return null;

  // v10 coaching test (bd-v0toag.50.1): plan-arm v10 schools open the card; keys never have one.
  const V10Card = require('./lp-v10-card.service');
  const sent = (assetKind !== 'lesson' || group === 'A' ? null
    : await V10Card.servedFor({ userId, lessonId, lesson: asset, channel: 'app', reader })) || asset;

  const { buildR2PublicUrl, getPresignedUrl } = require('../storage/r2');
  // bd-m8zwt1.23.2 — the app's Print: the plan's A4 copy beside it (paperKey) when there is one, else the plan itself.
  if (paper) {
    const key = await paperCopyOr(sent.r2_key);
    return { url: await getPresignedUrl(buildR2PublicUrl(key)), asset_kind: assetKind, version_stamp: asset.version_stamp || null };
  }
  // bd-zrdvmi.70 — the app's Download PDF: signed as an attachment, so the phone SAVES the plan and she can open it
  // with no internet (sheet rows 986, 984). Every other caller: today's bare signing.
  const url = download
    ? await getPresignedUrl(buildR2PublicUrl(sent.r2_key), 3600, { disposition: 'attachment', filename: downloadName(lessonId, assetKind) })
    : await getPresignedUrl(buildR2PublicUrl(sent.r2_key));
  return {
    url,
    asset_kind: assetKind,
    version_stamp: asset.version_stamp || null,
  };
}

/**
 * bd-m8zwt1.23.2 — where a plan's PAPER copy lives: the same R2 key, `.paper.pdf` for `.pdf`. The plan the app shows
 * is cut for a phone (narrow pages, a narrow column on paper); its A4 copy is uploaded beside it, by key, so no table
 * changes and a superseded version keeps its own copy.
 */
function paperKey(r2Key) {
  return String(r2Key).replace(/\.pdf$/i, '') + '.paper.pdf';
}

/** The paper copy's key when it is in R2; the plan's own key when it is not, or when R2 cannot be asked. */
async function paperCopyOr(r2Key) {
  try {
    const { headObject } = require('../storage/r2');
    const head = await headObject(paperKey(r2Key));
    return head && head.exists ? paperKey(r2Key) : r2Key;
  } catch (error) {
    // Print still opens the plan; the failed lookup is a warning, never silent (pre-merge class f).
    require('../utils/logger').logWarn('lp.v8.paper_copy_lookup_failed', { r2Key, error: error && error.message });
    return r2Key;
  }
}

/** bd-zrdvmi.70 — the saved file's name: the lesson id (ASCII, unique), the answer key marked as such. */
function downloadName(lessonId, assetKind) {
  return `${lessonId}${assetKind === 'answer_key' ? '-answer-key' : ''}.pdf`;
}

function countAvailable(book, available) {
  let n = 0;
  for (const chapter of book.chapters || []) {
    for (const lesson of chapter.lessons || []) {
      if (available.has(lesson.lesson_id)) n += 1;
    }
  }
  return n;
}

module.exports = { listGrades, listSubjects, listChapters, listLessons, lessonPdfUrl, paperKey };
