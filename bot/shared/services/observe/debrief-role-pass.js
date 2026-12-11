'use strict';
/**
 * bd-k10vyi (queue #423, operator 9 Dec 2026) — who is the coach in a debrief, decided from what is said.
 *
 * Today the voice with the most words is called "Coach" (speaker-roles.js). A coach who asks and waits talks less than the
 * teacher, so the label lands on the teacher: 70 of 144 Coach/Teacher-labelled debriefs in the latest 200 were swapped (49%).
 * A small-model role pass, told to ALWAYS guess, named the coach right in 39 of 40 with 0 wrong on the eval set.
 *
 * It runs after Soniox and before the labelled transcript is stored, only when app_settings `debrief_role_pass` is on.
 * The model sees the voices as Voice A/B/C (the old labels hidden), the first 2,400 and last 700 characters.
 * gpt-6-luna (job coaching.debriefRolePass), then Claude Haiku 5.5 (coaching.debriefRolePassFallback), then null: the
 * caller keeps the word-count labels it already has. The judge prompt is untouched.
 */
const { logToFile } = require('../../utils/logger');

const JOB = 'coaching.debriefRolePass';
const FALLBACK_JOB = 'coaching.debriefRolePassFallback';
const HEAD_CHARS = 2400;
const TAIL_CHARS = 700;
const MAX_TOKENS = 4000;
const VERSION = 1;

// The prompt the eval tested (prompts/role_pass_forced.txt in bd-2uujx8), word for word.
const PROMPT = `You are helping a coaching app label a recorded conversation. An education officer (the COACH) watched a teacher's lesson, then talked with the teacher about it. You get an excerpt of the transcript: the start, then the end. The recording system split the audio into voices (Voice A, Voice B, sometimes Voice C) but it does NOT know who is who, and it can be wrong. Decide from what is said, never from how much each voice talks.

The OFFICER (coach): says they watched or observed the lesson, thanks the teacher for letting them observe, praises or comments on the teacher's class, asks the teacher to reflect ("what did you feel...", "how will you do it next time"), gives advice or next steps, closes the meeting.
The TEACHER: whose class it was; describes, explains or defends their own teaching and their own students; answers the officer's questions; promises what they will try.
A third voice (principal, another teacher, a child, a phone call) is neither.

Return JSON only:
{"officer_voice": "A" | "B" | "C",
 "teacher_voice": "A" | "B" | "C",
 "confidence": "high" | "medium" | "low",
 "evidence": "one short line: the words that decided it"}
Always commit to your best educated guess: never answer "unsure". If the excerpt is thin (only greetings), go by the clearest cue you have. If the voice labels look mixed (the same label sounds like the officer in one place and the teacher in another), name the voice that is the officer in MOST of the excerpt and say so in "evidence". Use "high" confidence only when the words clearly decide it; otherwise "medium" or "low", but always name one officer and one teacher.

TRANSCRIPT EXCERPT:
`;

