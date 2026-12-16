'use strict';
/**
 * Queue #444 (bd-edo026) — the targeted debrief notes for a teacher on the skill-focus switch. buildDebriefGuide calls
 * buildFocusGuide ONLY when focusFor(session.user_id) names a focus; any other teacher never reaches this file.
 *
 * One model attempt (the same call the live notes make: completeJson, job coaching.observeDebrief), then the live gates
 * (validateGuide: six lines, no score, within budget); on ANY failure the guide is built from the rubric's own words, so
 * the coach is never left without notes. Returns null for a coach language other than ur/en (the live notes are used).
 */
const { logToFile } = require('../../../utils/logger');
const Guide = require('../observe-debrief-guide');
const { observeStrings } = require('../observe-strings');
const { buildFocusView } = require('../../coaching/report-v2/focus-report/view');
const { versionFor } = require('./versions');

const MONTHS = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  ur: ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'],
};

/**
 * The first line of the targeted notes (operator 11 Dec: "start with explicitly that this teacher is working on <Skill>
 * since <Date>"). Written here, not by the model, so it is always there and always right: the skill's own name and the day
 * the focus began (focus.since: the entry's own date, else the day the sd_focus row was created). No date known: no date said.
 */
function openingLine(view, focus, language) {
  const m = focus && /^(\d{4})-(\d{2})-(\d{2})$/.exec(focus.since || '');
  const date = m ? `${Number(m[3])} ${MONTHS[language][Number(m[2]) - 1]} ${m[1]}` : '';
  // Urdu: no gendered verb (the teacher may be a man or a woman): "since <date>, this teacher's focus skill is <Skill>".
  if (language === 'ur') return date ? `${date} سے اس ٹیچر کی توجہ کی مہارت ${view.name} ہے۔` : `اس ٹیچر کی توجہ کی مہارت ${view.name} ہے۔`;
  return date ? `This teacher has been working on ${view.name} since ${date}.` : `This teacher is working on ${view.name}.`;
}

const FALLBACK = {
  en: {
    intro: (n) => `Notes for your talk about one skill: ${n}.`,
    wentWell: (n, q) => (q ? `${n}: you said "${q}".` : `${n}: this lesson gave you something to build on.`),
    conversation: (n) => [
      `One real thing you did toward ${n} in this lesson was a good start.`,
      'Think of one question you asked and what the children did with it.',
      'What did you notice about how the children answered that question?',
      `The area to look at today is ${n}.`,
      'What could you ask next time so the children think a little more?',
      'Say that question aloud now, as you will ask it in class.',
    ],
    outro: 'One move, tried in the next lesson.',
  },
  ur: {
    intro: (n) => `ایک مہارت پر بات کے لیے نوٹس: ${n}۔`,
    wentWell: (n, q) => (q ? `${n}: آپ نے کہا "${q}"۔` : `${n}: اس سبق میں آگے بڑھنے کے لیے کچھ موجود ہے۔`),
    conversation: (n) => [
      `اس سبق میں ${n} کی طرف آپ نے ایک اچھا قدم اٹھایا۔`,
      'ایک ایسا سوال یاد کریں جو آپ نے پوچھا اور بچوں نے اس کا کیا جواب دیا۔',
      'بچوں کے جواب میں آپ نے کیا محسوس کیا؟',
      `آج جس پہلو پر بات کرنی ہے وہ ${n} ہے۔`,
      'اگلی بار آپ کیا پوچھ سکتے ہیں کہ بچے تھوڑا اور سوچیں؟',
      'وہ سوال ابھی بلند آواز میں پوچھیں، جیسے کلاس میں پوچھیں گے۔',
    ],
    outro: 'ایک قدم، اگلے سبق میں آزمائیں۔',
  },
};

// mm:ss, zero-padded, so "0:10" and "00:10" are one time. '' when it is not a time.
function clock(t) {
  const m = /^\s*(\d{1,3}):(\d{2})\s*$/.exec(String(t == null ? '' : t));
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
}
const words = (s) => String(s || '').toLowerCase().replace(/[\p{P}\p{S}]+/gu, ' ').split(/\s+/).filter(Boolean);
// True when the two texts share a run of three words: the moment quotes (or paraphrases closely) that line.
function sharesRun(a, b) {
  const grams = new Set();
  const wa = words(a);
  for (let i = 0; i + 3 <= wa.length; i += 1) grams.add(wa.slice(i, i + 3).join(' '));
  const wb = words(b);
  for (let i = 0; i + 3 <= wb.length; i += 1) if (grams.has(wb.slice(i, i + 3).join(' '))) return true;
  return false;
}

