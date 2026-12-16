'use strict';

/**
 * bd-ra8xu.38 — FICO17 v6 scored in the background on a teacher's self-recording (deploy spec §4.2 'shadow').
 *
 * bd-zjj69d (operator, 11 Dec: "never send v3. only v6. no fallback to v3."): modeFor() no longer reads the
 * fico_dc_rubric switch or the grade gate: every teacher's own recording is 'v6'. The history below is how it was:
 * The fico_dc_rubric switch (coaching/fico-rubric-switch.js) decided, per region or per test account:
 *   'v3'      (default, and on any failure) nothing here runs: no model call, nothing stored. Byte-identical to before.
 *   'shadow'  V3 scores the recording and drives everything the teacher sees, exactly as today; this module runs the
 *             v6 prompt on the same transcript, at the same time, and the result is stored under
 *             analysis_data.shadow.fico17_v6. It is never sent to anyone.
 *   'v6'      scored the same way, stored under analysis_data.dc.fico17_v6 (bd-qix9oh.2, CONTRACTS §7), and, when the
 *             read is ok, the teacher's DC report is built from it (bd-ra8xu.52, operator 14 Nov ~01:10: "Yes" to Qurat
 *             seeing her DC report on v6 instead of V3). analysis-processor stores teacherFacing()'s v6 analysis as the
 *             analysis (framework 'fico17_v6', V3 kept under v3_fico); any other status keeps today's V3 report. The
 *             wait is V6_GRACE_MS, not GRACE_MS, because the report depends on it. The prod row names one account; a
 *             region or "*" value would move every teacher it covers, and the v10 A/B test reads V3.
 *
 * bd-qix9oh.2 — the transcript quality gate (observe/transcript-quality.js, spec §6) runs before the model call:
 * 'broken' → no call, every DC level 'IE'; 'partial' → its TRANSCRIPT GAPS block goes into the prompt. Every blob
 * carries transcript_quality, written here from the gate, never from the model's reply (spec §5.4).
 *
 * Only ICT's FICO self-recordings: a coach visit (leader_observation) is the coach switch's business, never this one.
 * Never throws and never delays the teacher by more than GRACE_MS ('v6': V6_GRACE_MS) after V3 is ready; a v6 failure or a slow reply is
 * recorded as status 'failed' / 'invalid' / 'timeout', never as a default level. A slow reply that does come is put in
 * the timeout blob's place afterwards, marked late: true (storeLate; FICO6 fix-shadow).
 */

const { logToFile } = require('../../../../utils/logger');
const v6 = require('./index');

const GRACE_MS = 45 * 1000;
// bd-ra8xu.52: in 'v6' mode the report is built from the v6 read, so wait longer for it. Her prod read on 12 Nov took
// ~85 s against V3's ~40 s and landed 4 s after the 45 s grace. Past this, the teacher gets the V3 report.
const V6_GRACE_MS = 150 * 1000;
const BROKEN_BECAUSE = 'the recording could not be used';
const RETRY_ON = /JSON pars/i; // GPT5MiniService.analyzePedagogy: 'JSON parsing failed: ...'

const stampNow = () => ({ ...v6.stamp('dc'), at: new Date().toISOString() });

/**
 * Which DC rubric this session's teacher is on. bd-zjj69d (operator, 11 Dec: "never send v3. only v6. no fallback to
 * v3."): a teacher's own recording on the V3 key is ALWAYS 'v6'. Neither the fico_dc_rubric switch (no row, a failed
 * read, an unknown or an old 'v3'/'shadow' value) nor the grade gate (fico_dc_grades, dc-grade.js) can send it to V3
 * any more: a recording that cannot be read on v6 is retried or fails (analysis-processor), it is never a V3 report.
 * 'v3' stays the answer for what is not a DC self-recording on that key (a coach visit, another rubric): no v6 call.
 */
async function modeFor(session, frameworkKey) {
  if (frameworkKey !== 'fico') return 'v3';
  if (!session || session.observation_type === 'leader_observation') return 'v3';
  return 'v6';
}

