// child-assess-engine — web-lane driver for tests/features/web/child-assess-engine.feature: the child's assessment page
// (/sa/play.html, the battery engine) on a phone-sized Chromium with a fake microphone (bd-q8wt5e.41).
// The spec is the source of the TABLE below: one row per scenario, in spec order, id + title verbatim (W10 / validate_specs
// E-WEB-NOCODE hold the two together). The code lives in child-assess-engine/*.cjs, one part per area, each exporting
// `runs: { CTnnn: async (page, ctx) => evidence }` and optionally `order: { CTnnn: n }` (switch groups run together: an
// OFF costs the server's 60 s hold). A run returns { blocked: '<why>' } when THIS lane cannot prove the scenario — BLOCKED,
// never hidden; a scenario with no code in any part is BLOCKED as 'no driver code yet'. The page and phone: lib.cjs.
// Regenerate the table from the spec with: python3 .claude/qa/web/features/child-assess-engine/table.py
'use strict';
const fs = require('fs');
const path = require('path');

const PARTS_DIR = path.join(__dirname, 'child-assess-engine');
const runs = {}, order = {};
for (const f of fs.readdirSync(PARTS_DIR).filter((x) => x.endsWith('.cjs') && x !== 'lib.cjs').sort()) {
  const part = require(path.join(PARTS_DIR, f));
  for (const [id, fn] of Object.entries(part.runs || {})) {
    if (runs[id]) throw new Error('child-assess-engine: ' + id + ' is implemented twice (' + f + ')');
    runs[id] = fn; order[id] = (part.order || {})[id] || 0;
  }
}
const notYet = (id) => async () => ({ blocked: 'no driver code yet for ' + id });

