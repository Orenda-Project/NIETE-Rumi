'use strict';
/**
 * The seven-day clean-up of lessons: one lesson with everything made from it, in one go and while its text is still
 * there, because that text is how the report's own sentences that repeat it are found (words-out.js).
 *
 * What goes: the recording, the report file (it quotes the lesson), the voice note about it, photos, the text, the chat
 * about it, and every quote in the report data, the coach's form, the quiz and the video pick. What stays: scores,
 * advice, times, the lesson plan, and the recording's fingerprint, so the same recording is still recognised.
 *
 * Files first, the lesson's row last: any failure leaves the row as it was, so the lesson is tried again the next night.
 * `diarization_data` becomes {"removed_at"}: that marks the lesson as done.
 */
const { wordsOut } = require('./words-out');
const { filesOf, linksIn } = require('./files');
const { readAll, readIn, clear } = require('./db');
const { WAIT_DAYS } = require('./setting');

const DAY = 86400000;
const CHUNK = 20;
const UNFINISHED_DAYS = 14; // as long as a coach can still fill the form of a visit (observe-resume.service.js)
const FINISHED = ['completed', 'cancelled', 'abandoned', 'failed'];
const OPEN_VISIT = ['pending', 'sent', 'failed'];

const LINKS = ['audio_url', 'voice_debrief_url', 'report_pdf_url'];
const DATA = ['analysis_data', 'autofill_analysis_data', 'conversation_state', 'prioritized_action'];
const FORM_DATA = ['answers', 'rumi_moments', 'evidence_review'];
const PICK_TEXTS = ['reason_en', 'reason_ur', 'step_text_query']; // plain texts: why this training clip was picked
const LISTED = 'id,user_id,status,created_at,completed_at,updated_at';
const WHOLE = ['id', 'user_id', 'created_at', 'updated_at', 'duplicate_of_session_id', 'transcript_text', 'classroom_photos', ...LINKS, ...DATA].join(',');
// The big column last: the database stops at the first that is true, and opening it for 40,000 lessons takes minutes.
const LEFT = [...[...LINKS, 'transcript_text'].map((c) => `${c}.not.is.null`), 'diarization_data->>removed_at.is.null'].join(',');

const time = (v) => (v ? Date.parse(v) : NaN);

/**
 * Lessons nobody may clean yet, by id: a dispute, or a visit asked for that has not happened, made in the last WAIT_DAYS.
 * For a copy, also the lesson it copies.
 */
async function held(supabase, now) {
  const since = new Date(now - WAIT_DAYS * DAY).toISOString();
  const disputes = await readAll((a, b) => supabase.from('report_disputes').select('id,coaching_session_id').is('deleted_at', null).gte('created_at', since).order('id').range(a, b), 'report_disputes');
  const visits = await readAll((a, b) => supabase.from('coach_visit_requests').select('id,coaching_session_id').in('status', OPEN_VISIT).gte('created_at', since).order('id').range(a, b), 'coach_visit_requests');
  const why = new Map([...visits.map((r) => [r.coaching_session_id, 'visit_asked']), ...disputes.map((r) => [r.coaching_session_id, 'disputed'])]);
  const copies = await readIn([...why.keys()], (ids) => supabase.from('coaching_sessions').select('id,duplicate_of_session_id').in('id', ids).not('duplicate_of_session_id', 'is', null), 'copies');
  for (const c of copies) if (!why.has(c.duplicate_of_session_id)) why.set(c.duplicate_of_session_id, why.get(c.id));
  return why;
}

/**
 * The lessons made in [from, until) that are due, oldest first, at most `limit`, and how many wait and why.
 * Nothing is changed while it lists. Throws when a hold cannot be read.
 */