// `[mm:ss] Label (UR): text` — the stored debrief format (observe-debrief.service.js).
const TURN = /^(\[[\d:]+\] )([^(\n]+?)( \(\w+\): )(.*)$/gm;
const LETTERS = 'ABCDEFGH';

/** The labels in order of first appearance, and the transcript with them hidden as Voice A/B/C. */
function anonymise(transcript) {
  const order = [];
  const lines = [];
  for (const m of String(transcript || '').matchAll(TURN)) {
    const label = m[2].trim();
    if (!order.includes(label)) order.push(label);
    lines.push(`${m[1]}Voice ${LETTERS[order.indexOf(label)] || '?'}: ${m[4]}`);
  }
  return { order, text: lines.join('\n') };
}

function excerpt(text) {
  return text.length <= HEAD_CHARS + TAIL_CHARS + 100 ? text : `${text.slice(0, HEAD_CHARS)}\n[...]\n${text.slice(-TAIL_CHARS)}`;
}

function buildPrompt(transcript) {
  const { order, text } = anonymise(transcript);
  return { prompt: PROMPT + excerpt(text), order };
}

/** A usable answer names one officer and one teacher among the voices that exist; anything else is a miss. */
function validate(answer, voiceCount) {
  if (!answer || typeof answer !== 'object' || Array.isArray(answer)) return null;
  const known = (v) => typeof v === 'string' && LETTERS.indexOf(v.trim().toUpperCase()) >= 0 && LETTERS.indexOf(v.trim().toUpperCase()) < voiceCount;
  if (!known(answer.officer_voice)) return null;
  const officer = LETTERS.indexOf(answer.officer_voice.trim().toUpperCase());
  let teacher;
  if (known(answer.teacher_voice)) teacher = LETTERS.indexOf(answer.teacher_voice.trim().toUpperCase());
  else if (voiceCount === 2 && (answer.teacher_voice == null || answer.teacher_voice === '')) teacher = officer === 0 ? 1 : 0;
  else return null;
  if (teacher === officer) return null;
  const confidence = ['high', 'medium', 'low'].includes(answer.confidence) ? answer.confidence : 'low';
  const evidence = typeof answer.evidence === 'string' ? answer.evidence.trim().slice(0, 300) : '';
  return { officer, teacher, confidence, evidence };
}

/** Coach, Teacher, then Other, Other 2, ... for any further voice. */
function labelMap(order, officer, teacher) {
  const map = {};
  let others = 0;
  order.forEach((label, i) => {
    if (i === officer) map[label] = 'Coach';
    else if (i === teacher) map[label] = 'Teacher';
    else { others += 1; map[label] = others === 1 ? 'Other' : `Other ${others}`; }
  });
  return map;
}

function relabelTranscript(transcript, map) {
  return String(transcript).replace(TURN, (all, ts, label, mid, rest) => `${ts}${map[label.trim()] || label}${mid}${rest}`);
}

/**
 * @param {{transcript: string, sessionId?: string}} input the stored-format transcript (word-count labels) and the session, for the log
 * @param {object} [deps] enabled(), llm.completeJson, log, now — injected by tests
 * @returns {Promise<null | {transcript: string, role_pass: object}>} null = keep the labels the caller already has
 */
async function relabel({ transcript, sessionId } = {}, deps = {}) {
  const log = deps.log || logToFile;
  const now = deps.now || (() => new Date());
  try {
    const enabled = deps.enabled || (() => require('./debrief-role-pass-switch').on());
    let on = false;
    try { on = await enabled(); } catch (_) { on = false; }
    if (!on) return null;

    const { prompt, order } = buildPrompt(transcript);
    if (order.length < 2) return null; // one voice, or not the labelled format: nothing to decide

    const llm = deps.llm || require('../gpt5-mini.service');
    let hit = null;
    let usedFallback = false;
    let usedJob = JOB;
    for (const [job, fallback] of [[JOB, false], [FALLBACK_JOB, true]]) {
      try {
        const out = await llm.completeJson(prompt, { job, maxTokens: MAX_TOKENS, label: 'debriefRolePass', keepScript: true });
        hit = validate(out && out.result, order.length);
        if (hit) { usedFallback = fallback; usedJob = job; break; }
        log('Debrief role pass: answer not usable', { sessionId, job }, 'warn');
      } catch (err) {
        log('Debrief role pass: model call failed', { sessionId, job, error: err && err.message }, 'warn');
      }
    }
    if (!hit) {
      log('Debrief role pass: no answer from either model — keeping the word-count labels', { sessionId }, 'warn');
      return null;
    }

    const map = labelMap(order, hit.officer, hit.teacher);
    const relabelled = relabelTranscript(transcript, map);
    return {
      transcript: relabelled,
      role_pass: {
        version: VERSION,
        model_job: usedJob,
        used_fallback: usedFallback,
        confidence: hit.confidence,
        evidence: hit.evidence,
        changed: relabelled !== transcript,
        label_map: map,
        at: now().toISOString(),
      },
    };
  } catch (err) {
    // Never let the role pass break a debrief: the caller keeps its labels.
    log('Debrief role pass: unexpected failure — keeping the word-count labels', { sessionId, error: err && err.message }, 'warn');
    return null;
  }
}

module.exports = { relabel, buildPrompt, validate, labelMap, JOB, FALLBACK_JOB, PROMPT };
