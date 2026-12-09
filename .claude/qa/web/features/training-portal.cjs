// training-portal — web-lane driver for tests/features/web/training-portal.feature: training.feature's scenarios whose Then
// steps are on a portal page, a page the bot serves through the portal, or a portal API route (moved, ids unchanged,
// bd-kbo9h0.31.26): the teacher's quiz home, the report page's quiz, the child's web quiz, web training and the class tab.
// The spec is the source of the TABLE below (id + title verbatim, spec order; W10 holds the two together). The code lives
// in training-portal/*.cjs, one part per area, each exporting `runs: { Tnnn: async (page, ctx) => evidence }`. A run may
// return { blocked: '<the concrete missing piece>' } when this lane cannot prove the scenario; a scenario with no code in
// any part is BLOCKED 'no driver code yet', so the suite always shows the whole spec.
// Regenerate the table from the spec with: python3 .claude/qa/web/features/training-portal/table.py
'use strict';
const fs = require('fs');
const path = require('path');

const PARTS_DIR = path.join(__dirname, 'training-portal');
const runs = {};
for (const f of fs.readdirSync(PARTS_DIR).filter((x) => x.endsWith('.cjs') && x !== 'lib.cjs').sort()) {
  const part = require(path.join(PARTS_DIR, f));
  for (const [id, fn] of Object.entries(part.runs || {})) {
    if (runs[id]) throw new Error('training-portal: ' + id + ' is implemented twice (' + f + ')');
    runs[id] = fn;
  }
}
const notYet = (id) => async () => ({ blocked: 'no driver code yet for ' + id });

const TABLE = [
  { id: "T968", title: "/quiz lists a lesson plan I read in the teacher app" },
  { id: "T973", title: "\"Create Quick Quiz\" on a Digital Coach report makes the quiz for that lesson, not a list of past sessions" },
  { id: "T974", title: "With the one-lesson switch off, the report's \"Create Quick Quiz\" opens the quiz home as before" },
  { id: "T975", title: "A quiz-home link carrying another teacher's lesson makes nothing" },
  { id: "T976", title: "The quiz home opened for one lesson plan names that lesson under \"Quiz from this lesson\"" },
  { id: "T945", title: "The quiz message I send again from my quiz home is in one language, the quiz's" },
  { id: "T996", title: "With web_quiz_practice_play on, a registered teacher who taps \"I want to play\" plays the class's grade" },
  { id: "T997", title: "With web_quiz_practice_your_turn on, a teacher trying it as a student reads a storybook page aloud" },
  { id: "T113", title: "When making my quiz in the page fails for a fault on our side, I can try again" },
  { id: "T114", title: "After two more tries, or when the lesson itself is the reason, the page offers no \"Try again\"" },
  { id: "T115", title: "A quiz whose children's code has closed is shown as closed, with its questions and PDF kept" },
  { id: "T116", title: "An Urdu quiz on an English page reads in Nastaliq, and each answer row is one large tap target" },
  { id: "T117", title: "One quiz per lesson, whether I make it on my report screen or answer the WhatsApp offer" },
  { id: "T596", title: "An old quiz link, with the redirect on, opens the web quiz with one button and starts nothing in chat" },
  { id: "T988", title: "The class table opens at once from the card, and tells the child how they moved since last time" },
  { id: "T195", title: "The things a child counts or matches on my web quiz are colour pictures" },
  { id: "T196", title: "A picture question whose options are emoji shows big picture tiles on my web quiz" },
  { id: "T197", title: "A question with picture options does not show the options twice on my web quiz" },
  { id: "T198", title: "Pictures on my web quiz are big enough on a small phone" },
  { id: "T228", title: "Picture options that look almost the same are shown close up on my web quiz" },
  { id: "T199", title: "Pictures on my web quiz wear my organisation's colours" },
  { id: "T201", title: "Graphs and place-value blocks on my web quiz are big enough for a child to read on a phone" },
  { id: "T202", title: "A matching question on my web quiz lets the child join each pair" },
  { id: "T240", title: "English words inside my Urdu web quiz keep normal spacing" },
  { id: "T241", title: "Numbers on my Urdu web quiz are written one way, as on the class register" },
  { id: "T242", title: "My Urdu web quiz names a child the same way on every screen" },
  { id: "T990", title: "A child plays picture, listen, order and match questions on the web" },
  { id: "T178", title: "Jugnu comes alive only at the moments that matter, so a child's data goes on the quiz" },
  { id: "T992", title: "No Urdu line sits on another on any quiz screen" },
  { id: "T161", title: "A tap anywhere on the lesson video starts it, and a video with no poster is not a dark box" },
  { id: "T190", title: "The phone's Back button inside WhatsApp's browser never throws a child out of the quiz by accident" },
  { id: "T191", title: "Sharing the scorecard to the class group keeps classmates in the teacher's report" },
  { id: "T192", title: "A reload in the middle of the lesson video carries on where it was" },
  { id: "T193", title: "After the quiz, a child watches another lesson video and takes its quiz without leaving the page" },
  { id: "T211", title: "A child's practice round never shows a score the class league does not keep" },
  { id: "T248", title: "With web training on for me, Training opens the portal's training pages inside WhatsApp" },
  { id: "T250", title: "An expired or altered training link starts nothing and tells me how to get a new one" },
  { id: "T938", title: "A tap in my \"same child?\" queue answers from my kept queue, without working the queue out again" },
  { id: "T940", title: "While my \"same child?\" tab is open, my kept queue stays ready for my next tap, for up to an hour" },
  { id: "T941", title: "My kept \"same child?\" queue waits half an hour for my tap, and a configured test teacher's taps never hold a tier" },
  { id: "T839", title: "A child called in the class round plays the tap games as themself, and the runs say so" },
  { id: "T856", title: "A paused class round's card on my class tab says where it stopped" },
  { id: "T962", title: "My Urdu round list keeps each name whole, and a round turn is never counted, even across a restart" },
  { id: "T870", title: "A child's round game ends with the phone handed back, and a resumed turn shows the game played done" },
];

const scenarios = TABLE.map(({ id, title }) => ({ id, title, run: runs[id] || notYet(id) }));

// Run-wide set-up, once per run before any scenario (web-runner.cjs runBefore): the challenge runs' provenance columns
// (the class round's games are Challenge runs) and the video-quiz bank the bot reads once and keeps 10 minutes.
const { ensureProvenance } = require('./web-quiz-child-page/challenge.cjs');
const QuizBank = require(path.join(__dirname, '..', '..', 'shared', 'web-quiz-bank-fixture.cjs'));
async function before(ctx) { await ensureProvenance(ctx); await QuizBank.seed(ctx); }

module.exports = { feature: 'training-portal', spec: 'tests/features/web/training-portal.feature', scenarios, before };
