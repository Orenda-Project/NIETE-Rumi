/**
 * bd-lfzoz — a teacher's classroom recording, uploaded from the PORTAL.
 *
 * WHY THIS LIVES IN THE BOT
 * -------------------------
 * The portal service cannot run any of this in-process. The queue driver needs
 * aws-sdk v2 and the reflection engine needs supabase-js, axios and openai — all
 * bot/ dependencies the portal never installs, and Node resolves them from the
 * requiring file's directory, so the portal declaring them would not help (see
 * tests/portal/portal-reaches-bot-modules.test.js). The portal asks over the
 * internal API (shared/routes/internal-api.routes.js) and this module does the
 * work with the bot's own code — one job envelope, one reflection engine.
 *
 * WHAT IS DIFFERENT FROM A WHATSAPP RECORDING — AND NOTHING ELSE IS
 * -----------------------------------------------------------------
 *   · The audio is already in R2. audio_url is set at insert and there is no
 *     WhatsApp media id; transcription reads it from R2 (bd-78i2k).
 *   · Consent is the upload itself, so the row starts at 'confirmed'. There is
 *     no Yes/No button to wait on — the same reason observe-capture skips it.
 *   · The lesson plan and classroom photos are collected in the portal, at
 *     upload, instead of by the WhatsApp prompts after transcription. They are
 *     written in the exact shape the WhatsApp path writes them, and
 *     afterTranscription() queues what the WhatsApp taps would have queued.
 *   · Its key is portal_<id>, which is how the pipeline knows (isPortalSession)
 *     to keep the debrief off WhatsApp (operator): the question is generated
 *     silently and the teacher answers it in the portal.
 * Progress messages and the finished report still go to WhatsApp as well.
 *
 * IDENTITY
 * --------
 * Every function takes the userId the PORTAL read from its session. Each one
 * checks that every key and row belongs to that user before touching it.
 */

const crypto = require('crypto');

const PRESIGN_TTL_SECONDS = 15 * 60;

// The WhatsApp path treats a recording under this as a voice note, not a lesson. bd-fgj73x.7: so does the
// portal now — a shorter one is held back before Submit, and one the browser could not measure is closed by
// the transcription job (portal-short-recording.js). The same 15 minutes, from the one config.
const SHORT_RECORDING_SECONDS = require('../../config/classroom-audio.config').CLASSROOM_AUDIO_THRESHOLD;

// MAX_COACHING_PHOTOS in photo-capture-routing.js — the WhatsApp photo step's cap. It is also the cap of the coach's
// portal observation (portal-observe.service imports it), so it stays 3.
const MAX_PHOTOS = 3;

// bd-fmf24g.76 — the teacher app's Digital Coaching takes ten photos (the operator, 12 Oct), its own cap so the two
// paths above keep theirs. The analysis reads every photo it is given (analysis-processor.service.js photo channel),
// one vision call each, so this is also a cost and latency decision: see that block. Keep in step with
// DC_MAX_PHOTOS in portal/src/portal/lib/coachingUpload.ts.
const MAX_DC_PHOTOS = 10;

// bd-r2uzg1.23.3 (queue #274, ICT sheet IAB Experience View 16; the operator 25 Nov: "On the max photos, make them 10") —
// a coach's or principal's portal observation (portal-observe.service) takes ten photos too; the WhatsApp step keeps
// MAX_PHOTOS. Keep in step with OBSERVE_MAX_PHOTOS in portal/src/portal/lib/coachingUpload.ts.
const MAX_OBSERVE_PHOTOS = 10;

/**
 * One entry per thing a teacher can upload. Types are keyed by EXTENSION because
 * browsers disagree on MIME types for the same file (an .m4a is audio/mp4,
 * audio/x-m4a or audio/m4a by vendor); the extension decides, and the MIME type
 * we SIGN is the canonical one, so the PUT must carry exactly it.
 *
 * Trees and caps:
 *   audio        classroom_audio/<uid>/<YYYY-MM>/portal_<id>   — r2.uploadClassroomAudio's tree.
 *                A 45-min lesson is ~40 MB as m4a and ~250 MB as raw wav.
 *   lesson_plan  lesson_plans/<uid>/portal_<id>                — r2.uploadLessonPlanBuffer's tree.
 *                The formats lesson-plan-processor.detectFileType recognises.
 *   photo        images/<uid>/portal_<id>                      — r2.uploadImageWithRetry's tree.
 *   reflection_audio  reflection_audio/<uid>/<YYYY-MM>/portal_<id> — bd-eygg2f: her spoken answer to the
 *                reflection question. Its own tree, NOT classroom_audio: a classroom_audio portal_ key is
 *                what marks a session as portal-started (PORTAL_KEY_RX). A few minutes of speech is <2 MB.
 *   feedback_audio  feedback_audio/<uid>/<YYYY-MM>/portal_<id> — bd-x1tl95: a voice message sent from the app's
 *                "Send feedback" (feedback/app-feedback.service). Not coaching, but the same signer and ownership
 *                check, so it lives here; its own tree so nothing reads it as a reflection.
 *   feedback_photo  feedback_images/<uid>/portal_<id> — the same form's screenshots. Its own tree, NOT images/:
 *                images/ is the coaching photo tree.
 */