/**
 * The moment's time for the targeted notes (operator 11 Dec: "A moment to raise (00:00)" for a moment at about 0:10).
 * The live check (groundMomentTime) keeps a time that appears ANYWHERE in the record, so a "00:00" from a range or a first
 * moment passed it. Here the time is the time of a line the record gives for THIS skill: kept when the model named one, or
 * taken from the line the moment quotes; otherwise null. A zero time is never a moment's time.
 */
function groundFocusMomentTime(guide, view) {
  const m = guide && guide.moment;
  if (!m) return guide;
  const lines = (view.evidence || []).map((e) => ({ time: clock(e.time), quote: e.quote })).filter((e) => e.time && e.time !== '00:00');
  const named = clock(m.time);
  let time = null;
  if (named && lines.some((l) => l.time === named)) time = named;
  else {
    const hit = lines.find((l) => sharesRun(m.text, l.quote));
    if (hit) time = hit.time;
  }
  return { ...guide, moment: { ...m, time } };
}

/** The notes from the rubric's own words and the record alone: no model. */
function rubricGuide(view, language) {
  const F = FALLBACK[language];
  const quote = view.evidence && view.evidence[0] ? view.evidence[0].quote : '';
  const clean = (s, max) => String(s || '').replace(/\d+\s*[/%]\s*\d*/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  return {
    intro: F.intro(view.name),
    went_well: [F.wentWell(view.name, clean(quote, 120))],
    work_on_first: {
      title: view.name,
      seen: clean(view.status === 'levelled' ? view.because : '', 220),
      next_step: clean(view.nextLevel || view.definition, 220) || view.name,
    },
    moment: null,
    conversation: F.conversation(view.name),
    outro: F.outro,
  };
}

/**
 * @param {object} [opts]  opts.context: the engine's coach view for this teacher (queue #491; skill names, trend words, dates, last
 *   promises, never a band number), present only when app_settings tde_debrief_pack has notes on. It is handed to the prompt builder
 *   as `context`. The shipped prompt (sd_focus_debrief_v1) does not read it, so the model sees the same bytes with or without it;
 *   the prompt text that uses it is the operator's.
 */
async function buildFocusGuide(session, language, focus, opts = {}) {
  if (language !== 'ur' && language !== 'en') return null;
  const S = observeStrings(language);
  const v2 = session.analysis_data || {};
  const view = buildFocusView(v2, focus.indicator, language);
  const version = versionFor(focus.debriefVersion);
  let guide;
  try {
    const GPT5MiniService = require('../../gpt5-mini.service');
    // q484: the stored template for this observer's teacher when dc_prompt_source says so, else the code's.
    const store = require('../../prompts/prompt-store');
    const { prompt } = await store.buildWithStore(store.KEYS.FOCUS_DEBRIEF, { userId: session.user_id },
      (promptBody) => version.prompt.buildFocusDebriefPrompt({ view, transcript: session.transcript_text, language, ...(opts && opts.context ? { context: opts.context } : {}), ...(promptBody && version.id === 'sd_focus_debrief_v1' ? { promptBody } : {}) }));
    const { result } = await GPT5MiniService.completeJson(prompt, { maxTokens: 6000, label: 'observeDebriefGuide', job: 'coaching.observeDebrief' });
    result.intro = openingLine(view, focus, language);
    Guide.validateGuide(result, S, language);
    guide = Guide.normaliseMomentAnswer(Guide.plainCodeNames(groundFocusMomentTime(result, view), v2));
  } catch (err) {
    logToFile('⚠️ focus debrief: model guide failed/invalid — using the rubric-built notes', { sessionId: session.id, error: err.message });
    guide = rubricGuide(view, language);
    guide.intro = openingLine(view, focus, language);
    Guide.validateGuide(guide, S, language);
  }
  guide.focus = { indicator: focus.indicator, prompt_id: version.id, ...(focus.since ? { since: focus.since, since_source: focus.sinceSource } : {}) };
  return guide;
}

module.exports = { buildFocusGuide, rubricGuide, groundFocusMomentTime };
