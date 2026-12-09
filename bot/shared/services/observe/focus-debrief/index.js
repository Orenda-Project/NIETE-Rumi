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

async function buildFocusGuide(session, language, focus) {
  if (language !== 'ur' && language !== 'en') return null;
  const S = observeStrings(language);
  const v2 = session.analysis_data || {};
  const view = buildFocusView(v2, focus.indicator, language);
  const version = versionFor(focus.debriefVersion);
  let guide;
  try {
    const GPT5MiniService = require('../../gpt5-mini.service');
    const prompt = version.prompt.buildFocusDebriefPrompt({ view, transcript: session.transcript_text, language });
    const { result } = await GPT5MiniService.completeJson(prompt, { maxTokens: 6000, label: 'observeDebriefGuide', job: 'coaching.observeDebrief' });
    Guide.validateGuide(result, S, language);
    guide = Guide.normaliseMomentAnswer(Guide.plainCodeNames(Guide.groundMomentTime(result, v2), v2));
  } catch (err) {
    logToFile('⚠️ focus debrief: model guide failed/invalid — using the rubric-built notes', { sessionId: session.id, error: err.message });
    guide = rubricGuide(view, language);
    Guide.validateGuide(guide, S, language);
  }
  guide.focus = { indicator: focus.indicator, prompt_id: version.id };
  return guide;
}

module.exports = { buildFocusGuide, rubricGuide };
