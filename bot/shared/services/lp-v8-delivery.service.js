// KNOWN DESIGN DEBT (Nov 2026): lesson plans are spread over ~20 tables, one set per product generation
// (K-5 v8/v9, 6-12, GB, legacy). Do NOT add another per-region or per-generation LP table, cache or env
// flag: extend the existing table with the book as the separator, say so in the PR, and ask the operator
// (Hataf) before any new LP table.
// Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
'use strict';
/**
 * Deliver one v8 lesson plan.
 *
 * Mirrors 02_Main Rumi Bot's storybook-delivery.service.js: send, record the
 * attempt (sent OR failed), emit, then schedule the survey only on success.
 *
 * Two failure modes this deployment has already paid for, both guarded:
 *  1. buildR2PublicUrl returns the S3-endpoint URL, which anonymous
 *     GETs reject with HTTP 400 — Meta gets a 400 and the send fails silently.
 *     It MUST be wrapped in getPresignedUrl.
 *  2. a delivery that fails and leaves no row is invisible. Every
 *     attempt is recorded, and the teacher is always told something.
 */

const supabase = require('../config/supabase');
const { pagedRows } = require('../utils/postgrest-paged');
const { buildR2PublicUrl, getPresignedUrl } = require('../storage/r2');
const WhatsAppService = require('./whatsapp.service');
const LpFeedback = require('./lp-feedback.service');
const LPShelfService = require('./lp-shelf.service');
const V8Catalog = require('./lp-v8-catalog.service');
const { resolveUx } = require('../config/ux-strings');
const { logToFile } = require('../utils/logger');
const { recordDeliveryMarker } = require('./lp-delivery-marker.service');
const LpAb = require('./lp-ab-ch310.service');
const Lifecycle = require('./lesson-plan-lifecycle.service');
const AppOpens = require('./quiz/lp-app-opens.store');
const V10Card = require('./lp-v10-card.service');
const ThingToTry = require('./coaching/thing-to-try');
const { isLpV8VoicenoteEnabled } = require('../config/lp-v8-voicenote');
const { pdfOffLink } = require('./lp-pdf-off');

const LP_VARIANT = 'niete_v8_segment';
const { ERROR_CODES } = Lifecycle.LIFECYCLE;

/** `{ request_id }` for a row that names its ask — `{}` when there is no ask row (switch off, or the
 *  lifecycle write failed), so the row is written exactly as before. */
const linkedTo = (requestId) => (requestId ? { request_id: requestId } : {});

const FILENAME_MAX = 64;