/** Queue #282: a teacher's own recording is scored on the 11 only, whatever the mode ('shadow' or 'v6'). */
const selfRecordingScorer = () => require('../fico17-v6-framework').dc11Variant();

/** Only what the v6 prompt reads: no photos (never sent to the shadow call), no teacher name, no prior feedback. */
function shadowMetadata(metadata = {}) {
  const keep = ['coachingSessionId', 'duration', 'language', 'transcriptLanguage', 'grade', 'subject', 'subjectConfidence'];
  return Object.fromEntries(keep.filter((k) => metadata[k] !== undefined).map((k) => [k, metadata[k]]));
}

/** The gate on this recording: the period is the recording's length (CONTRACTS §3). */
function assessQuality(transcript, metadata = {}) {
  const gate = require('../../../observe/transcript-quality');
  const seconds = Number(metadata && metadata.duration);
  return gate.assess({ transcript, periodMinutes: seconds > 0 ? seconds / 60 : null });
}

const storedQuality = (quality) => require('../../../observe/transcript-quality').stored(quality);

/**
 * Why the gate said 'broken', for the warn log. A self-recording transcript with no [MM:SS] stamps is 'untimed': unlike
 * /observe2 (moments.js TIMED_RX), nothing stops it earlier, so the gate's 'broken' (11 × IE, no call) is what it gets
 * (spec §6.3, r1 T8). 'empty' is no text at all; 'loop' is a repeat over the broken share.
 */
function brokenReason(transcript, quality) {
  if (!String(transcript || '').trim()) return 'empty';
  if (!quality.first_ts) return 'untimed';
  return (quality.issues || []).some((i) => i.type === 'loop') ? 'loop' : 'unusable';
}

/**
 * Spec §6.3 'broken': no call; all 11 levels 'IE', the five evidence rows 'IE' with nothing in them. With the 11-only
 * scorer (queue #282) there is no evidence part: the 11 levels 'IE' and nothing for the six.
 */
function brokenBlob(quality, scorer = null) {
  const fw = scorer || require('../fico17-v6-framework');
  const levels = Object.fromEntries(v6.DC_CODES.map((c) => [c, { result: 'IE', because: BROKEN_BECAUSE, evidence: [] }]));
  const combined = fw.dc11 ? undefined : Object.fromEntries(fw.EVIDENCE_CODES.map((c) => [c, { result: 'IE', items: [] }]));
  const scored = fw.computeScores({ levels, ...(combined ? { combined_evidence: combined } : {}) }, false);
  return {
    status: 'broken',
    ...stampNow(),
    ...(fw.dc11 ? { prompt_version: fw.promptVersion, indicator_set: fw.indicatorSet } : {}),
    levels: scored.levels,
    ...(scored.combined_evidence ? { combined_evidence: scored.combined_evidence } : {}),
    transcript_quality: storedQuality(quality),
    scores: { ...scored.scores, overall_max_possible: fw.maxMarks },
    dropped_evidence: 0,
    usage: null,
  };
}

/**
 * Runs the v6 prompt through the production DC call (same model and settings as V3), validates, adds up. The gate
 * runs first (quality may be passed in when the caller already has it).
 */
