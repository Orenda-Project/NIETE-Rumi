'use strict';
/**
 * The self-administered battery engine's files at /sa/* (switch sa_engine, app_settings; OFF by default).
 *
 * The files live in dashboard/sa/ (not public/), so nothing is reachable while the switch is off: every /sa request
 * then calls next() and the portal answers exactly as it does today. ON only when the stored value is the JSON
 * boolean true (the web_quiz_brotli rule and 30 s cache, routes/web-quiz-brotli-flag.js). Served no-cache: the
 * engine's service worker keeps the offline copy, the HTTP cache never holds a stale engine. The battery files are
 * served by name from bot/shared/data/child-test/sa/ at /sa/batteries/ (nothing else in that folder's parents), with the
 * content switches applied (routes/sa-battery-switches.js: sa_practice_all_maths, sa_passage_rotation, and Wave 3's
 * sa_one_at_a_time, sa_passage_punct, sa_rdf_manual, sa_rdf_w3_forms, sa_voice_gate_v2).
 *
 * The sandbox-only "Jump to…" (RULING #43): only when SA_DEV_TOOLS=sandbox AND RAILWAY_ENVIRONMENT_NAME=sandbox are
 * both set does play.html / run.html load ./sa-dev.js (window.SA_DEV_TOOLS = true), ahead of the engine's scripts.
 * Otherwise the pages are the folder's own bytes and sa-dev.js is a 404, so staging and production cannot draw it.
 *
 * Switch sa_voice_v2 (app_settings, OFF by default): ON, a battery is served with its clip keys under sa/v2/ instead of
 * sa/v1/ (the second voice set: one South Asian voice per language), so the phone fetches and keeps the new clips under
 * new addresses. OFF, or a failed read, the battery is served exactly as before.
 *
 * Switch sa_voice_tashdeed (app_settings, OFF by default; round 4): ON with sa_voice_v2, an Urdu key that has a tashdeed
 * take (sa/v3/ur/<key>.mp3: the same voice given the narration with its doubled letters marked) is served from
 * sa/v3/ur/; every other key stays where sa_voice_v2 puts it. OFF, or sa_voice_v2 OFF, nothing changes.
 *
 * Switch sa_voice_v4 (app_settings, OFF by default): ON, every clip key is served from sa/v4/<lang>/ (the whole battery
 * voiced again, one voice per language at a child's pace, in the content reviewers' wording), whatever sa_voice_v2 and
 * sa_voice_tashdeed say. OFF, or a failed read, the battery is served exactly as those two switches serve it.
 *
 * Switch sa_letter_lists_v1 (app_settings, OFF by default): ON, the timed letter-name task <lang>.letter_names5 is served
 * as en.letter_names26 / ur.letter_names38 in its place (the version-1 lists: every letter once, repeated from the first
 * card only when the child finishes the list with time left), in tasks and in the block lists. Switch
 * sa_letters_plain_hamza (app_settings, OFF by default): ON, the other Urdu letter activities show plain waw / ye for
 * waw-hamza / ye-hamza. Both applied after the content switches (bot/shared/services/child-test/sa/letter-lists.js).
 * OFF, or a failed read, the battery is served exactly as before.
 *
 * Switch sa_voice_stream (app_settings, OFF by default): ON, the battery carries battery.ui.voice_stream = true, applied
 * after the content switches (withVoiceStream): a phone that keeps no clips (WhatsApp's browser on an iPhone gives the page
 * no service worker) or did not keep them all, while online, plays them by their URL when one clip really loads, so the
 * child starts (sa-offline.js prepareSession's 'stream' verdict; device_ready says why). OFF, or a failed read, the battery
 * is served exactly as before.
 */
const fs = require('fs');
const path = require('path');
const express = require('express');
const { createBrotliFlag } = require('./web-quiz-brotli-flag');
const { steady } = require('./sa-switch');
const { SWITCHES, MATCH, applySwitches, readOnSeconds } = require('./sa-battery-switches');
const { withLetterLists, withPlainHamza } = require('../../bot/shared/services/child-test/sa/letter-lists');

