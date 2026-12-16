'use strict';
/**
 * Queue #444 (bd-edo026) — the focused report's writing prompt, design v1. Its own id, its own file: the live narrative
 * prompt (report-v2/narrative.service.js) is never edited. The model is told about ONE indicator only (the teacher's
 * focus skill): its name, what it means, the level she is on and the next one, what was seen, and the transcript.
 * It is never shown the other ten indicators, a section, a percentage or a code, so none can reach the page.
 */

const { URDU_ADDRESS_RULE } = require('../../../../config/gender-neutral-address');
const { renderTemplate } = require('../../../prompts/template');

const PROMPT_ID = 'sd_focus_report_v1';
const LANG_NAME = { en: 'English', ur: 'Urdu' };

const PRONOUN_RULE = `ADDRESS THE TEACHER DIRECTLY, NEVER IN THIRD PERSON (mandatory): write TO her, as "you". Never "he", "she", "the teacher" or her name. We do not know her gender and must never guess it. Third-person pronouns are fine for students.`;

function langRules(language) {
  if (language === 'ur') {
    return `WRITE every string value in URDU (Nastaliq), warm and natural, EXCEPT her real quotes, kept VERBATIM in the language actually spoken, and EXCEPT pedagogical terms (open question, wait time, follow-up), kept in English (Latin letters) inline. Describe what she DID in the past tense with نے (gender-neutral); instructions use the respectful آپ-imperative (کریں، پوچھیں), never تم.
${URDU_ADDRESS_RULE}
${PRONOUN_RULE}`;
  }
  return `Write every string value in warm, specific, plain English.\n${PRONOUN_RULE}`;
}

/** The slot values of the prompt: every if/else sentence is decided here, in code. */
function focusReportSlots({ view, transcript = '', language = 'en', teacherName = 'Teacher' }) {
  const lang = language === 'ur' ? 'ur' : 'en';
  const seen = (view.evidence || []).map((e) => `- ${e.time ? `[${e.time}] ` : ''}"${e.quote}"`).join('\n');
  // A coach visit (view.source 'coach'): the level and the words are the coach's. The coach's visit ends the lesson; Rumi's own read is not shown.
  const where = view.status === 'levelled' && view.source === 'coach'
    ? `The coach who visited her class put her at "${view.levelName}" on this skill.${view.because ? ` The coach's words: ${view.because}` : ''}${seen ? `\nWhat the coach confirmed was seen:\n${seen}` : ''}\nWrite "heard" from what the coach wrote and the transcript, as what the coach saw.`
    : view.status === 'levelled'
    ? `In this lesson she is at "${view.levelName}" on this skill.${view.because ? ` Why: ${view.because}` : ''}${seen ? `\nWhat was seen:\n${seen}` : ''}`
    : 'This lesson did not cover this skill (the recording did not show it), so say nothing about how well she did it.';
  const next = view.status !== 'levelled' ? 'There is no next step to name: "try_this" is one way to make this skill show up in a lesson.'
    : view.nextLevel ? `The next step up on this skill asks: "${view.nextLevel}"` : 'She is already at the top step of this skill: the "try_this" is how to take it further.';

  return {
    teacher_name: teacherName,
    skill_name: view.name,
    definition: view.definition,
    where,
    next,
    lang_rules: langRules(lang),
    transcript: String(transcript || '').slice(0, 11000),
  };
}

// q484: the words are a template (prompt store key dc.focus.report); the slots above are filled in code. The code template is the fallback and the seed.
const TEMPLATE = `You are the NIETE Teaching Assistant, a warm, perceptive instructional coach. {{teacher_name}} is working on ONE skill only for now. Write the words of a short, focused report about THAT skill and nothing else: no other part of the lesson, no score, no percentage, no comparison with other skills.

THE SKILL: "{{skill_name}}"
What it means: {{definition}}
{{where}}
{{next}}

{{lang_rules}}

Never write an indicator code (a letter and a number), a snake_case token, a score or a percentage. Name the skill only in the words above. No coach jargon ("scaffolding", "differentiation", "metacognition"): describe the move in plain words a teacher would use.

Return STRICT JSON:
{
 "topic":"the lesson's topic in 2-4 words (in the report language)",
 "heard":"2 short sentences: what you heard her do on THIS skill in this lesson, true to the transcript. If the skill was not covered, say in one sentence that this recording did not show it.",
 "quotes":[{"quote":"a SHORT real line from the transcript showing the skill, VERBATIM in the language spoken","note":"one short sentence on what that moment shows"}],
 "try_this":"ONE concrete move for her next lesson that moves her toward the next step, in plain words, one sentence, doable tomorrow",
 "encouragement":"one warm, specific sentence about her effort on this skill (no numbers)"
}
quotes: 1 or 2 only, never invented, only lines that really appear in the TRANSCRIPT (an empty list when the skill was not covered).

LESSON LANGUAGE NOTE: the lesson may be in Urdu, English or both; keep each quote in the language it was spoken.
TRANSCRIPT:
{{transcript}}`;

/** `promptBody`: a stored template (a different wording of the same slots); absent = the code's. */
function buildFocusReportPrompt({ promptBody, ...args }) {
  return renderTemplate(promptBody || TEMPLATE, focusReportSlots(args));
}


module.exports = { PROMPT_ID, buildFocusReportPrompt, focusReportSlots, TEMPLATE };