/** WhatsApp-safe filename that names the lesson a teacher just asked for. */
function buildFilename({ book, chapter, lesson }) {
  const base = `Grade ${book.grade} ${book.subject} — Ch${chapter.number} ${lesson.day_label} — ${lesson.topic_short || lesson.topic}`
    .replace(/[<>:"/\\|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const room = FILENAME_MAX - 4;                       // ".pdf"
  return `${base.length > room ? base.slice(0, room).trim() : base}.pdf`;
}

// lesson_plans.topic is VARCHAR(200) NOT NULL on the live NIETE database
// (verified 2026-08-16). topic_short is bounded by the 80-cp metadata budget,
// but the `|| lesson.topic` fallback is not: raw corpus topics reach 211 code
// points. Over-long would throw INSIDE the "non-fatal" try, so the teacher
// would get her PDF and silently never get the survey.
const TOPIC_MAX = 200;

function lessonPlanTopic(lesson, lessonId) {
  const raw = String(lesson.topic_short || lesson.topic || lesson.section || lessonId || 'Lesson plan');
  return raw.length <= TOPIC_MAX ? raw : `${raw.slice(0, TOPIC_MAX - 1).trim()}…`;
}

function buildCaption({ book, chapter, lesson }) {
  return `📘 ${lesson.day_label} · ${lesson.row.title}\n${lesson.topic} (${lesson.pages_label})\n`
    + `Grade ${book.grade} ${book.subject} — Ch${chapter.number}: ${chapter.title}`;
}

/**
 * The marking scheme travels as its OWN document, and it must never be mistaken
 * for the pupil paper — it carries every answer. Name and caption both say so.
 */
function buildAnswerKeyFilename({ book, chapter }) {
  const base = `Grade ${book.grade} ${book.subject} — Ch${chapter.number} Answer Key (Teacher)`
    .replace(/[<>:"/\\|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const room = FILENAME_MAX - 4;
  return `${base.length > room ? base.slice(0, room).trim() : base}.pdf`;
}
function buildAnswerKeyCaption({ book, chapter }) {
  return '🔑 Answer key & marking scheme — for you, not for the pupils.\n'
    + `Marks per question and the mistakes to watch for.\n`
    + `Grade ${book.grade} ${book.subject} — Ch${chapter.number}: ${chapter.title}`;
}

// PostgREST caps every response at db-max-rows regardless of the .limit() asked
// for, and returns NO error when it truncates. Measured on this project
// (2026-08-16): limit=5000 on a 118k-row table returns exactly 1000 rows,
// Content-Range 0-999/*. Re-measured 2026-09-07 on BOTH refs: still 1000. The
// corpus is 2,038 lessons — and `niete_lp_assets` holds 1,284 servable rows on
// prod TODAY — so a single .limit(5000) would silently serve part of it and hide
// the rest of the menu.
//
// The loop itself now lives in `bot/shared/utils/postgrest-paged.js`, because
// this was the ONLY correct implementation in the codebase and every read that
// did not know about it was one book away from the same silent truncation
// (bd-oak77.27: the 6-12 subject list, its chapter and segment lists, and both
// endpoint fallbacks). One home, so the next read that needs it finds it.

/**
 * Read a whole id column, paged, into a Set. Never truncates silently.
 */
async function pagedIdSet(label, buildQuery, column = 'lesson_id') {
  const rows = await pagedRows(`LP v8: ${label}`, buildQuery);
  return new Set(rows.map((r) => r[column]));
}

/**
 * Every lesson_id with a current asset — this is what "servable" means.
 * bd-83qvad.1 — `assetKind` 'answer_key': the lessons that have a current answer key (only some do), so the app
 * offers Answer key only where tapping it opens something.
 */
async function availableLessonIds(catalogVersion = 'v8', assetKind = 'lesson') {
  try {
    return await pagedIdSet('availableLessonIds', () => supabase
      .from('niete_lp_assets')
      .select('lesson_id')
      .eq('catalog_version', catalogVersion)
      .eq('asset_kind', assetKind)
      .eq('is_current', true)
      // Windows of an unordered read can overlap and skip rows: sandbox 5-6 Nov served 3,770 of 4,655
      // lessons and hid the rest from the menus (bd-97daxo.18). A fixed order makes the pages disjoint.
      .order('lesson_id')
      .order('id'));
  } catch (err) {
    logToFile('LP v8: availableLessonIds threw', { error: err.message });
    return new Set();
  }
}

/**
 * Lessons this teacher has already received, in ANY version — the ✓ tick on the WhatsApp Flow's
 * lesson list and on the teacher app's (lp-v8-browse). Received = delivered on WhatsApp
 * (niete_lp_downloads 'sent') OR taken in the teacher app, viewer or hand-off (lp-app-opens.store):
 * since the app became where a plan is read, most lessons a teacher has were never sent on WhatsApp.
 * No switch (bd-2wgr3d.22.1). A failed opens read keeps every WhatsApp tick.
 */
async function downloadedLessonIds(userId) {
  if (!userId) return new Set();
  const [sent, opened] = await Promise.all([sentLessonIds(userId), appOpenedLessonIds(userId)]);
  for (const id of opened) sent.add(id);
  return sent;
}

async function sentLessonIds(userId) {
  try {
    return await pagedIdSet('downloadedLessonIds', () => supabase
      .from('niete_lp_downloads')
      .select('lesson_id')
      .eq('user_id', userId)
      .eq('status', 'sent'));
  } catch (err) {
    logToFile('LP v8: downloadedLessonIds threw', { error: err.message });
    return new Set();
  }
}

async function appOpenedLessonIds(userId) {
  try {
    return await AppOpens.viewerOpenedLessonIds(userId);
  } catch (err) {
    logToFile('LP v8: tick app opens read failed — WhatsApp ticks only', { error: err.message }, 'error');
    return new Set();
  }
}

async function currentAssetFor(lessonId, assetKind = 'lesson') {
  const { data } = await supabase
    .from('niete_lp_assets')
    .select('id, lesson_id, asset_kind, r2_key, content_hash, version_stamp, is_current')
    .eq('lesson_id', lessonId)
    .eq('asset_kind', assetKind)
    .eq('is_current', true)
    .maybeSingle();
  return data || null;
}

async function getUser(userId) {
  if (!userId) return null;
  const { data } = await supabase
    .from('users').select('id, phone_number, preferred_language').eq('id', userId).maybeSingle();
  return data || null;
}

async function recordDownload(fields) {
  try {
    // The lifecycle link rides along when there is one; a table that refuses it gets the old row.
    const { request_id: requestId, ...row } = fields || {};
    await Lifecycle.writeWithFallback((extra) => supabase.from('niete_lp_downloads').insert({ ...row, ...extra }),
      requestId ? { request_id: requestId } : {}, { source: LP_VARIANT, table: 'niete_lp_downloads', requestId });
  } catch (err) {
    logToFile('LP v8: download insert failed', { lessonId: fields.lesson_id, error: err.message });
  }
}

/**
 * Deliver one v8 lesson to one teacher.
 * Never throws — the Flow has already returned SUCCESS by the time this runs.
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
/**
 * Send the answer key for an assessment, if one has been rendered and uploaded.
 * Never throws: the worksheet has already gone out by the time this runs, and a
 * missing or failing key must not turn a successful delivery into a failed one.
 */
async function sendAnswerKeyIfAny({ userId, lessonId, phone, book, chapter, context, abGroup = null }) {
  try {
    const key = await LpAb.assetFor({ group: abGroup, lessonId, assetKind: 'answer_key', current: currentAssetFor });
    if (!key || !key.r2_key) {
      // Not rendered yet for this chapter. Silent by design — see caller.
      logToFile('LP v8: no answer key for assessment', { lessonId });
      return;
    }
    const presigned = await getPresignedUrl(buildR2PublicUrl(key.r2_key));
    const resp = await WhatsAppService.sendDocumentByLink(
      phone,
      presigned,
      buildAnswerKeyFilename({ book, chapter }),
      buildAnswerKeyCaption({ book, chapter }),
    );
    await recordDownload({
      ...context,
      user_id: userId,
      asset_id: key.id,
      version_stamp: key.version_stamp,
      content_hash: key.content_hash,
      phone,
      status: resp ? 'sent' : 'failed',
      error_text: resp ? null : 'answer key send returned falsy',
    });
  } catch (err) {
    logToFile('LP v8: answer key send failed (non-fatal)', { userId, lessonId, error: err.message });
  }
}

/**
 * The voice note that rides with the lesson. Returns whether it actually reached her —
 * the survey needs to know, because asking "was the voice note useful?" about a voice note
 * that never arrived is worse than not asking at all.
 *
 * @returns {Promise<boolean>} true only if WhatsApp accepted the voice message
 */
async function sendVoicenoteIfAny({ userId, lessonId, phone, asset }) {
  if (!isLpV8VoicenoteEnabled()) return false;             // feature off (bd-xxejb)
  if (!asset || !asset.r2_key) return false;
  const oggKey = String(asset.r2_key).replace(/\.pdf$/i, '.ogg');
  if (oggKey === asset.r2_key) return false;               // not a .pdf key — nothing to derive
  if (typeof WhatsAppService.sendVoicenoteFromR2Key !== 'function') return false;

  try {
    const sent = await WhatsAppService.sendVoicenoteFromR2Key(phone, oggKey);
    if (!sent) {
      // Silent by design: voicenotes exist for the current corpus version only, and a teacher
      // who gets none should simply get her lesson, not an apology for a thing she never
      // knew was coming. Same stance as the answer key.
      logToFile('LP v8: no voicenote for this lesson version', { userId, lessonId, oggKey });
      return false;
    }
    return true;
  } catch (err) {
    logToFile('LP v8: voicenote send failed (non-fatal)', { userId, lessonId, oggKey, error: err.message });
    return false;
  }
}

/**
 * The lesson_plans row a v8 lesson's feedback survey hangs off (lp_feedback FK-references it).
 * Base-schema columns ONLY — nothing here may depend on a column migration 018 does not itself
 * create, so this insert works on the 10-column schema a fresh clone gets as well as on NIETE's
 * drifted 19-column live table. The v8 detail rides in `content`.
 *
 * ONE writer for both doors: a plan DELIVERED on WhatsApp (deliverV8Lesson) and a plan OPENED in
 * the app (lp-app-open-survey.service, bd-qvevax.2) — the survey stores the same context either
 * way, because the two must never describe a delivery differently. `surface` is written into the
 * `v8` provenance block only for the app door, so a WhatsApp row stays byte-identical to what it
 * was before the second door existed.
 *
 * Never throws; resolves the new row's id, or null.
 *
 * @param {{ userId: string, lessonId: string, hit: {lesson, chapter, book}, asset?: object|null,
 *           voicenoteSent?: boolean, surface?: 'whatsapp'|'app', requestId?: string|null }} p
 *   `requestId` — the ask's lifecycle row (lesson-plan-lifecycle); absent, the row is exactly the old one.
 * @returns {Promise<string|null>}
 */
async function recordLessonPlanRow({
  userId, lessonId, hit, asset = null, voicenoteSent = false, surface = 'whatsapp', requestId = null,
}) {
  const { lesson, chapter, book } = hit;
  try {
    const { data } = await Lifecycle.writeWithFallback((extra) => supabase.from('lesson_plans').insert({
      ...extra,
      user_id: userId,
      topic: lessonPlanTopic(lesson, lessonId),
      grade: String(book.grade),
      subject: book.subject_key,
      type: 'lesson_plan',
      content: {
        // TOP LEVEL: exactly the keys lp-feedback.service.handleFeedbackButton
        // snapshots onto the lp_feedback row. Nesting these only under `v8`
        // would land every v8 feedback row with NULL context — the service
        // being "ported" says nothing about the two agreeing on a shape.
        chapter_number: chapter.number,
        segment_number: lesson.segment_index,
        lp_variant: LP_VARIANT,
        grade: book.grade,
        subject: book.subject_key,
        // Derived from what actually reached her, never assumed (bd-vw0aj). The
        // survey asks a different question when a voice note landed, so a wrong
        // value here asks her about audio she never heard.
        trigger_mode: voicenoteSent ? 'after_voice_note' : 'after_pdf_only',
        // Provenance detail, v8-specific.
        v8: {
          lesson_id: lessonId,
          version_stamp: asset ? asset.version_stamp : null,
          content_hash: asset ? asset.content_hash : null,
          r2_key: asset ? asset.r2_key : null,
          chapter_number: chapter.number,
          segment_index: lesson.segment_index,
          section: lesson.section,
          pages: lesson.pages,
          lp_variant: LP_VARIANT,
          ...(surface === 'app' ? { surface } : {}),
        },
      },
    }).select('id').single(), linkedTo(requestId), { source: LP_VARIANT, table: 'lesson_plans', requestId });
    return (data && data.id) || null;
  } catch (err) {
    logToFile('LP v8: lesson_plans insert failed (non-fatal)', { userId, lessonId, error: err.message });
    return null;
  }
}

async function deliverV8Lesson({ userId, lessonId, correlationId = null }) {
  const hit = V8Catalog.lessonById(lessonId);
  if (!hit) {
    logToFile('LP v8: unknown lesson requested', { userId, lessonId });
    return { ok: false, reason: 'unknown lesson' };
  }
  const { lesson, chapter, book } = hit;
  const askedAt = new Date().toISOString();

  const context = {
    lesson_id: lessonId,
    grade: book.grade,
    subject: book.subject_key,
    chapter_number: chapter.number,
    segment_index: lesson.segment_index,
    correlation_id: correlationId,
  };

  const user = await getUser(userId);
  const phone = user && user.phone_number;
  if (!phone) {
    logToFile('LP v8: no phone for user', { userId, lessonId });
    await recordDownload({ ...context, user_id: userId || null, phone: null, status: 'failed', error_text: 'no phone for user' });
    return { ok: false, reason: 'no phone' };
  }

  // lp_whatsapp_pdf_off: her programme gets the plan in the app, so a tap already in flight gets the app link, not
  // the PDF (no download row, no survey). Not ok when the link could not go, so the Flow lets her next tap through.
  const pdfOff = await pdfOffLink({ userId, phone, language: (user && user.preferred_language) || null, reason: 'lp_v8_tap', plan: `k5:${lessonId}` });
  if (pdfOff.off) return { ok: pdfOff.linked, reason: 'pdf off', appLink: pdfOff.linked };

  // The lifecycle row of this ask, written once it has reached its outcome (soft-fail; null when
  // LP_LIFECYCLE_PATHS is off for this path). The rows written after it name it via linkedTo().
  const recordAsk = (outcome) => Lifecycle.recordOutcome({
    userId,
    phone,
    topic: lessonPlanTopic(lesson, lessonId),
    language: (user && user.preferred_language) || 'en',
    source: LP_VARIANT,
    channel: 'whatsapp',
    grade: book.grade,
    subject: book.subject_key,
    artifactRef: lessonId,
    askedAt,
    correlationId,
    ...outcome,
  });

  // ch3-10 A/B (bd-5o0ay.10.1): group A gets the August v8 PDF; null = not in the test.
  const abGroup = await LpAb.groupFor(userId, { grade: book.grade, chapter: chapter.number });
  const asset = await LpAb.assetFor({ group: abGroup, lessonId, current: currentAssetFor });
  if ((!asset || !asset.r2_key) && abGroup === 'A') {
    // A/B group A with no August plan: silence. None is coming, so "still preparing" would
    // keep her waiting for nothing (Amena, 2 Oct).
    const requestId = await recordAsk({
      status: 'failed', errorCode: ERROR_CODES.NOT_ELIGIBLE, errorMessage: 'ab group A: no August version',
    });
    await recordDownload({ ...context, user_id: userId, phone, status: 'failed', error_text: 'ab group A: no August version', ...linkedTo(requestId) });
    return { ok: false, reason: 'no august version' };
  }
  if (!asset || !asset.r2_key) {
    logToFile('LP v8: no current asset', { userId, lessonId });
    const requestId = await recordAsk({ status: 'failed', errorCode: ERROR_CODES.NO_ASSET, errorMessage: 'no current asset' });
    await recordDownload({ ...context, user_id: userId, phone, status: 'failed', error_text: 'no current asset', ...linkedTo(requestId) });
    await WhatsAppService.sendMessage(phone, resolveUx('lpV8StillPreparing', { user }));
    return { ok: false, reason: 'no current asset' };
  }
  // The plan exists (a rendered catalogue asset): from here on, only the send can fail.
  const generatedAt = new Date().toISOString();

  // Staging feedback round 1: presign + Meta's document fetch take several
  // seconds after the Flow has already closed — tell her it is coming before
  // the silence reads as a failed request. Best-effort: the PDF is the
  // deliverable, so an ack failure must never abort the send.
  try {
    await WhatsAppService.sendMessage(phone, resolveUx('lpV8Preparing', { user }));
  } catch (_) { /* best effort */ }

  // v10 coaching test (bd-v0toag.50.1): plan-arm v10 schools get the card; the download row
  // below stays on `asset`, the v9 plan of record. ch3-8 group A keeps its August plan.
  const sent = (abGroup === 'A' ? null
    : await V10Card.servedFor({ userId, lessonId, lesson: asset, channel: 'whatsapp' })) || asset;

  const filename = buildFilename({ book, chapter, lesson });
  // v10 coaching test (bd-v0toag.8): C and D get the one thing to try under the caption;
  // everyone else, and any failure, gets today's caption unchanged.
  const caption = await ThingToTry.planCaption({
    userId,
    lessonId,
    caption: buildCaption({ book, chapter, lesson }),
    lang: (user && user.preferred_language) || 'en',
  });

  let ok = false;
  let errorText = null;
  try {
    // Presign, always. The raw public URL 400s for Meta.
    const presigned = await getPresignedUrl(buildR2PublicUrl(sent.r2_key));
    const resp = await WhatsAppService.sendDocumentByLink(phone, presigned, filename, caption);
    ok = !!resp;
    if (!ok) errorText = 'sendDocumentByLink returned falsy';
  } catch (err) {
    errorText = err.message;
    logToFile('LP v8: send threw', { userId, lessonId, error: err.message });
  }

  const requestId = await recordAsk(ok
    ? { status: 'completed', generatedAt, deliveredAt: new Date().toISOString() }
    : { status: 'failed', generatedAt, errorCode: ERROR_CODES.DELIVERY_FAILED, errorMessage: errorText });

  await recordDownload({
    ...context,
    user_id: userId,
    asset_id: asset.id,
    version_stamp: asset.version_stamp,
    content_hash: asset.content_hash,
    phone,
    status: ok ? 'sent' : 'failed',
    error_text: errorText,
    ...linkedTo(requestId),
  });

  // ── The coaching ask ──────────────────────────────────────────
  //
  // The first lesson plan a teacher takes in a day books one ask: would they like this
  // lesson recorded and coached. Here, straight after the 'sent' row, because
  // this is the only place that knows WHICH version of WHICH lesson reached them
  // — and only for the lesson itself: `sendAnswerKeyIfAny` below records its own
  // download row and must never book a second ask.
  //
  // Required lazily and wrapped, deliberately. The nudges core lands in its own
  // PR, and a teacher's lesson plan must not depend on a module that may not be
  // there yet. Nothing in this block may cost the teacher the PDF.
  if (ok) {
    try {
      const LpCoachingAsk = require('./nudges/lp-coaching-ask.service');
      await LpCoachingAsk.onLessonDelivered({
        userId,
        lessonId,
        assetId: asset.id,
        versionStamp: asset.version_stamp,
        contentHash: asset.content_hash,
        deliveredAt: new Date().toISOString(),
        assetKind: asset.asset_kind || 'lesson',
      });
    } catch (err) {
      logToFile('LP v8: coaching ask not scheduled (non-fatal)', { userId, lessonId, error: err.message });
    }
    // The topic-end nudge (bd-pw1ccr.4): taking the plan for a topic's last day books "Make my paper".
    // Its own try, so it can never cost the coaching ask or the PDF.
    try {
      await require('./nudges/topic-end-nudge.service').onLessonDelivered({
        userId,
        lessonId,
        deliveredAt: new Date().toISOString(),
        assetKind: asset.asset_kind || 'lesson',
      });
    } catch (err) {
      logToFile('LP v8: topic nudge not scheduled (non-fatal)', { userId, lessonId, error: err.message });
    }
  }

  // bd-wpupy F5: leave a trace of the hand-over in the dialogue itself, so a
  // later "give me this in text form" has a correct antecedent. Grade/chapter
  // only — deliberately no title or content (see the service header). Only on
  // success: a failed send is not something she can refer back to.
  if (ok) {
    await recordDeliveryMarker({
      userId,
      lessonId,
      grade: book && book.grade,
      subject: book && (book.subject || book.subject_key),
      chapterNumber: chapter && chapter.number,
      segmentLabel: lesson && (lesson.day_label || null),
    });
  }

  if (!ok) {
    // Never leave the teacher in silence after a failed delivery.
    try {
      await WhatsAppService.sendMessage(phone, resolveUx('lpV8SendFailed', { user }));
    } catch (_) { /* best effort */ }
    return { ok: false, reason: errorText || 'send failed' };
  }

  // ── The voice note (bd-vw0aj) ─────────────────────────────────────────────
  //
  // Sent AFTER the PDF and never allowed to gate it. The teacher hears ~55s of
  // Sara telling her the heart of this lesson and the slip to watch for.
  //
  // Convention path, exactly as the curriculum_lp_ast corpus already does
  // (pakistan-lp-endpoint.js): the LP's own r2_key with `.ogg`. That binds the
  // audio to THIS content_hash — re-render the lesson and the stale voicenote
  // simply stops being found, which is what we want. A note describing a lesson
  // that changed underneath it is worse than no note.
  //
  // Soft-fail by design: R2 hiccup, missing upload, WhatsApp rejection — all of
  // it is logged and none of it costs her the PDF or the survey.
  // No voice note in either A/B group: v8 never had one, and it would confound the test.
  const voicenoteSent = abGroup ? false : await sendVoicenoteIfAny({ userId, lessonId, phone, asset });

  // ── The marking scheme (bd-52f1x) ─────────────────────────────────────────
  //
  // An assessment worksheet on its own is half a deliverable: the answer key is
  // what carries the mark allocation and the named misconceptions ("Watch for:
  // writes eid with a small letter"). It lives under a DIFFERENT asset_kind, and
  // until this fix nothing ever asked for one — 18 uploaded keys sat on R2 with
  // no code path able to reach them.
  //
  // Deliberately best-effort and deliberately silent when absent: keys exist for
  // only some chapters while the rest are regenerated, and a teacher who gets no
  // key should simply get the worksheet, not an apology for a thing she never
  // knew was coming. It is sent AFTER the worksheet and can never gate it.
  if (lesson.lp_type === 'assessment') {
    await sendAnswerKeyIfAny({ userId, lessonId, phone, book, chapter, lesson, context: { ...context, ...linkedTo(requestId) }, abGroup });
  }

  // A lesson_plans row is what the feedback survey hangs off (lp_feedback
  // FK-references it) — written by recordLessonPlanRow, the one place that knows the shape. It names
  // this ask's lifecycle row (switch on), so the survey's plan leads back to the ask and its logs.
  const lessonPlanId = await recordLessonPlanRow({
    userId, lessonId, hit, asset, voicenoteSent, requestId,
  });

  // ── The shelf entry (bd-njn7u) ────────────────────────────────────────────
  //
  // The record of "what was this teacher recently given", read by LP Q&A when
  // she asks about a lesson later. Keys only, never content: lesson_id +
  // content_hash resolve the voicenote script (R2 .txt) and the lesson's move
  // list fresh at question time, so she is always answered about the precise
  // version she was sent. voicenote_sent is derived from the actual send —
  // context claiming "the voice note you heard" about audio that never arrived
  // would be worse than no context.
  try {
    await LPShelfService.pushToShelf(userId, {
      lesson_id: lessonId,
      grade: book.grade,
      subject: book.subject_key,
      subject_label: book.subject,
      chapter_number: chapter.number,
      chapter_title: chapter.title,
      topic: lesson.topic_short || lesson.topic,
      pages_label: lesson.pages_label,
      r2_key: asset.r2_key,
      content_hash: asset.content_hash,
      version_stamp: asset.version_stamp,
      voicenote_sent: voicenoteSent,
      lesson_plan_id: lessonPlanId,
      delivered_at: new Date().toISOString(),
    });
  } catch (err) {
    logToFile('LP v8: shelf push failed (non-fatal)', { userId, lessonId, error: err.message });
  }

  if (lessonPlanId) {
    try {
      LpFeedback.scheduleFeedbackPrompt({
        lessonPlanId,
        userId,
        phone,
        context: {
          grade: book.grade,
          subject: book.subject_key,
          chapterNumber: chapter.number,
          segmentNumber: lesson.segment_index,
          topic: lesson.topic_short || lesson.topic,
          lpVariant: LP_VARIANT,
          // Same derived value as the lesson_plans row above — the two must agree,
          // or the survey and its stored context describe different deliveries.
          triggerMode: voicenoteSent ? 'after_voice_note' : 'after_pdf_only',
          language: (user && user.preferred_language) || 'en',
          // The lesson's own identity, so a re-delivery inside ten minutes is not surveyed
          // twice (Meta bill cut NL4 / N2-L04). Each delivery has a fresh lessonPlanId.
          lessonKey: lessonId,
        },
      });
    } catch (err) {
      logToFile('LP v8: scheduleFeedbackPrompt threw (non-fatal)', { lessonPlanId, error: err.message });
    }
  }

  return { ok: true };
}

module.exports = {
  deliverV8Lesson,
  recordLessonPlanRow,
  availableLessonIds,
  downloadedLessonIds,
  currentAssetFor,
  buildFilename,
  buildCaption,
  LP_VARIANT,
};