const KEY = 'sa_engine';
const VOICE_V2_KEY = 'sa_voice_v2';
const VOICE_TASHDEED_KEY = 'sa_voice_tashdeed';
const VOICE_V4_KEY = 'sa_voice_v4';
const LETTER_LISTS_KEY = 'sa_letter_lists_v1';
const PLAIN_HAMZA_KEY = 'sa_letters_plain_hamza';
const SWITCH_HOLD_KEY = 'sa_r8_switch_hold';
const VOICE_STREAM_KEY = 'sa_voice_stream';
const DIR = path.join(__dirname, '..', 'sa');
// The content lane's battery files (sa.<form>.<lang>.json), served by name at /sa/batteries/<name>.
const BATTERIES = path.join(__dirname, '..', '..', 'bot', 'shared', 'data', 'child-test', 'sa');
const BATTERY_RX = /^sa\.(coach|game)\.[A-Za-z0-9]+(\.[A-Za-z0-9]+)?\.(en|ur)\.json$/;
const DEV_PAGES = ['play.html', 'run.html'];
const DEV_TAG = '<script src="./sa-dev.js"></script>';
// Round 7b's switches (sa-battery-switches.js SWITCHES names), each read like the rest.
const R7B = ['backButton', 'endTestRestart', 'endSection', 'silenceRepeat', 'incompleteMoveOn', 'tSoundTa', 'sayThenNext',
  'storyScroll', 'audioGatedNext', 'tickPrompt',
  // round 8 (the reviewer's 28 Oct list, the child's screens)
  'r8ReadingNoDone', 'r8CompWaitNext', 'r8PracticeAutoplay', 'r8LatinDigits', 'r8MissingNumber', 'r8Layout', 'r8StorySnap',
  'r8Nudges', 'r8Highlight', 'r8LangSwitch', 'r8ReadingPosition', 'r8TimeupContinue', 'r8Counts', 'r8IosMic',
  // round 9 (the reviewer's 2 Nov list)
  'r9Audio', 'r9QuestionTime', 'r9CompText', 'r9ScrollCue', 'r9SkipInstructions', 'r9CompPerAnswer',
  // round 10 (the reviewers' 6 Nov list, the test screens)
  'r10HintOnce', 'r10PracticeNext', 'r10UrduFit', 'r10NumberFit',
  // round 10, Jugnu's voice (the reviewers' 6 Nov list, audio 3 and 4)
  'r10BiggerAudio', 'r10PracticeGap',
  // round 10, content
  'r10FluencyNoPractice',
  // round 12 (the Whole battery's "your turn" line once per run)
  'r12IntroOnce',
  // round 13 (the Whole battery's move-on rule): one row, its value read by two readers (MATCH)
  'r13WholeStopAll', 'r13WholeStopEarly',
  // round 13b (spoken questions: N unanswered in a row end the subject): one row, its value read by four readers (MATCH)
  'r13OralRule2', 'r13OralRule3', 'r13OralRule4', 'r13OralRule5',
  // round 20 (silent letter/word parts: N in a row end the subject): one row, three readers (MATCH); End this section in RDF auto
  'r20SilenceStop1', 'r20SilenceStop2', 'r20SilenceStop3', 'r20AutoEndSection',
  // round 28 (the 17 Nov evaluation meeting): the listen-and-tap letter sounds, the spoken MCQ, the ceiling extension
  'r28LetterPick', 'r28Mcq', 'r28Ceiling', 'r28StoryClock',
  // round 28, A11 (screen fit): the scroll cue's self-hold, the language toggle in a 44 px bar
  'r28CueGuard', 'r28ToggleFit', 'r28CheckFit',
  // round 28: the coach's hold menu's Urdu End this task
  'r28EndTaskCopy',
  // round 28, O-115: an unknown microphone in coach mode is tried
  'r28MicUnknown',
  // round 28: the story questions' practice example before the story
  'r28McqPracticeFirst',
  // round 30: sums written top to bottom, in columns
  'r30SumColumns'];

/** The tashdeed takes on disk (sa/v3/ur/<12 hex>.mp3), by file name; none when the folder is missing. */
function tashdeedTakes(dir = path.join(DIR, 'v3', 'ur')) {
  try { return new Set(fs.readdirSync(dir).filter((n) => /^[0-9a-f]{12}\.mp3$/.test(n))); } catch (_) { return new Set(); }
}

/** sa_voice_stream ON: the battery with battery.ui.voice_stream = true (a new object; its input is never changed). */
function withVoiceStream(battery) {
  if (!battery || typeof battery !== 'object') return battery;
  return { ...battery, ui: { ...(battery.ui || {}), voice_stream: true } };
}

