'use strict';
/**
 * Every place but the lessons that keeps a recording, a photo or somebody's words: what goes, in which order, and what
 * stays and why. Lessons, with their quiz, form and video pick, are in lessons.js.
 *
 * A file goes before its row lets go of the link; the row itself stays, so counts do not change. Rows are taken oldest
 * first. One that has to wait or fails is stepped over and tried again the next night.
 *
 * The values in `clear` are the only ones the database accepts (seven_day_clear, V1.10.23); a test keeps the two the same.
 */
const { filesOf, linksIn } = require('./files');
const { read, clear } = require('./db');
const { WAIT_DAYS } = require('./setting');

const DAY = 86400000;
const PAGE = 1000;
const MARKING_DAYS = 14;
const NO_TABLE = ['PGRST205', '42P01'];

// A child's recording that is still being marked. After 14 days nobody is marking it any more.
const beingMarked = (r, now) => ['pending', 'scoring'].includes(r.ai_status) && now - Date.parse(r.created_at) < MARKING_DAYS * DAY;

/** files: columns that link to a file. touched: has an updated_at, so a row changed meanwhile is noticed. days: kept longer than the set days. */
const PLACES = [
  { table: 'audio_sessions', files: ['audio_url'], clear: { audio_url: null, transcript: null } },
  { table: 'child_test_blocks', files: ['audio_r2_key', 'audio_r2_keys', 'photo_r2_key'], clear: { audio_r2_key: null, audio_r2_keys: null, photo_r2_key: null, transcript: null },
    touched: true, reads: ['ai_status'], waits: beingMarked },
  { table: 'pic_lp_sessions', files: ['pages'], clear: { pages: [], caption: null, detected: null }, touched: true },
  { table: 'exam_check_sessions', files: ['original_images'], clear: { original_images: [] }, touched: true },
  { table: 'exam_submissions', files: ['image_urls', 'annotated_image_urls', 'thumbnail_urls'], sqlArrays: ['image_urls'], touched: true,
    clear: { image_urls: [], annotated_image_urls: null, thumbnail_urls: null, extracted_text: null, extracted_answers: null } },
  { table: 'image_analysis_requests', files: ['image_url'], clear: { image_url: '', analysis_result: null }, touched: true },
  { table: 'reading_assessments', files: ['audio_url', 'voice_feedback_url'], touched: true,
    clear: { audio_url: null, transcript_text: null, word_timestamps: null, pronunciation_data: null, errors: null, comprehension_answers: null, voice_feedback_url: null } },
  { table: 'attendance_sessions', files: ['audio_url'], clear: { audio_url: null, transcript: null } },
  // A form of a visit without a recording. Every other form goes with its lesson.
  { table: 'observation_field_forms', files: ['photos'], clear: { photos: [] }, touched: true, only: (q) => q.is('coaching_session_id', null) },
  // A dispute's voice note stays as long as the dispute keeps its lesson (lessons.js).
  { table: 'report_disputes', files: ['voice_note_key'], clear: { voice_note_key: null }, days: WAIT_DAYS },
];

/** Words with no file: what was typed to the assistant and what it answered, and voice calls with it. */
const TEXTS = [
  { table: 'conversations', clear: { content: '' } },
  { table: 'lesson_plan_requests', clear: { full_message: null } },
  { table: 'feature_suggestions', clear: { message_context: null } },
  { table: 'calls', clear: { transcript: null, context_snapshot: null } },
];

/** What sounds like a voice, a photo or somebody's words and stays. A whole table, or table.column. */
const KEPT = {
  'has its own clean-up: gone when the visit is done, at the latest after 30 days (coach-voice-note-retention.service.js)': ['coach_visit_requests.voice_note_key'],
  'has its own clean-up, after 365 days (dashboard/lib/insights/purge.js); these pages are not open on production': ['coachip_moments.clip_r2_key'],
  'a message to the team about the app, or about a report': ['coach_feedback', 'report_disputes.reason_text', 'report_disputes.items'],
  'what a supervisor or a coach wrote down about the work': ['supervisor_remarks', 'nietemigrated_observation_answers', 'nietemigrated_school_visits', 'nietemigrated_teacher_visits'],
  'the older app, moved over once: its recordings lie in another bucket and no new ones come': ['nietemigrated_observations.audio_url'],
  'an answer that was marked, or a choice': ['quiz_attempts.answers', 'training_assessment_answers.answer_text', 'niete_lp612_own_plans.answers', 'reading_assessments.parent_message_generated'],
  'our own material, the same for everybody': ['ab_test_variants', 'broadcast_logs', 'calls.voice', 'curriculum_lp_ast', 'exam_question_bank', 'lesson_plans', 'niete_fln_events.clip',
    'quizzes.source_content', 'reading_assessments.passage_image_url', 'story_page_voices', 'story_pages', 'story_questions', 'textbook_pages', 'training_modules', 'training_questions'],
  'nothing writes it, or only tools this deployment does not use': ['ama_messages', 'audio_sessions.voice_summary_url', 'byof_messages', 'byof_plans', 'call_recall_docs', 'hcp_feedback_deliveries',
    'migration_test'],
};

/** PostgREST's words for "something of this row is still there". */
const left = ({ clear: c, sqlArrays = [] }) => Object.entries(c).map(([col, v]) => {
  if (v === null) return `${col}.not.is.null`;
  if (v === '') return `${col}.neq.`;
  return sqlArrays.includes(col) ? `${col}.neq.{}` : `${col}->0.not.is.null`;
}).join(',');

