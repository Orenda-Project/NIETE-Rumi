'use strict';
/**
 * training — the web child quiz's API contract, driven on the mock lane (bd-kbo9h0.31.19).
 *
 * The page a child plays is the portal's, but every answer it shows comes from the BOT's
 * /api/internal/wq/* routes (web-quiz-internal.routes.js, behind requireInternalKey). The lane's bot
 * serves those routes on its own port, so the scenarios whose Then steps are what those routes answer
 * (the quiz payload, the name buttons, a session row, the score, the league table, the report's
 * counting) are driven here with plain HTTP, on the run's OWN local database:
 *
 *   T983 T101 T106 T102 T103 T104 T105 T107 T108 T109 T110 T163 T710 T950
 *
 * Setup: the bot is restarted with a key and a token secret this run made up (so the driver can sign a
 * teacher's preview link and a join token exactly as the bot does, with the bot's own web-quiz-token.js),
 * and put back as it was in `finally`. Quizzes are seed-class-quiz's (four hand-written questions, no
 * model call); children are made by the API itself. Every row this block wrote is removed after it.
 *
 * The other ids of training.feature's web-quiz / portal sections are recorded BLOCKED with the reason
 * the lane cannot decide them (BLOCKED_WHY): what a browser draws, a portal page, a recording job.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const ENGINE = path.join(__dirname, '..', 'engine', 'bin');
const short = (x, n = 200) => String(x == null ? '' : x).slice(0, n);
const V = (c, ev) => [c ? 'PASS' : 'FAIL', ev];

// ── the scenario names (training.feature, verbatim) ─────────────────────────────────────────
const NAMES = {
  T1257: 'With new quizzes switched off, mine is not started and I am told why; my earlier quiz still works, and I can make it once they are back on',
  T694: 'An adult who registers on a phone a child used gets the teacher\'s /quiz straight away',
  T973: '"Create Quick Quiz" on a Digital Coach report makes the quiz for that lesson, not a list of past sessions',
  T974: 'With the one-lesson switch off, the report\'s "Create Quick Quiz" opens the quiz home as before',
  T975: 'A quiz-home link carrying another teacher\'s lesson makes nothing',
  T976: 'The quiz home opened for one lesson plan names that lesson under "Quiz from this lesson"',
  T710: 'A child refused at the join\'s last step is counted',
  T113: 'When making my quiz in the page fails for a fault on our side, I can try again',
  T114: 'After two more tries, or when the lesson itself is the reason, the page offers no "Try again"',
  T115: 'A quiz whose children\'s code has closed is shown as closed, with its questions and PDF kept',
  T116: 'An Urdu quiz on an English page reads in Nastaliq, and each answer row is one large tap target',
  T117: 'One quiz per lesson, whether I make it on my report screen or answer the WhatsApp offer',
  T983: 'A returning child plays the class quiz on the web and the teacher\'s report is scheduled',
  T101: 'A new child types their name, answers offline, and finishes with a score card',
  T106: 'A child remembered on a phone plays the same teacher\'s next quiz in one tap',
  T102: 'The first finished attempt counts; a replay on another phone is practice',
  T103: 'The class league table',
  T984: 'With the child home on, a class child\'s card still leads to the class table and the school league',
  T985: 'A class child\'s home has "My class" and "My school" under the Next tile',
  T986: 'The class table and the school league open in the child\'s language, titled with the child\'s class',
  T987: 'A class table of more than one class lets the child see their own class; Play opens the quiz in the child\'s language',
  T988: 'The class table opens at once from the card, and tells the child how they moved since last time',
  T104: 'The teacher\'s preview never counts as a child',
  T105: 'The web quiz API is closed without its key or secret, and an old code is friendly',
  T107: 'The quiz page names the teacher and the class the way the teacher\'s own texts do',
  T108: 'A web quiz\'s report counts each child\'s first finish, for my class only',
  T109: 'The quiz page lists the options in the one order every other surface uses',
  T410: 'A child of my class finds themselves by name and is never offered another child',
  T411: 'Two children of my class share a name, so the child is asked about themselves, never shown the other',
  T412: 'A child my list does not have plays as a new child of this quiz, and I can add them or say who they are',
  T497: 'A typed child I add to my class gets the next number on my list',
  T498: 'The typed name I say is a child of my list is closed, not left as a second child',
  T413: 'My report knows who in my class has not played yet',
  T414: 'A quiz I teach to two sections asks the child the class, until I say which class it was for',
  T415: 'Identity v2 off, an invited friend, or a database without the new column changes nothing that works today',
  T195: 'The things a child counts or matches on my web quiz are colour pictures',
  T196: 'A picture question whose options are emoji shows big picture tiles on my web quiz',
  T197: 'A question with picture options does not show the options twice on my web quiz',
  T198: 'Pictures on my web quiz are big enough on a small phone',
  T228: 'Picture options that look almost the same are shown close up on my web quiz',
  T199: 'Pictures on my web quiz wear my organisation\'s colours',
  T201: 'Graphs and place-value blocks on my web quiz are big enough for a child to read on a phone',
  T202: 'A matching question on my web quiz lets the child join each pair',
  T240: 'English words inside my Urdu web quiz keep normal spacing',
  T241: 'Numbers on my Urdu web quiz are written one way, as on the class register',
  T242: 'My Urdu web quiz names a child the same way on every screen',
  T170: 'The recorded "why" of a web quiz question is its reason, never praise',
  T171: 'A web quiz records its clips on first open, including the feedback for each wrong option',
  T990: 'A child plays picture, listen, order and match questions on the web',
  T178: 'Jugnu comes alive only at the moments that matter, so a child\'s data goes on the quiz',
  T992: 'No Urdu line sits on another on any quiz screen',
  T161: 'A tap anywhere on the lesson video starts it, and a video with no poster is not a dark box',
  T189: 'The web quiz plays the lighter web copy of a lesson video when one exists',
  T163: 'The page records whether it was opened in WhatsApp\'s in-app browser',
  T164: 'The message I forward for the web quiz says the child is asked only their name',
  T190: 'The phone\'s Back button inside WhatsApp\'s browser never throws a child out of the quiz by accident',
  T191: 'Sharing the scorecard to the class group keeps classmates in the teacher\'s report',
  T192: 'A reload in the middle of the lesson video carries on where it was',
  T193: 'After the quiz, a child watches another lesson video and takes its quiz without leaving the page',
  T194: 'A lesson picked from "Watch another video" keeps the teacher\'s name and sends the teacher no extra report',
  T110: 'A question that sends the child to a picture it does not have is left out of my web quiz',
  T111: 'The recorded voice on my web quiz says plain words, never maths code',
  T165: 'With my class list, my quiz children are the children on my list',
  T212: 'A child of one of my classes is never offered as a child of my other class',
  T210: 'On my own preview link I see who played and can fix a child who typed a name not on my list',
  T213: 'My "Who played?" tells me first how my class did and who has not played',
  T211: 'A child\'s practice round never shows a score the class league does not keep',
  T243: 'With the author gates on, my Urdu quiz page shows its title in Urdu',
  T996: 'With web_quiz_practice_play on, a registered teacher who taps "I want to play" plays the class\'s grade',
  T997: 'With web_quiz_practice_your_turn on, a teacher trying it as a student reads a storybook page aloud',
  T950: 'With the practice door switch off, finishing a lesson quiz is exactly as before',
  T951: 'With the switch on, a child in arm A sees no door',
  T952: 'With the switch on, a child in arm B practises five fresh questions for the test',
  T953: 'Two phones that share a child get the same practice arm',
  T954: 'A child\'s practice round never counts as a quiz the teacher gave',
  T955: 'After the restart, a child\'s arm from the first run is never reused',
};
const DRIVEN = ['T983', 'T101', 'T106', 'T102', 'T103', 'T104', 'T105', 'T107', 'T108', 'T109', 'T110', 'T163', 'T710', 'T950'];

// ── why the rest cannot be decided on this lane ─────────────────────────────────────────────
const LANE = 'the mock lane runs the bot, the worker, redis and the mock Graph API only (stack-control ports: mock, bot, redis, worker)';
const PORTAL = 'its Then steps are on the teacher\'s portal page (the quiz home / report screen of the dashboard), and ' + LANE + ': no dashboard/portal process serves that page';
const DRAWN = (what) => 'its Then steps are what the child\'s browser draws (wq.js on the portal: ' + what + '); ' + LANE + ' and drives no browser, so the bot\'s /api/internal/wq payload is reachable but does not decide it';
const IDV2 = (what) => 'needs identity v2 with a teacher class list (' + what + '): the lane\'s seed has no class list (class_lists/roster rows) for the driver teacher and no seed lever writes one; the API half is reachable once such a seed exists';
const DOORS = (what) => 'needs the child home (web_quiz_home_v3) and the class doors (web_quiz_class_doors) on a hub token the bot mints for a phone-bound child (' + what + '), and the hub/door half is drawn by wq-home.js/wq.js on the portal; ' + LANE;
const AB = (what) => 'needs the ict-quiz-practice-door-r2 A/B registry entry and arm draws (' + what + ') plus a grade 3 English lesson-plan quiz whose practice pool (test-practice/pool.repo.js) has items; the lane\'s seed holds no practice pool rows, so arm B has nothing to serve';
const CLIPS = (what) => 'needs the worker\'s read-aloud publish job to record ElevenLabs clips (' + what + ') and the spoken text of each clip read back; the lane\'s cassettes hold no TTS for these question texts, and recording them was outside this bead\'s cassette budget';
const BLOCKED_WHY = {
  T1257: 'needs a recorded lesson without a quiz on the driver (a coaching session with its transcript) and, after quiz_new_builds is switched back on, the transcript digest and generation model calls; the lane seeds no such recording here and its cassettes hold no digest for it (training-quiz-gen.cjs has the recorded-lesson levers; not wired for this scenario yet)',
  T694: 'the registration Flow is not on the mock lane for a phone the bot already decided a child (registration.cjs is excluded: the shared stack caches a registered teacher); bot/tests/quiz/child-quiz-home.test.js executes it',
  T973: PORTAL + ' ("Create Quick Quiz" on the Digital Coach report)',
  T974: PORTAL + ' ("Create Quick Quiz" with quiz_teacher_home_one_lesson off)',
  T975: PORTAL + ' (the quiz-home link with another teacher\'s lesson)',
  T976: PORTAL + ' (the quiz home opened for one lesson plan)',
  T113: PORTAL + ' (the "Try again" page of the coaching report\'s quiz), and the failure needs a generation that fails on a model or a check',
  T114: PORTAL + ' (the page with no "Try again"), after two failed generations',
  T115: PORTAL + ' (the closed quiz\'s page, its PDF and the "Try it as a student" link)',
  T116: PORTAL + ' (Nastaliq and 48 px rows are how the page draws the quiz and its edit form)',
  T117: PORTAL + ' ("Make a quiz" on the report screen), then the WhatsApp offer for the same lesson coming due',
  T984: DOORS('the folded card\'s "See my class" / "School league"'),
  T985: DOORS('"My class" / "My school" on the child\'s home'),
  T986: DOORS('the home\'s links carrying its language'),
  T987: 'needs web_quiz_class_doors on and a class table of class 3 and class 4 children, and its Then steps are the chips the page draws ("All", "Only Class 3") and where Play goes; the board\'s `only` field is reachable on the API but the chips and Play are wq.js on the portal; ' + LANE,
  T988: DRAWN('the early ask of the class table on an idle phone, the place kept in page storage, the moved-up line'),
  T410: IDV2('"Are you <first name>?" inside my class 4-A'),
  T411: IDV2('two Alis / Sanas / Hinas with full names, fathers and list numbers'),
  T412: IDV2('"Who played?" on my preview link, "This is <name>", "Add to 4-A"'),
  T497: IDV2('class 4-A with children numbered 1 to 10'),
  T498: IDV2('a list child to merge a typed name into'),
  T413: IDV2('class 4-A with some children finished'),
  T414: IDV2('my two sections 4-A and 4-B'),
  T415: IDV2('an invited friend under v2 on, and a database without quiz_share_codes.class_id — the lane\'s schema always has the column'),
  T165: IDV2('web_quiz_roster_id and a class list with roll numbers'),
  T212: IDV2('class lists "3-B" and "5-A"'),
  T210: IDV2('a class list and "Set roll no." on my preview link'),
  T213: IDV2('a class list of 30 and "Who played?"'),
  T195: DRAWN('colour pictures a child can count on a small phone'),
  T196: DRAWN('large colour picture tiles; the payload\'s pictogram marks are not the tiles the child sees'),
  T197: DRAWN('the collage left out above picture tiles'),
  T198: DRAWN('bar height, the centred third option and the zoom icon at 360 px'),
  T228: DRAWN('the close-up crop of near-identical pictures at 360 px'),
  T199: DRAWN('brand colours on drawn pictures'),
  T201: DRAWN('graph labels and place-value blocks readable on a phone'),
  T202: DRAWN('joining each pair of a matching question'),
  T240: DRAWN('word spacing of English words in Urdu lines'),
  T241: DRAWN('the roll-number keys, counters and score digits'),
  T242: DRAWN('the Urdu spelling on "Are you…?", the scorecard, the league and a challenge'),
  T992: DRAWN('Urdu lines that never touch, at two phone sizes'),
  T178: DRAWN('Jugnu\'s still pose and looping animation, reduced motion, iPhone, page hidden'),
  T161: DRAWN('the video box, Jugnu poster and a tap that starts the video'),
  T190: DRAWN('the phone\'s Back button inside WhatsApp\'s in-app browser'),
  T191: DRAWN('"Share to class group" / "Challenge a friend" opening WhatsApp from a browser with no share menu'),
  T192: DRAWN('a reload in the middle of the lesson video and "Continue"'),
  T193: DRAWN('the "Watch another video" list and the same view playing the lesson'),
  T990: DRAWN('picture, listen, order and match items as the child plays them'),
  T211: DRAWN('the practice card and what its share carries') + '; the API half (card.practice with the kept first score) is checked in T102\'s evidence',
  T170: CLIPS('the "why" clip of each question'),
  T171: CLIPS('every clip of a quiz on its first open, each wrong option\'s feedback slot'),
  T111: CLIPS('the question and option clips with the maths read as words'),
  T189: 'needs a video-bank lesson with a web copy beside it (student_videos web copy keys) and the lane\'s file store holding both videos to presign; the seed has no web copy rows, and which file plays is the page\'s player',
  T164: 'needs a class quiz handed to the teacher on WhatsApp (the message to forward is sent after a generated quiz); the lane has no generated class quiz at this point without the recorded-lesson cassettes (as T943 notes)',
  T194: 'needs the lesson bank\'s video quizzes (quizzes with quiz_source video and a video_id): the lane\'s seed keeps student_videos but no quizzes (quizzes is per-teacher, not in supabase/baseline/seed-tables.txt), so /videos/:code lists nothing to start; web-quiz-bank-fixture.cjs inserts them on the web lane only',
  T243: 'needs a class quiz the bot writes in Urdu from a lesson plan with quiz_author_gates_v2 on (a generation run whose author-gate title rewrite is the point), and the title is shown on the child\'s first screen; the lane\'s cassettes hold no Urdu lesson-plan generation for it',
  T996: PORTAL + ' ("I want to play" on the teacher\'s quiz home and the child home it opens)',
  T997: PORTAL + ' ("Try it as a student" and a storybook\'s "Your turn" with live reading)',
  T951: AB('arm A'),
  T952: AB('arm B, five fresh questions'),
  T953: AB('two phones bound to one child'),
  T954: AB('two practice rounds in arm B'),
  T955: AB('a first-run arm under ict-quiz-practice-door'),
};

// ── pure judges (a guard test loads these without a stack) ───────────────────────────────────
/** Ties share a place, places never go down, and a place is the first index of its score + 1. */
function tiesSharePlace(rows) {
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]; const p = rows[i - 1];
    if (!p) { if (r.place !== 1) return false; continue; }
    const same = p.correct === r.correct && p.total === r.total;
    if (same ? r.place !== p.place : r.place !== i + 1) return false;
  }
  return true;
}
/** A name button: exactly {chip, first, animal} (the chip is an opaque hash), a first name only (no space), no phone digits. */
function chipShapeOk(c) {
  return !!c && Object.keys(c).sort().join(',') === 'animal,chip,first' && typeof c.first === 'string'
    && c.first.length > 0 && !/\s/.test(c.first) && !/\d{5,}/.test(String(c.first) + String(c.animal));
}
/** The log ENTRIES (pino-pretty: a "[time] LEVEL: msg" line and its indented field lines) after `from` (a byte
 *  offset) that match `re`, each joined into one string, ANSI colour stripped. */