async function dueLessons({ from, until, now, days, limit }, { supabase }) {
  const holds = await held(supabase, now);
  const rows = await readAll((a, b) => {
    const q = supabase.from('coaching_sessions').select(LISTED).lt('created_at', new Date(until).toISOString()).or(LEFT);
    return (from == null ? q : q.gte('created_at', new Date(from).toISOString())).order('created_at').order('id').range(a, b);
  }, 'coaching_sessions');
  const waiting = {}; const lessons = []; let due = 0; let oldest = null;
  const reason = (r) => {
    if (holds.has(r.id)) return holds.get(r.id);
    if (!FINISHED.includes(r.status)) {
      return now - time(r.created_at) < UNFINISHED_DAYS * DAY || now - time(r.updated_at) < days * DAY ? 'unfinished' : null;
    }
    return time(r.completed_at) > until ? 'finished_lately' : null;
  };
  for (const r of rows) {
    const why = reason(r);
    if (why) {
      waiting[why] = (waiting[why] || 0) + 1;
      if (oldest == null) oldest = Math.floor((now - time(r.created_at)) / DAY); // the list is oldest first
    } else { due += 1; if (lessons.length < limit) lessons.push(r); }
  }
  return { lessons, due, waiting, oldest_waiting_days: oldest };
}

function* texts(v) {
  if (typeof v === 'string') yield v;
  else if (v && typeof v === 'object') for (const x of Object.values(v)) yield* texts(x);
}
/** What was said, wherever the report data keeps it: the coach's talk and the teacher's answers. */
function* spoken(v, key = '') {
  if (typeof v === 'string') { if (/^(transcript|answer)$/i.test(key)) yield v; } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) yield* spoken(x, Array.isArray(v) ? key : k);
}

/** Everything made from these lessons that is cleaned with them, and who else uses their files. */
async function around(rows, supabase) {
  const ids = rows.map((r) => r.id);
  const by = (table, cols, col) => readIn(ids, (part) => supabase.from(table).select(`id,${col},${cols}`).in(col, part), table);
  const [copies, quizzes, forms, videos] = await Promise.all([
    readIn(ids, (part) => supabase.from('coaching_sessions').select(WHOLE).in('duplicate_of_session_id', part), 'copies'),
    by('quizzes', 'meta', 'coaching_session_id'),
    by('observation_field_forms', ['photos', ...FORM_DATA].join(','), 'coaching_session_id'),
    by('video_recommendations', ['moment_quote', ...PICK_TEXTS].join(','), 'coaching_session_id'),
  ]);
  const users = new Map(); // link → ids of the lessons that use it
  for (const col of LINKS) {
    const links = [...rows, ...copies].map((r) => r[col]);
    for (const r of await readIn(links, (part) => supabase.from('coaching_sessions').select(`id,${col}`).in(col, part), 'shared files')) {
      if (!users.has(r[col])) users.set(r[col], new Set());
      users.get(r[col]).add(r.id);
    }
  }
  const of = (list, col, id) => list.filter((x) => x[col] === id);
  return { users, copiesOf: (id) => of(copies, 'duplicate_of_session_id', id), quizzesOf: (id) => of(quizzes, 'coaching_session_id', id),
    formsOf: (id) => of(forms, 'coaching_session_id', id), videosOf: (id) => of(videos, 'coaching_session_id', id) };
}

const cleaned = (row, cols, opts) => {
  const patch = {}; let emptied = 0;
  for (const c of cols) {
    const out = wordsOut(row[c], opts);
    if (out.emptied) { patch[c] = out.value; emptied += out.emptied; }
  }
  return { patch, emptied };
};

