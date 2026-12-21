#!/usr/bin/env node
'use strict';
/* Guard (bd-kbo9h0.31.29): COA104/105/107's Given — "a wait-time card" / "a think-pair-share card", the ask alone — is
 * not met by a card that chains a second step. The 9 Dec cards written about an open loop target each chained one, and
 * the aligned engine (rightly) read no single ask in them. Red: video-reco-case had no oneStep. */
const path = require('path');
const mod = require(process.env.VRC || path.join(__dirname, 'video-reco-case.cjs'));
let fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
ok(typeof mod.oneStep === 'function', 'video-reco-case exports oneStep');
const one = mod.oneStep || (() => null);
const CHAINED = [
  'Next class, when asking why 3/7 is a proper fraction, give silent think time and one minute in pairs, then hear two different student phrasings.',
  'Next class, when revisiting proper fractions, show the 3-of-7 fraction strip: split each part in half and name the same shaded amount; wait silently 5–8 seconds before choosing someone.',
  'Next class, when using fraction strips to model 3/7, ask three open questions, wait silently, then follow up on one answer: “Why is 3/7 proper?”',
  'Next class, after asking why 3/7 is proper, wait five to eight seconds; ask for a full-sentence reason using the fraction model, then follow up if needed.',
];
for (const c of CHAINED) ok(one(c) === false, 'chained: ' + c.slice(0, 70));
const SINGLE = [
  'Next class, after each question about fraction strips, wait five seconds in silence before calling on anyone.',
  'Next class, when you ask why 3/7 is proper, let students think alone and then talk in pairs for one minute before anyone answers.',
];
ok(one(SINGLE[0]) === true, 'one step: ' + SINGLE[0].slice(0, 70));
// think-pair-share is itself "think … then pair": the chain rule must not refuse the move's own wording
ok(one(SINGLE[1]) === true, 'think-pair-share\'s own "then talk in pairs" is one move: ' + SINGLE[1].slice(0, 60));
process.exit(fail ? 1 : 0);
