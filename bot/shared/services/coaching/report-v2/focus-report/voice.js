'use strict';
/**
 * Queue #444 (bd-edo026) — the voice note of a teacher on the skill focus (operator 11 Dec: "Voice Note should also align on
 * the focus"). generateAndSendVoiceDebrief calls focusVoiceScript FIRST; it returns null for every teacher not named in
 * app_settings.sd_focus (and on any lookup failure), and the live voice note runs exactly as before. For a focus teacher it
 * returns the script of a note about the one skill: the model call is the live one's (job coaching.voiceDebrief, same
 * parameters), the script goes through the live grounding check, and if the model fails twice the script is built from the
 * report's own words, so a focus teacher never hears the all-skills note. TTS, voice and language are the live ones (the
 * caller's). Only ur and en are handled (null for another language: the live note).
 */
const { logToFile } = require('../../../../utils/logger');
const { urduScriptOnly } = require('../../urdu-script-only');
// The live voice's grounding check (coaching/voice-grounding) is used when this branch has it; on a branch that does not
// (staging and main until it is promoted) the same four sections are parsed and joined here, with no check.
function loadGrounding() {
  try { return require('../../voice-grounding'); } catch (_) { /* not on this branch */ } // optional-require: absent on staging and main; the sections are parsed below
  const KEYS = ['greeting', 'strength', 'growth', 'closing'];
  return {
    parseSections(reply) {
      const raw = String(reply || '').trim();
      try {
        const j = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ''));
        const s = {};
        for (const k of KEYS) if (j && typeof j[k] === 'string') s[k] = j[k];
        if (Object.keys(s).length) return s;
      } catch (_) { /* whole text below */ }
      return { body: raw };
    },
    joinSections: (sections) => [...KEYS, 'body'].map((k) => (sections && typeof sections[k] === 'string' ? sections[k].trim() : '')).filter(Boolean).join('\n\n'),
    checkVoiceScript: () => ({ ok: true, problems: [] }),
    stripUngrounded: (sections) => sections,
  };
}
const VG = loadGrounding();
const { buildFocusView } = require('./view');
const { buildFocusVoicePrompt, rubricVoiceSections, PROMPT_ID } = require('./voice.v1');

// The live voice's own token budget (gpt5-mini.service VOICE_DEBRIEF_OUTPUT_TOKENS + VOICE_DEBRIEF_REASONING_HEADROOM).
const MAX_COMPLETION_TOKENS = 1500 + 6500;

/** What the focused report said (analysis_data.sd_focus_report.content), so the voice and the image agree. Null on any failure. */
async function storedReportContent(coachingSessionId) {
  if (!coachingSessionId) return null;
  try {
    const supabase = require('../../../../config/supabase');
    const { data, error } = await supabase.from('coaching_sessions').select('analysis_data').eq('id', coachingSessionId).single();
    if (error || !data) return null;
    const rec = (data.analysis_data || {}).sd_focus_report;
    return rec && rec.content && typeof rec.content === 'object' ? rec.content : null;
  } catch (_) {
    return null;
  }
}

async function draftOnce(prompt, attempt) {
  try {
    const GPT5MiniService = require('../../../gpt5-mini.service');
    const { modelFor } = require('../../../../config/model-registry');
    const response = await GPT5MiniService.openai.chat.completions.create({
      model: modelFor('coaching.voiceDebrief'),
      job: 'coaching.voiceDebrief',
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' },
      max_completion_tokens: MAX_COMPLETION_TOKENS,
      temperature: 0.7,
    });
    const sections = urduScriptOnly(VG.parseSections(response.choices[0].message.content), 'voice_debrief_script');
    return VG.joinSections(sections) ? sections : null;
  } catch (err) {
    logToFile('❌ focus voice writer failed', { error: err.message, attempt }, 'error');
    return null;
  }
}

/**
 * @param {{userId:string, coachingSessionId:string, analysis:object, transcript:string, language:string}} a
 * @returns {Promise<string|null>} the script to speak, or null: not a focus teacher (the live note runs)
 */
async function focusVoiceScript({ userId, coachingSessionId, analysis, transcript, language }) {
  if (language !== 'ur' && language !== 'en') return null;
  let focus = null;
  try {
    const cfg = require('../../../teacher-development/focus-config');
    focus = (await cfg.focusForAnalysis(userId, analysis)) || (await cfg.focusForCoachVisit(userId, analysis));
  } catch (_) {
    return null;
  }
  if (!focus) return null;

  const view = buildFocusView(analysis, focus.indicator, language);
  const content = await storedReportContent(coachingSessionId);
  // q484: the stored template for this teacher when dc_prompt_source says so, else the code's.
  const store = require('../../../prompts/prompt-store');
  const { prompt } = await store.buildWithStore(store.KEYS.FOCUS_VOICE, { userId },
    (promptBody) => buildFocusVoicePrompt({ view, content, transcript, language, ...(promptBody ? { promptBody } : {}) }));
  let sections = (await draftOnce(prompt, 1)) || (await draftOnce(prompt, 2));
  let written = Boolean(sections);
  if (sections) {
    const checked = VG.checkVoiceScript(sections, { transcript, analysis });
    if (!checked.ok) sections = VG.stripUngrounded(sections, checked.problems);
    if (!VG.joinSections(sections)) { sections = null; written = false; }
  }
  if (!sections) sections = rubricVoiceSections(view, content, language);
  logToFile('[sd-focus] focused voice note script built', { coachingSessionId, indicator: focus.indicator, prompt_id: PROMPT_ID, written });
  return VG.joinSections(sections);
}

module.exports = { focusVoiceScript, storedReportContent };
