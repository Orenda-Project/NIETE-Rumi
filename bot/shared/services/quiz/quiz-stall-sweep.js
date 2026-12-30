'use strict';
/**
 * The stalled-quiz sweep (bd-ehz254.35): a class quiz whose generate job died stays `generating` for ever, and
 * the teacher who said yes never hears again. Seen on prod when a run of deploys restarted the workers over and
 * over: each restart cut the job off, and its fourth receive went to the dead-letter queue (maxReceiveCount 3).
 *
 * What it does with a `generating` quiz, timed from when it was last started (accepted_at / claimed_at /
 * created_at, the latest):
 *   - under 30 min                       → nothing (a live run takes minutes);
 *   - 30 min+, not requeued since start  → requeued ONCE (generate re-reads the row and redoes the work), marked
 *                                          meta.stall_requeued_at;
 *   - requeued 30 min+ ago, or 2 h+ with no marker (a live run wrote its meta over the marker)
 *                                        → failed as model_failed and the teacher told (tellTeacherFailed: a page
 *                                          or evening-round quiz is never sent a message);
 *   - over 24 h                          → failed without a message: a months-old leftover is not news.
 *
 * Every write is conditional on the row still being as read (status, step, marker), so the ~10 worker replicas
 * that run it together requeue once and tell once. The `quizzes` table has no updated_at, hence the meta stamps.
 * QUIZ_STALL_SWEEP=off switches it off. Never throws.
 */
const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const { logEvent } = require('../../utils/structured-logger');

const MIN = 60 * 1000;
const STALL_AFTER_MS = 30 * MIN;
const GIVE_UP_AFTER_MS = 120 * MIN;
const TELL_WITHIN_MS = 24 * 60 * MIN;
const BATCH = 50;
const REASON = 'model_failed';

const ts = (v) => {
  const t = Date.parse(v || '');
  return Number.isNaN(t) ? 0 : t;
};

function startedAt(row) {
  const m = row.meta || {};
  return Math.max(ts(m.accepted_at), ts(m.claimed_at), ts(row.created_at));
}

/** 'wait' | 'requeue' | 'fail_tell' | 'fail_quiet' for one `generating` row. */
function decide(row, now) {
  const start = startedAt(row);
  const age = now - start;
  if (age < STALL_AFTER_MS) return 'wait';
  if (age > TELL_WITHIN_MS) return 'fail_quiet';
  const requeued = ts((row.meta || {}).stall_requeued_at);
  if (requeued && requeued >= start) return now - requeued >= STALL_AFTER_MS ? 'fail_tell' : 'wait';
  if (age > GIVE_UP_AFTER_MS) return 'fail_tell';
  return 'requeue';
}

/** The update only lands while the row is still what the sweep read. */
function stillAsRead(query, row) {
  const m = row.meta || {};
  let q = query.eq('id', row.id).eq('status', 'generating');
  q = m.step == null ? q.is('meta->>step', null) : q.eq('meta->>step', String(m.step));
  q = m.stall_requeued_at == null
    ? q.is('meta->>stall_requeued_at', null)
    : q.eq('meta->>stall_requeued_at', String(m.stall_requeued_at));
  return q;
}

async function writeIfUnchanged(row, patch) {
  const { data, error } = await stillAsRead(supabase.from('quizzes').update(patch), row).select('id');
  if (error) throw new Error(error.message || String(error));
  return Boolean(data && data.length);
}

async function requeue(row, now) {
  const m = row.meta || {};
  const won = await writeIfUnchanged(row, { meta: { ...m, stall_requeued_at: new Date(now).toISOString() } });
  if (!won) return false;
  const payload = { quizId: row.id, source: 'stall_requeue' };
  if (m.made_via === 'page') payload.phone = require('./page-no-send').PAGE_NO_SEND;
  // A queue that throws here leaves the marker: the next sweep, 30 min on, fails the quiz and tells the teacher.
  await require('../queue').queueJob(row.id, 'quiz_generate', payload, { delaySeconds: 0 });
  logEvent('transcript_quiz.stall_requeued', { quizId: row.id, step: m.step || null, quiz_source: row.quiz_source });
  return true;
}

/** Who a failure line goes to: the no-send markers for a class round and a page-made quiz, else the teacher. */
async function recipientOf(row) {
  const Round = require('./web-quiz-evening-round');
  if (Round.isEveningRound(row)) return { phone: Round.NO_SEND, lang: null };
  const { teacherLanguageFor } = require('./transcript-quiz-language');
  if ((row.meta || {}).made_via === 'page') return { phone: require('./page-no-send').PAGE_NO_SEND, lang: teacherLanguageFor({}) };
  const { data: user } = await supabase.from('users')
    .select('phone_number, preferred_language').eq('id', row.teacher_id).maybeSingle();
  return { phone: (user && user.phone_number) || null, lang: teacherLanguageFor({ preferredLanguage: user && user.preferred_language }) };
}

async function fail(row, now, tell) {
  const m = row.meta || {};
  const stamp = new Date(now).toISOString();
  const failedMeta = {
    ...m,
    step: 'failed',
    error: REASON,
    error_detail: `stalled: no progress while generating (step ${m.step || 'unknown'})`,
    stalled_at_step: m.step || null,
    failed_at: stamp,
  };
  const won = await writeIfUnchanged(row, { status: 'failed', meta: failedMeta });
  if (!won) return false;
  const extra = { step: 'stalled', stalled_at_step: m.step || null };
  const to = tell ? await recipientOf(row) : null;
  if (to && to.phone) {
    await require('./transcript-quiz-generate.service')
      .tellTeacherFailed(to.phone, to.lang, row.id, REASON, row.quiz_source, extra, failedMeta);
  } else {
    logEvent('transcript_quiz.failed', { quizId: row.id, reason: REASON, quiz_source: row.quiz_source, ...extra, told: false });
  }
  return true;
}

async function sweepStalledQuizzes({ now = Date.now() } = {}) {
  if (String(process.env.QUIZ_STALL_SWEEP || '').toLowerCase() === 'off') return { off: true, requeued: [], failed: [] };
  const requeued = [];
  const failed = [];
  try {
    const { data, error } = await supabase.from('quizzes')
      .select('id, teacher_id, quiz_source, status, meta, created_at')
      .eq('status', 'generating')
      .lt('created_at', new Date(now - STALL_AFTER_MS).toISOString())
      .order('created_at', { ascending: true })
      .limit(BATCH);
    if (error) throw new Error(error.message || String(error));
    for (const row of data || []) {
      const action = decide(row, now);
      /* eslint-disable no-await-in-loop */
      if (action === 'requeue' && await requeue(row, now)) requeued.push(row.id);
      if (action.startsWith('fail') && await fail(row, now, action === 'fail_tell')) failed.push(row.id);
      /* eslint-enable no-await-in-loop */
    }
  } catch (err) {
    logToFile('[quiz] stalled-quiz sweep failed', { error: err.message, requeued, failed }, 'error');
    return { requeued, failed, error: err.message };
  }
  if (requeued.length || failed.length) logToFile('[quiz] stalled quizzes swept', { requeued, failed });
  return { requeued, failed };
}

module.exports = { sweepStalledQuizzes, decide, STALL_AFTER_MS, GIVE_UP_AFTER_MS, TELL_WITHIN_MS };