/** The sandbox's dev tools: both variables, exactly 'sandbox'. Never on any other service. */
function devToolsOn(env = process.env) {
  return Boolean(env) && env.SA_DEV_TOOLS === 'sandbox' && env.RAILWAY_ENVIRONMENT_NAME === 'sandbox';
}

/**
 * A switch whose stored value is a setting, not just ON (round 29, sa_r29_story_read_on: the read-on total in seconds):
 * the house reader with `match`, and value() the last stored value it read (null before any). OFF (no row, a value
 * match refuses, a failed read) is the reader's; value() is read only while it answers ON.
 */
function valued(flag, key, match) {
  let last = null;
  const f = flag(key, (v) => { last = v; return match(v); });
  const out = () => f();
  if (typeof f.ready === 'function') out.ready = () => f.ready();
  if (typeof f.state === 'function') out.state = () => f.state();
  out.value = () => last;
  return out;
}

/** A reader that throws (a failed read) answers OFF, so warming it never fails a request. */
function safe(read) {
  const out = () => { try { return read(); } catch (_) { return false; } };
  if (typeof read.ready === 'function') out.ready = () => read.ready();
  return out;
}

/**
 * buildSaEngineRouter({ flag, on, practiceAllMaths, env }, { holdOn, made }) → router. flag(key) makes a switch reader
 * (createSaEngineRouter's); on() is the switch (default: app_settings sa_engine);
 * practiceAllMaths() and passageRotation() the content switches (app_settings sa_practice_all_maths, sa_passage_rotation);
 * voiceV2() the voice set's (app_settings sa_voice_v2); voiceTashdeed() the Urdu tashdeed takes' (sa_voice_tashdeed);
 * voiceV4() the reviewed set's (sa_voice_v4).
 */