async function scoreV6(transcript, metadata, quality = assessQuality(transcript, metadata), framework = null) {
  const GPT5MiniService = require('../../../gpt5-mini.service');
  // Queue #184: the starred variant when the teacher's fico_v6_starred is on (start() decides), else today's.
  const fw = framework || require('../fico17-v6-framework');
  const meta = shadowMetadata(metadata);
  const transcript_quality = storedQuality(quality);
  if (quality.status === 'broken') {
    logToFile('[fico17-v6 shadow] transcript broken — no scoring call, every DC level IE', {
      coachingSessionId: meta.coachingSessionId, reason: brokenReason(transcript, quality), transcript_quality,
    }, 'warn');
    return brokenBlob(quality, fw);
  }
  const ask = { ...meta, transcriptQuality: quality };
  let res;
  try {
    res = await GPT5MiniService.analyzePedagogy(transcript, ask, null, fw);
  } catch (first) {
    // Spec §5.5: one retry; after a reply that would not parse, the same prompt plus RETRY_NOTE.
    logToFile('[fico17-v6 shadow] first call failed — retrying once', { coachingSessionId: meta.coachingSessionId, error: first.message }, 'warn');
    res = await GPT5MiniService.analyzePedagogy(transcript, RETRY_ON.test(first.message) ? { ...ask, retry: true } : ask, null, fw);
  }
  const analysis = res && res.analysis;
  const check = fw.validate(analysis, transcript);
  if (!check.ok) {
    logToFile('[fico17-v6 shadow] reply failed validation — stored as invalid, no level filled', {
      coachingSessionId: meta.coachingSessionId, errors: check.errors.slice(0, 10),
    }, 'error');
    return { status: 'invalid', ...stampNow(), transcript_quality, errors: check.errors.slice(0, 20) };
  }
  if (check.dropped) logToFile('[fico17-v6 shadow] evidence not found in the transcript — dropped', { coachingSessionId: meta.coachingSessionId, dropped: check.dropped });
  if (check.repaired) logToFile('[fico17-v6 shadow] evidence time repaired from its quote', { coachingSessionId: meta.coachingSessionId, repaired: check.repaired });
  for (const w of check.warnings) logToFile(`[fico17-v6 shadow] ${w}`, { coachingSessionId: meta.coachingSessionId }, 'warn');
  const scored = fw.computeScores(analysis, false, transcript);
  // The lesson's topic, when the read gives one (operator 16 Dec: "topic should be part of v6"): text only, never a reason
  // to fail the read. No model call fills it in when it is missing.
  const topic = typeof fw.topicOf === 'function' ? fw.topicOf(analysis && analysis.topic) : null;
  return {
    status: 'ok',
    ...stampNow(),
    ...(fw.starredMode ? { prompt_version: fw.promptVersion, starred: scored.starred } : {}),
    ...(fw.dc11 ? { prompt_version: fw.promptVersion, indicator_set: fw.indicatorSet } : {}),
    levels: scored.levels,
    ...(topic ? { topic } : {}),
    ...(scored.combined_evidence ? { combined_evidence: scored.combined_evidence } : {}),
    transcript_quality,
    scores: { ...scored.scores, overall_max_possible: fw.maxMarks },
    dropped_evidence: check.dropped,
    ...(check.repaired ? { time_repaired: check.repaired } : {}),
    ...(check.warnings.length ? { warnings: check.warnings } : {}),
    usage: res.usage || null,
  };
}

/** What a blob that never got a reply still knows: its mode and the gate's reading, once they are known. */
const knownOf = (state) => ({
  ...(state && state.mode ? { mode: state.mode } : {}),
  ...(state && state.quality ? { transcript_quality: storedQuality(state.quality) } : {}),
});

/**
 * Starts the shadow beside the V3 call. Returns a promise that never rejects: null when the switch is off (or this is
 * not a FICO self-recording), else the blob to store. The promise carries `state` ({ mode, quality }) so a timeout
 * blob from settle() still says where it belongs and what the gate found.
 */
function start({ session, metadata, frameworkKey, transcript }) {
  const state = { mode: null, quality: null };
  const task = (async () => {
    const mode = await modeFor(session, frameworkKey);
    if (mode !== 'shadow' && mode !== 'v6') return null;
    state.mode = mode;
    if (mode === 'v6') {
      logToFile('[fico17-v6 shadow] fico_dc_rubric is v6 — the DC report is built from the v6 read when it comes back ok', {
        coachingSessionId: session && session.id,
      });
    }
    try {
      state.quality = assessQuality(transcript, metadata);
      // Queue #282 (the operator, 25 Nov): the 11 only on a teacher's own recording. This replaces queue #184's starred
      // check here: v6 stars none (19 Nov), so it only ever gave today's v6, and the 11-only scorer leaves out all six.
      // q484: the stored prompt for this teacher when dc_prompt_source says so, else the code's (the same scorer).
      const scorer = await require('../../../prompts/prompt-store').applyToScorer(selfRecordingScorer(), { userId: session && session.user_id });
      let blob = await scoreV6(transcript, metadata, state.quality, scorer);
      // in 'v6' mode a read that failed its own checks is asked for once more, same prompt. A report
      // depends on it, and a bad reply is chance (one wrong evidence time rejects the whole read; 6% of reads on
      // gpt-5.4-mini). 'shadow' is stored only, so it never pays for a second call.
      if (mode === 'v6' && blob.status === 'invalid') {
        logToFile('[fico17-v6 shadow] read failed its checks — asking once more', {
          coachingSessionId: session && session.id, errors: (blob.errors || []).slice(0, 5),
        }, 'warn');
        blob = { ...(await scoreV6(transcript, metadata, state.quality, scorer)), retried: true };
      }
      return { ...blob, mode };
    } catch (err) {
      logToFile('[fico17-v6 shadow] failed — V3 unaffected', { coachingSessionId: session && session.id, error: err.message }, 'error');
      return { status: 'failed', ...stampNow(), ...knownOf(state), error: String(err.message || err).slice(0, 300) };
    }
  })();
  task.state = state;
  return task;
}