const KINDS = Object.freeze({
  audio: {
    types: {
      '.m4a': 'audio/mp4', '.mp4': 'audio/mp4', '.aac': 'audio/aac', '.mp3': 'audio/mpeg',
      // bd-hronni: .oga is Ogg audio by its other name (Ogg Opus/Vorbis), signed like .ogg/.opus.
      '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.amr': 'audio/amr',
      '.3gp': 'audio/3gpp', '.webm': 'audio/webm',
    },
    maxBytes: 300 * 1024 * 1024,
    key: (uid, ym, id, ext) => `classroom_audio/${uid}/${ym}/portal_${id}${ext}`,
    rx: (uid) => new RegExp(`^classroom_audio/${escapeRx(uid)}/\\d{4}-\\d{2}/portal_[A-Za-z0-9-]+(\\.[a-z0-9]+)$`),
  },
  lesson_plan: {
    types: {
      '.pdf': 'application/pdf',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.doc': 'application/msword',
      '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
    },
    maxBytes: 25 * 1024 * 1024,
    key: (uid, ym, id, ext) => `lesson_plans/${uid}/portal_${id}${ext}`,
    rx: (uid) => new RegExp(`^lesson_plans/${escapeRx(uid)}/portal_[A-Za-z0-9-]+(\\.[a-z0-9]+)$`),
  },
  photo: {
    types: { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' },
    maxBytes: 15 * 1024 * 1024,
    key: (uid, ym, id, ext) => `images/${uid}/portal_${id}${ext}`,
    rx: (uid) => new RegExp(`^images/${escapeRx(uid)}/portal_[A-Za-z0-9-]+(\\.[a-z0-9]+)$`),
  },
  reflection_audio: {
    types: {
      '.m4a': 'audio/mp4', '.mp4': 'audio/mp4', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.webm': 'audio/webm',
    },
    maxBytes: 10 * 1024 * 1024,
    key: (uid, ym, id, ext) => `reflection_audio/${uid}/${ym}/portal_${id}${ext}`,
    rx: (uid) => new RegExp(`^reflection_audio/${escapeRx(uid)}/\\d{4}-\\d{2}/portal_[A-Za-z0-9-]+(\\.[a-z0-9]+)$`),
  },
  feedback_audio: {
    types: {
      '.m4a': 'audio/mp4', '.mp4': 'audio/mp4', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.webm': 'audio/webm',
    },
    maxBytes: 10 * 1024 * 1024,
    key: (uid, ym, id, ext) => `feedback_audio/${uid}/${ym}/portal_${id}${ext}`,
    rx: (uid) => new RegExp(`^feedback_audio/${escapeRx(uid)}/\\d{4}-\\d{2}/portal_[A-Za-z0-9-]+(\\.[a-z0-9]+)$`),
  },
  feedback_photo: {
    types: { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' },
    maxBytes: 10 * 1024 * 1024,
    key: (uid, ym, id, ext) => `feedback_images/${uid}/portal_${id}${ext}`,
    rx: (uid) => new RegExp(`^feedback_images/${escapeRx(uid)}/portal_[A-Za-z0-9-]+(\\.[a-z0-9]+)$`),
  },
});

// Kept for callers and tests that speak about audio specifically.
const AUDIO_TYPES = KINDS.audio.types;
const MAX_UPLOAD_BYTES = KINDS.audio.maxBytes;

// THE MARKER. A portal row is recognised by its R2 key, not by a new column.
// coaching_sessions.audio_url has exactly two writers: the insert below, and
// transcription, which REUSES a portal url rather than re-uploading (bd-78i2k).
// WhatsApp's own uploads are keyed <sessionId>_<timestamp>.ext (r2.uploadClassroomAudio),
// so they never match. Measured on sandbox 2026-10-01: 0 of 441 rows with audio
// match this pattern. Reading a column every database already has means no
// migration, and no query anywhere can 400 on a database that lacks one.
const PORTAL_KEY_RX = /\/classroom_audio\/[^/]+\/\d{4}-\d{2}\/portal_[A-Za-z0-9-]+\.[a-z0-9]+$/;

function escapeRx(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isPortalSession(row) {
  if (!row || !row.audio_url) return false;
  return PORTAL_KEY_RX.test(String(row.audio_url).split('?')[0]);
}

/**
 * A coach's /observe observation started in the PORTAL (portal-observe.service).
 * It is followed in the portal end to end, so nothing about it is said to the
 * coach on WhatsApp — the row records what happened and the portal shows it.
 */
function isPortalObservation(row) {
  return !!row && row.observation_type === 'leader_observation' && isPortalSession(row);
}

/**
 * bd-s7c31y — a TEACHER's own recording made in the portal. The portal shows its
 * progress, so its "Step N/5" messages stay off her WhatsApp; the report, the voice
 * note and the buttons still go there. An observation is never one of these.
 */
function isPortalTeacherSession(row) {
  return !!row && !row.observation_type && isPortalSession(row);
}

/**
 * The WhatsApp handlers route any message from a teacher with a session at
 * conducting_conversation into that session as her reflective answer. A portal
 * session's question was never shown on WhatsApp, so it must not capture her
 * chat. Every other row — every WhatsApp session — still does.
 */
function isWhatsAppReflectiveSession(row) {
  return !!row && !isPortalSession(row);
}

function extOf(filename) {
  const m = String(filename || '').toLowerCase().match(/\.[a-z0-9]+$/);
  return m ? m[0] : '';
}

// .jpeg and .jpg are one format; the stored key and lesson_plan_format use jpg,
// which is what detectFileType returns for the same bytes on WhatsApp.
function canonicalExt(ext) {
  return ext === '.jpeg' ? '.jpg' : ext;
}

function yearMonth(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function buildUploadKey(userId, ext, now, id, kind = 'audio') {
  return KINDS[kind].key(userId, yearMonth(now), id, canonicalExt(ext));
}

/** Is `key` an upload of THIS kind that THIS user's portal minted? */
function isOwnPortalKey(userId, key, kind = 'audio') {
  const spec = KINDS[kind];
  if (!userId || !spec) return false;
  const m = String(key || '').match(spec.rx(userId));
  return !!m && Object.prototype.hasOwnProperty.call(spec.types, m[1]);
}

/**
 * Default collaborators, each required only when first used: signing an upload
 * must not load the reflection engine (and its model clients) to do it.
 */
function withDefaults(deps = {}) {
  const lazy = {
    supabase: () => require('../../config/supabase'),
    r2: () => require('../../storage/r2'),
    queue: () => require('./coaching-job-queue.service'),
    reflective: () => require('./reflective-conversation.service'),
    getUserLanguage: () => require('../../utils/language-cache').getUserLanguage,
    transcribe: () => transcribeFromR2,
    library: () => require('./portal-lesson-plan-library.service'),
    log: () => require('../../utils/logger').logToFile,
    now: () => () => new Date(),
    newId: () => () => crypto.randomUUID(),
  };
  const d = {};
  for (const [name, load] of Object.entries(lazy)) {
    Object.defineProperty(d, name, {
      enumerable: true,
      get: () => (deps[name] !== undefined ? deps[name] : load()),
    });
  }
  return d;
}

/**
 * Sign a direct-to-R2 upload for one file.
 * @param {{userId, filename, sizeBytes?, kind?: 'audio'|'lesson_plan'|'photo'}} args
 * @returns {{status:'ok', uploadUrl, key, contentType, expiresIn, maxBytes}
 *         | {status:'invalid', reason:'no_user'|'unknown_kind'|'not_audio'|'wrong_type'|'too_large'}}
 */
async function presignUpload({ userId, filename, sizeBytes, kind = 'audio' }, deps) {
  if (!userId) return { status: 'invalid', reason: 'no_user' };
  const spec = KINDS[kind];
  if (!spec) return { status: 'invalid', reason: 'unknown_kind' };
  const ext = extOf(filename);
  const contentType = spec.types[ext];
  if (!contentType) return { status: 'invalid', reason: kind === 'audio' ? 'not_audio' : 'wrong_type' };
  const size = Number(sizeBytes);
  if (Number.isFinite(size) && size > spec.maxBytes) return { status: 'invalid', reason: 'too_large' };

  const d = withDefaults(deps);
  const key = buildUploadKey(userId, ext, d.now(), d.newId(), kind);
  const uploadUrl = await d.r2.getPresignedUploadUrl(key, contentType, PRESIGN_TTL_SECONDS);
  return {
    status: 'ok', uploadUrl, key, contentType, expiresIn: PRESIGN_TTL_SECONDS, maxBytes: spec.maxBytes,
  };
}

/** HEAD each key; the first one missing or oversized decides the answer. */
async function checkUploaded(d, items) {
  for (const { key, kind } of items) {
    const head = await d.r2.headObject(key);
    if (!head || !head.exists) return { status: 'invalid', reason: 'upload_missing', key };
    if (Number(head.sizeBytes) > KINDS[kind].maxBytes) return { status: 'invalid', reason: 'too_large', key };
    // bd-r2uzg1.23.5 (queue #274, ICT call 6A; sheet HITL 199): a classroom recording that arrived EMPTY (0 bytes) is
    // refused here, so no analysis is queued. On 25 Nov a principal's recording arrived as 0 bytes, the analysis ran and
    // failed three times on its own ("invalid audio file"), and her screen said "Upload the recording again".
    if (kind === 'audio' && head.sizeBytes != null && Number(head.sizeBytes) === 0) {
      return { status: 'invalid', reason: 'recording_empty', key };
    }
  }
  return null;
}

/**
 * bd-5rz1v — a lesson plan picked from the library instead of uploaded:
 *   { assetId }          one of her recent plans (an asset she downloaded)
 *   { lessonId }         a grades 1-5 lesson from the catalogue
 *   { segmentId, lang }  a grades 6-12 lesson, in the language she browsed it in
 * Exactly one shape, every value a non-empty string. Anything else is refused
 * rather than guessed at.
 */
function libraryPick(lessonPlan) {
  if (lessonPlan == null) return { pick: null };
  if (typeof lessonPlan !== 'object' || Array.isArray(lessonPlan)) return { bad: true };
  const str = (v) => typeof v === 'string' && v.trim() !== '';
  const keys = Object.keys(lessonPlan).filter((k) => lessonPlan[k] !== undefined);
  const only = (...want) => keys.length === want.length && want.every((k) => str(lessonPlan[k]));
  if (only('assetId')) return { pick: { assetId: lessonPlan.assetId } };
  if (only('lessonId')) return { pick: { lessonId: lessonPlan.lessonId } };
  if (only('segmentId', 'lang') && ['en', 'ur'].includes(lessonPlan.lang)) {
    return { pick: { segmentId: lessonPlan.segmentId, lang: lessonPlan.lang } };
  }
  // bd-4b0l9b.1 — an FLN plan, already resolved to its text by the portal (the bot does not hold that corpus).
  if (only('flnId', 'text') && /^\d{1,9}$/.test(lessonPlan.flnId) && lessonPlan.text.length <= 20000) {
    return { pick: { flnId: lessonPlan.flnId, text: lessonPlan.text } };
  }
  return { bad: true };
}

/**
 * bd-fmf24g.9 — the class she picked in the teacher app, kept as the row's
 * conversation_state.teacher_class and read by subject-resolution as tier 0.
 * { grade 1-12, subject, subjectKey? } → { grade, subject, subject_key?, picked_at }.
 * Only the named fields are kept. Anything else is DROPPED, never refused: the
 * recording is the valuable part, and a bad pick just leaves her lesson on the
 * plan signals it had before (the drop is logged at warn).
 */
const MAX_CLASS_TEXT = 64;
function classPick(raw, pickedAt) {
  if (raw == null) return { pick: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { bad: 'not an object' };
  const grade = typeof raw.grade === 'string' && /^\d{1,2}$/.test(raw.grade.trim()) ? Number(raw.grade) : raw.grade;
  if (!Number.isInteger(grade) || grade < 1 || grade > 12) return { bad: 'grade out of range' };
  const text = (v) => (typeof v === 'string' ? v.trim() : '');
  const subject = text(raw.subject);
  if (!subject || subject.length > MAX_CLASS_TEXT) return { bad: 'subject missing or too long' };
  const key = text(raw.subjectKey);
  const out = { grade, subject, ...(key && key.length <= MAX_CLASS_TEXT ? { subject_key: key } : {}), picked_at: pickedAt };
  return { pick: out };
}

function liveForLesson(raw, pick) {
  const { record, bad } = require('./live-moves/live-record').liveRecord(raw);
  if (bad) return { bad };
  if (record && pick && pick.lessonId && pick.lessonId !== record.lessonId) return { bad: 'different lesson' };
  return { record };
}

/**
 * Turn an uploaded recording (and optional lesson plan / photos) into a
 * coaching session and start the pipeline.
 * @param {{userId, key, lessonPlanKey?, lessonPlan?, photoKeys?: string[], teacherClass?: {grade, subject, subjectKey?}}} args
 *   lessonPlanKey — a plan she uploaded; lessonPlan — one she picked (libraryPick).
 *   liveMoves (bd-v0toag.31) — what the live screen saw; stored as analysis_data.live_moves (see live-record).
 *   saveForLater (bd-bmc9a0.2, ICT IAB row 31) — she tapped "Save recording" to come back later for the reflection and
 *   feedback: the session starts exactly as Submit's does, and conversation_state.saved_for_later_at says she saved it.
 *   Only a real `true` counts.
 * @returns {{status:'ok', coachingSessionId}
 *         | {status:'in_progress', coachingSessionId}
 *         | {status:'already_sent', coachingSessionId}
 *         | {status:'invalid', reason}
 *         | {status:'queue_failed', coachingSessionId}}
 */
async function startPortalSession({ userId, key, lessonPlanKey = null, lessonPlan: picked = null, photoKeys = [], teacherClass = null, liveMoves = null, saveForLater = false }, deps) {
  const photos = Array.isArray(photoKeys) ? photoKeys.filter(Boolean) : [];

  // Every key must be this teacher's own, of the right kind — checked before
  // anything is read or written.
  if (!isOwnPortalKey(userId, key, 'audio')) return { status: 'invalid', reason: 'not_your_upload' };
  if (lessonPlanKey && !isOwnPortalKey(userId, lessonPlanKey, 'lesson_plan')) {
    return { status: 'invalid', reason: 'not_your_upload' };
  }
  if (photos.length > MAX_DC_PHOTOS) return { status: 'invalid', reason: 'too_many_photos' };
  if (photos.some((k) => !isOwnPortalKey(userId, k, 'photo'))) return { status: 'invalid', reason: 'not_your_upload' };
  const { pick, bad } = libraryPick(picked);
  if (bad) return { status: 'invalid', reason: 'bad_lesson_plan' };
  if (pick && lessonPlanKey) return { status: 'invalid', reason: 'two_lesson_plans' };

  const d = withDefaults(deps);

  // bd-c5reix — a recording that is already a live or completed session of hers (a saved WhatsApp recording sent
  // twice, or a retried start) is never a second one: that session is named instead. One that ended without analysis
  // (failed / cancelled / abandoned) does not hold it: she may send it again. Matched on audio_url exactly as the
  // insert below writes it (buildR2PublicUrl).
  const { data: holding } = await d.supabase
    .from('coaching_sessions')
    .select('id, status')
    .eq('user_id', userId)
    .eq('audio_url', d.r2.buildR2PublicUrl(key));
  const holder = Array.isArray(holding) ? holding.find((r) => r && !['failed', 'cancelled', 'abandoned'].includes(r.status)) : null;
  if (holder) return { status: 'already_sent', coachingSessionId: holder.id };

  const missing = await checkUploaded(d, [
    { key, kind: 'audio' },
    ...(lessonPlanKey ? [{ key: lessonPlanKey, kind: 'lesson_plan' }] : []),
    ...photos.map((k) => ({ key: k, kind: 'photo' })),
  ]);
  if (missing) return missing;

  // The same rule the WhatsApp classroom-audio branch applies: while one of her
  // recordings is mid-analysis, a second one is deferred, not started in
  // parallel — but a stale one can never trap her.
  const { shouldDeferNewClassroomAudio } = require('./coaching-inflight-guard');
  const { data: latest } = await d.supabase
    .from('coaching_sessions')
    .select('id, status, created_at, updated_at, observation_type')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (shouldDeferNewClassroomAudio(latest, d.now().getTime())) {
    return { status: 'in_progress', coachingSessionId: latest.id };
  }

  const { data: user } = await d.supabase
    .from('users').select('id, phone_number').eq('id', userId).single();
  if (!user) return { status: 'invalid', reason: 'no_user' };

  // A library pick is resolved BEFORE anything is created, so a plan that does
  // not exist — or a 6-12 lesson not written yet — is an answer she can act on
  // (pick another, or photograph hers), never a session analysed without it.
  let libraryAsset = null;
  let libraryPdfKey = null;
  if (pick && pick.flnId) {
    // bd-4b0l9b.1 — nothing to look up: the text came with the pick.
  } else if (pick && pick.segmentId) {
    const render = await d.library.readyRender(pick);
    if (!render) return { status: 'invalid', reason: 'plan_not_ready' };
    libraryPdfKey = render.r2Key;
  } else if (pick) {
    libraryAsset = await d.library.resolveAsset({ userId, ...pick });
    if (!libraryAsset) return { status: 'invalid', reason: 'plan_not_found' };
  }

  const startedAt = d.now().toISOString();

  // bd-fmf24g.9: the class she picked in the app. Invalid → dropped with a warn (see classPick).
  const { pick: classChoice, bad: classBad } = classPick(teacherClass, startedAt);
  if (classBad) {
    d.log('⚠️ Portal coaching: teacher class pick dropped — recording starts without it', { userId, reason: classBad }, 'warn');
  }

  // bd-v0toag.31: what the live screen saw. Invalid, or for another lesson than her pick → dropped with a warn.
  const live = liveForLesson(liveMoves, pick);
  if (live.bad) {
    d.log('⚠️ Portal coaching: live moves record dropped — recording starts without it', { userId, reason: live.bad }, 'warn');
  }

  // The lesson plan, written field for field as lesson-plan-processor writes
  // it — handleLessonPlanUpload for a plan, the "No" tap for none. A written
  // 6-12 lesson is a PDF in R2, so it is that upload too. A linked library
  // asset starts as "none" here: the linker writes the link below, exactly as
  // it does for a WhatsApp list tap.
  const planKey = lessonPlanKey || libraryPdfKey;
  // bd-4b0l9b.1 — an FLN plan is text, written as lesson-plan-processor writes a pasted plan.
  const flnText = !planKey && pick && pick.flnId ? pick.text : null;
  const lessonPlan = flnText
    ? {
      has_lesson_plan: true,
      lesson_plan_text: flnText,
      lesson_plan_format: 'text',
      lesson_plan_link_method: 'pasted',
      lesson_plan_extraction_status: 'pending',
      lesson_plan_extraction_error: null,
    }
    : planKey
    ? {
      has_lesson_plan: true,
      lesson_plan_url: d.r2.buildR2PublicUrl(planKey),
      lesson_plan_r2_key: planKey,
      lesson_plan_format: extOf(planKey).slice(1),
      lesson_plan_extraction_status: 'pending',
      lesson_plan_extraction_error: null,
    }
    : { has_lesson_plan: false, lesson_plan_link_method: 'none' };

  // Photos in the record shape appendClassroomPhoto writes, on the column AND
  // its conversation_state mirror, as capture.service's mergedPhotoUpdate does.
  const classroomPhotos = photos.map((k) => ({ url: d.r2.buildR2PublicUrl(k), uploaded_at: startedAt }));

  const { data: session, error } = await d.supabase
    .from('coaching_sessions')
    .insert({
      user_id: userId,
      session_id: null,             // no chat session — she never messaged for this one
      audio_id: null,               // no WhatsApp media id; the audio is in R2
      audio_url: d.r2.buildR2PublicUrl(key),
      // audio_duration_seconds is left null: transcription measures it with
      // ffprobe (the backfill beside updateData), rather than trusting a
      // number the browser reported.
      status: 'confirmed',          // consent is the upload; no Yes/No step
      confirmed_at: startedAt,
      ...lessonPlan,
      ...(classroomPhotos.length ? { classroom_photos: classroomPhotos } : {}),
      ...(live.record ? { analysis_data: { live_moves: live.record } } : {}),
      conversation_state: {
        current_state: 'TRANSCRIBING',
        questions_answered: 0,
        questions: [],
        skipped: false,
        started_at: startedAt,
        last_interaction: startedAt,
        ...(classroomPhotos.length ? { classroom_photos: classroomPhotos } : {}),
        ...(classChoice ? { teacher_class: classChoice } : {}),
        ...(saveForLater === true ? { saved_for_later_at: startedAt } : {}),
      },
      created_at: startedAt,
    })
    .select()
    .single();
  if (error || !session) throw new Error(`portal coaching insert failed: ${error && error.message}`);

  // Linked before transcription is queued, so afterTranscription reads the
  // link. A linker failure degrades to "no plan", as the WhatsApp list does:
  // the recording is still analysed, never stranded.
  if (libraryAsset) {
    try {
      await d.library.link(session.id, libraryAsset.assetId);
    } catch (linkError) {
      d.log('❌ Portal coaching: library plan could not be linked — analysing without it', {
        coachingSessionId: session.id, assetId: libraryAsset.assetId, error: linkError && linkError.message,
      }, 'error');
    }
  }

  try {
    // `from` is her WhatsApp number: progress messages and the finished report
    // still reach her chat. The debrief does not (isPortalSession).
    await d.queue.queueTranscription(session.id, { from: user.phone_number });
  } catch (queueError) {
    // Loudly, and never leave a row parked at 'confirmed' — no sweep owns that
    // status, so it would sit there forever with the teacher told "analysing".
    await d.supabase
      .from('coaching_sessions')
      .update({ status: 'failed', failed_step: 'queue', error_message: String(queueError.message || queueError) })
      .eq('id', session.id);
    return { status: 'queue_failed', coachingSessionId: session.id };
  }

  return { status: 'ok', coachingSessionId: session.id };
}

/**
 * What a portal row does where a WhatsApp row would send the photo prompt.
 *
 * The photo and lesson plan were collected at upload, so there is nothing to
 * ask. This queues exactly what the WhatsApp taps queue — a plan:
 * extraction THEN analysis (handleLessonPlanUpload + handleLessonPlanResponse;
 * both jobs share the session's FIFO group, so the plan is extracted before
 * analysis reads it); no plan: analysis alone (the "No" tap).
 *
 * @param {object} session  coaching_sessions row
 * @param {string} coachingSessionId
 * @param {string} from     her WhatsApp number
 */
async function afterTranscription(session, coachingSessionId, from, deps) {
  const d = withDefaults(deps);
  if (session && session.has_lesson_plan && session.lesson_plan_r2_key) {
    await d.queue.queueLessonPlanExtraction(coachingSessionId, {
      r2Key: session.lesson_plan_r2_key,
      fileType: session.lesson_plan_format,
      userId: session.user_id,
    });
    await d.queue.queueAnalysis(coachingSessionId, { from, lpUploaded: true });
    return { action: 'lesson_plan_then_analysis' };
  }
  // bd-4b0l9b.1 — a text plan (an FLN pick): extracted as a pasted plan, then analysed against it.
  if (session && session.has_lesson_plan && session.lesson_plan_format === 'text' && session.lesson_plan_text) {
    await d.queue.queueLessonPlanExtraction(coachingSessionId, {
      pastedText: session.lesson_plan_text,
      fileType: 'text',
      userId: session.user_id,
    });
    await d.queue.queueAnalysis(coachingSessionId, { from, lpUploaded: true });
    return { action: 'lesson_plan_then_analysis' };
  }
  await d.queue.queueAnalysis(coachingSessionId, { from });
  return { action: 'analysis' };
}

/**
 * Record the teacher's answer to her reflective question, through the SAME
 * engine the WhatsApp debrief uses, with nothing sent to WhatsApp.
 * @returns {{status:'ok', done, acknowledgement, ...}
 *         | {status:'not_found'|'not_ready'|'invalid'}}
 */
async function submitReflection({ userId, coachingSessionId, answer, audioKey }, deps) {
  const typed = String(answer == null ? '' : answer).trim();
  const key = typed ? '' : String(audioKey == null ? '' : audioKey).trim();
  if (!typed && !key) return { status: 'invalid', reason: 'empty_answer' };
  const d = withDefaults(deps);

  const { data: row } = await d.supabase
    .from('coaching_sessions')
    .select('id, user_id, audio_url, status')
    .eq('id', coachingSessionId)
    .maybeSingle();
  // One answer for "not hers", "not a portal session" and "does not exist", so
  // the endpoint cannot be used to probe which session ids are real.
  if (!row || row.user_id !== userId || !isPortalSession(row)) return { status: 'not_found' };
  if (row.status !== 'conducting_conversation') return { status: 'not_ready', sessionStatus: row.status };

  const { data: user } = await d.supabase
    .from('users').select('id, phone_number').eq('id', userId).single();
  // Same language the WhatsApp text path passes: her current language.
  const language = await d.getUserLanguage(userId);

  // bd-eygg2f — a spoken answer: her own upload, in R2, transcribed with the same language-aware ASR a
  // WhatsApp voice reply gets; the transcript then takes the typed answer's path, marked 'voice'.
  let text = typed;
  let format = 'text';
  let answerLanguage = language;
  if (key) {
    if (!isOwnPortalKey(userId, key, 'reflection_audio')) return { status: 'invalid', reason: 'not_own_upload' };
    const missing = await checkUploaded(d, [{ key, kind: 'reflection_audio' }]);
    if (missing) return missing;
    const heard = await d.transcribe(key, language);
    // bd-ma9jiy.5: a file with no audio frame (a WebM header alone — 29 November uploads, 110 bytes) is not sent to the
    // transcribers; she is told nothing was recorded.
    if (heard && heard.noAudio) return { status: 'invalid', reason: 'no_audio' };
    text = String((heard && heard.text) || '').trim();
    if (!text) return { status: 'invalid', reason: 'empty_transcript' };
    format = 'voice';
    answerLanguage = (heard && heard.language) || language;
  }

  const result = await d.reflective.handleReflectiveResponse(
    coachingSessionId, user && user.phone_number, text, format, answerLanguage, { silent: true },
  );
  return { status: 'ok', ...(result || {}) };
}

/**
 * bd-eygg2f — download her reflection recording from R2 to a private temp file and transcribe it with
 * AudioService.transcribeWithLanguagePreference, exactly as voice-message.handler does a WhatsApp voice
 * reply. Soniox takes webm/ogg/m4a as they are. Required lazily: signing an upload must not load ASR.
 */
/**
 * bd-ma9jiy.5 (queue #262; prod 24-26 Nov) — does this file hold any audio at all? A WebM with no Cluster element is a
 * header and nothing else: what a MediaRecorder hands over when it is stopped before its first audio frame. Soniox v5,
 * Soniox v4 and Whisper all refuse one as "invalid audio file / may be corrupt" (29 November reflection uploads from 17
 * teachers were exactly 110 bytes). Another container: under 1 KB is no speech.
 */
function audioHasFrames(buffer, ext) {
  if (!buffer || !buffer.length) return false;
  const e = String(ext || '').toLowerCase();
  if (e === '.webm' || e === '.weba' || e === '') return buffer.indexOf(Buffer.from([0x1f, 0x43, 0xb6, 0x75])) >= 0;
  return buffer.length >= 1024;
}

async function transcribeFromR2(key, language) {
  const fs = require('fs');
  const { TEMP_DIR } = require('../../utils/constants');
  const { privateTempPath, removePrivateTemp } = require('../../utils/private-temp');
  const AudioService = require('../audio.service');
  const { downloadFromR2 } = require('../../storage/r2');
  const buffer = await downloadFromR2(key);
  if (!audioHasFrames(buffer, extOf(key))) {
    try { require('../../utils/logger').logToFile('reflection.no_audio', { bytes: buffer ? buffer.length : 0, ext: extOf(key) || null }, 'warn'); } catch { /* logging only */ }
    return { text: '', language, noAudio: true, bytes: buffer ? buffer.length : 0 };
  }
  const tmp = privateTempPath(TEMP_DIR, `reflection${extOf(key) || '.webm'}`, 'voice-');
  try {
    fs.writeFileSync(tmp.filePath, buffer);
    return await AudioService.transcribeWithLanguagePreference(tmp.filePath, language);
  } finally {
    removePrivateTemp(tmp);
  }
}

/**
 * bd-5rz1v — her recent plans, from the source the WhatsApp "Recent Lesson
 * Plans" list reads (niete_lp_downloads via getRecentFidelityLps), in the
 * portal's shape. Picking one sends { assetId } back to startPortalSession.
 */
async function recentLessonPlans({ userId }, deps) {
  if (!userId) return { status: 'invalid', reason: 'no_user' };
  const d = withDefaults(deps);
  const rows = await d.library.recent(userId);
  return {
    status: 'ok',
    plans: (rows || []).map((r) => ({
      assetId: r.asset_id,
      lessonId: r.lesson_id,
      topic: r.topic || null,
      grade: r.grade != null ? r.grade : null,
      subject: r.subject || null,
      chapterNumber: r.chapter_number != null ? r.chapter_number : null,
      dayLabel: r.day_label || null,
      pagesLabel: r.pages_label || null,
      downloadedAt: r.created_at || null,
    })),
  };
}

module.exports = {
  KINDS,
  PORTAL_KEY_RX,
  AUDIO_TYPES,
  MAX_UPLOAD_BYTES,
  MAX_PHOTOS,
  MAX_DC_PHOTOS,
  MAX_OBSERVE_PHOTOS,
  SHORT_RECORDING_SECONDS,
  PRESIGN_TTL_SECONDS,
  isPortalSession,
  isPortalObservation,
  isPortalTeacherSession,
  isWhatsAppReflectiveSession,
  isOwnPortalKey,
  buildUploadKey,
  // bd-5rz1v.6: a coach's portal observation checks its uploads and plan the same way.
  libraryPick,
  checkUploaded,
  extOf,
  presignUpload,
  startPortalSession,
  afterTranscription,
  submitReflection,
  // bd-x1tl95: the app's Send feedback transcribes its voice message the same way.
  transcribeFromR2,
  // bd-ma9jiy.5: a file with no audio frame is never transcribed.
  audioHasFrames,
  recentLessonPlans,
};