// ── the table: spec order, id and title verbatim ─────────────────────────────────────────────────────────────────────
const TABLE = [
  { id: 'CT107', title: 'Leaving the page mid-instruction and coming back carries on in Jugnu\'s voice' },
  { id: 'CT173', title: 'A spoken part ends the subject only after N unanswered questions in a row' },
  { id: 'CT120', title: 'The phone\'s readiness is kept on the session' },
  { id: 'CT121', title: 'A test that starts with everything on the phone never asks for the network (sa_r8_offline_first)' },
  { id: 'CT140', title: 'With sa_r8_counts on, each RDF subsection has the practice and scored items the content owner asked for' },
  { id: 'CT141', title: 'With sa_r8_counts on, a story question waits 15 seconds, one replay, and Next moves on sooner' },
  { id: 'CT142', title: 'With sa_r8_counts off, every RDF subsection is as today' },
  { id: 'CT150', title: 'With sa_r9_audio on, Jugnu speaks with no microphone open, so a phone plays him at full media volume' },
  { id: 'CT151', title: 'With sa_r9_audio off, the microphone stays open for the whole battery as today' },
  { id: 'CT171', title: 'With sa_r10_bigger_audio on, an instruction reached with no tap is still heard (\'Which is bigger\')' },
  { id: 'CT172', title: 'With sa_r10_practice_gap on, the practice answer follows \'The answer is:\' without a break' },
  { id: 'CT174', title: 'With sa_r10_bigger_audio and sa_r10_practice_gap off, every clip plays on a new element as today' },
  { id: 'CT180', title: 'RDF auto, silent letter or word parts in a row end the subject' },
  { id: 'CT184', title: 'The silence stop never fires without evidence, in RDF manual, or with the switch off' },
  { id: 'CT302', title: 'The silence stop hears a child who answers quietly' },
  { id: 'CT181', title: 'The coach ends a section in RDF auto' },
  { id: 'CT204', title: 'With every sa_r28_* switch off, the battery a phone receives is exactly today\'s' },
  { id: 'CT205', title: 'With sa_r28_letter_pick on, the listen-and-tap letter sounds take the place of the read-aloud ones' },
  { id: 'CT206', title: 'With sa_r28_ceiling on, a timed task\'s grid runs past today\'s first items' },
  { id: 'CT199', title: 'With sa_r28_ceiling on, a fast child keeps getting new words until the minute ends' },
  { id: 'CT200', title: 'With sa_r28_ceiling on, an item shown for under half a second at the end of the minute is not counted as tried' },
  { id: 'CT189', title: 'With sa_r28_letter_pick on, the letter-sound picker plays a sound and is scored on the phone by the letter tapped' },
  { id: 'CT190', title: 'With sa_r28_letter_pick on, the big speaker plays the sound again and a child who never taps is not stuck' },
  { id: 'CT191', title: 'With sa_r28_letter_pick on, the first practice is shown by Jugnu and the second is the child\'s try' },
  { id: 'CT192', title: 'With sa_r28_letter_pick on, a sound that cannot play leaves out that item only and is never said by the phone\'s voice' },
  { id: 'CT193', title: 'With sa_r28_letter_pick on, coach-led, Jugnu still plays the sound and the coach sees the answer folded' },
  { id: 'CT247', title: 'With sa_r28_letter_pick on, a tap before the sound starts is logged and never scored' },
  { id: 'CT248', title: 'With sa_r28_letter_pick or sa_r28_mcq on, Next comes after 15 s coach-led and 30 s on the child\'s own' },
  { id: 'CT249', title: 'With sa_r28_letter_pick on, a replay restarts the wait for the auto replay and Next' },
  { id: 'CT250', title: 'With sa_r28_letter_pick on, coach-led, the coach is told not to say the sound' },
  { id: 'CT260', title: 'With sa_r28_letter_pick on, coach-led, the open fold never shows the letter being asked for' },
  { id: 'CT261', title: 'With sa_r28_letter_pick on, coach-led, the open fold takes the next tap and is logged' },
  { id: 'CT262', title: 'With sa_r28_letter_pick on, coach-led, the letter-sound screen fits a small phone in every state' },
  { id: 'CT263', title: 'With sa_r28_letter_pick on, coach-led, a double tap that closes the fold never also answers' },
  { id: 'CT264', title: 'With sa_r28_letter_pick on, coach-led, every opening of the fold has its closing in the log' },
  { id: 'CT265', title: 'With sa_r28_letter_pick on, coach-led, the coach\'s line keeps whole lines on a small phone' },
  { id: 'CT270', title: 'With sa_r28_letter_pick on, coach-led, every practice screen fits a small phone with all five cards reachable' },
  { id: 'CT271', title: 'With sa_r28_letter_pick and the coach\'s Skip instructions on, coach-led, the Skip shares the practice head row on a small phone' },
  { id: 'CT272', title: 'With sa_r28_letter_pick and the coach\'s Skip instructions on, coach-led, the try-again line takes the label\'s place' },
  { id: 'CT255', title: 'With sa_r28_mcq on, coach-led, the open coach fold is modal and every opening has its close' },
  { id: 'CT256', title: 'With sa_r28_mcq on, coach-led on a 360x640 phone, the coach\'s Urdu answer list keeps every line whole' },
  { id: 'CT257', title: 'With sa_r28_mcq on, coach-led on a 360x640 phone, the question card keeps its descenders and the coach\'s line stays whole' },
  { id: 'CT258', title: 'With sa_r28_mcq on, coach-led, the coach\'s Next looks like the coach\'s and stands away from the child\'s replay' },
  { id: 'CT259', title: 'With sa_r28_mcq on, the question itself counts as option 0' },
  { id: 'CT266', title: 'With sa_r28_mcq on, the coach-led phone question screen has no task title and every Urdu question is whole' },
  { id: 'CT267', title: 'With sa_r28_mcq on, the coach\'s Urdu line on the coach-led phone question screen keeps its lines apart and inside its box' },
  { id: 'CT273', title: 'With sa_r28_mcq on, the coach\'s Skip instructions sits whole in the practice question\'s top row on a phone' },
  { id: 'CT274', title: 'With sa_r28_mcq on, the practice story is its own step before the practice question' },
  { id: 'CT275', title: 'With sa_r28_mcq on, a practice story without a recording never shows on its own' },
  { id: 'CT276', title: 'With sa_r28_mcq on, the practice question fits a coach\'s phone in Urdu and English' },
  { id: 'CT277', title: 'With sa_r28_mcq on, the coach\'s fold on a phone\'s Urdu question screens holds the question and answers and never scrolls' },
  { id: 'CT278', title: 'With sa_r28_mcq on, the story questions fit a coach\'s phone inside the coach page while a session syncs' },
  { id: 'CT252', title: 'With sa_r28_letter_pick or sa_r28_mcq on, a skipped item says how long the child had' },
  { id: 'CT194', title: 'With sa_r28_mcq on, Jugnu reads the question and then each of the four answers with its card lit' },
  { id: 'CT195', title: 'With sa_r28_mcq on, a tap while the answers are read is held and the reading goes on' },
  { id: 'CT196', title: 'With sa_r28_mcq on, the replay reads the question and all four answers again and keeps the choice' },
  { id: 'CT197', title: 'With sa_r28_mcq on, the phone scores each answer and asks the same questions as before' },
  { id: 'CT198', title: 'With sa_r28_mcq on, a coach-led test still has Jugnu read the questions and answers' },
  { id: 'CT253', title: 'With sa_r28_mcq on, a coach-led story question fits a 360x640 phone in every coach state' },
  { id: 'CT254', title: 'With sa_r28_mcq on, every story and story-question result names the version of the story the child had' },
  { id: 'CT279', title: 'With sa_r28_letter_pick on, each scored letter answer says how long after the coach\'s fold closed it came' },
  { id: 'CT280', title: 'With sa_r28_mcq on, each scored story-question answer says how long after the coach\'s fold closed it came' },
  { id: 'CT281', title: 'With sa_r28_letter_pick or sa_r28_mcq on, their item screens have no Back, so a phone keeps every card and the replay in reach' },
  { id: 'CT282', title: 'With sa_r28_check_fit on, the Urdu sound check fits a 360x640 phone, both pictures tappable without scrolling' },
  { id: 'CT283', title: 'With sa_r28_letter_pick on, the letter-sound practice example in RDF auto fits a 360x640 phone without scrolling' },
  { id: 'CT284', title: 'With sa_r28_letter_pick or sa_r28_mcq on, a child alone (RDF auto) sees Next in the head row, and nothing on the screen moves when it is offered' },
  { id: 'CT291', title: 'With sa_r28_mcq on, the Urdu story question\'s card holds both lines of a two-line question in RDF auto on a phone' },
  { id: 'CT287', title: 'With sa_r28_letter_pick on, Jugnu says the practice feedback in coach-led as in RDF auto' },
  { id: 'CT288', title: 'A session page asks only for the word-timing files that exist, and the letter picker\'s prompt timings first' },
  { id: 'CT289', title: 'With sa_r28_letter_pick on, Jugnu says the picker\'s instruction in coach-led as in RDF auto' },
  { id: 'CT290', title: 'With sa_r28_letter_pick on, the picker\'s practice names the sound after a second wrong tap' },
  { id: 'CT293', title: 'With sa_r28_end_task_copy on, the coach\'s hold menu says End this task in Urdu in words of its own' },
  { id: 'CT295', title: 'With sa_r28_mcq on, a name or paired phrase in an Urdu story question or answer never splits across two lines' },
  { id: 'CT296', title: 'With sa_r28_mcq on, a two-line Urdu story question in RDF auto keeps its two lines apart on a phone' },
  { id: 'CT297', title: 'A picker sound or a story question whose clip starts and then stalls is given up, not scored as heard' },
  { id: 'CT299', title: 'With sa_r28_mcq on, the Urdu story questions\' practice in RDF auto fits a phone like the scored questions' },
  { id: 'CT330', title: 'With sa_r28_mcq_practice_first on, the story questions\' practice example comes before the story' },
  { id: 'CT331', title: 'With sa_r28_mcq_practice_first off, the story questions keep their practice example after the story, as today' },
  { id: 'CT317', title: 'With sa_letter_lists_v1 and sa_letters_plain_hamza off, every battery is served exactly as today' },
  { id: 'CT318', title: 'With sa_letter_lists_v1 on, the letter names show every letter once, and start again only while the minute runs' },
  { id: 'CT320', title: 'With sa_letters_plain_hamza on, the Urdu letter activities show plain waw and ye' },
  { id: 'CT100', title: 'Every skip and stop is one event record on the session' },
  { id: 'CT108', title: 'Back on the item screens, in RDF auto and RDF manual, replaces the answer' },
  { id: 'CT110', title: 'Next waits until Jugnu has finished the instructions' },
  { id: 'CT103', title: 'The instructions say \'say it, then press Next\' (or Done), in Urdu and English' },
  { id: 'CT104', title: 'The story shows a down arrow while more of it is below' },
  { id: 'CT105', title: 'Missing number (typed): the instructions say to press the tick' },
  { id: 'CT106', title: 'The English letter sound of T is \'ta\'' },
  { id: 'CT109', title: 'The coach\'s End test is a tap and a question, and the ended child can be restarted' },
  { id: 'CT111', title: 'Coach-led End this section skips to the next section' },
  { id: 'CT112', title: 'RDF auto, no voice heard on a read-aloud part: a reminder and one repeat' },
  { id: 'CT113', title: 'RDF auto, a part the child does not finish: move on to the next subject' },
  { id: 'CT114', title: 'RDF auto, a finished part, a coach\'s stop, or the switch off: no move-on' },
  { id: 'CT322', title: 'With sa_r29_story_read_on on, the child reads on past the minute, unrecorded, then the questions start' },
  { id: 'CT323', title: 'With sa_r29_story_read_on off or unreadable, the story ends at the minute exactly as today' },
  { id: 'CT324', title: 'With sa_r29_story_read_on on, there is no read-on where no questions follow the story' },
  { id: 'CT332', title: 'With the practice example and the read-on both on, the example comes first, then the story\'s minute and its read-on, then the questions' },
];

const scenarios = TABLE.map(({ id, title }, i) => ({ id, title, run: runs[id] || notYet(id), _i: i }))
  .sort((a, b) => ((order[a.id] || 0) - (order[b.id] || 0)) || (a._i - b._i))
  .map(({ id, title, run }) => ({ id, title, run }));

module.exports = { feature: 'child-assess-engine', spec: 'tests/features/web/child-assess-engine.feature', scenarios };
