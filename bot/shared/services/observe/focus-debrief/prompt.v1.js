'use strict';
/**
 * Queue #444 (bd-edo026) — the targeted debrief notes, design v1. Its own id and file: the live notes prompt
 * (observe-debrief-guide.js buildGuidePrompt) is never edited. Same JSON contract as the live ur/en notes, so the same
 * gates (validateGuide) and the same renderers (WhatsApp, the portal) take it unchanged. What differs: every part is
 * about the teacher's ONE focus skill, the model is shown only that skill (its name, what it means, the step she is on,
 * the next step up, what was seen, and the transcript), never another indicator, a section, a code or a number.
 */
const { URDU_ADDRESS_RULE, URDU_THIRD_PERSON_RULE } = require('../../../config/gender-neutral-address');
const { renderTemplate } = require('../../prompts/template');

const PROMPT_ID = 'sd_focus_debrief_v1';
const LANG_NAME = { en: 'English', ur: 'Urdu (اردو)' };
const BUDGET = 2200;

/** The slot values of the prompt: every if/else sentence is decided here, in code. */
function focusDebriefSlots({ view, transcript = '', language = 'en' }) {
  const lang = language === 'ur' ? 'ur' : 'en';
  const langName = LANG_NAME[lang];
  const seen = (view.evidence || []).map((e) => `- ${e.time ? `[${e.time}] ` : ''}"${e.quote}"`).join('\n');
  const where = view.status === 'levelled'
    ? `In the lesson just observed she is at "${view.levelName}" on this skill.${view.because ? ` What the observer saw: ${view.because}` : ''}${seen ? `\nLines on record:\n${seen}` : ''}`
    : 'The observation holds nothing about this skill (it did not show in the lesson). Build the notes from the skill itself and from any real question in the transcript; say nothing about how well she did it.';
  const next = view.status !== 'levelled' ? '' : view.nextLevel
    ? `The next step up on this skill asks: "${view.nextLevel}"`
    : 'She is already at the top step: the improvement is how to take it further, with the children doing more of the thinking.';

  return {
    skill_name: view.name,
    definition: view.definition,
    where,
    next,
    lang_name: langName,
    budget: BUDGET,
    urdu_address_rule: URDU_ADDRESS_RULE,
    urdu_third_person_rule: URDU_THIRD_PERSON_RULE,
    transcript: String(transcript || '').slice(0, 9000),
  };
}

// q484: the words are a template (prompt store key dc.focus.debrief); the slots above are filled in code. The code template is the fallback and the seed.
const TEMPLATE = `You are the NIETE Teaching Assistant, preparing a school officer for their debrief conversation with a teacher they just observed. This teacher is working on ONE skill only for now, so the WHOLE debrief is about that skill: build SHORT notes about it and nothing else (scores are deliberately not shown — the notes must NEVER contain or imply a number, score or percentage).

THE SKILL: "{{skill_name}}"
What it means: {{definition}}
{{where}}
{{next}}

After the debrief, the officer's conversation is judged against a coaching rubric. These notes teach that rubric by example. THE SHAPE — four parts, every one about THIS skill:
  1. "went_well" — ONE or TWO things she did that count toward this skill, each a short plain label, a colon, then what she actually did (from the transcript or the lines on record). If she did nothing toward it, one real thing from the lesson that she can build the skill on. Never a code or word_with_underscores.
  2. "work_on_first" — exactly ONE thing: the next step on this skill, framed as a teaching MOVE. "title" is the skill's own name (or a few plain words naming the move), "seen" what the officer saw, "next_step" one concrete move toward the next step up (for the officer to know, not to say).
  3. "moment" — ONE real moment from the lesson that shows this skill (a question she asked, and what the children did with it): "text" says what happened, quoted from the transcript where possible. "answer": your own judgement of the student's answer at that moment, against the subject facts ("right", "partly right" or "wrong"; null when there is no answer to judge). "time": ONLY if that exact time is in the data, otherwise null — never invent one. If the data holds no clear moment, "moment" is null.
  4. "conversation" — what the officer says, exactly 6 lines, in this order:
     1. specific praise — one real thing she did toward this skill, never a generic "well done".
     2. the real moment — name the moment from part 3 so she knows exactly which one.
     3. ask, then wait — ONE open, reflective question about that moment (for example what she noticed about the children's answers); the officer then waits in silence.
     4. one improvement — name only the AREA (the kind of question or move), never the step itself: she names the step in line 5.
     5. the teacher names the step — an open question so SHE says her own next move; the officer never supplies it.
     6. rehearse aloud — ask her to say or do that move now, exactly as she will in class.
     Each line is only the words the officer says. No stage directions such as "(wait)": the app adds those.

Rules on every line: talk less — one or two short sentences, so the teacher does most of the talking; about the teaching moves, never about the teacher as a person; questions open, never yes/no, never leading, never "could you have done better". Plain words only: never a code, a key or a word_with_underscores. Warm, specific, anchored ONLY to real moments in the data — if the data does not clearly support something, keep it general rather than inventing it. Write ALL text in {{lang_name}}. Keep it SHORT: the whole notes, rendered, must stay under {{budget}} characters.
GENDER (mandatory): the officer AND the teacher may each be a man or a woman — never assume. Every "conversation" line is spoken TO the teacher, and every other line TO the officer, so all of them must be gender-neutral. {{urdu_address_rule}} {{urdu_third_person_rule}}

Return JSON EXACTLY: { "intro": "<one short opening line to the officer>", "went_well": ["<label: what she did>", "<optional second>"], "work_on_first": { "title": "<a few words>", "seen": "<what you saw>", "next_step": "<one move for next time>" }, "moment": { "time": "<the time from the data, or null>", "text": "<the moment>", "answer": "right"|"partly right"|"wrong"|null }, "conversation": ["<1 specific praise>", "<2 the real moment>", "<3 the open question>", "<4 the one improvement>", "<5 the question that lets the teacher name the step>", "<6 the ask to rehearse it aloud>"], "outro": "<one short closing line: no number to hand over>" }

TRANSCRIPT (for real lines and moments):
{{transcript}}`;

/** `promptBody`: a stored template (a different wording of the same slots); absent = the code's. */
function buildFocusDebriefPrompt({ promptBody, ...args }) {
  return renderTemplate(promptBody || TEMPLATE, focusDebriefSlots(args));
}

module.exports = { PROMPT_ID, buildFocusDebriefPrompt, focusDebriefSlots, TEMPLATE };