/** Waits for a started shadow at most graceMs more. Null when there is none. */
async function settle(promise, graceMs = GRACE_MS) {
  if (!promise) return null;
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve({ __timeout: true }), graceMs); });
  try {
    const out = await Promise.race([promise, timeout]);
    if (out && out.__timeout) return { status: 'timeout', ...stampNow(), ...knownOf(promise.state) };
    return out;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** How long settle() waits for this task: V6_GRACE_MS when its switch said 'v6', else GRACE_MS. */
function graceFor(task) {
  return task && task.state && task.state.mode === 'v6' ? V6_GRACE_MS : GRACE_MS;
}

// What the lesson was, taken from V3's analysis (as the 13 Nov eval page's simulated report did). Nothing V3 scored or
// advised (focus_area, uptake, summaries, its domains) crosses over: V3 and v6 codes collide (V3 C5 != v6 C5).
const LESSON_FACTS = ['topic', 'subject', 'has_lesson_plan', 'subject_resolution', 'photo_mode', 'photo_analysis', 'photo_count_analysed', 'lp_fidelity'];

/**
 * bd-ra8xu.52 — the analysis the teacher's DC report is built from, when the switch said 'v6' and the read is ok: the v6
 * levels and evidence added up by the v6 framework (computeScores, D2 counted from the transcript), stamped
 * 'fico17_v6'. Null for anything else (no blob, 'shadow', failed / invalid / broken / timeout), so the caller keeps V3.
 * Never changes the blob (it is stored as is under analysis_data.dc.fico17_v6).
 */
function teacherFacing(blob, v3Analysis, transcript) {
  if (!blob || blob.mode !== 'v6' || blob.status !== 'ok' || !blob.levels) return null;
  const fw = require('../fico17-v6-framework');
  const base = {};
  for (const k of LESSON_FACTS) if (v3Analysis && v3Analysis[k] !== undefined) base[k] = v3Analysis[k];
  // The v6 read's own topic, unless a linked plan (or a V3 analysis, when one was made) already named it.
  if (base.topic === undefined && blob.topic) base.topic = blob.topic;
  // Queue #282: a blob scored on the 11 only becomes a report analysis with the 11 rows only (no row, no evidence and no
  // student-turn count for the six), stamped indicator_set 'dc11'.
  if (blob.indicator_set === fw.DC11_SET) {
    const copy11 = JSON.parse(JSON.stringify({ levels: blob.levels }));
    const a11 = fw.dc11Variant().computeScores({ ...base, ...copy11 }, false);
    return { ...a11, framework: v6.RUBRIC_KEY, rubric: v6.RUBRIC_KEY, transcript_quality: blob.transcript_quality || null };
  }
  // Queue #184: a blob scored in starred mode keeps nothing for the six; re-adding it up must not count D2 again.
  if (Array.isArray(blob.starred) && blob.starred.length) {
    const copyS = JSON.parse(JSON.stringify({ levels: blob.levels }));
    const s = fw.starredVariant().computeScores({ ...base, ...copyS }, false);
    return { ...s, framework: v6.RUBRIC_KEY, rubric: v6.RUBRIC_KEY, transcript_quality: blob.transcript_quality || null };
  }
  const copy = JSON.parse(JSON.stringify({ levels: blob.levels, combined_evidence: blob.combined_evidence || {} }));
  const a = fw.computeScores({ ...base, ...copy }, false, transcript);
  return { ...a, framework: v6.RUBRIC_KEY, rubric: v6.RUBRIC_KEY, transcript_quality: blob.transcript_quality || null };
}

/**
 * The lesson facts a v6-only report carries when no V3 analysis was made (teacherFacing's second argument):
 *   has_lesson_plan  whether a plan is linked to the recording (what V3 stamped from the same row)
 *   topic            the linked plan's topic, when it has one (the v6 read's own topic fills it otherwise)
 *   subject          the teacher's own class pick only (subject_resolution, source 'teacher'): never a plan's, a
 *                    download's or a model's reading; blank when she gave none
 */
function lessonFactsOf(session, subjectResolution) {
  const plan = session && session.lesson_plan_structured;
  const facts = { has_lesson_plan: !!plan };
  if (plan && typeof plan.topic === 'string' && plan.topic.trim()) facts.topic = plan.topic.trim();
  if (subjectResolution && subjectResolution.source === 'teacher' && subjectResolution.code) facts.subject = subjectResolution.code;
  return facts;
}

/**
 * the DC is on v6 and the read is not ok: there is no teacher report to send, and V3 is retired as one.
 * The error analysis-processor throws instead of writing the V3 analysis. `retryable` is job-interruption's call
 * (while the queue has attempts left, the job is handed back for a fresh run); 'broken' (an unusable recording) is
 * not worth a second run, so it fails at once. Carries no teacher-facing text: the failed-analysis notice is the
 * existing one.
 */
function notOkError(blob) {
  const status = (blob && blob.status) || 'unknown';
  const why = Array.isArray(blob && blob.errors) && blob.errors.length ? `: ${blob.errors.slice(0, 3).join('; ')}` : '';
  const err = new Error(`FICO17 v6 read not ok (${status})${why}`.slice(0, 300));
  err.code = 'V6_NOT_OK';
  err.v6Status = status;
  err.v6Retry = status !== 'broken';
  return err;
}

/**
 * The analysis_data keys to merge into the V3 write: {} when there is nothing, so the write is unchanged.
 * Switch 'v6' → analysis_data.dc.fico17_v6; 'shadow' (or a blob with no mode) → analysis_data.shadow.fico17_v6.
 */
function patch(blob) {
  if (!blob) return {};
  return blob.mode === 'v6' ? { dc: { fico17_v6: blob } } : { shadow: { fico17_v6: blob } };
}

/**
 * After the analysis write: when settle() stored 'timeout', waits for the read it gave up on and puts it in that
 * place (analysis_data.shadow.fico17_v6, or dc.fico17_v6), that key only (fico17-v6/late-write.js). Never rejects.
 * @returns {Promise<{started: boolean, ok?: boolean, written?: boolean, why?: string}>}
 */
async function storeLate(task, stored, sessionId, opts = {}) {
  if (!task || !stored || stored.status !== 'timeout') return { started: false };
  const blob = await task.catch(() => null);
  if (!blob) return { started: true, ok: false, why: 'no result' };
  const LateWrite = require('./late-write');
  const key = Object.keys(patch(blob))[0];
  // The on-time read goes through the analysis write's Urdu-script guard; the late one is written here.
  const { urduScriptOnly } = require('../../urdu-script-only');
  const late = urduScriptOnly({ ...blob, late: true }, 'fico17_v6_late', { coachingSessionId: sessionId });
  const res = await LateWrite.patchSession(sessionId, LateWrite.dcFico17V6(key, stored, late), { ...opts, label: 'DC v6 after the grace' });
  logToFile('[fico17-v6 shadow] the read that timed out has landed', { coachingSessionId: sessionId, status: blob.status, key, ...res }, res.ok ? 'info' : 'warn');
  return { started: true, ...res };
}

module.exports = { GRACE_MS, V6_GRACE_MS, modeFor, shadowMetadata, scoreV6, start, settle, graceFor, teacherFacing, lessonFactsOf, notOkError, patch, storeLate };