function logHits(text, re, from = 0) {
  const entries = [];
  for (const l of String(text || '').slice(from).replace(/\x1b\[[0-9;]*m/g, '').split('\n')) {
    if (/^\[\d{4}-\d\d-\d\d /.test(l) || !entries.length) entries.push(l); else entries[entries.length - 1] += '\n' + l;
  }
  return entries.filter((e) => re.test(e));
}
/** The slots in the order the page lists them, against the stored display order of a 4-option question. */
function slotsInOrder(order) { return (order || []).map((i) => 'ABCD'[i]).join(''); }

// ── the run ─────────────────────────────────────────────────────────────────────────────────
exports.NAMES = NAMES;
exports.DRIVEN = DRIVEN;
exports.BLOCKED_WHY = BLOCKED_WHY;
exports.judges = { tiesSharePlace, chipShapeOk, logHits, slotsInOrder };

exports.run = async ({ api, rec, want, sleep, dbJson, seenIds }) => {
  const mine = Object.keys(NAMES).filter((id) => want(id));
  if (!mine.length) return;
  const R = (id, verdict, ev, ms = 0) => { if (want(id) && !seenIds.has(id)) rec(id, NAMES[id], verdict, ev, ms); };
  for (const [id, why] of Object.entries(BLOCKED_WHY)) R(id, 'BLOCKED', { reason: why });
  const drive = DRIVEN.filter((id) => want(id));
  if (!drive.length) return;
  const blockAll = (why) => drive.forEach((id) => R(id, 'BLOCKED', { reason: why }));

  const DBT = require(path.join(ENGINE, 'db-target.cjs'));
  const SC = require(path.join(ENGINE, 'stack-control.cjs'));
  if (!DBT.canFlipGlobal()) return blockAll('GLOBAL_SWITCH: the web quiz block restarts the bot and writes children, sessions and app_settings — only on the run\'s own local database (E2E_LOCAL_DB=1)');
  if (!SC.runDir() || !SC.ports()) return blockAll('no RUN_DIR: the bot is restarted with a web quiz key by stack-control, which needs the mock stack');

  const { url: dbUrl, key: dbKey } = DBT.dbCreds();
  const DH = { apikey: dbKey, Authorization: `Bearer ${dbKey}`, 'Content-Type': 'application/json' };
  const db = {
    get: async (table, q) => { const r = await fetch(`${dbUrl}/rest/v1/${table}?${q}`, { headers: DH }); return r.ok ? r.json() : []; },
    post: async (table, rows) => { const r = await fetch(`${dbUrl}/rest/v1/${table}`, { method: 'POST', headers: { ...DH, Prefer: 'return=representation' }, body: JSON.stringify(rows) }); return { ok: r.ok, status: r.status, rows: await r.json().catch(() => null) }; },
    patch: async (table, q, body) => { const r = await fetch(`${dbUrl}/rest/v1/${table}?${q}`, { method: 'PATCH', headers: { ...DH, Prefer: 'return=minimal' }, body: JSON.stringify(body) }); return r.ok; },
    del: async (table, q) => { const r = await fetch(`${dbUrl}/rest/v1/${table}?${q}`, { method: 'DELETE', headers: { ...DH, Prefer: 'return=minimal' } }); return r.ok; },
  };
  const setting = {
    read: async (k) => { const rows = await db.get('app_settings', `select=value&key=eq.${k}`); return Array.isArray(rows) && rows[0] ? { value: rows[0].value } : null; },
    put: async (k, v) => { const r = await fetch(`${dbUrl}/rest/v1/app_settings?on_conflict=key`, { method: 'POST', headers: { ...DH, Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ key: k, value: v, updated_at: new Date().toISOString() }) }); return r.ok; },
    drop: (k) => db.del('app_settings', `key=eq.${k}`),
  };
  const touched = new Map();   // key -> value before (null: no row)
  const flip = async (k, v) => { if (!touched.has(k)) touched.set(k, await setting.read(k)); return v === undefined ? setting.drop(k) : setting.put(k, v); };

  // The bot's own token module, with this run's secret: a preview link and a join token signed as the bot signs them.
  const KEY = 'mock-lane-wq-' + crypto.randomBytes(6).toString('hex');
  const SECRET = 'mock-lane-wq-secret-' + crypto.randomBytes(6).toString('hex');
  const Tok = require(path.join(ROOT, 'bot', 'shared', 'services', 'quiz', 'web-quiz-token.js'));
  const signed = (fn) => { const was = process.env.WEB_QUIZ_TOKEN_SECRET; process.env.WEB_QUIZ_TOKEN_SECRET = SECRET; try { return fn(Tok); } finally { if (was === undefined) delete process.env.WEB_QUIZ_TOKEN_SECRET; else process.env.WEB_QUIZ_TOKEN_SECRET = was; } };
  const device = () => crypto.randomBytes(16).toString('base64url');

  const botLog = path.join(SC.runDir(), 'bot.log');
  const logSize = () => { try { return fs.statSync(botLog).size; } catch (_) { return 0; } };
  const logSince = (from, re) => { try { const buf = fs.readFileSync(botLog); return logHits(buf.slice(from).toString('utf8'), re); } catch (_) { return []; } };
  const mockBase = String(process.env.E2E_MOCK_URL || 'http://127.0.0.1:' + SC.ports().mock).replace(/\/+$/, '');
  const outSeq = async () => { try { return (await (await fetch(mockBase + '/outbox?after=999999999')).json()).last; } catch (_) { return null; } };

  let port = SC.ports().bot;
  const wq = async (method, p, body, { key = KEY, headers = {} } = {}) => {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/internal/wq${p}`, { method, headers: { 'Content-Type': 'application/json', ...(key != null ? { 'x-api-key': key } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
      const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (_) { j = txt ? short(txt, 160) : null; }
      return { status: r.status, body: j };
    } catch (e) { return { status: 0, body: { err: short(e.message, 120) } }; }
  };
  const getQuiz = (code, q = '') => wq('GET', `/quiz/${code}${q}`);
  const start = (code, who, dev) => wq('POST', '/session', { code, device_ref: dev, ...who });
  const qsOf = (quiz) => ((quiz.body && quiz.body.quiz && quiz.body.quiz.questions) || []);
  const wrongOf = (q) => ((q.options || []).map((o) => o.slot).find((s) => s !== q.correct_slot) || 'A');
  const answersFor = (qs, nRight, n = qs.length) => qs.slice(0, n).map((q, i) => ({ qid: q.qid, slot: i < nRight ? q.correct_slot : wrongOf(q), ms: 1500 }));
  const play = async (code, qs, who, nRight, { dev = device(), n } = {}) => {
    const s = await start(code, who, dev);
    if (s.status !== 200 || !s.body || !s.body.st) return { ok: false, start: s, dev };
    const a = await wq('POST', '/answers', { st: s.body.st, a: answersFor(qs, nRight, n) });
    const f = await wq('POST', '/finish', { st: s.body.st });
    return { ok: f.status === 200, start: s.body, st: s.body.st, answers: a, finish: f, dev };
  };

  const KIDS = [];        // student ids this block made
  const QUIZZES = [];     // quiz ids seed-class-quiz made here
  const CODES = [];       // extra share code ids inserted here
  const EXTRA_SESS = [];  // session ids inserted straight into the database
  const OTHER = [];       // the QA other teacher's user id (T108)
  const OTHER_PHONE = '100000000531';   // not a phone anyone holds: never messaged, removed in finally
  let restarted = null;
  const log0 = logSize();
  try {
    restarted = await SC.restart('bot', { INTERNAL_API_KEY: KEY, WEB_QUIZ_TOKEN_SECRET: SECRET });
    if (!(restarted && restarted.ok)) return blockAll('could not restart the bot with a web quiz key: ' + short(JSON.stringify(restarted), 160));
    port = SC.ports().bot;
    // The lane's seed carries app_settings web_quiz_identity = 'v2' (identity v2 on). These scenarios are the page's
    // name-button path, which v2 replaces (no chips, a name typed inside the hand-out's class; T415: "identity v2 off …
    // exactly as before"): switched off for this block and put back in `finally`. The identity cache is 30 s.
    const idnBefore = await setting.read('web_quiz_identity');
    await flip('web_quiz_identity', undefined);
    await sleep(31000);
    const seed = (args = []) => { const q = dbJson('seed-class-quiz', ['--language', 'en', ...args]); if (q && q.quizId) QUIZZES.push(q.quizId); return q; };
    const codeRow = async (code) => ((await db.get('quiz_share_codes', `code=eq.${code}&select=id,quiz_id,teacher_user_id,teacher_name,uses_count,active,expires_at,language`)) || [])[0] || null;
    const sessionRow = async (id) => ((await db.get('quiz_sessions', `id=eq.${id}&select=*`)) || [])[0] || null;
    const stSid = (st) => { try { return JSON.parse(Buffer.from(String(st).split('.')[0], 'base64url').toString('utf8')).sid; } catch (_) { return null; } };

    const A = seed();
    if (!A || !A.code) return blockAll('seed-class-quiz wrote no share code: ' + short(JSON.stringify(A), 160));
    const scA = await codeRow(A.code);
    if (!scA) return blockAll('the seeded share code ' + A.code + ' is not in quiz_share_codes');
    const uid = scA.teacher_user_id;
    // question 1 carries its own picture (media.question_image): the page gets a picture link for it
    const PIC = 'https://example.com/qa-seed-question-picture.png';
    await db.patch('quiz_questions', `quiz_id=eq.${A.quizId}&sort_order=eq.1`, { media: { question_image: PIC } });
    const seq0 = await outSeq();

    // ── T107 part 1: a stored name with a title; before anyone has finished the class is empty ──
    await db.patch('quiz_share_codes', `id=eq.${scA.id}`, { teacher_name: 'Mr Kamran' });
    const q0 = await getQuiz(A.code);
    if (q0.status !== 200) return blockAll('GET /quiz/' + A.code + ' answered ' + q0.status + ': ' + short(JSON.stringify(q0.body), 160));
    const qs = qsOf(q0);
    const roster = q0.body.cls && (q0.body.cls.roster || q0.body.cls.identity);

    // ── T101: a new child; "is this you?" on a first name the class has; answers twice; the score card ──
    let s = Date.now();
    const amina = await play(A.code, qs, { new: { name: 'Amina Khan', cls: '4' } }, 4);
    const aminaSid = amina.st && stSid(amina.st);
    const aminaRow = aminaSid ? await sessionRow(aminaSid) : null;
    const aminaId = aminaRow && aminaRow.student_id;
    if (aminaId) KIDS.push(aminaId);
    const ask = await start(A.code, { new: { name: 'Amina Bibi', cls: '4' } }, device());
    const forced = await start(A.code, { new: { name: 'Amina Bibi', cls: '4', force: true } }, device());
    const bibiSid = forced.body && forced.body.st ? stSid(forced.body.st) : null;
    const bibiSess = bibiSid ? await sessionRow(bibiSid) : null;
    const bibiKid = bibiSess && bibiSess.student_id ? ((await db.get('students', `id=eq.${bibiSess.student_id}&select=id,student_name,phone,enrolled_by_user_id`)) || [])[0] : null;
    if (bibiKid) KIDS.push(bibiKid.id);
    const batch = answersFor(qs, 3);
    const b1 = forced.body && forced.body.st ? await wq('POST', '/answers', { st: forced.body.st, a: batch }) : null;
    const b2 = forced.body && forced.body.st ? await wq('POST', '/answers', { st: forced.body.st, a: batch }) : null;
    const stored = bibiSid ? await db.get('quiz_answers', `session_id=eq.${bibiSid}&select=question_id,is_correct`) : [];
    const f1 = forced.body && forced.body.st ? await wq('POST', '/finish', { st: forced.body.st }) : null;
    const f2 = forced.body && forced.body.st ? await wq('POST', '/finish', { st: forced.body.st }) : null;
    const zara = await start(A.code, { new: { name: 'Zara', cls: '4' } }, device());
    const zSid = zara.body && zara.body.st ? stSid(zara.body.st) : null;
    const zaraFew = zara.body && zara.body.st ? (await wq('POST', '/answers', { st: zara.body.st, a: answersFor(qs, 1, 1) }), await wq('POST', '/finish', { st: zara.body.st })) : null;
    if (zSid) { const zr = await sessionRow(zSid); if (zr && zr.student_id) KIDS.push(zr.student_id); }
    {
      const cands = (ask.body && ask.body.candidates) || [];
      const card = f1 && f1.body && f1.body.card;
      const score = f1 && f1.body && f1.body.score;
      const review = (f1 && f1.body && f1.body.review) || [];
      const right = stored.filter((r) => r.is_correct).length;
      const checks = {
        isThisYou: ask.status === 409 && ask.body.error === 'maybe_you' && cands.length === 1 && cands[0].first === 'Amina' && chipShapeOk(cands[0]),
        newChildNoPhone: forced.status === 200 && !!bibiKid && bibiKid.phone == null && bibiKid.enrolled_by_user_id === uid,
        batchOnce: !!b1 && b1.status === 200 && (b1.body.recorded || []).length === 4 && !!b2 && b2.status === 200 && (b2.body.recorded || []).length === 0 && (b2.body.dup || []).length === 4 && stored.length === 4,
        score: !!score && score.correct === right && score.total === stored.length && right === 3 && !!card && card.stars === 3 && card.correct === 3 && card.total === 4,
        review: review.length === 4 && review.every((r) => r.qid && /^[A-D]$/.test(r.picked) && /^[A-D]/.test(r.correct_slot) && r.why === 'QA seed'),
        sameChallengeCode: !!(f1 && f1.body && f1.body.challenge_code) && f2 && f2.body && f2.body.challenge_code === f1.body.challenge_code,
        fewerThanHalf: !!zaraFew && zaraFew.status === 409 && zaraFew.body.error === 'too_few_answered',
      };
      R('T101', ...V(Object.values(checks).every(Boolean), { checks, maybeYou: { status: ask.status, body: ask.body }, student: bibiKid && { phone: bibiKid.phone, filedUnderDriverTeacher: bibiKid.enrolled_by_user_id === uid },
        batch1: b1 && b1.body, batch2: b2 && b2.body, storedAnswers: stored.length, storedRight: right, score, card: card && { stars: card.stars, correct: card.correct, total: card.total }, review: review.slice(0, 2),
        challenge: [f1 && f1.body && f1.body.challenge_code, f2 && f2.body && f2.body.challenge_code], fewer: zaraFew, roster: roster || null, identityV2Before: idnBefore }), Date.now() - s);
    }

    // ── T983 + T102: the page asks for the quiz; a returning child taps their name on another phone ──
    s = Date.now();
    const q1 = await getQuiz(A.code);
    const chips = (q1.body && q1.body.cls && q1.body.cls.chips) || [];
    const players = await db.get('quiz_sessions', `share_code_id=eq.${scA.id}&student_id=not.is.null&invited_by_student_id=is.null&select=student_id`);
    const playerIds = [...new Set((players || []).map((p) => p.student_id))];
    const uses0 = (await codeRow(A.code)).uses_count || 0;
    // Amina Khan's name button: the one card "is this you?" offered for her first name
    const aminaChip = (((ask.body && ask.body.candidates) || [])[0] || {}).chip;
    const D2 = device();
    const back = aminaChip ? await start(A.code, { chip: aminaChip, via: 'chips' }, D2) : { status: 0, body: { err: 'no Amina chip on the page' } };
    const backSid = back.body && back.body.st ? stSid(back.body.st) : null;
    const backRow = backSid ? await sessionRow(backSid) : null;
    const uses1 = (await codeRow(A.code)).uses_count || 0;
    const claim = await SC.redis(['GET', 'vq:report:scheduled:' + scA.id]);
    await sleep(1500);
    const sched = logSince(log0, new RegExp('video_quiz\\.report_scheduled[\\s\\S]*' + scA.id));
    const skipped = logSince(log0, new RegExp('video_quiz\\.report_schedule_skipped[\\s\\S]*' + scA.id));
    {
      const q1qs = qsOf(q1);
      const checks = {
        questions: q1qs.length === 4 && q1qs.every((q) => (q.options || []).length === 4 && q.options.every((o) => /^[A-D]$/.test(o.slot) && o.text) && /^[A-D]$/.test(q.correct_slot) && q.why === 'QA seed'),
        pictureLink: !!(q1qs[0] && q1qs[0].img && /\/media\//.test(q1qs[0].img)),
        oneChipPerChild: chips.length === playerIds.length && chips.every(chipShapeOk) && !chips.some((c) => /Khan|Bibi/.test(c.first)),
        sessionNoPhone: back.status === 200 && !!backRow && backRow.parent_phone == null && backRow.device_ref === D2 && backRow.source === 'share_link' && backRow.student_id === aminaId,
        usesUpByOne: uses1 === uses0 + 1,
        reportScheduledOnce: !!(claim.ok && claim.out) && sched.length === 1,
        noWhatsApp: (await outSeq()) === seq0,
      };
      R('T983', ...V(Object.values(checks).every(Boolean), { checks, chips: chips.map((c) => ({ first: c.first, animal: c.animal, keys: Object.keys(c) })), players: playerIds.length,
        q1: q1qs[0] && { options: q1qs[0].options, correct_slot: q1qs[0].correct_slot, why: q1qs[0].why, img: short(q1qs[0].img, 80) },
        session: backRow && { parent_phone: backRow.parent_phone, device_ref_is_this_browser: backRow.device_ref === D2, source: backRow.source }, uses: [uses0, uses1],
        reportClaim: claim.ok ? short(claim.out, 40) : claim.err, reportScheduledLines: sched.length, laterJoinsSkipped: skipped.length, outbox: [seq0, await outSeq()] }), Date.now() - s);
    }
    // T102: that tap was another phone after a finish → not counted (finished elsewhere); the same phone → already finished
    s = Date.now();
    const same = aminaChip ? await start(A.code, { chip: aminaChip, via: 'chips' }, amina.dev) : null;
    let replay = null;
    if (back.body && back.body.st) { await wq('POST', '/answers', { st: back.body.st, a: answersFor(qs, 0) }); replay = await wq('POST', '/finish', { st: back.body.st }); }

    // ── T103 / T104: more children, two ties, the teacher's preview, a friend through a challenge code ──
    const more = [['Bilal Ahmed', 4], ['Chand Bibi', 3], ['Dua Fatima', 2], ['Esa Khan', 2], ['Faiz Ali', 1], ['Gul Rukh', 0]];
    const played = {};
    for (const [name, right] of more) {
      const r = await play(A.code, qs, { new: { name, cls: '4', force: true } }, right);
      played[name.split(' ')[0]] = r;
      const sid = r.st && stSid(r.st); const row = sid ? await sessionRow(sid) : null; if (row && row.student_id) KIDS.push(row.student_id);
    }
    const P = signed((T) => T.signPreview({ shareCodeId: scA.id, teacherUserId: uid }));
    const Pother = signed((T) => T.signPreview({ shareCodeId: scA.id, teacherUserId: crypto.randomUUID() }));
    const pq = await getQuiz(A.code, '?p=' + encodeURIComponent(P));
    const prev = await play(A.code, qs, { p: P }, 4);
    const prevRow = prev.st ? await sessionRow(stSid(prev.st)) : null;
    const prevOther = await start(A.code, { p: Pother }, device());
    const cc = amina.finish && amina.finish.body && amina.finish.body.challenge_code;
    const friendQ = cc ? await getQuiz(cc) : null;
    const friend = cc ? await play(cc, qsOf(friendQ || {}), { new: { name: 'Iqra Noor', force: true } }, 4) : { ok: false };
    if (friend.st) { const fr = await sessionRow(stSid(friend.st)); if (fr && fr.student_id) KIDS.push(fr.student_id); }
    const chandSt = played.Chand && played.Chand.st;
    const board = await wq('GET', `/board/${A.code}?st=${encodeURIComponent(chandSt || '')}`);
    const chips2 = ((await getQuiz(A.code)).body || { cls: {} }).cls.chips || [];
    {
      const B = board.body || {};
      const finishedKids = { Amina: 4, Amina2: 3, Bilal: 4, Chand: 3, Dua: 2, Esa: 2, Faiz: 1, Gul: 0 };
      const pcts = Object.values(finishedKids).map((c) => Math.round((c / 4) * 100));
      const avg = Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length);
      const rows = B.rows || [];
      const aminaBoard = rows.filter((r) => r.first === 'Amina');
      const c102 = {
        otherPhone: back.status === 200 && back.body.counted === false && back.body.reason === 'finished_elsewhere',
        samePhone: !!same && same.status === 200 && same.body.counted === false && same.body.reason === 'already_finished',
        firstScoreKept: aminaBoard.some((r) => r.correct === 4) && !rows.some((r) => r.first === 'Amina' && r.correct === 0),
        practiceCard: !!replay && replay.status === 200 && replay.body.card && replay.body.card.practice === true && replay.body.card.kept && replay.body.card.kept.correct === 4,
      };
      R('T102', ...V(Object.values(c102).every(Boolean), { checks: c102, otherPhone: back.body && { counted: back.body.counted, reason: back.body.reason }, samePhone: same && { status: same.status, counted: same.body && same.body.counted, reason: same.body && same.body.reason },
        replay: replay && { status: replay.status, counted: replay.body && replay.body.counted, card: replay.body && replay.body.card && { practice: replay.body.card.practice, kept: replay.body.card.kept, correct: replay.body.card.correct } },
        boardAminaRows: aminaBoard, note: 'the league table is web-quiz.service board(), which reads the teacher report\'s own loader (video-quiz-report loadClassRows): one table, two readers' }), Date.now() - s);
      s = Date.now();
      const c103 = {
        rankedTiesShare: rows.length > 0 && tiesSharePlace(rows) && rows[0].place === 1 && rows[1] && rows[1].place === 1,
        firstNamesOnly: rows.every((r) => r.first && !/\s/.test(r.first) && !/Khan|Bibi|Ahmed|Fatima|Ali|Rukh/.test(r.first) && Object.keys(r).sort().join(',') === 'animal,correct,first,place,total'),
        topSevenThenMore: rows.length === 7 && B.finishers_n === 8 && B.more_n === 1,
        classAverage: B.class_avg_pct === avg,
        ownPlace: !!B.you && B.you.correct === 3 && B.you.place === 3,
        teacherAndFriendOut: !rows.some((r) => r.first === 'Iqra') && B.finishers_n === 8 && !!prev.ok && !!friend.ok,
      };
      R('T103', ...V(Object.values(c103).every(Boolean), { checks: c103, board: B, expectedAvg: avg, previewFinished: prev.ok, friendFinished: friend.ok }), Date.now() - s);
      s = Date.now();
      const c104 = {
        previewPage: pq.status === 200 && pq.body.preview === true,
        storedAsTeacher: !!prevRow && prevRow.user_id === uid && prevRow.student_id == null && prev.start && prev.start.counted === false && prev.start.reason === 'preview',
        notInRosterAverageOrTable: B.finishers_n === 8 && B.class_avg_pct === avg && chips2.length === chips.length + 6,
        otherTeacherRefused: prevOther.status === 401 && prevOther.body && prevOther.body.error === 'bad_token',
      };
      R('T104', ...V(Object.values(c104).every(Boolean), { checks: c104, previewStart: prev.start && { counted: prev.start.counted, reason: prev.start.reason }, previewRow: prevRow && { user_id_is_teacher: prevRow.user_id === uid, student_id: prevRow.student_id },
        chipsBefore: chips.length, chipsAfter: chips2.length, otherTeacher: prevOther }), Date.now() - s);
    }

    // ── T106: the teacher sends a new quiz; the phone that remembers Amina (her chip from code A) plays it in one tap ──
    s = Date.now();
    {
      const B = seed();
      const scB = B && B.code ? await codeRow(B.code) : null;
      const bq = B ? await getQuiz(B.code) : null;
      const playAs = scB && aminaChip ? await start(B.code, { chip: aminaChip, via: 'chips' }, amina.dev) : { status: 0, body: { err: 'no code B or no chip for Amina' } };
      const row = playAs.body && playAs.body.st ? await sessionRow(stSid(playAs.body.st)) : null;
      const newChip = scB && aminaId ? signed((T) => T.chipId(scB.id, aminaId)) : null;
      const stranger = scB ? signed((T) => T.chipId(scB.id, crypto.randomUUID())) : null;
      const unknown = scB ? await start(B.code, { chip: stranger, via: 'chips' }, device()) : null;
      const checks = {
        sameChild: playAs.status === 200 && !!row && row.student_id === aminaId && row.parent_phone == null && row.share_code_id === scB.id,
        noNameTyped: true,   // the request carried only the remembered chip (no `new`, no roll)
        newCodeChip: !!playAs.body && !!playAs.body.child && playAs.body.child.chip === newChip && newChip !== aminaChip && playAs.body.child.first === 'Amina',
        newCodeListsHer: !!bq && ((bq.body && bq.body.cls && bq.body.cls.chips) || []).some((c) => c.chip === newChip),
        strangerUnknown: !!unknown && unknown.status === 404 && unknown.body && unknown.body.error === 'chip_unknown',
      };
      R('T106', ...V(Object.values(checks).every(Boolean), { checks, playAs: { status: playAs.status, child: playAs.body && playAs.body.child, counted: playAs.body && playAs.body.counted },
        session: row && { same_student: row.student_id === aminaId, parent_phone: row.parent_phone }, unknownChip: unknown }), Date.now() - s);
    }

    // ── T107 part 2: after finishes, the class is the report's heading; the teacher as the forwarded text names them ──
    s = Date.now();
    {
      const q2 = await getQuiz(A.code);
      const Label = require(path.join(ROOT, 'bot', 'shared', 'services', 'quiz', 'quiz-teacher-label.js'));
      const { classHeading } = require(path.join(ROOT, 'bot', 'shared', 'utils', 'text-format.js'));
      const done = await db.get('quiz_sessions', `share_code_id=eq.${scA.id}&status=eq.completed&user_id=is.null&invited_by_student_id=is.null&select=student_class`);
      const want107 = classHeading((done || []).map((d) => d.student_class), 'en');
      const forwarded = Label.teacherLabel('Mr Kamran', 'en');
      const checks = {
        teacherAsForwarded: q0.body.cls.teacher === forwarded && forwarded === 'Teacher Kamran' && q2.body.cls.teacher === forwarded,
        classIsReportHeading: !!want107 && q2.body.cls.label === want107,
        emptyBeforeFinish: q0.body.cls.label == null,
      };
      R('T107', ...V(Object.values(checks).every(Boolean), { checks, pageTeacher: q0.body.cls.teacher, forwardedLabel: forwarded, classBefore: q0.body.cls.label, classAfter: q2.body.cls.label, reportHeading: want107,
        note: 'English quiz (the scenario\'s example). In Urdu the forwarded text says «استاد {name}» (tqTeacherNamed) and the child page «{name} ٹیچر» (storyTeacherNamed): not driven here' }), Date.now() - s);
    }

    // ── T108: a web code counts first finishes; a WhatsApp code of another teacher on the SAME quiz keeps the latest;
    //    my own preview on my WhatsApp code does not make it a web class ──
    s = Date.now();
    {
      // another teacher: the lane's database holds only the driver, so a QA teacher no one holds is written and removed after
      const made = await db.post('users', [{ phone_number: OTHER_PHONE, name: 'QA other teacher' }]);
      const other = made.ok && Array.isArray(made.rows) ? made.rows[0] : null;
      if (other) OTHER.push(other.id);
      const mkErr = [];
      const mkCode = async (teacher) => {
        const code = 'Q' + crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 7);
        const r = await db.post('quiz_share_codes', [{ code, quiz_id: A.quizId, teacher_user_id: teacher, teacher_name: 'QA', topic: A.topic, language: 'en', active: true, expires_at: new Date(Date.now() + 86400000 * 7).toISOString() }]);
        const row = r.ok && Array.isArray(r.rows) ? r.rows[0] : null; if (row) CODES.push(row.id); else mkErr.push({ status: r.status, body: short(JSON.stringify(r.rows), 200) }); return row;
      };
      const waSessions = async (sc, kidId, scores) => {
        const t0 = Date.now() - 3600000; const ids = [];
        for (let i = 0; i < scores.length; i++) {
          const at = new Date(t0 + i * 600000).toISOString();
          const r = await db.post('quiz_sessions', [{ quiz_id: A.quizId, student_id: kidId, student_name: 'Gul Rukh', student_class: '4', share_code_id: sc.id, source: 'share_link', parent_phone: '923009990' + (100 + i),
            status: 'completed', total_questions_answered: 4, correct_answers: scores[i], mastery_percentage: scores[i] * 25, completed_at: at, created_at: at, expires_at: new Date(Date.now() + 86400000).toISOString() }]);
          const row = r.ok && Array.isArray(r.rows) ? r.rows[0] : null; if (row) { EXTRA_SESS.push(row.id); ids.push(row.id); }
        }
        return ids;
      };
      const gulSt = played.Gul && played.Gul.st; const gulRow = gulSt ? await sessionRow(stSid(gulSt)) : null; const gulId = gulRow && gulRow.student_id;
      const C = other ? await mkCode(other.id) : null;
      const D = await mkCode(uid);
      const cIns = C && gulId ? await waSessions(C, gulId, [1, 4]) : [];
      const dIns = D && gulId ? await waSessions(D, gulId, [1, 4]) : [];
      const PD = D ? signed((T) => T.signPreview({ shareCodeId: D.id, teacherUserId: uid })) : null;
      const dq = D ? await getQuiz(D.code) : null;
      const dPrev = D && PD ? await play(D.code, qsOf(dq || {}), { p: PD }, 0) : { ok: false };
      const bA = await wq('GET', `/board/${A.code}`);
      const bC = C ? await wq('GET', `/board/${C.code}`) : null;
      const bD = D ? await wq('GET', `/board/${D.code}`) : null;
      const rowOf = (b, first) => ((b && b.body && b.body.rows) || []).find((r) => r.first === first);
      const checks = {
        webFirstFinish: !!rowOf(bA, 'Amina') && (bA.body.rows || []).filter((r) => r.first === 'Amina').some((r) => r.correct === 4) && !(bA.body.rows || []).some((r) => r.first === 'Amina' && r.correct === 0),
        otherTeacherWhatsAppLatest: cIns.length === 2 && !!rowOf(bC, 'Gul') && rowOf(bC, 'Gul').correct === 4 && bC.body.finishers_n === 1,
        quizUnchanged: true,
        myPreviewKeepsWhatsAppRule: dIns.length === 2 && dPrev.ok && !!rowOf(bD, 'Gul') && rowOf(bD, 'Gul').correct === 4 && bD.body.finishers_n === 1,
      };
      const quizAfter = ((await db.get('quizzes', `id=eq.${A.quizId}&select=meta`)) || [])[0];
      checks.quizUnchanged = !!quizAfter && !(quizAfter.meta && (quizAfter.meta.attempt_rule || quizAfter.meta.web_arm));
      R('T108', ...V(Object.values(checks).every(Boolean), { checks, webBoardAmina: (bA.body.rows || []).filter((r) => r.first === 'Amina'), otherTeacherCode: bC && bC.body, myWhatsAppCodeAfterPreview: bD && bD.body,
        previewFinished: dPrev.ok, otherTeacher: other ? 'found' : 'none', codeErrors: mkErr, how: 'C and D are share codes on the same quiz written straight into the database with two WhatsApp finishes of one child (no device_ref, parent_phone set, 1/4 then 4/4); the board reads the report\'s loader' }), Date.now() - s);
    }

    // ── T109: a stored display order is the order the page lists the options in, each with its own letter ──
    s = Date.now();
    {
      const q2row = ((await db.get('quiz_questions', `quiz_id=eq.${A.quizId}&sort_order=eq.2&select=*`)) || [])[0];
      const ORDER = [3, 1, 0, 2];
      const okPatch = q2row ? await db.patch('quiz_questions', `id=eq.${q2row.id}`, { media: { ...(q2row.media || {}), display_order: ORDER } }) : false;
      const after = ((await db.get('quiz_questions', `id=eq.${q2row && q2row.id}&select=*`)) || [])[0];
      const Render = require(path.join(ROOT, 'bot', 'shared', 'services', 'quiz', 'video-quiz-render.service.js'));
      const shared = after ? Render.displayOrder(after, [after.option_a, after.option_b, after.option_c, after.option_d]) : null;
      const page = (qsOf(await getQuiz(A.code)).find((q) => q.qid === (q2row && q2row.id)) || {});
      const slots = (page.options || []).map((o) => o.slot).join('');
      const texts = Object.fromEntries((page.options || []).map((o) => [o.slot, o.text]));
      const checks = {
        storedOrder: okPatch && slots === slotsInOrder(ORDER),
        sameAsWhatsAppAndKey: Array.isArray(shared) && slots === slotsInOrder(shared),
        lettersKept: !!q2row && texts.A === q2row.option_a && texts.B === q2row.option_b && texts.C === q2row.option_c && texts.D === q2row.option_d && page.correct_slot === q2row.correct_option,
      };
      R('T109', ...V(Object.values(checks).every(Boolean), { checks, stored: ORDER, page: page.options, correct_slot: page.correct_slot, sharedOrder: shared,
        note: 'video-quiz-render displayOrder is the order the WhatsApp question list and the PDF answer key are drawn in' }), Date.now() - s);
    }

    // ── T110: a stem that points at a picture it does not have is left out; with its own picture it plays ──
    s = Date.now();
    {
      const E = seed();
      const eRows = E && E.quizId ? await db.get('quiz_questions', `quiz_id=eq.${E.quizId}&select=id,sort_order&order=sort_order`) : [];
      const q4 = eRows.find((r) => r.sort_order === 4);
      const p1 = q4 ? await db.patch('quiz_questions', `id=eq.${q4.id}`, { question_text: 'Look at the pictures. Which one is a leaf?', media: null }) : false;
      const e1 = E ? await getQuiz(E.code) : null; const eq = qsOf(e1 || {});
      const full = E ? await play(E.code, eq, { new: { name: 'Hamza Ali', cls: '4', force: true } }, 3) : { ok: false };
      const two = E ? await play(E.code, eq, { new: { name: 'Hiba Ali', cls: '4', force: true } }, 2, { n: 2 }) : { ok: false };
      const one = E ? await play(E.code, eq, { new: { name: 'Huma Ali', cls: '4', force: true } }, 1, { n: 1 }) : { ok: false };
      for (const r of [full, two, one]) { const sid = r.st && stSid(r.st); const row = sid ? await sessionRow(sid) : null; if (row && row.student_id) KIDS.push(row.student_id); }
      const p2 = q4 ? await db.patch('quiz_questions', `id=eq.${q4.id}`, { question_text: 'Look at the picture. Which number is shown?', media: { question_image: PIC } }) : false;
      const e2 = E ? await getQuiz(E.code) : null; const eq2 = qsOf(e2 || {});
      const withPic = eq2.find((q) => q.qid === (q4 && q4.id));
      const checks = {
        leftOut: p1 && eq.length === 3 && !eq.some((q) => q.qid === (q4 && q4.id)) && e1.body.quiz.n === 3,
        scoreCountsThree: full.ok && full.finish.body.score.total === 3 && full.finish.body.score.correct === 3,
        halfRuleOfThree: two.ok && two.finish.body.score.total === 2 && !one.ok && one.finish && one.finish.status === 409 && one.finish.body.need === 2,
        withOwnPicturePlays: p2 && eq2.length === 4 && !!withPic && !!withPic.img,
      };
      R('T110', ...V(Object.values(checks).every(Boolean), { checks, served: eq.map((q) => short(q.text, 40)), fullScore: full.finish && full.finish.body && full.finish.body.score, twoScore: two.finish && two.finish.body && two.finish.body.score,
        oneAnswer: one.finish && one.finish.body, withPicture: withPic && { text: withPic.text, img: short(withPic.img, 60) } }), Date.now() - s);
    }

    // ── T163: the page's open event keeps iab 1 for WhatsApp's browser and 0 for the phone's browser ──
    s = Date.now();
    {
      const at = logSize();
      const WA_UA = 'Mozilla/5.0 (Linux; Android 13; SM-A145F Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36 WhatsApp/2.24.1.6';
      const CH_UA = 'Mozilla/5.0 (Linux; Android 13; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.230 Mobile Safari/537.36';
      const e1 = await wq('POST', '/e', { events: [{ n: 'page_open', code: A.code, iab: 1, ua: WA_UA }] });
      await sleep(800);
      const e2 = await wq('POST', '/e', { events: [{ n: 'page_open', code: A.code, iab: 0, ua: CH_UA }] });
      await sleep(1500);
      const lines = logSince(at, /web_quiz\.page_open/);
      const iabs = lines.map((l) => (l.match(/\biab"?\s*:\s*(\d)/) || [])[1]).filter(Boolean);
      R('T163', ...V(e1.status === 204 && e2.status === 204 && iabs[0] === '1' && iabs[1] === '0' && lines.length === 2,
        { status: [e1.status, e2.status], iab: iabs, lines: lines.map((l) => short(l, 220)) }), Date.now() - s);
    }

    // ── T710: the join switch on, phone bind off: a child picks a grade and a name, is refused at the last step, and it is logged ──
    if (want('T710')) {
      s = Date.now();
      await flip('quiz_student_join', true);
      await sleep(31000);
      const at = logSize();
      const t = signed((T) => T.sign({ k: 'j', n: T.newNonce(), l: 'en', exp: Math.floor(Date.now() / 1000) + 3600 }));
      const j = await wq('POST', '/join', { t, grade: 3, name: 'Ali' }, { headers: { 'x-wq-device': device() } });
      await sleep(1500);
      const refused = logSince(at, /web_quiz\.join_refused/);
      const bindOff = refused.filter((l) => /bind_off/.test(l));
      await flip('quiz_student_join', undefined);
      R('T710', ...V(j.status === 200 && j.body && j.body.off === true && bindOff.length === 1,
        { join: j, joinRefusedLines: refused.map((l) => short(l, 220)), phoneBind: 'web_quiz_phone_bind not set on the lane (identity flags phoneBind false)' }), Date.now() - s);
    }

    // ── T950: the practice door switch off / missing / anything but true: a grade 3 English lesson-plan quiz finishes as today ──
    if (want('T950')) {
      s = Date.now();
      const F = seed();
      if (F && F.quizId) await db.patch('quizzes', `id=eq.${F.quizId}`, { subject: 'English', grade: '3', quiz_source: 'lp_v8' });
      const fq = F ? qsOf(await getQuiz(F.code)) : [];
      const legs = {};
      const VALUES = [['missing', undefined], ['false', false], ['string "true"', 'true'], ['{"on":false}', { on: false }]];
      for (const [label, v] of VALUES) {
        await flip('ab_quiz_practice_door', v);
        await sleep(31000);
        const r = await play(F.code, fq, { new: { name: 'Kiran ' + label.replace(/\W/g, '').slice(0, 6), cls: '3', force: true } }, 4);
        const sid = r.st && stSid(r.st); const row = sid ? await sessionRow(sid) : null; if (row && row.student_id) KIDS.push(row.student_id);
        const ps = r.st ? await wq('POST', '/practice/start', { st: r.st }) : null;
        legs[label] = { finished: r.ok, keys: r.finish && r.finish.body ? Object.keys(r.finish.body).sort() : null, door: r.finish && r.finish.body ? r.finish.body.practice_door || null : null, practiceStart: ps && { status: ps.status, body: ps.body } };
      }
      const keySets = Object.values(legs).map((l) => JSON.stringify(l.keys));
      const ok = Object.values(legs).every((l) => l.finished && !l.door && l.practiceStart && l.practiceStart.status === 404 && l.practiceStart.body && l.practiceStart.body.error === 'not_found')
        && new Set(keySets).size === 1;
      R('T950', ...V(ok, { legs, sameResultEveryLeg: new Set(keySets).size === 1 }), Date.now() - s);
    }

    // ── T105: a wrong key is refused everywhere; an expired or switched-off code says "expired" with its language;
    //    with no key at all the bot refuses every call ──
    s = Date.now();
    {
      const st = amina.st || '';
      const wrong = await Promise.all([
        wq('GET', `/quiz/${A.code}`, undefined, { key: 'not-the-key' }), wq('POST', '/session', { code: A.code, new: { name: 'X' } }, { key: 'not-the-key' }),
        wq('POST', '/answers', { st, a: [] }, { key: null }), wq('POST', '/finish', { st }, { key: 'not-the-key' }), wq('GET', `/board/${A.code}`, undefined, { key: null }),
      ]);
      const past = new Date(Date.now() - 86400000).toISOString();
      await db.patch('quiz_share_codes', `id=eq.${scA.id}`, { expires_at: past });
      const expired = await getQuiz(A.code);
      await db.patch('quiz_share_codes', `id=eq.${scA.id}`, { expires_at: scA.expires_at, active: false });
      const off = await getQuiz(A.code);
      await db.patch('quiz_share_codes', `id=eq.${scA.id}`, { active: true });
      // no key: the bot restarted with INTERNAL_API_KEY and the secret empty
      const at = logSize();
      const noKey = await SC.restart('bot', { INTERNAL_API_KEY: '', WEB_QUIZ_TOKEN_SECRET: '' });
      port = SC.ports().bot;
      const closed = noKey && noKey.ok ? await Promise.all([wq('GET', `/quiz/${A.code}`), wq('POST', '/session', { code: A.code, new: { name: 'X' } }), wq('GET', `/board/${A.code}`)]) : [];
      await sleep(800);
      const notSet = logSince(at, /INTERNAL_API_KEY is not set/);
      restarted = await SC.restart('bot', { INTERNAL_API_KEY: KEY, WEB_QUIZ_TOKEN_SECRET: SECRET });
      port = SC.ports().bot;
      const checks = {
        wrongKeyRefused: wrong.every((r) => r.status === 401),
        expiredFriendly: expired.status === 410 && expired.body.error === 'expired' && expired.body.lang === 'en',
        switchedOffFriendly: off.status === 410 && off.body.error === 'expired' && off.body.lang === 'en',
        noKeyRefused: !!(noKey && noKey.ok) && closed.length === 3 && closed.every((r) => r.status === 401) && notSet.length >= 3,
      };
      R('T105', ...V(Object.values(checks).every(Boolean), { checks, wrongKey: wrong.map((r) => r.status), expired: expired, switchedOff: off, noKey: closed.map((r) => r.status), notSetLines: notSet.length,
        secretNote: 'with no INTERNAL_API_KEY the token secret derives from nothing, so the bot has neither key nor secret on the no-key leg' }), Date.now() - s);
    }
  } catch (e) {
    blockAll('the web quiz API block threw: ' + short(e && e.stack || e, 300));
  } finally {
    // put the switches back, the rows away, and the bot as the lane started it
    for (const [k, v] of touched) { try { if (v) await setting.put(k, v.value); else await setting.drop(k); } catch (_) {} }
    // seed-class-quiz --restore removes every seeded quiz's answers, sessions and share codes (the extra codes C and D,
    // the challenge codes and the database-written WhatsApp sessions all hang off quiz A); then what is left over
    try { if (QUIZZES.length) dbJson('seed-class-quiz', ['--restore']); } catch (_) {}
    try {
      if (EXTRA_SESS.length) await db.del('quiz_sessions', `id=in.(${EXTRA_SESS.join(',')})`);
      for (const id of CODES) await db.del('quiz_share_codes', `id=eq.${id}`);
      for (const id of OTHER) await db.del('users', `id=eq.${id}`);
    } catch (_) {}
    try {
      const ids = [...new Set(KIDS.filter(Boolean))];
      if (ids.length) {
        await db.del('quiz_sessions', `student_id=in.(${ids.join(',')})`);
        await db.del('quiz_share_codes', `invited_by_student_id=in.(${ids.join(',')})`);
        await db.del('students', `id=in.(${ids.join(',')})`);
      }
    } catch (_) {}
    if (restarted) { try { await SC.restart('bot', {}); } catch (_) {} }
    for (const id of DRIVEN) R(id, 'BLOCKED', { reason: 'the web quiz API block ended before this scenario was recorded' });
  }
};