function buildSaEngineRouter({ flag, on: reader = flag(KEY), practiceAllMaths: practiceReader = flag(SWITCHES.practiceAllMaths),
  passageRotation: rotationReader = flag(SWITCHES.passageRotation), voiceV2: voiceReader = flag(VOICE_V2_KEY),
  oneAtATime: cellReader = flag(SWITCHES.oneAtATime), passagePunct: punctReader = flag(SWITCHES.passagePunct),
  rdfManual: manualReader = flag(SWITCHES.rdfManual), rdfW3Forms: rdfW3Reader = flag(SWITCHES.rdfW3Forms),
  voiceGateV2: gateReader = flag(SWITCHES.voiceGateV2),
  compAllQuestions: compReader = flag(SWITCHES.compAllQuestions),
  cellPace: paceReader = flag(SWITCHES.cellPace),
  sectionRecording: sectionReader = flag(SWITCHES.sectionRecording),
  coachLastWord: lastWordReader = flag(SWITCHES.coachLastWord),
  cellNextOnly: nextOnlyReader = flag(SWITCHES.cellNextOnly),
  autoChildLastWord: childLastWordReader = flag(SWITCHES.autoChildLastWord),
  appAsks: appAsksReader = flag(SWITCHES.appAsks),
  urFit: urFitReader = flag(SWITCHES.urFit),
  autoNoLastWord: noLastWordReader = flag(SWITCHES.autoNoLastWord),
  voiceTashdeed: tashdeedReader = flag(VOICE_TASHDEED_KEY),
  voiceV4: v4Reader = flag(VOICE_V4_KEY),
  letterLists: letterListsReader = flag(LETTER_LISTS_KEY),
  plainHamza: plainHamzaReader = flag(PLAIN_HAMZA_KEY),
  voiceStream: streamReader = flag(VOICE_STREAM_KEY),
  r29StoryReadOn: readOnReader = valued(flag, SWITCHES.r29StoryReadOn, MATCH.r29StoryReadOn),
  holdMs, now, env, ...r7bReaders }, { holdOn, made }) {
  const router = express.Router();
  // The switch as routes/sa-switch.js reads it: the first request waits for the first read, and a failed read after an
  // ON never flaps a request to the portal's page. The content and voice switches are read the same way, so the first
  // battery after a restart carries their stored values (the engine keeps that battery offline for the session).
  const hold = { ...(holdMs != null ? { holdMs } : {}), ...(now ? { now } : {}) };
  const on = steady(reader, hold);
  const practiceAllMaths = steady(safe(practiceReader), hold);
  const passageRotation = steady(safe(rotationReader), hold);
  const voiceV2 = steady(safe(voiceReader), hold);
  const oneAtATime = steady(safe(cellReader), hold);
  const passagePunct = steady(safe(punctReader), hold);
  const rdfManual = steady(safe(manualReader), hold);
  const rdfW3Forms = steady(safe(rdfW3Reader), hold);
  const voiceGateV2 = steady(safe(gateReader), hold);
  const compAllQuestions = steady(safe(compReader), hold);
  const cellPace = steady(safe(paceReader), hold);
  const sectionRecording = steady(safe(sectionReader), hold);
  const coachLastWord = steady(safe(lastWordReader), hold);
  const cellNextOnly = steady(safe(nextOnlyReader), hold);
  const autoChildLastWord = steady(safe(childLastWordReader), hold);
  const appAsks = steady(safe(appAsksReader), hold);
  const urFit = steady(safe(urFitReader), hold);
  const autoNoLastWord = steady(safe(noLastWordReader), hold);
  const voiceTashdeed = steady(safe(tashdeedReader), hold);
  const voiceV4 = steady(safe(v4Reader), hold);
  const letterLists = steady(safe(letterListsReader), hold);
  const plainHamza = steady(safe(plainHamzaReader), hold);
  const voiceStream = steady(safe(streamReader), hold);
  const switchHold = steady(holdOn, hold);
  // round 29: the story's read-on; its total (seconds) is the row's value, read only while the switch answers ON. A
  // reader passed in without value() (tests) stands for true, the default total.
  const storyReadOn = steady(safe(readOnReader), hold);
  const readOnValue = () => { try { return typeof readOnReader.value === 'function' ? readOnReader.value() : true; } catch (_) { return null; } };
  const takes = tashdeedTakes();
  // Round 7b (sa-battery-switches.js): one switch per item, read the same way; a reader passed in wins (tests).
  const r7b = Object.fromEntries(R7B.map((k) => [k, steady(safe(r7bReaders[k] || flag(SWITCHES[k], MATCH[k])), hold)]));
  router.use('/sa', switchHold.warm(), on.warm(), practiceAllMaths.warm(), passageRotation.warm(), voiceV2.warm(), oneAtATime.warm(), passagePunct.warm(), rdfManual.warm(),
    rdfW3Forms.warm(), voiceGateV2.warm(), compAllQuestions.warm(), cellPace.warm(), sectionRecording.warm(), coachLastWord.warm(), cellNextOnly.warm(),
    autoChildLastWord.warm(), appAsks.warm(), urFit.warm(), autoNoLastWord.warm(), voiceTashdeed.warm(), voiceV4.warm(), letterLists.warm(), plainHamza.warm(), voiceStream.warm(), storyReadOn.warm(), ...R7B.map((k) => r7b[k].warm()));
  const files = express.static(DIR, {
    index: false,
    dotfiles: 'ignore',
    fallthrough: true,
    setHeaders(res) {
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Service-Worker-Allowed', '/sa/');
    },
  });
  // The dev tools, read per request (an env change on the sandbox service needs no new build).
  router.get(DEV_PAGES.map((p) => `/sa/${p}`), (req, res, next) => {
    if (!on() || !devToolsOn(env || process.env)) return next();
    const page = path.basename(req.path);
    return fs.readFile(path.join(DIR, page), 'utf8', (err, html) => {
      if (err) return next();
      const at = html.indexOf('<script');
      const out = at < 0 ? html.replace('</head>', `${DEV_TAG}\n</head>`) : `${html.slice(0, at)}${DEV_TAG}\n${html.slice(at)}`;
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Service-Worker-Allowed', '/sa/');
      return res.type('html').send(out);
    });
  });
  router.get('/sa/sa-dev.js', (req, res, next) => {
    if (!on() || !devToolsOn(env || process.env)) return next();
    res.setHeader('Cache-Control', 'no-cache');
    return res.type('application/javascript').send('window.SA_DEV_TOOLS = true;\n');
  });
  router.get('/sa/batteries/:name', (req, res, next) => {
    if (!on() || !BATTERY_RX.test(req.params.name)) return next();
    return fs.readFile(path.join(BATTERIES, req.params.name), 'utf8', (err, text) => {
      if (err) return next();
      let battery;
      try { battery = JSON.parse(text); } catch (_) { return next(); }
      res.setHeader('Cache-Control', 'no-cache');
      // sa_r8_switch_hold: say how the switches behind this battery were read, so the phone keeps only a battery built
      // from real reads ('unread': a switch has never been read, so its OFF is a guess).
      if (switchHold() === true) res.setHeader('X-SA-Switches', switchesState(made));
      let out = applySwitches(battery, {
        practiceAllMaths: practiceAllMaths() === true, passageRotation: passageRotation() === true,
        oneAtATime: oneAtATime() === true, passagePunct: passagePunct() === true, rdfManual: rdfManual() === true,
        rdfW3Forms: rdfW3Forms() === true, voiceGateV2: voiceGateV2() === true, compAllQuestions: compAllQuestions() === true,
        cellPace: cellPace() === true, sectionRecording: sectionRecording() === true,
        coachLastWord: coachLastWord() === true, cellNextOnly: cellNextOnly() === true, autoChildLastWord: autoChildLastWord() === true,
        appAsks: appAsks() === true,
        urFit: urFit() === true,
        autoNoLastWord: autoNoLastWord() === true,
        ...Object.fromEntries(R7B.map((k) => [k, r7b[k]() === true])),
        r29StoryReadOn: storyReadOn() === true ? readOnSeconds(readOnValue()) : null,
      });
      // the letter-name lists and plain waw / ye: each ON only on a real true; OFF, `out` is the battery above as it is
      if (letterLists() === true) out = withLetterLists(out);
      if (plainHamza() === true) out = withPlainHamza(out);
      // sa_voice_stream: a phone with no clips kept may stream them (the 'stream' verdict); OFF, `out` as it is
      if (voiceStream() === true) out = withVoiceStream(out);
      let v4 = false;
      try { v4 = voiceV4() === true; } catch (_) { v4 = false; }
      if (v4) return res.type('json').send(JSON.stringify(out).replace(/"sa\/v1\/(en|ur)\//g, '"sa/v4/$1/'));
      let v2 = false;
      try { v2 = voiceV2() === true; } catch (_) { v2 = false; }
      if (!v2) return res.json(out);
      let tashdeed = false;
      try { tashdeed = voiceTashdeed() === true; } catch (_) { tashdeed = false; }
      const moved = JSON.stringify(out).replace(/"sa\/v1\/(en|ur)\//g, '"sa/v2/$1/');
      return res.type('json').send(!tashdeed ? moved
        : moved.replace(/"sa\/v2\/ur\/([0-9a-f]{12}\.mp3)"/g, (m, n) => (takes.has(n) ? `"sa/v3/ur/${n}"` : m)));
    });
  });
  // On: a file the folder does not have (a clip not made yet, a typo) is a 404 here. Falling through would let the
  // portal answer its own page with 200, which the offline copy would keep as the "clip".
  const missing = (req, res) => res.status(404).type('text/plain').set('Cache-Control', 'no-store').send('not found');
  router.use('/sa', (req, res, next) => (on() ? files(req, res, () => missing(req, res)) : next()));
  return router;
}

/** The worst read state of the router's own readers ('unread' > 'held' > 'fresh'); a reader passed in has none. */
function switchesState(readers) {
  const states = readers.map((r) => (typeof r.state === 'function' ? r.state() : 'fresh'));
  if (states.includes('unread')) return 'unread';
  return states.includes('held') ? 'held' : 'fresh';
}

/**
 * createSaEngineRouter(opts) → router (opts as buildSaEngineRouter's). Every switch it reads itself goes through flag():
 * with sa_r8_switch_hold ON (default OFF), a failed read keeps the last value read instead of answering OFF, so a
 * database outage no longer serves a battery without its variants or its voice set. The hold switch keeps its own last
 * value on a failed read. opts.switchHold replaces the hold switch's reader (tests).
 */
function createSaEngineRouter(opts = {}) {
  const holdOn = opts.switchHold || createBrotliFlag({ key: SWITCH_HOLD_KEY, keepOnError: () => true });
  const made = [];
  const flag = (key, match) => {
    const f = createBrotliFlag({ key, match, keepOnError: () => holdOn() === true });
    made.push(f);
    return f;
  };
  return buildSaEngineRouter({ ...opts, flag }, { holdOn, made });
}

module.exports = { KEY, SWITCH_HOLD_KEY, VOICE_V2_KEY, VOICE_TASHDEED_KEY, VOICE_V4_KEY, LETTER_LISTS_KEY, PLAIN_HAMZA_KEY, VOICE_STREAM_KEY,
  withVoiceStream, createSaEngineRouter, devToolsOn };