/** Cleans one lesson. Returns { files, emptied } or { why } when it has to wait for the next night. */
async function cleanOne(row, near, { now, files, supabase, original, dry }) {
  const group = [row, ...near.copiesOf(row.id)]; const forms = near.formsOf(row.id); const ours = new Set(group.map((r) => r.id));
  const heard = [original, ...group.flatMap((r) => [r.transcript_text, ...DATA.flatMap((c) => [...spoken(r[c])])])].filter(Boolean);

  const columns = [...group.flatMap((r) => [...LINKS, 'classroom_photos'].flatMap((c) => linksIn(r[c]))), ...forms.flatMap((f) => linksIn(f.photos))];
  if (columns.some((link) => !files.keyOf(link))) return { why: 'unknown_file' };
  const inData = [...group.flatMap((r) => DATA.map((c) => r[c])), ...forms.flatMap((f) => FORM_DATA.map((c) => f[c]))].flatMap((v) => [...texts(v)]);
  const gone = new Set([...columns, ...inData].filter((s) => files.keyOf(s)));
  const shared = new Set([...gone].filter((s) => [...(near.users.get(s) || [])].some((id) => !ours.has(id))).map(files.keyOf));
  const named = (await Promise.all(group.map(files.namedAfter))).flat();
  const keys = [...new Set([...[...gone].map(files.keyOf), ...named])].filter((k) => !shared.has(k));
  if (!dry && !(await files.remove(keys))) return { why: 'file_not_deleted' };

  const opts = { heard, gone }; let emptied = 0;
  const put = async (table, id, patch, n = 0) => { emptied += n; if (!dry && Object.keys(patch).length) await clear(supabase, table, [id], patch); };
  for (const q of near.quizzesOf(row.id)) { const c = cleaned(q, ['meta'], { rules: 'quiz' }); await put('quizzes', q.id, c.patch, c.emptied); }
  for (const f of forms) { const c = cleaned(f, FORM_DATA, opts); await put('observation_field_forms', f.id, { ...c.patch, photos: [] }, c.emptied); }
  for (const v of near.videosOf(row.id)) {
    const { value, emptied: n } = wordsOut(Object.fromEntries(PICK_TEXTS.map((c) => [c, v[c]])), opts);
    await put('video_recommendations', v.id, { ...(v.moment_quote && { moment_quote: null }), ...Object.fromEntries(PICK_TEXTS.filter((c) => value[c] !== v[c]).map((c) => [c, value[c]])) }, n);
  }
  for (const r of group.reverse()) { // the lesson itself last
    const c = cleaned(r, DATA, opts); emptied += c.emptied;
    const changed = dry || await clear(supabase, 'coaching_sessions', [r.id], {
      audio_url: null, audio_id: null, transcript_text: null, tokens_raw: null, silence_markers: null, voice_debrief_url: null, report_pdf_url: null,
      classroom_photos: [], ...c.patch, diarization_data: { removed_at: new Date(now).toISOString() },
    }, r.updated_at);
    if (!changed) return { why: 'touched' };
  }
  for (const s of near.users.values()) for (const id of ours) s.delete(id);
  return { files: keys.length, emptied };
}

/**
 * Cleans the listed lessons one by one. One that fails is counted and left as it was; the others go on.
 * With `dry` it does all of it but the deleting and the writing, so its counts are the real ones.
 */
async function cleanLessons(listed, { now, stop = () => false, dry = false }, { supabase, r2, log }) {
  const files = filesOf(r2); const out = { cleaned: 0, failed: 0, files: 0, emptied: 0, why: {} };
  const miss = (why, n = 1) => { out.failed += n; out.why[why] = (out.why[why] || 0) + n; };
  for (let i = 0; i < listed.length; i += CHUNK) {
    const chunk = listed.slice(i, i + CHUNK); let rows; let near; let originals;
    try {
      rows = await readIn(chunk.map((r) => r.id), (ids) => supabase.from('coaching_sessions').select(WHOLE).in('id', ids), 'lessons');
      near = await around(rows, supabase);
      originals = new Map((await readIn(rows.filter((r) => !r.transcript_text).map((r) => r.duplicate_of_session_id), (ids) => supabase.from('coaching_sessions').select('id,transcript_text').in('id', ids), 'originals'))
        .map((r) => [r.id, r.transcript_text]));
    } catch (e) {
      log('Seven-day clean-up: lessons could not be read', { lessons: chunk.length, error: e.message }, 'error');
      miss('read_failed', chunk.length);
      continue;
    }
    for (const was of chunk) {
      if (stop()) return { ...out, stopped: true };
      const row = rows.find((r) => r.id === was.id);
      let got;
      try {
        got = !row || row.updated_at !== was.updated_at ? { why: 'touched' }
          : await cleanOne(row, near, { now, files, supabase, dry, original: originals.get(row.duplicate_of_session_id) });
      } catch (e) {
        got = { why: 'error' };
        log('Seven-day clean-up: a lesson could not be cleaned, tried again next time', { coachingSessionId: was.id, error: e.message }, 'error');
      }
      if (got.why) miss(got.why); else { out.cleaned += 1; out.files += got.files; out.emptied += got.emptied; }
    }
  }
  return out;
}

module.exports = { dueLessons, cleanLessons };