const made = (q, from, until) => {
  const before = q.lt('created_at', new Date(until).toISOString());
  return from == null ? before : before.gte('created_at', new Date(from).toISOString());
};
const oldestFirst = (q) => q.order('created_at').order('id');

/**
 * Goes through a list, oldest first. `one(row)` answers { files } or { why }. A row that went leaves the list by itself,
 * so only the rows that stay are stepped over. A row that comes back although it was cleaned counts as a failure: a list
 * that never gets shorter would go round for ever.
 */
async function walk(page, one, { limit, stop = () => false, dry = false, waits = () => false }) {
  const out = { cleaned: 0, failed: 0, waiting: 0, files: 0, why: {} };
  const seen = new Set(); let stay = 0; let due = 0;
  const miss = (why) => { out.failed += 1; stay += 1; out.why[why] = (out.why[why] || 0) + 1; };
  for (;;) {
    const rows = await page(stay, stay + PAGE - 1);
    if (!rows.length) return dry ? { due, waiting: out.waiting, files: out.files } : out;
    for (const row of rows) {
      if (stop()) return { ...out, stopped: true };
      if (seen.has(row.id)) { out.cleaned -= 1; miss('still_there'); continue; }
      if (waits(row)) { out.waiting += 1; stay += 1; continue; }
      if (!dry && out.cleaned + out.failed >= limit) return { ...out, more: true };
      const got = await one(row);
      if (dry) { due += 1; stay += 1; out.files += got.files; } else if (got.why) miss(got.why); else { seen.add(row.id); out.cleaned += 1; out.files += got.files; }
    }
  }
}

/** One place with files. With `dry` it counts and changes nothing. Throws when the list cannot be read. */
async function cleanPlace(place, { from, until: set, now, limit, stop, dry = false }, { supabase, r2 }) {
  const files = filesOf(r2); const until = place.days ? Math.min(set, now - place.days * DAY) : set;
  const columns = ['id', 'created_at', ...place.files || [], ...place.reads || [], ...(place.touched ? ['updated_at'] : [])].join(',');
  const page = (a, b) => {
    const q = made(supabase.from(place.table).select(columns), from, until).or(left(place));
    return read(oldestFirst(place.only ? place.only(q) : q).range(a, b), place.table);
  };
  const one = async (row) => {
    const links = (place.files || []).flatMap((c) => linksIn(row[c])); const keys = links.map(files.keyOf);
    if (dry) return { files: keys.length };
    if (keys.includes(null)) return { why: 'unknown_file' };
    if (!(await files.remove(keys))) return { why: 'file_not_deleted' };
    return (await clear(supabase, place.table, [row.id], place.clear, place.touched ? row.updated_at : null)) ? { files: keys.length } : { why: 'touched' };
  };
  try {
    return await walk(page, one, { limit, stop, dry, waits: place.waits ? (r) => place.waits(r, now) : undefined });
  } catch (e) {
    if (NO_TABLE.includes(e.code)) return { cleaned: 0, no_table: true };
    throw e;
  }
}

/** One place with words only, a thousand rows at a time. */
async function cleanTexts(place, { from, until, limit, stop = () => false, dry = false }, { supabase }) {
  const list = (...select) => made(supabase.from(place.table).select(...select), from, until).or(left(place));
  const out = { cleaned: 0, failed: 0 };
  try {
    if (dry) return { due: await read(list('id', { count: 'exact', head: true }), place.table) };
    for (;;) {
      if (stop()) return { ...out, stopped: true };
      const rows = await read(oldestFirst(list('id,created_at')).range(0, PAGE - 1), place.table);
      if (!rows.length) return out;
      if (out.cleaned >= limit) return { ...out, more: true };
      const changed = await clear(supabase, place.table, rows.map((r) => r.id), place.clear);
      out.cleaned += changed;
      if (!changed) return { ...out, failed: rows.length };
    }
  } catch (e) {
    if (NO_TABLE.includes(e.code)) return { cleaned: 0, no_table: true };
    throw e;
  }
}

/**
 * Children's readings kept by the quiz challenge (web_quiz_challenge_keep_audio). They lie in a bucket of their own and
 * have no end date, so the challenge's own purge never takes them. The row keeps its marks and loses the link.
 */
async function cleanReadings({ from, until, limit, stop, dry = false }, { supabase, r2, challenge }) {
  const table = 'web_quiz_challenge_runs'; const { isKeptKey, childVoiceBucket, forgetAudioKey } = challenge();
  const page = (a, b) => read(oldestFirst(made(supabase.from(table).select('id,created_at,audio_key:meta->>audio_key'), from, until).not('meta->>audio_key', 'is', null)).range(a, b), table);
  const one = async ({ id, audio_key: key }) => {
    if (dry) return { files: 1 };
    if (!isKeptKey(key)) return { why: 'unknown_file' };
    if (!(await r2.deleteKey(key, { bucket: childVoiceBucket() }))) return { why: 'file_not_deleted' };
    return (await forgetAudioKey(id, key)) ? { files: 1 } : { why: 'touched' };
  };
  try {
    return await walk(page, one, { limit, stop, dry });
  } catch (e) {
    if (NO_TABLE.includes(e.code)) return { cleaned: 0, no_table: true };
    throw e;
  }
}

module.exports = { PLACES, TEXTS, KEPT, cleanPlace, cleanTexts, cleanReadings };
