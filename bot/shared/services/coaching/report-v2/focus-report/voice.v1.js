'use strict';
/**
 * Queue #444 (bd-edo026) — the focused report's VOICE NOTE, design v1 (operator 11 Dec: "Voice Note should also align on the
 * focus"). Its own id and file: the live voice prompt (gpt5-mini.service summarizeForVoiceDebrief) is never edited.
 * The model is told about ONE skill only and speaks what the focused report shows: where she is on the ladder, what was
 * heard, the one step. Same JSON contract as the live note ({greeting, strength, growth, closing}), so the same grounding
 * check, joiner and TTS take it unchanged. Never a score, a percentage or a number: the focused report shows none.
 */
const { voiceLanguageRules } = require('../../../../config/voice-language-rules');
const { renderTemplate } = require('../../../prompts/template');

const PROMPT_ID = 'sd_focus_voice_v1';

/** The slot values of the prompt: every if/else sentence is decided here, in code. */
function focusVoiceSlots({ view, content = null, transcript = '', language = 'en' }) {
  const lang = language === 'ur' ? 'ur' : 'en';
  const heard = content && content.heard ? content.heard : (view.because || '');
  const step = content && content.try_this ? content.try_this : (view.nextLevel || '');
  const ladder = (view.ladder || []).map((s) => s.name).join(' → ');
  const seen = (view.evidence || []).map((e) => `- "${e.quote}"`).join('\n');
  const where = view.status === 'levelled'
    ? `Her four steps on this skill are: ${ladder}. In this lesson she is on the step "${view.levelName}"${view.source === 'coach' ? ' (the coach who visited her class set it)' : ''}.\nWhat the report says it heard: ${heard}${seen ? `\nLines on record:\n${seen}` : ''}`
    : 'This lesson did not cover this skill (the recording did not show it): say so in one sentence and say nothing about how well she did it.';
  const next = view.status !== 'levelled'
    ? `The one step: ${step || 'one way to make this skill show up in a lesson'}.`
    : `The one step the report gives her: ${step || 'take the skill further, with the children doing more of the thinking'}.`;

  const languageNotes = lang === 'ur' ? `URDU LANGUAGE NOTES:
- Use natural Pakistani Urdu (not overly formal)
- Use respectful form (آپ not تم)
- GENDER — YOUR OWN voice (the coach speaking) is FEMALE. When you refer to yourself in the first person, use FEMALE Urdu verb forms: "کر رہی ہوں" (not "کر رہا ہوں"), "دیکھتی ہوں". NEVER the male forms.
- GENDER (teacher) — the teacher may be a man or a woman, so keep everything you say ABOUT or TO the teacher gender-neutral: address as آپ and use the respectful آپ-imperative (کریں، دیں، آزمائیں), never a gendered second-person verb stem.
${voiceLanguageRules('ur')}` : `ENGLISH LANGUAGE NOTES:
- Use simple, clear language
${voiceLanguageRules('en')}`;
  return {
    skill_name: view.name,
    definition: view.definition,
    where,
    next,
    target_language: lang === 'ur' ? 'Urdu' : 'English',
    language_notes: languageNotes,
    transcript: String(transcript || '').slice(0, 9000),
  };
}

// q484: the words are a template (prompt store key dc.focus.voice); the slots above are filled in code. The code template is the fallback and the seed.
const TEMPLATE = `Create a 60-second voice message script for a teacher after her lesson. She is working on ONE skill only for now, so the WHOLE voice note is about that skill and nothing else: no other part of the lesson, no score, no percentage, no number, no comparison with other skills. It says what her report already shows her.

THE SKILL: "{{skill_name}}"
What it means: {{definition}}
{{where}}
{{next}}

TARGET LANGUAGE: {{target_language}}

STRUCTURE (60 seconds total):
1. Greeting (10 seconds)
2. "strength" — where she is on the skill's steps, said by the step's NAME (never as a number), and what you heard her do on it (25 seconds)
3. "growth" — the ONE step for her next lesson, in plain words, doable tomorrow (15 seconds)
4. Encouraging closing (10 seconds)

Any example of what she did comes ONLY from the lines on record or the transcript below, in her own words. NEVER describe an activity, material, grouping or student action as something that happened unless it is there. Never say an indicator code, a score, a percentage or a count.

TONE: warm, respectful, mentor-like, conversational; supportive and growth-oriented; not overly formal or academic.

{{language_notes}}

OUTPUT — reply with ONE JSON object and nothing else: {"greeting": "...", "strength": "...", "growth": "...", "closing": "..."} — the four parts above, each holding exactly the words to be spoken (no stage directions, no labels, no markdown). They are spoken one after another as one voice note.

TRANSCRIPT (for her real lines):
{{transcript}}`;

/** `promptBody`: a stored template (a different wording of the same slots); absent = the code's. */
function buildFocusVoicePrompt({ promptBody, ...args }) {
  return renderTemplate(promptBody || TEMPLATE, focusVoiceSlots(args));
}

const FALLBACK = {
  en: {
    greeting: 'Hello, thank you for sharing your lesson.',
    where: (n, lv) => `Your focus skill is ${n}. In this lesson you are at the step called ${lv}.`,
    notCovered: (n) => `Your focus skill is ${n}. This recording did not show it.`,
    step: (s) => `For your next lesson: ${s}`,
    closing: 'One skill at a time. Well done for working on it.',
  },
  ur: {
    greeting: 'السلام علیکم، اپنا سبق شیئر کرنے کا شکریہ۔',
    where: (n, lv) => `آپ کی توجہ کی مہارت ${n} ہے۔ اس سبق میں آپ ${lv} کے مرحلے پر ہیں۔`,
    notCovered: (n) => `آپ کی توجہ کی مہارت ${n} ہے۔ اس ریکارڈنگ میں یہ نظر نہیں آئی۔`,
    step: (s) => `اگلے سبق کے لیے: ${s}`,
    closing: 'ایک وقت میں ایک مہارت۔ اس پر کام کرنے کا شکریہ۔',
  },
};

/** The note from the report's own words and the rubric alone: no model. The same four sections as the model's. */
function rubricVoiceSections(view, content, language) {
  const F = FALLBACK[language === 'ur' ? 'ur' : 'en'];
  const heard = content && content.heard ? content.heard : (view.status === 'levelled' ? view.because : '');
  const step = (content && content.try_this) || view.nextLevel || view.definition || '';
  return {
    greeting: F.greeting,
    strength: view.status === 'levelled' ? [F.where(view.name, view.levelName), heard].filter(Boolean).join(' ') : F.notCovered(view.name),
    growth: step ? F.step(step) : '',
    closing: F.closing,
  };
}

module.exports = { PROMPT_ID, buildFocusVoicePrompt, rubricVoiceSections, focusVoiceSlots, TEMPLATE };
