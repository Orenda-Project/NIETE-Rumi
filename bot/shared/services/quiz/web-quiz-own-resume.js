'use strict';
/**
 * A child's own card resumes their own open sitting on this phone (app_settings `web_quiz_own_resume`, default OFF;
 * bd-q8wt5e.20, spec @WQ038).
 *
 * The page keeps ONE sitting per quiz per phone (wq.js SKEY). On a shared phone, once a sibling plays, the stored `st`
 * is the sibling's, so the first child's card tap carries no resume_st and startSession inserted a second sitting:
 * the child restarted at question 1. With the switch on, a chip start looks for that child's in_progress, unexpired
 * sitting on this class code that was started from THIS phone (device_ref) and resumes it instead.
 * Only the same child + the same phone + the same code: never a sibling's sitting, never another phone's.
 *
 *   on()                                  30 s cache, JSON `true` only, fails closed; never throws
 *   openSitting({ shareCodeId, studentId, deviceRef, cols })  the newest such row, or null; never throws
 */
const { logToFile } = require('../../utils/logger');
const { read: dbRead } = require('./web-quiz-db-deadline');

const KEY = 'web_quiz_own_resume';
const TTL_MS = 30 * 1000;
let cache = null;

async function on({ now = Date.now() } = {}) {
  if (cache && now - cache.at < TTL_MS) return cache.on;
  try {
    const supabase = require('../../config/supabase');
    const { data, error } = await supabase.from('app_settings').select('key, value').eq('key', KEY);
    if (error) throw new Error(error.message || 'app_settings read failed');
    cache = { at: now, on: (data || []).some((r) => r && r.key === KEY && r.value === true) };
    return cache.on;
  } catch (err) {
    logToFile('⚠️ web quiz own resume: settings lookup failed — off', { error: err.message });
    return false;
  }
}

async function openSitting({ shareCodeId, studentId, deviceRef, cols }) {
  if (!shareCodeId || !studentId || !deviceRef) return null;
  try {
    const { data, error } = await dbRead('ownResume:quiz_sessions:1', (db) => db.from('quiz_sessions').select(cols)
      .eq('share_code_id', shareCodeId).eq('student_id', studentId).eq('device_ref', deviceRef)
      .eq('status', 'in_progress').is('user_id', null)
      .order('created_at', { ascending: false }).limit(5));
    if (error) return null;
    const now = Date.now();
    return (data || []).find((s) => !s.expires_at || new Date(s.expires_at).getTime() > now) || null;
  } catch (err) {
    logToFile('⚠️ web quiz own resume: lookup failed — a new sitting', { error: err.message });
    return null;
  }
}

module.exports = { on, openSitting, KEY, _resetCache: () => { cache = null; } };
