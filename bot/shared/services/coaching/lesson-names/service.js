'use strict';
/**
 * Takes the names out of what was said (hide.js) before it is saved: a lesson, a lesson transcribed again, and the
 * coach's talk. Behind app_settings `lesson_text_names_out`:
 *
 *   no row, false, or a list without the teacher and the coach    OFF, saved as it was heard
 *   true, or a JSON list of users.id with the teacher or the coach   ON, for recordings transcribed from then on
 *   any other value   OFF, with an error line
 *   a failed read     the last answer this process read, else OFF, with an error line
 *
 * Once a lesson is saved without names, only its recording still has them. That is why a typing mistake means OFF.
 *
 * Never throws: a lesson saved with its names is better than a lesson lost. Logs hold ids and counts, never a word of
 * the lesson, a name or the text of an error.
 */

const supabase = require('../../../config/supabase');
const { logToFile } = require('../../../utils/logger');
const { APP_SETTINGS_FLAG_TTL_MS } = require('../../../config/app-settings-ttl');
const { cachedSwitch } = require('../../settings/switch-cache');
const Hide = require('./hide');

const KEY = 'lesson_text_names_out';
const MAX_ROWS = 1000;

const complain = (what, extra) => logToFile(`Lesson names: ${what}`, { key: KEY, ...extra }, 'error');

/** → true, false or a list of users.id */
function parse(raw) {
  let v = raw;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch (_) { /* judged below */ } }
  if (v == null || v === false) return false;
  if (v === true || (Array.isArray(v) && v.every((id) => typeof id === 'string'))) return v;
  complain('the setting has a value we do not know, treated as off', { type: Array.isArray(v) ? 'list' : typeof v });
  return false;
}

async function rows(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message || 'read failed');
  return data || [];
}

const setting = cachedSwitch({
  ttlMs: APP_SETTINGS_FLAG_TTL_MS,
  off: false,
  read: async () => parse(((await rows(supabase.from('app_settings').select('key,value').eq('key', KEY)))[0] || {}).value),
  log: () => complain('the setting could not be read'),
});

const teacherOf = (session) => (session.user_id && session.user_id !== session.observer_user_id ? session.user_id : null);

async function isOnFor(session) {
  const value = await setting.get(Date.now(), { retryFailed: true });
  return Array.isArray(value) ? value.some((id) => id === session.user_id || id === session.observer_user_id) : value;
}

/** The names of the teacher, the coach and the teacher's school. */
async function adults(session) {
  const teacherId = teacherOf(session);
  const ids = [teacherId, session.observer_user_id].filter(Boolean);
  const found = ids.length ? await rows(supabase.from('users').select('id,name,school_id,school_name').in('id', ids)) : [];
  const teacher = found.find((u) => u.id === teacherId) || {};
  const coach = found.find((u) => u.id === session.observer_user_id) || {};
  const school = teacher.school_id ? (await rows(supabase.from('schools').select('name').eq('id', teacher.school_id)))[0] : null;
  return { teacher: teacher.name, coach: coach.name, school: [teacher.school_name, school && school.name].filter(Boolean).join(' ') };
}

/** The children on the teacher's classes and older lists: students rows. */
async function children(session) {
  const teacherId = teacherOf(session);
  if (!teacherId) return [];
  const names = 'student_name,student_name_urdu,father_name,father_name_urdu';
  const [classes, lists] = await Promise.all([
    rows(supabase.from('class_teachers').select('class_id').eq('teacher_user_id', teacherId).eq('is_active', true).limit(MAX_ROWS)),
    rows(supabase.from('student_lists').select('id').eq('user_id', teacherId).limit(MAX_ROWS)),
  ]);
  const [enrolled, listed] = await Promise.all([
    classes.length ? rows(supabase.from('class_enrollments').select(`students(${names})`).in('class_id', classes.map((c) => c.class_id)).limit(MAX_ROWS)) : [],
    lists.length ? rows(supabase.from('students').select(names).in('list_id', lists.map((l) => l.id)).limit(MAX_ROWS)) : [],
  ]);
  return [...enrolled.map((e) => e.students).filter(Boolean), ...listed];
}

/**
 * @param {object} heard    what the transcription returned: { transcript, diarization, tokens, silences, … }
 * @param {object} session  the coaching_sessions row: id, user_id, observer_user_id
 * @param {string} what     'lesson' | 'lesson_again' | 'coach_talk', for the log
 * @returns {Promise<object>} the same object when off or when nothing can be done, else a copy without the names
 */
async function namesOut(heard, session, what) {
  const about = { sessionId: session && session.id, what };
  try {
    if (!heard || !heard.transcript || !session || !(await isOnFor(session))) return heard;
    const started = Date.now();
    const or = (part, nothing) => (e) => { complain(`${part} could not be read, cleaned without`, { ...about, error: e && e.name }); return nothing; };
    const [people, roster] = await Promise.all([
      adults(session).catch(or('the teacher, coach and school', {})),
      children(session).catch(or('the class list', null)),
    ]);
    const out = Hide.hideNames(heard, { ...people, roster: roster || [] });
    out.hidden = { ...out.hidden, children: roster && roster.length };
    if (out.diarization && out.diarization.names_out) out.diarization.names_out = out.hidden;
    logToFile('Lesson names: taken out', { ...about, ...out.hidden, ms: Date.now() - started });
    return out;
  } catch (e) {
    complain('not taken out, the text is saved as it was heard', { ...about, error: e && e.name });
    return heard;
  }
}

module.exports = { KEY, namesOut, _resetCache: () => setting.reset() };
