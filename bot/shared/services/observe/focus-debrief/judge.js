'use strict';
/**
 * Queue #444 (bd-edo026) — the coach-the-coach judge for a TARGETED debrief.
 *
 * When the guide a coach was given was the focused one (guide_snapshot.focus, set by buildFocusGuide), the debrief was
 * meant to be about ONE skill. The live judge then reads the whole conversation against the eight behaviours with no
 * idea of that, and its wins / "try" can drift to other skills or the lesson in general. This adds a block to the SAME
 * prompt, just before the transcript, saying so. The JSON contract and the rubric keys are untouched, so the validator,
 * the repair pass and every renderer work as they do. Everything else about the judge is the live prompt, byte for byte:
 * a guide with no `focus` never reaches this file.
 */

const v6 = require('../../coaching/frameworks/fico17-v6');

const MARKER = 'TRANSCRIPT OF THE OFFICER\'S DEBRIEF:';

/**
 * The block for one focus skill, or '' when the indicator is not one the Digital Coach scores.
 * `opts.context` (queue #491): the engine's coach view, handed through for the operator's judge text; the shipped block does not read it.
 */
function focusJudgeBlock(indicator, opts = {}) { // eslint-disable-line no-unused-vars
  const text = v6.indicatorText(String(indicator || ''), 'en');
  if (!text || !text.name) return '';
  return `THIS DEBRIEF WAS MEANT TO BE ABOUT ONE SKILL ONLY: "${text.name}"${text.definition ? ` (${text.definition})` : ''}. The guide the officer was given covered this skill and no other. Judge the eight behaviours as above, read through that skill:
- Every win, the "try", "missed" and "did" must come from the part of the conversation about THIS skill. Never praise or coach the officer for talking about a different skill or the lesson in general.
- If the officer opened other skills or a list of things to improve, that counts against "one_improvement_only".
- "try" is a move for the officer's NEXT debrief on THIS skill: how they ask about it, wait, and have the teacher name her own next step in it.
- If the conversation never reached this skill, say so honestly in "missed" and make "try" about getting to it. Never invent a moment.

`;
}

/** The live judge prompt with the focus block added before the transcript. Unchanged if there is no block to add. */
function withFocus(prompt, focus, opts = {}) {
  const block = focus && focus.indicator ? focusJudgeBlock(focus.indicator, opts) : '';
  if (!block || typeof prompt !== 'string') return prompt;
  const at = prompt.lastIndexOf(MARKER);
  if (at < 0) return prompt;
  return prompt.slice(0, at) + block + prompt.slice(at);
}

module.exports = { focusJudgeBlock, withFocus };
