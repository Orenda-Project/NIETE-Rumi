// @mock-lane — mock-capable driver (uses the mock API, not the browser DOM). Its presence enrols this feature in the mock lane; E2E_MOCK_FEATURES is derived from this marker, so there is no hardcoded list.
/* child-test.feature — mock-lane driver (bd-s1oo0.9). The coach's five-minute child test (/egra).
 *
 * SPEC AHEAD OF CODE. The feature is being built in lanes on `childtest-golive` (epic bd-s1oo0):
 * L3 draw/store, L4 conversation, L5 scoring, L6 check Flow. This driver checks, on the COMMIT UNDER
 * TEST (RUN_DIR/src, else this checkout), which lanes' files exist, and records every scenario whose
 * lane has not landed as BLOCKED "pending <lane>" — never a PASS it did not earn. When the code lands
 * the same ids are driven for real; nothing here needs rewriting except copy regexes if L4's
 * strings change (they are grounded in L4's ux-strings childTest* keys, 2026-10-02).
 *
 * DRIVEN once the code is present:
 *  · gate (text):  CT20 flag off (bot restarted without CHILD_TEST_ENABLED) · CT21 teacher denied
 *                  · CT22 region outside ICT
 *  · list (text + list):  CT09 /egra with no visit · CT10 aliases · CT03 list shape · CT11 reopen = same list
 *                  · CT12 absent → alternate promoted · CT29 done child / old button · CT30 no class list
 *  · per child (buttons + Attach → Audio / Photos & videos, fixture media from CHILD_TEST_FIXTURES_DIR):
 *                  CT04 present → Urdu script · CT05 three voice notes · CT06 maths strip photo
 *                  · CT15 photo after the next child started · CT16 no photo → force · CT23 voice in the
 *                  wrong state is not claimed · CT28 /cancel and /menu · CT19 Urdu copy
 *  · Jugnu (bd-q8wt5e.41.6, local database only: portal_child_test_sa is a global switch): CT304 the button and its
 *                  landing · CT307 every word · CT314 a waiting quiz/video keeps it · CT316 ICT leader off · CT308 teacher
 *                  · CT309 GB leader off · CT310 no link (PORTAL_URL empty) · CT312 no account, child handset, parent
 *  · own schools (../child-test-more.cjs, local database only: a small school + a synthetic coach each): the L25 list
 *                  by room, class teachers, labels, namesakes, shift and term set CT70–CT76 · roll-less and same-name
 *                  rows CT45 CT46 · v1 notes CT35–CT38 · numbered strips CT34 CT47–CT49 (printed-strip fixtures,
 *                  make-strip-fixtures.js; the child-number read is a recorded answer)
 *  · marks + check Flow (emulated; needs recorded cassettes for Soniox/OpenRouter and the stored
 *    CHILD_TEST_CHECK_FLOW_ID fixture): CT07 CT08 CT17 CT18 CT27 CT01
 *
 * VOICE NOTES AND PHOTOS (bd-q8wt5e.6.1, bd-kbo9h0.36). Child speech never lives in git. By default the notes are the
 * SYNTHETIC sample children (fixtures/whatsapp/niete/media/child-test/sample: text-to-speech, no child's voice) and what a
 * scorer would hear in them is hand-written (make-sample-child-cassettes.js, make-sample-child-marks.js), so the marks
 * scenarios run: they check what the product does with marks, not how well a model marks. With
 * CHILD_TEST_FIXTURES_DIR=none the notes and the strip photo are the older stand-in (a tone, a blank card:
 * make-stand-in-fixtures.sh) and every scoring call for them is a scripted vendor FAILURE (E2E_CASSETTE_FAULTS). So the conversation is driven for real (acks, the
 * next step, the stored keys, the photo landing, done, the visit end) and a scenario whose Thens include the marks
 * records its conversation half and stays BLOCKED on MARKS — a FAIL in that half is still a FAIL.
 *
 * v2 AND v3 (bd-q8wt5e.6.1). Each runs on its own synthetic coach (local database only): the visit key carries the
 * coach, so each gets a fresh draw at the SIM school. v2 (defaults, CHILD_TEST_STEP_NUDGE_MS=15000): CT81–CT88.
 * v3 (CHILD_TEST_BATTERY=v3): child 1 one note per task (CT51–CT53, CT56), child 2 the skip words (CT54).
 *
 * BLOCKED with a stated reason even when the code is present:
 *  CT02 offer after observe2's brief — needs the observe2 field-form + check Flows walked first; their
 *       fixtures are not stored for the emulator yet.
 *  CT14 fallback cards — the mock cannot tell an album collage from separate images; counts only.
 *  CT25 failed image send / CT26 DB save failure / CT55 a v3 gap task — driven on their own schools by child-test-more.cjs
 *  with the levers of ../niete_child_test_faults.cjs (bd-kbo9h0.31.25).
 *  (CT13 returning child, CT24 early voice note, CT31 no alternate left, CT39 a note that does not save, CT50 child
 *  numbers, CT81 two rooms, and
 *  CT27 CT42 CT18 CT63 — the child whose marks never come — are driven on their own schools by child-test-more.cjs.)
 *  CT32 is @no-mock-driver (real pixels, real phone) and is never recorded here.
 *
 * DATA. The driver coach is assigned (leader_schools, school_ext_id `E2E-CT-<driver>`) to the sandbox
 * `SIM —` school seeded by scripts/child-test/seed-sandbox.js (L3), and the row is removed in this
 * file's finally. The draw ledger has no redraw path, so every run consumes SIM children for the
 * quarter — re-seed the SIM school (never a real school) when it runs dry. Children are referred to
 * by roll number in evidence; a child's displayName is never recorded.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const V = (c, ev) => [c ? 'PASS' : 'FAIL', ev];
const B = (reason) => ['BLOCKED', { reason }];

// Spec order; CT32 is @no-mock-driver and deliberately absent.
const SCENARIOS = [
  ['CT01', 'A coach tests five children after an observation, end to end, with timings recorded', 'L6'],
  ['CT02', 'The observe2 brief ends with the child-test offer, carrying the visit', 'L4'],
  ['CT03', "Today's list shows five drawn children by full name, the returning child marked, and two alternates", 'L3'],
  ['CT04', 'Tapping a present child sends the Urdu coach script with the exact cue phrase and waits for one voice note', 'L4'],
  ['CT05', "Each block's voice note is acknowledged at once, stored, scored off the critical path, and moves to the next block", 'L5'],
  ['CT06', 'The maths voice note is followed by the strip-photo ask, and the photo completes the child', 'L5'],
  ['CT07', "When a child's marks are in, a Check button opens a pre-filled check Flow", 'L6'],
  ['CT08', "Submitting the check saves the coach's marks and edits beside the AI marks, which never change", 'L6'],
  ['CT09', "/egra outside an observation opens today's list for the coach's school without asking what it can infer", 'L3'],
  ['CT10', 'The Urdu label and the aliases open the same list as /egra', 'L4'],
  ['CT11', "Reopening today's list shows the same children with their status — the list is never redrawn", 'L3'],
  ['CT12', 'An absent or refused child is recorded with its reason and the first alternate joins the list', 'L3'],
  ['CT13', 'The returning child reads Form B; new children read Form A', 'L3'],
  ['CT14', '"Letters & words" sends the fallback cards for a child who cannot read the first line', 'L4'],
  ['CT15', 'The strip photo can arrive after the next child has started', 'L4'],
  ['CT16', 'A strip photo that never comes is scored with force, written items left for the coach', 'L5'],
  ['CT17', 'Fields the model is not confident about arrive empty and must be answered before the check saves', 'L6'],
  ['CT18', 'The coach can check between children or in one batch at the end', 'L6'],
  ['CT19', "An Urdu coach gets the whole journey in Urdu, every interactive label within WhatsApp's caps", 'L4'],
  ['CT20', 'With the flag off, /egra is inert and falls through as ordinary chat', 'L4'],
  ['CT21', 'A teacher account is told the test is for coaches, and nothing is drawn', 'L4'],
  ['CT22', 'A coach outside the ICT region gets nothing — the command does not exist for them', 'L4'],
  ['CT23', 'A voice note sent when the child test is not waiting for one is not swallowed', 'L4'],
  ['CT24', "A voice note recorded before the next block's card was sent is not filed under that block", 'L4'],
  ['CT25', 'A stimulus image that fails to send falls back to the text version, logged at error', 'L4'],
  ['CT26', 'A save failure is told to the coach plainly, never swallowed', 'L4'],
  ['CT27', 'Scoring that is still running, or failed, is shown as pending — a check is never sent on missing marks', 'L5'],
  ['CT28', '/cancel and /menu work in every child-test state, and cancelling never releases a drawn child', 'L4'],
  ['CT29', 'A child already done cannot be retested, and an old list\'s button is refused politely', 'L4'],
  ['CT30', 'A school with no Grade 3 or Grade 5 class list is told what to do, not shown an empty list', 'L3'],
  ['CT31', 'An absent child with no alternate left is recorded, and the list carries on with fewer children', 'L3'],
  ['CT33', 'The list tells the coach which children to ask the class teacher for, by name in order, and "Send to teacher" sends them', 'L4'],
  ['CT34', 'Strip photos are claimed in list order, any time during the visit or as a batch at the end', 'L4'],
  ['CT35', 'One locked voice note keeps recording through card flips', 'L4'],
  ['CT36', 'Quick sums run for the one configured number of seconds', 'L4'],
  ['CT37', 'Three voice notes sent within seconds fill the three blocks in order, none overwritten', 'L4'],
  ['CT38', 'A fourth voice note for a child whose three notes are in is not stored', 'L4'],
  ['CT39', 'A voice note that fails to save frees its block, and the next voice note fills it first', 'L4'],
  ['CT40', 'A block costs the bot two messages with the printed card', 'L4'],
  ['CT41', 'A voice note saved just before Rumi restarts is still marked, and the check still arrives', 'L4'],
  ['CT42', 'A block that cannot be marked is retried, and after the last try the check still opens', 'L4'],
  ['CT43', 'In assist mode every mark Rumi made arrives filled, and the unsure ones are named', 'L6'],
  ['CT44', 'Kept separate from the observation by default: no offer after observe2, and /egra stands alone', 'L4'],
  ['CT45', 'A drawn child with no roll number is named on the list and through the test, and nothing breaks', 'L4'],
  ['CT46', "Two children with the same name are told apart by the father's name, never by a roll", 'L4'],
  ['CT47', 'Strip photos sent out of order land on the children whose numbers they carry', 'L4'],
  ['CT48', 'A strip whose number cannot be read goes to the next child in order, and the reply says so', 'L4'],
  ['CT49', 'A number for a child whose strip is already in is not overwritten', 'L4'],
  ['CT50', 'The child number stays the same when a child is absent and an alternate steps in', 'L3'],
  ['CT61', 'The check message states only the numbers the form shows filled in, names the child, and promises two minutes', 'L6'],
  ['CT62', 'Without an observation, "Send to <name>" offers the drawn class\'s class teacher', 'L4'],
  ['CT63', 'A count typed in the check is accepted, in Latin or Urdu digits', 'L6'],
  // L26 (bd-s1oo0.46.2): the coach journey v2, the default since CONTRACT v0.14.
  ['CT80', 'v2 list — one message by classroom with Start and Send to the teachers', 'L4'],
  ['CT81', 'v2 Send to the teachers — each class teacher gets only their own room, in their own language', 'L4'],
  ['CT82', 'v2 before the first child — the setup picture, once per visit', 'L4'],
  ['CT83', 'v2 presence — "Child n of 5 · <name · class · teacher>" with the greeting to say', 'L4'],
  ['CT84', 'v2 steps — three plain-text messages, no buttons, the words to say in «quotes»', 'L4'],
  ['CT85', 'v2 auto-advance — the next child follows the third note', 'L5'],
  ['CT86', 'v2 end of the visit — minutes, results, one review', 'L5'],
  ['CT87', 'v2 unsent-draft nudge — once, 4 minutes after a step with no note', 'L4'],
  ['CT88', 'v2 resume — /egra mid-child says where the child is', 'L4'],
  // L28 (bd-s1oo0.46.4): the v2 end-of-visit review.
  ['CT90', 'After the last child, one form asks only the answers the recording did not settle', 'L6'],
  ['CT91', 'Submitting the review saves every child\'s marks once', 'L6'],
  ['CT92', 'Sending the review form a second time changes nothing', 'L6'],
  ['CT93', 'Nothing doubtful — no form, the visit is finished at once', 'L6'],
  ['CT94', 'More than 15 doubtful answers — the 15 least certain are asked', 'L6'],
  // L34 (bd-s1oo0.47, CONTRACT §20): ask only the questions the child reached.
  ['CT95', 'A child who read the whole story is asked every question, scored out of those asked', 'L5'],
  ['CT96', 'A child who stops early is asked only the questions they reached', 'L5'],
  ['CT97', 'A question asked beyond what the child read is kept but not scored', 'L5'],
  // L25 (bd-s1oo0.46.1): find the child without rolls — the v2 list, teachers, shift and term set.
  ['CT70', 'Today\'s list is grouped by classroom, each room with its class teacher, and no roll anywhere', 'L4'],
  ['CT71', '"Send to the teachers" sends each class teacher only their own room\'s children', 'L4'],
  ['CT72', 'A room with no reachable class teacher tells the coach to ask the head teacher', 'L4'],
  ['CT73', 'Class labels use the roster\'s own words', 'L4'],
  ['CT74', 'A same-name classmate is resolved by the father\'s name, or flagged with the count in the class', 'L4'],
  ['CT75', 'A school-grade with morning and evening classes is drawn from the morning shift only', 'L3'],
  ['CT76', 'Every child in a term reads the term\'s card set; a returning child never reads a set twice', 'L3'],
  // L36 (bd-s1oo0.50.2, CONTRACT §21.4): battery v3, one step and one voice note per task.
  ['CT51', 'v3 order — eighteen tasks per child, Urdu 5, English 5, Maths 8, one step and one note each', 'L4'],
  ['CT52', 'v3 timed step — practice first, then 🎤, the begin line, stop at 1:00, send at about 1:05', 'L4'],
  ['CT53', 'v3 untimed step — record the whole task, stop after 4 wrong in a row', 'L4'],
  ['CT54', 'v3 skip — "skip" stores the task as skipped by the coach and sends the next step', 'L4'],
  ['CT55', 'v3 gap — a task with no official items is skipped with an honest line', 'L4'],
  ['CT56', 'v3 nudge and resume name the task', 'L4'],
  // L39 (bd-s1oo0.50.5, CONTRACT §21.6): battery v3 results and the paged end-of-visit review.
  ['CT57', 'v3 results — one line per block per child, rates per minute, ≈ for provisional tasks', 'L4'],
  ['CT58', 'v3 review — the unsettled items, child by child, in pages of 15, saved once per task', 'L4'],
  // CT98-CT106 and CT108-CT114 (the coach app's any-school picker and results read, the child's Round 7b screens and the
  // coach's controls) moved to the web lane, ids unchanged (bd-kbo9h0.31.25): child-assess-coach / child-assess-engine.
  // Jugnu (bd-q8wt5e.41.6): a leader's "Jugnu" word and the Learning Assessment button (handlers/jugnu-command.js).
  ['CT304', 'A leader the Learning Assessment opens for types "Jugnu" and gets one button that opens it, signed in', 'L4'],
  ['CT307', 'Every Jugnu word, written any of the ways leaders type it, is the same request', 'L4'],
  ['CT314', 'A question waiting for an answer keeps the word: "Jugnu" is taken as that answer, never as the Learning Assessment', 'L4'],
  ['CT316', 'An ICT leader the Learning Assessment does not open for gets exactly today\'s reply to "Jugnu"', 'L4'],
  ['CT308', 'A teacher\'s "Jugnu" is not taken by the Learning Assessment: it is answered exactly as before', 'L4'],
  ['CT309', 'A Gilgit-Baltistan leader the Learning Assessment does not open for is told so in one line, and no button to a page that would refuse them', 'L4'],
  ['CT310', 'When the link cannot be made, the leader is told so and where to find the page', 'L4'],
  ['CT312', 'Someone with no account, a child\'s handset and a parent keep today\'s path for "Jugnu"', 'L4'],
];
const JUGNU_IDS = ['CT304', 'CT307', 'CT314', 'CT316', 'CT308', 'CT309', 'CT310', 'CT312'];
const NAME = Object.fromEntries(SCENARIOS.map(([id, n]) => [id, n]));

// What each lane puts on the commit (CONTRACT §1). A lane is "landed" when ALL its files exist.
const LANE_FILES = {
  L3: ['bot/shared/services/child-test/draw/index.js', 'bot/shared/services/child-test/store.js'],
  L4: ['bot/shared/handlers/child-test.handler.js', 'bot/shared/services/child-test/conversation/gate.js'],
  L5: ['bot/shared/services/child-test/scoring/index.js'],
  L6: ['bot/shared/routes/child-test-check-endpoint.js', 'docs/flows/child-test-check.json'],
};
// A scenario needs its own lane AND everything upstream of it in the coach's journey.
const NEEDS = { L3: ['L3', 'L4'], L4: ['L3', 'L4'], L5: ['L3', 'L4', 'L5'], L6: ['L3', 'L4', 'L5', 'L6'] };

/** Which lanes are on the commit under test. `root` = the bot's source tree. */
function lanesPresent(root) {
  const out = {};
  for (const [lane, files] of Object.entries(LANE_FILES)) out[lane] = files.every((f) => fs.existsSync(path.join(root, f)));
  return out;
}
function missingFor(lane, present) { return NEEDS[lane].filter((l) => !present[l]); }

// ── copy (L4 ux-strings childTest*, en + ur) ────────────────────────────────
const RX = {
  denyRole: /for coaches and school leaders|کوچ/i,
  list: /picked by the server|cannot be changed|آج کے بچے|Today's children/i,
  // v2 default list (L25 list.buildListMessage): one buttons message, rooms with their class teacher, alternates last.
  listV2Head: /Grade\s*[35]\s*·\s*5 children/,
  listV2Room: /\*Grade\s*[35][^*]*\*\s*·\s*(?:Teacher:|ask the head teacher)/,
  listV2Alt: /Only if someone is absent:/,
  roll: /\bRoll\b|رول/,
  listHeader: /Grade\s*[35]|جماعت\s*[35]/,
  presence: /Is the child here|موجود/i,
  urduScript: /Child 1 of \d+ · .+ · Urdu 1\/3|بچہ 1 از \d+/,   // L19: the child's name sits between
  english: /English 2\/3|انگریزی 2\/3/,
  maths: /Maths 3\/3|(?:ریاضی|حساب) 3\/3/,
  ack: /🎧/,
  photoAsk: /strip \(Child no\.|photo of the strip|پٹی/i,
  photoSaved: /📷/,
  allIn: /All three parts|تینوں/i,
  noPhotoAck: /no strip photo|written sums stay blank|تصویر نہیں/i,
  absent: /marked absent|غیر حاضر درج/i,
  promoted: /from the alternates joins|متبادل/i,
  done: /already done today|مکمل/i,
  oldBtn: /older list|پرانی/i,
  closed: /Child test closed|بند/i,
  noClassList: /no Grade 3 or Grade 5 class list|\/roster/i,
  anyChildTest: /\/egra|Child \d+ of|بچوں کا ٹیسٹ|ctst_|Today's children|آج کے بچے/i,
};

exports.SCENARIOS = SCENARIOS;
exports.LANE_FILES = LANE_FILES;
exports.lanesPresent = lanesPresent;

/** Run scripts/child-test/seed-sandbox.js against the run's LOCAL database (idempotent; the seeder refuses
 *  production refs itself). Uses the run checkout's own copy and node_modules, so it seeds what the commit
 *  under test expects. */
function seedSimSchoolLocally(runDir, url, key) {
  const path = require('path'), fs = require('fs'), { execFileSync } = require('child_process');
  const src = path.join(runDir, 'src');
  const script = [path.join(src, 'scripts/child-test/seed-sandbox.js'), path.resolve(__dirname, '../../../../scripts/child-test/seed-sandbox.js')].find((f) => fs.existsSync(f));
  if (!script) return { ok: false, err: 'scripts/child-test/seed-sandbox.js not found' };
  try {
    execFileSync(process.execPath, [script, '--yes-write'], {
      cwd: src, timeout: 120000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key, DATABASE_URL: '',
             NODE_PATH: [path.join(src, 'bot/node_modules'), path.join(src, 'node_modules')].join(path.delimiter) },
    });
    return { ok: true };
  } catch (e) { return { ok: false, err: String((e.stderr || e.message || '')).trim().split('\n').slice(-1)[0].slice(0, 200) }; }
}

exports.run = async ({ api, rec, stack: stackArg, root: rootArg, env: envArg, want = () => true }) => {
  const env = envArg || process.env;
  const repo = path.resolve(__dirname, '..', '..', '..');
  const root = rootArg || (env.RUN_DIR && fs.existsSync(path.join(env.RUN_DIR, 'src')) ? path.join(env.RUN_DIR, 'src') : repo);
  const present = lanesPresent(root);
  const done = new Set();
  const record = (id, verdict, ev, ms = 0) => { if (done.has(id)) return; done.add(id); rec(id, NAME[id], verdict, ev, ms); };
  const blockRest = (reason) => { for (const [id] of SCENARIOS) if (!done.has(id)) record(id, ...B(reason)); };

  // 1. Pending lanes: honest BLOCKED, nothing driven.
  for (const [id, , lane] of SCENARIOS) {
    const miss = missingFor(lane, present);
    if (miss.length) record(id, ...B(`pending ${miss.join('+')}: child-test code for ${miss.join(', ')} is not on the commit under test (${miss.map((l) => LANE_FILES[l][0]).join(', ')})`));
  }
  if (done.size === SCENARIOS.length) return;

  // 2. Stack + data preconditions. Anything missing blocks the remaining ids with the reason.
  let stack = stackArg;
  if (!stack) { try { stack = require(path.join(__dirname, '..', '..', 'engine', 'bin', 'stack-control.cjs')); } catch (_) { stack = null; } }
  const { url: sbUrl, key: sbKey } = require(path.join(__dirname, '..', '..', 'engine', 'bin', 'db-target.cjs')).dbCreds(env), driver = env.E2E_DRIVER;
  if (!stack || !stack.runDir || !stack.runDir()) return blockRest('no RUN_DIR: the CHILD_TEST_ENABLED switch is flipped with stack-control.restart, which needs a local stack (commit-e2e.sh)');
  if (!sbUrl || !sbKey || !driver) return blockRest('no sandbox creds (NIETE_SANDBOX_SUPABASE_*) or E2E_DRIVER — the SIM-school assignment and the DB assertions need them');
  if (/ihzciabopbttygxxgrkm|jlpenspfdcwxkopaidys/.test(sbUrl)) return blockRest('refused: the Supabase URL is a production project, not sandbox');

  const H = { apikey: sbKey, Authorization: `Bearer ${sbKey}`, 'Content-Type': 'application/json' };
  const get = async (q) => { try { const r = await fetch(`${sbUrl}/rest/v1/${q}`, { headers: H }); return r.ok ? r.json() : []; } catch (_) { return []; } };
  const write = (m, q, body) => fetch(`${sbUrl}/rest/v1/${q}`, { method: m, headers: { ...H, Prefer: 'return=minimal' }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);

  const [me] = await get(`users?select=id,region,preferred_language&phone_number=eq.${driver}`);
  if (!me) return blockRest('driver user not found in sandbox');
  let [sim] = await get(`schools?select=id,name,emis&is_probable_test=eq.true&name=like.SIM*&limit=1`);
  // On the local lane the database is this run's own, so the run seeds the SIM school itself with the same
  // seeder the sandbox was seeded with (bd-z3ze4.2). On the shared sandbox it stays an operator step.
  if (!sim && require(path.join(__dirname, '..', '..', 'engine', 'bin', 'db-target.cjs')).dbCreds(env).kind === 'local') {
    const seeded = seedSimSchoolLocally(stack.runDir(), sbUrl, sbKey);
    if (!seeded.ok) return blockRest('could not seed the SIM school on the local database: ' + seeded.err);
    [sim] = await get(`schools?select=id,name,emis&is_probable_test=eq.true&name=like.SIM*&limit=1`);
  }
  if (!sim) return blockRest('no SIM school in sandbox — run scripts/child-test/seed-sandbox.js (L3) first');
  const simExt = 'E2E-CT-' + driver;
  const assignSim = () => write('POST', 'leader_schools', { leader_user_id: me.id, school_ext_id: simExt, school_id: sim.id, school_name: sim.name, emis: sim.emis, source: 'niete_ict' });
  const unassignSim = () => write('DELETE', `leader_schools?school_ext_id=eq.${simExt}`);

  // The committed synthetic sample children (bd-kbo9h0.36) unless a run names other fixtures; "none" = the stand-in only.
  const SAMPLE = path.resolve(__dirname, '..', '..', 'fixtures', 'whatsapp', 'niete', 'media', 'child-test', 'sample');
  const fixturesEnv = env.CHILD_TEST_FIXTURES_DIR || process.env.CHILD_TEST_FIXTURES_DIR || '';
  const fixtures = fixturesEnv === 'none' ? '' : (fixturesEnv || (fs.existsSync(SAMPLE) ? SAMPLE : ''));
  const media = (rel) => (fixtures && fs.existsSync(path.join(fixtures, rel)) ? path.join(fixtures, rel) : null);
  const childDirs = () => { try { return fs.readdirSync(path.join(fixtures, 'real')).filter((d) => !d.startsWith('.')).sort(); } catch (_) { return []; } };
  const KIDS = fixtures ? childDirs() : [];
  const kid = KIDS[0] || null;
  // Without CHILD_TEST_FIXTURES_DIR the conversation scenarios ride a synthetic stand-in (a tone, a blank card;
  // fixtures/whatsapp/niete/media/child-test/make-stand-in-fixtures.sh): they check what the bot does with a note or a
  // photo, never the marks. Its scoring is answered by a scripted vendor failure (STAND_IN_FAULTS), never a transcript.
  const STAND_IN = path.resolve(__dirname, '..', '..', 'fixtures', 'whatsapp', 'niete', 'media', 'child-test');
  const standIn = (f) => (fs.existsSync(path.join(STAND_IN, f)) ? path.join(STAND_IN, f) : null);
  // `k` picks the sample child (sample/real/<dir>, sorted); without it, the first. The stand-in is one note for every block.
  const voice = (block, k = 0) => (kid ? media(path.join('real', KIDS[k % KIDS.length], block + '.ogg')) : standIn('stand-in-note.ogg'));
  const strip = () => { try { const f = fs.readdirSync(path.join(fixtures, 'strips')).filter((x) => /\.(jpe?g|png)$/i.test(x)).sort()[0]; return f ? path.join(fixtures, 'strips', f) : standIn('stand-in-strip.jpg'); } catch (_) { return standIn('stand-in-strip.jpg'); } };
  const usingStandIn = !kid;
  // Child speech is never recorded into a cassette (sim-stack runs E2E_CASSETTE=off for it), so on this lane every
  // scoring call for the stand-in is a scripted vendor FAILURE: the product's own "could not mark" path, and no
  // E2E_CASSETTE_MISS. The scenarios that need real marks stay BLOCKED by name (MARKS below).
  const STAND_IN_FAULTS = [
    { kind: 'asr', match: '/./', times: 999, throw: 'e2e mock lane: child-test stand-in audio, scoring vendor answer is scripted to fail (child speech is never recorded)' },
    // The child-number read at a strip's receipt (scoring/child-no.js, the prompt naming the box's "two empty boxes")
    // is NOT scoring: it reads the number a coach wrote, from the printed strip fixtures, and replays a recorded answer.
    { kind: 'llm', match: '/^(?![\\s\\S]*two empty boxes)[\\s\\S]*(?:child|strip|Child no|maths)/i', times: 999, throw: 'e2e mock lane: child-test stand-in, scoring vendor answer is scripted to fail' },
  ];
  // With the sample children the notes that have hand-written transcripts are answered from cassettes; every other
  // note a scenario sends (the stand-in tone, CT35's 4-minute tone, a sample note heard outside a child's block, i.e.
  // not diarized) still gets the scripted vendor failure, so no scenario leaves an E2E_CASSETTE_MISS behind.
  const sampleShas = KIDS.flatMap((d) => ['urdu', 'english', 'maths'].map((b) => media(path.join('real', d, b + '.ogg'))).filter(Boolean)
    .map((f) => require('crypto').createHash('sha256').update(fs.readFileSync(f)).digest('hex')));
  const SAMPLE_FAULTS = [{ kind: 'asr', match: `/"enableDiarization":false|^(?![\\s\\S]*"fileSha":"(?:${sampleShas.join('|')})")/`, times: 999,
    throw: 'e2e mock lane: child-test note with no hand-written transcript, scoring vendor answer is scripted to fail' }];
  const FAULTS = usingStandIn ? STAND_IN_FAULTS : SAMPLE_FAULTS;
  const MARKS = 'needs real marks: child speech is never recorded into a cassette, so on this lane every scoring call for the stand-in note is a scripted vendor failure — drive on sandbox with sim-stack.sh (E2E_CASSETTE=off, real models); jest-proven';

  // One turn: everything the bot sent in reply, joined.
  const turn = async (fn, a = api) => { await a.freshReset(); const r = await fn(); const rest = await a.fresh(); return { r, txt: [r && r.txt, ...rest.map((m) => m.txt)].filter(Boolean).join('\n'), list: (r && r.list) || (rest.find((m) => m.list) || {}).list || null, all: [r, ...rest].filter(Boolean), items: rest }; };
  const rowsOf = (list) => (list && (list.rows || (list.sections || []).flatMap((s) => s.rows || []))) || [];
  // L19 (CONTRACT §18): the row title is the child's full name; the roll, when the roster has one, leads the description.
  const ROLL = /^(?:Roll|رول)\s*([\d۰-۹]+)/;
  const t = () => Date.now();
  // The SIM school's class teachers (classes → class_teachers → users), whose numbers the bot messages on "Send to …".
  const simTeachers = async () => {
    const cls = await get(`classes?select=id&school_id=eq.${sim.id}`);
    if (!cls.length) return [];
    const ct = await get(`class_teachers?select=teacher_user_id&is_active=eq.true&class_id=in.(${cls.map((c) => c.id).join(',')})`);
    const ids = [...new Set(ct.map((x) => x.teacher_user_id))];
    return ids.length ? get(`users?select=id,phone_number,preferred_language&id=in.(${ids.join(',')})`) : [];
  };
  let s;

  // ── Jugnu door (CT304–CT316) ── jugnu-command.js answers a LEADER's whole-message Jugnu word once nothing else is
  // waiting for an answer: one Learning Assessment button when it opens for them (the child-test gate AND the portal's
  // portal_child_test_sa), one "not switched on" line for a Gilgit-Baltistan leader it does not open for, one "couldn't
  // send the link" line when no link can be made, and today's path for everyone else.
  const CT21_ENV = { CHILD_TEST_ENABLED: 'true', CHILD_TEST_DRAW_SECRET: env.CHILD_TEST_DRAW_SECRET || 'e2e-mock-lane-only' };
  const JUGNU_ENV = (extra = {}) => ({ ...CT21_ENV, CHILD_TEST_REGIONS: 'niete,ict,islamabad,federal,sihala,urban,b.k,gilgit-baltistan',
    CHILD_TEST_COACH_IDS: me.id, ...extra });
  const J = {   // ux-strings.js appLinkBodyJugnu / appLinkButtonJugnu / jugnuNotOnLeader / jugnuNoLink
    bodyEn: "Open Jugnu: the NIETE app's Learning Assessment. Pick a school and a grade, then hand the phone to each child in turn.",
    btnEn: 'Open Jugnu', btnUr: 'جگنو کھولیں',
    notOnEn: "Jugnu, the NIETE app's Learning Assessment, isn't switched on for your account yet.",
    notOnUr: /تعلیمی جائزہ، ابھی آپ کے اکاؤنٹ پر دستیاب نہیں/,
    noLinkEn: "I couldn't send the link. Open the NIETE app and tap Learning Assessment.",
    any: /Learning Assessment|تعلیمی جائزہ|Open Jugnu|جگنو کھولیں/,
  };
  // Where a /go/<token> link lands, read the way /go reads it: the token verified with the bot's OWN key from the run's
  // src/.env (as observe.cjs landingOfLink), and the leader landing it names. null when it does not verify.
  const landingOf = (url) => {
    const token = String(url || '').split('/go/')[1] || '';
    if (!token || !stack.runDir()) return null;
    const src = path.join(stack.runDir(), 'src');
    const first = {}, last = {};
    try {
      for (const line of fs.readFileSync(path.join(src, '.env'), 'utf8').split('\n')) {
        const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
        if (!m) continue;
        const v = m[2].replace(/^["']|["']$/g, '');
        if (!(m[1] in first)) first[m[1]] = v;
        last[m[1]] = v;
      }
    } catch (_) { return null; }
    const keep = { INTERNAL_API_KEY: process.env.INTERNAL_API_KEY, SUPABASE_URL: process.env.SUPABASE_URL };
    try {
      const mod = require(path.join(src, 'bot/shared/services/app-login-link.js'));
      for (const e of [first, last]) {
        process.env.INTERNAL_API_KEY = e.INTERNAL_API_KEY || ''; process.env.SUPABASE_URL = e.SUPABASE_URL || '';
        const p = mod.verifyAppLink(token);
        if (p) return { forDriver: p.u === me.id, feature: p.f, page: mod.leaderPathFor(p.f) };
      }
      return null;
    } catch (_) { return null; } finally {
      for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
  };
  // One Jugnu turn: what came back, its app buttons and where the first one lands.
  const jturn = async (word, a = api) => {
    const x = await turn(() => a.sendWait(word), a);
    const ctas = x.items.map((m) => m.cta).filter((c) => c && c.url);
    return { ...x, ctas, land: ctas[0] ? landingOf(ctas[0].url) : null };
  };
  const opened = (x, btn) => x.r && x.r.ok && x.items.length === 1 && x.ctas.length === 1 && x.ctas[0].text === btn
    && !!x.land && x.land.forDriver && x.land.page === '/portal/leader/assess';
  // Today's path: no Learning Assessment line and no app link (a registration or chat reply may carry its own buttons).
  const untouched = (x) => !x.ctas.some((c) => /\/go\//.test(c.url)) && !J.any.test(x.txt);
  const shape = (x) => ({ sends: x.items.length, button: x.ctas[0] ? x.ctas[0].text : null, landing: x.land,
    reply: String(x.txt || '').slice(0, 160) });
  const lessonPlans = async () => (await get(`lesson_plans?select=id&user_id=eq.${me.id}`)).length;
  const stateOf = async () => { const [u] = await get(`users?select=conversation_state&id=eq.${me.id}`); return (u && u.conversation_state) || null; };
  const waiting = (flow, payload) => ({
    conversation_state: { flow, step: 'awaiting_topic', payload, stack: [], version: 1, updated_at: new Date().toISOString() },
    conversation_state_expires_at: new Date(Date.now() + 3600e3).toISOString(),
  });
  const freshPhone = (n) => '9239' + String(Date.now()).slice(-7) + String(n);

  async function driveJugnu() {
    const ids = JUGNU_IDS.filter((id) => !done.has(id) && want(id));
    if (!ids.length) return;
    const blockJ = (reason) => { for (const id of ids) if (!done.has(id)) record(id, ...B(reason)); };
    if (!fs.existsSync(path.join(root, 'bot/shared/handlers/jugnu-command.js'))) return blockJ('the Jugnu door (bot/shared/handlers/jugnu-command.js) is not on the commit under test');
    const [who] = await get(`users?select=role,region,preferred_language,source,conversation_state,conversation_state_expires_at&id=eq.${me.id}`);
    if (!who) return blockJ('the driver user could not be read back');
    const sw = typeof api.setAppSetting === 'function' ? await api.setAppSetting('portal_child_test_sa', [me.id]) : { ok: false, err: 'no setAppSetting on this api' };
    if (!sw || !sw.ok) return blockJ('needs portal_child_test_sa (a GLOBAL app_settings row) naming the driver: flipped only on the run\'s own local database (E2E_LOCAL_DB=1); unit-tested in tests/child-test/jugnu-door.test.js. ' + String((sw && sw.err) || '').slice(0, 120));
    const up = await stack.restart('bot', JUGNU_ENV());
    if (!up || !up.ok) return blockJ('could not restart the bot with the child-test gate naming the driver: ' + JSON.stringify(up).slice(0, 120));
    // GB is read from users.region through the region registry (region_features); without the registry row the import
    // source names GB instead (fde-region GB_SOURCES), exactly as a GB-imported leader.
    const [gbRow] = await get('region_features?select=region,organization&region=eq.gilgit-baltistan');
    const GB = gbRow ? { region: 'Gilgit-Baltistan', source: null } : { region: 'Gilgit-Baltistan', source: 'main_rumi_gb' };
    const ICT = { region: 'Sihala', source: null };
    const be = (role, where, lang = 'en', extra = {}) => api.setUser({ role, ...where, preferred_language: lang, conversation_state: null, conversation_state_expires_at: null, ...extra });
    const gbVia = gbRow ? 'users.region (region_features)' : 'users.source main_rumi_gb (no region_features row for gilgit-baltistan)';
    try {
      // ── CT304: a leader it opens for → one button, signed in on the Learning Assessment ──
      if (ids.includes('CT304')) {
        s = t();
        await be('coach', GB);
        const lp0 = await lessonPlans();
        const en = await jturn('Jugnu');
        const lp1 = await lessonPlans();
        await be('principal', ICT);
        const ict = await jturn('Jugnu');
        await be('coach', GB);
        const urTyped = await jturn('جگنو');
        // «جگنو» sent by a leader who reads Urdu (the scenario's "or sent by a leader who reads Urdu" names «جگنو»)
        await be('coach', GB, 'ur');
        const urReader = await jturn('جگنو');
        record('CT304', ...V(opened(en, J.btnEn) && String(en.items[0].txt || '').includes(J.bodyEn) && lp1 === lp0
          && opened(ict, J.btnEn) && opened(urTyped, J.btnUr) && opened(urReader, J.btnUr),
          { gbCoach: shape(en), lessonPlansBefore: lp0, lessonPlansAfter: lp1, ictPrincipal: shape(ict), urduTyped: shape(urTyped), urduReader: shape(urReader), gbVia }), t() - s);
      }

      // ── CT307: every Jugnu word, any way it is typed, is the same request; a sentence that mentions it is the chat's ──
      if (ids.includes('CT307')) {
        s = t();
        await be('coach', GB);
        const words = ['jugnu', '/jugnu', 'reading game', 'readinggame', '/readinggame', 'جگنو', 'پڑھنے کا کھیل', 'ریڈنگ گیم',
          'Jugnu!', '  JUGNU  ', 'Reading  Game.', 'جگنو۔'];
        const each = [];
        for (const w of words) {
          const x = await jturn(w);
          const btn = /[؀-ۿ]/.test(w) ? J.btnUr : J.btnEn;
          each.push({ word: w, ok: opened(x, btn), button: x.ctas[0] ? x.ctas[0].text : null, sends: x.items.length, landing: x.land && x.land.page });
        }
        const sentence = await jturn('jugnu what is photosynthesis');
        record('CT307', ...V(each.every((e) => e.ok) && untouched(sentence) && sentence.r.ok,
          { words: each, sentence: shape(sentence) }), t() - s);
      }

      // ── CT314: a question waiting for its answer keeps the word ──
      if (ids.includes('CT314')) {
        s = t();
        // The quiz's topic wait is the state QuizOrchestrator._promptForTopic stores (users.conversation_state, quiz /
        // awaiting_topic): reaching it through /quiz needs a class list with parent numbers and the old /quiz path
        // (TRANSCRIPT_QUIZ_ENABLED off), so the wait is stored as that step writes it. The video's is reached through /video.
        await be('coach', GB, 'ur', waiting('quiz', { sessionId: null, language: 'ur', classId: null }));
        const q = await jturn('جگنو');
        const qState = await stateOf();
        const quizTook = !(qState && qState.flow === 'quiz' && qState.step === 'awaiting_topic');
        const quizEv = { reply: shape(q), quizStateCleared: quizTook };
        // The lane provisions the Student Videos library, so /video opens it; without STUDENT_VIDEOS_FLOW_ID /video takes
        // the runtime-generation path that asks for the topic (text-message.handler, "the existing contract").
        const vUp = await stack.restart('bot', JUGNU_ENV({ VIDEO_GENERATION_ENABLED: 'true', STUDENT_VIDEOS_FLOW_ID: '' }));
        let vEv = null, vOk = null;
        if (vUp && vUp.ok) {
          await be('coach', GB, 'en');
          const ask = await jturn('/video');
          const asked = (await stateOf()) || {};
          if (asked.flow === 'video' && asked.step === 'awaiting_topic') {
            const v = await jturn('jugnu');
            const vState = await stateOf();
            vOk = untouched(v) && !(vState && vState.flow === 'video' && vState.step === 'awaiting_topic');
            vEv = { ask: String(ask.txt || '').slice(0, 100), reply: shape(v), videoStepAfter: (vState && vState.flow === 'video' && vState.step) || null };
          } else vEv = { notWaiting: 'the /video turn did not leave the video waiting for its topic', ask: shape(ask), state: asked.flow || null };
        } else vEv = { notWaiting: 'bot restart with VIDEO_GENERATION_ENABLED=true failed: ' + JSON.stringify(vUp).slice(0, 100) };
        await stack.restart('bot', JUGNU_ENV());
        const quizOk = untouched(q) && quizTook;
        if (!quizOk || vOk === false) record('CT314', 'FAIL', { quiz: quizEv, video: vEv }, t() - s);
        else if (vOk === null) record('CT314', 'BLOCKED', { reason: 'the video half could not be set up on this lane (see video); the quiz half held', quiz: quizEv, video: vEv }, t() - s);
        else record('CT314', 'PASS', { quiz: quizEv, video: vEv }, t() - s);
      }

      // ── CT316: an ICT leader it does not open for → exactly today's path ──
      if (ids.includes('CT316')) {
        s = t();
        const off = await api.setAppSetting('portal_child_test_sa', []);
        if (!off || !off.ok) record('CT316', ...B('could not turn portal_child_test_sa off for the driver: ' + JSON.stringify(off).slice(0, 120)));
        else {
          await be('principal', ICT);
          const each = [];
          for (const w of ['جگنو', 'jugnu', 'reading game']) { const x = await jturn(w); each.push({ word: w, ok: untouched(x) && x.r.ok, ...shape(x) }); }
          record('CT316', ...V(each.every((e) => e.ok), { words: each, offBy: 'portal_child_test_sa does not name the driver',
            notDriven: '"exactly as before" is held as: a reply came, with no Learning Assessment line and no app link; the chat itself is the lane\'s cassette' }), t() - s);
          await api.setAppSetting('portal_child_test_sa', [me.id]);
        }
      }

      // ── CT308: a teacher's Jugnu is untouched (with the gate naming the driver) ──
      if (ids.includes('CT308')) {
        s = t();
        const each = [];
        await be('teacher', GB);
        for (const w of ['Jugnu', 'جگنو', 'reading game']) { const x = await jturn(w); each.push({ where: 'GB', word: w, ok: untouched(x) && x.r.ok, ...shape(x) }); }
        await be('teacher', ICT);
        { const x = await jturn('Jugnu'); each.push({ where: 'ICT', word: 'Jugnu', ok: untouched(x) && x.r.ok, ...shape(x) }); }
        record('CT308', ...V(each.every((e) => e.ok), { words: each, gbVia,
          notDriven: '"exactly as before" is held as: a reply came, with no Learning Assessment line and no app link' }), t() - s);
      }

      // ── CT309: a GB leader it does not open for → one "not switched on" line, no button ──
      if (ids.includes('CT309')) {
        s = t();
        const cases = [];
        const off = await api.setAppSetting('portal_child_test_sa', []);
        if (off && off.ok) {
          await be('coach', GB);
          const a = await jturn('Jugnu');
          cases.push({ off: 'the portal switch does not name them', ok: a.r.ok && a.items.length === 1 && a.ctas.length === 0 && String(a.items[0].txt || '') === J.notOnEn, ...shape(a) });
          await be('coach', GB, 'ur');
          const b = await jturn('جگنو');
          cases.push({ off: 'the portal switch does not name them (reads Urdu)', ok: b.r.ok && b.items.length === 1 && b.ctas.length === 0 && J.notOnUr.test(String(b.items[0].txt || '')), ...shape(b) });
          await api.setAppSetting('portal_child_test_sa', [me.id]);
        } else cases.push({ off: 'portal switch', ok: false, err: JSON.stringify(off).slice(0, 120) });
        const r2 = await stack.restart('bot', JUGNU_ENV({ CHILD_TEST_COACH_IDS: '00000000-0000-4000-8000-0000000e2e09' }));
        if (r2 && r2.ok) {
          await be('coach', GB);
          const c = await jturn('Jugnu');
          cases.push({ off: 'not on the pilot list', ok: c.r.ok && c.items.length === 1 && c.ctas.length === 0 && String(c.items[0].txt || '') === J.notOnEn, ...shape(c) });
        } else cases.push({ off: 'pilot list', ok: false, err: 'restart failed: ' + JSON.stringify(r2).slice(0, 100) });
        await stack.restart('bot', JUGNU_ENV());
        record('CT309', ...V(cases.every((c) => c.ok), { cases, gbVia,
          notDriven: 'a gate that cannot be read needs a failing database read; the lane has no DB fault injection (jugnu-door.test.js "whose gate cannot be read")' }), t() - s);
      }

      // ── CT310: the deployment cannot make the signed link (no portal address) → one line saying so ──
      if (ids.includes('CT310')) {
        s = t();
        const r0 = await stack.restart('bot', JUGNU_ENV({ PORTAL_URL: '' }));
        if (!r0 || !r0.ok) record('CT310', ...B('could not restart the bot without PORTAL_URL: ' + JSON.stringify(r0).slice(0, 120)));
        else {
          await be('coach', GB);
          const x = await jturn('Jugnu');
          record('CT310', ...V(x.r.ok && x.items.length === 1 && x.ctas.length === 0 && String(x.items[0].txt || '') === J.noLinkEn && !x.txt.includes(J.notOnEn),
            { ...shape(x), deployment: 'PORTAL_URL empty' }), t() - s);
        }
        await stack.restart('bot', JUGNU_ENV());
      }

      // ── CT312: no account, a child's handset and a parent keep today's path ──
      if (ids.includes('CT312')) {
        s = t();
        const parts = {};
        const stranger = freshPhone(1), childPhone = freshPhone(2);
        const n = await jturn('jugnu', api.as(stranger));
        parts.noAccount = { ok: untouched(n), ...shape(n) };
        // A child's handset: the row a class-quiz join writes (students, phone, no list), read by student-ingress with
        // STUDENT_MODE_ENABLED on. The verdict is read from the bot's own log (student_ingress.decided).
        const ins = await write('POST', 'students', { phone: childPhone, student_name: 'E2E Jugnu child', self_reported_class: '3', is_active: true, list_id: null });
        const rc = ins && ins.ok ? await stack.restart('bot', JUGNU_ENV({ STUDENT_MODE_ENABLED: 'true' })) : null;
        if (!ins || !ins.ok) parts.child = { ok: null, why: 'could not write the child\'s students row: ' + (ins ? ins.status + ' ' + (await ins.text().catch(() => '')).slice(0, 120) : 'no response') };
        else if (!rc || !rc.ok) parts.child = { ok: null, why: 'restart with STUDENT_MODE_ENABLED failed: ' + JSON.stringify(rc).slice(0, 100) };
        else {
          const log = path.join(stack.runDir(), 'bot.log');
          let from = 0; try { from = fs.statSync(log).size; } catch (_) { from = 0; }
          const c = await jturn('jugnu', api.as(childPhone));
          // The bot's log is pretty-printed: the event's fields follow its header line, one per line.
          let lines = [];
          try {
            const fd = fs.openSync(log, 'r'); const len = fs.statSync(log).size - from; const buf = Buffer.alloc(Math.max(0, len));
            fs.readSync(fd, buf, 0, buf.length, from); fs.closeSync(fd);
            const all = buf.toString('utf8').replace(/\x1b\[[0-9;]*m/g, '').split('\n');
            all.forEach((l, i) => { if (/INFO: student_ingress\.decided/.test(l)) lines.push(all.slice(i, i + 10).filter((x) => /mode:|reason:/.test(x)).map((x) => x.trim()).join(' ')); });
          } catch (_) { lines = []; }
          const asChild = lines.some((l) => /mode: "student"/.test(l));
          parts.child = { ok: asChild ? untouched(c) && c.r.ok : null, decided: lines.map((l) => l.slice(0, 200)).slice(0, 2), ...shape(c),
            ...(asChild ? {} : { why: 'the handset was not decided a child on this lane (no student_ingress.decided mode student in bot.log)' }) };
        }
        await write('DELETE', `students?phone=eq.${childPhone}`);
        if (rc && rc.ok) await stack.restart('bot', JUGNU_ENV());
        // An account that is neither a teacher nor a leader: on NIETE users.role allows teacher, principal, coach and
        // unregistered only (users_role_check), so a parent's account is role unregistered.
        const nr = await be('unregistered', GB);
        if (!nr || !nr.ok) parts.neither = { ok: null, why: 'could not set the driver\'s role to unregistered: ' + JSON.stringify(nr).slice(0, 100) };
        else { const p = await jturn('jugnu'); parts.neither = { ok: untouched(p), role: 'unregistered', ...shape(p) }; }
        for (const ph of [stranger, childPhone]) await write('DELETE', `users?phone_number=eq.${ph}`);
        const vals = Object.values(parts).map((x) => x.ok);
        if (vals.includes(false)) record('CT312', 'FAIL', parts, t() - s);
        else if (vals.includes(null)) record('CT312', 'BLOCKED', { reason: 'a case could not be set up on this lane (the one with ok:null says why); the others held', ...parts }, t() - s);
        else record('CT312', 'PASS', { ...parts, notDriven: '"answered by the tutor" is held as: a reply came, with no Learning Assessment line and no app link (bot/tests/first-touch/one-door-child-word.test.js)' }, t() - s);
      }
    } finally {
      await api.setUser({ role: who.role, region: who.region, preferred_language: who.preferred_language, source: who.source,
        conversation_state: who.conversation_state, conversation_state_expires_at: who.conversation_state_expires_at }).catch(() => null);
      if (typeof api.restoreAppSettings === 'function') await api.restoreAppSettings().catch(() => null);
      await stack.restart('bot', CT21_ENV);   // the stack CT21 left, which the /egra chain below starts from
      blockJ('not reached: an earlier Jugnu step stopped');
    }
  }
  const clones = [];   // synthetic coaches made for the v2/v3 visits (local database only); unassigned in finally

  try {
    await api.resetFlow();
    // ── gate (text) ──
    if (!done.has('CT20') && want('CT20')) {
      s = t();
      const off = await stack.restart('bot', { CHILD_TEST_ENABLED: '' });
      if (!off || !off.ok) record('CT20', ...B('stack-control.restart(bot) failed: ' + JSON.stringify(off).slice(0, 120)));
      else { await api.setRole('coach'); const r = await turn(() => api.sendWait('/egra')); record('CT20', ...V(!RX.list.test(r.txt) && !RX.denyRole.test(r.txt), { reply: r.txt.slice(0, 160) }), t() - s); }
    }
    const on = await stack.restart('bot', { CHILD_TEST_ENABLED: 'true', CHILD_TEST_DRAW_SECRET: env.CHILD_TEST_DRAW_SECRET || 'e2e-mock-lane-only' });
    if (!on || !on.ok) return blockRest('could not restart the bot with CHILD_TEST_ENABLED=true: ' + JSON.stringify(on).slice(0, 120));

    if (!done.has('CT21') && want('CT21')) {
      s = t(); await api.setRole('teacher');
      const before = (await get(`child_test_draws?select=id&school_id=eq.${sim.id}`)).length;
      const r = await turn(() => api.sendWait('/egra'));
      const after = (await get(`child_test_draws?select=id&school_id=eq.${sim.id}`)).length;
      record('CT21', ...V(RX.denyRole.test(r.txt) && after === before, { reply: r.txt.slice(0, 160), drawsBefore: before, drawsAfter: after }), t() - s);
    }
    if (!done.has('CT22') && want('CT22')) {
      s = t(); await api.setRole('coach'); await api.setUser({ region: 'tanzania' });
      const r = await turn(() => api.sendWait('/egra'));
      await api.setUser({ region: me.region });
      record('CT22', ...V(!RX.list.test(r.txt) && !RX.denyRole.test(r.txt), { reply: r.txt.slice(0, 160) }), t() - s);
    }

    // ── CT30: a school with no class list (the observe roster seed has no classes) ──
    if (!done.has('CT30') && want('CT30')) {
      s = t(); await api.setRole('coach');
      const ro = await api.setRoster();
      if (!ro || !ro.ok) record('CT30', ...B('api.setRoster failed: ' + JSON.stringify(ro).slice(0, 120)));
      else { const r = await turn(() => api.sendWait('/egra')); record('CT30', ...V(RX.noClassList.test(r.txt) && !rowsOf(r.list).length, { reply: r.txt.slice(0, 160) }), t() - s); }
      await api.clearRoster();
    }

    // ── Jugnu (CT304–CT316, bd-q8wt5e.41.6): a leader's "Jugnu" word gets one Learning Assessment button ──
    // bot/shared/handlers/jugnu-command.js. Driven on the run's local stack: the bot restarted with the child-test gate
    // naming the driver (CHILD_TEST_REGIONS with gilgit-baltistan, CHILD_TEST_COACH_IDS = the driver), the portal's
    // portal_child_test_sa switch (a GLOBAL app_settings row, so local database only) naming the driver, and the
    // driver's role/region set per case. Restored to the CT21 stack (CHILD_TEST_ENABLED on) before the chain below.
    if (want(JUGNU_IDS)) await driveJugnu();

    // ── today's list ── everything below is one chain (list → children → marks → check). When the commit
    // selected none of it, stop here; the finally still unassigns the SIM school and restores the driver.
    if (!want(SCENARIOS.map(([id]) => id).filter((id) => !['CT20', 'CT21', 'CT22', 'CT30'].includes(id)))) return;
    await api.setRole('coach'); await unassignSim(); await assignSim();

    // ── the default list (v2, CT80/CT09) ── v2 is the default journey since bd-s1oo0.46.2 (switches.js journeyV2):
    // /egra answers with ONE buttons message by classroom, never list rows. Driven first, on the stack's defaults.
    s = t();
    const L0 = await turn(() => api.sendWait('/egra'));
    const v2msg = L0.all.find((m) => RX.listV2Head.test(m.txt || '')) || null;
    const v2btns = (v2msg && v2msg.btns) || [];
    record('CT09', ...V(!!v2msg && RX.listV2Room.test(v2msg.txt) && !/Which school/i.test(L0.txt), { reply: L0.txt.slice(0, 120) }), t() - s);
    record('CT80', ...V(!!v2msg && RX.listV2Room.test(v2msg.txt) && RX.listV2Alt.test(v2msg.txt)
      && v2btns.length === 2 && v2btns[0] === 'Start' && /^Send to (?:the )?teachers$/.test(v2btns[1])
      && !rowsOf(L0.list).length && !RX.roll.test(L0.txt), { header: v2msg && v2msg.txt.split('\n')[0], buttons: v2btns, listRows: rowsOf(L0.list).length }), t() - s);

    // ── today's list, v1 ── every scenario from here on (CT03…CT30) is the v1 conversation: list rows, one-line
    // prompts, the strip photo. The spec brings it back with CHILD_TEST_BATTERY=v1 + CHILD_TEST_MATHS_MODE=strip
    // (child-test.feature, L26 header). The draw is never redrawn, so the v1 list shows the same children.
    const V1 = { CHILD_TEST_ENABLED: 'true', CHILD_TEST_DRAW_SECRET: env.CHILD_TEST_DRAW_SECRET || 'e2e-mock-lane-only', CHILD_TEST_BATTERY: 'v1', CHILD_TEST_MATHS_MODE: 'strip' };
    const v1 = await stack.restart('bot', V1);
    if (!v1 || !v1.ok) return blockRest('could not restart the bot with the v1 switches (CHILD_TEST_BATTERY=v1, CHILD_TEST_MATHS_MODE=strip): ' + JSON.stringify(v1).slice(0, 120));
    await stack.restart('worker', V1);   // the scorer reads the same switches; a worker that cannot restart is caught by CT05/CT16
    s = t();
    const L1 = await turn(() => api.sendWait('/egra'));
    const rows1 = rowsOf(L1.list);
    const main1 = rows1.filter((r) => /^ctst_child:/.test(r.id)), alt1 = rows1.filter((r) => /^ctst_alt:/.test(r.id));
    if (!L1.list) return blockRest('no v1 list arrived for /egra with CHILD_TEST_BATTERY=v1 + CHILD_TEST_MATHS_MODE=strip — every v1 list scenario needs it (reply: ' + L1.txt.slice(0, 120) + ')');
    const drawIds = main1.map((r) => r.id.split(':')[1]);
    const draws = drawIds.length ? await get(`child_test_draws?select=id,list_slot,last_listed_visit_id,draw_rank,status,form,sample_role&id=in.(${drawIds.join(',')})`) : [];
    record('CT03', ...V(main1.length === 5 && alt1.length === 2 && RX.list.test(L1.txt)
      && main1.every((r) => !!r.title && !ROLL.test(r.title) && !/null|undefined/.test(`${r.title} ${r.description || ''}`) && /New|Returning|نیا|دوبارہ/.test(r.description || ''))
      && draws.length === 5 && draws.every((d) => d.list_slot === 'main'),
      { main: main1.length, alternates: alt1.length, rolls: main1.map((r) => (ROLL.exec(r.description || '') || [])[1] || null), roles: draws.map((d) => d.sample_role) }), t() - s);

    s = t();
    const aliasSame = [];
    const aliasTurns = [];
    for (const cmd of ['بچوں کا ٹیسٹ', '/childtest']) { const r = await turn(() => api.sendWait(cmd)); aliasTurns.push(r); aliasSame.push(JSON.stringify(rowsOf(r.list).map((x) => x.id)) === JSON.stringify(rows1.map((x) => x.id))); }
    record('CT10', ...V(aliasSame.every(Boolean), { aliasSame }), t() - s);

    // ── CT62: no observation (CHILD_TEST_OBSERVE_LINK unset) → the drawn class's teacher is offered under the first list,
    // once (the alias reopens above sent no second offer); the tap sends that teacher ONE message in list order.
    s = t();
    const offerOf = (r) => r.items.find((m) => (m.btns || []).some((x) => /^Send to /.test(x))) || null;
    const offer = offerOf(L1);
    if (!offer) record('CT62', 'FAIL', { reason: 'no "Send to <name>" offer under the first list', after: L1.items.map((m) => String(m.txt || '').slice(0, 60)) }, t() - s);
    else {
      const reoffers = aliasTurns.filter((r) => !!offerOf(r)).length;
      const sendBtn = offer.btns.find((x) => /^Send to /.test(x));
      const sent = await turn(() => api.tapAndWait(sendBtn));
      const inbox = [];
      for (const tc of await simTeachers()) { const got = await api.as(tc.phone_number).fresh(); if (got.length) inbox.push({ lang: tc.preferred_language, msgs: got.map((m) => m.txt || '') }); }
      const names = main1.map((r) => String(r.title || '').replace(/\s*\(\d+ in this class\)\s*$/, ''));
      const body = (inbox[0] && inbox[0].msgs[0]) || '';
      const at = names.map((n) => body.indexOf(n));
      record('CT62', ...V(/^Send to \S+/.test(sendBtn) && reoffers === 0 && inbox.length === 1 && inbox[0].msgs.length === 1
        && at.every((x) => x >= 0) && at.every((x, i) => i === 0 || x > at[i - 1]) && /^Sent the order to .+\.$/m.test(sent.txt),
        { button: sendBtn, offer: String(offer.txt || '').slice(0, 120), reoffersOnAliasReopen: reoffers, teachersMessaged: inbox.length, messages: inbox[0] && inbox[0].msgs.length, inOrder: at, reply: sent.txt.slice(0, 120) }), t() - s);
    }

    // ── child 1: present → Urdu → English → maths (voice) → strip photo ──
    // By id: the list card can be many bubbles back by the time a later child is tapped (pickRowAndWait reads the last reply).
    const tapChild = (row) => turn(async () => { await api.tapId('list', row.id, row.title); await api.sleep(4000); return null; });
    s = t();
    const c1 = main1[0];
    const p1 = await tapChild(c1);
    const pres = await turn(() => api.tapAndWait(p1.all.some((m) => (m.btns || []).includes('موجود')) ? 'موجود' : 'Present'));
    const [sess1] = await get(`child_test_sessions?select=id,status,timings,form&draw_id=eq.${drawIds[0]}`);
    record('CT04', ...V(RX.presence.test(p1.txt) && RX.urduScript.test(pres.txt) && !!sess1 && sess1.status === 'in_progress',
      { script: pres.txt.slice(0, 160), session: !!sess1 }), t() - s);

    // CT23 — a voice note in the wrong state is not claimed. Only meaningful before child 1's
    // Urdu block opens, so it is driven with the next child instead (see below).
    const v = { urdu: voice('urdu'), english: voice('english'), maths: voice('maths') };
    // A scenario whose Thens include the marks: its conversation half is checked here; a FAIL there is a FAIL, and
    // when it holds the scenario stays BLOCKED on the marks (MARKS) with the conversation evidence beside the reason.
    const half = (id, ok, ev, ms) => (ok ? record(id, 'BLOCKED', { reason: MARKS, conversationHalf: 'held', ...ev }, ms) : record(id, 'FAIL', ev, ms));
    const isImg = (m) => !!(m && (m.img || m.type === 'image' || /image/.test(m.type || '')
      || (m.raw && m.raw.interactive && m.raw.interactive.header && m.raw.interactive.header.type === 'image')));
    // The list and presence lines flag a child whose first name the class shares with "(<n> in this class)" (L25);
    // the steps, the done line and the resume line name the child without it.
    const base = (n) => String(n || '').replace(/\s*\(\d+ in this class\)\s*$/, '').trim();
    if (!v.urdu || !v.english || !v.maths) {
      for (const id of ['CT05', 'CT06', 'CT14', 'CT15', 'CT16', 'CT23', 'CT40', 'CT01', 'CT07', 'CT08', 'CT17', 'CT18', 'CT27'])
        record(id, ...B('no voice-note fixture: neither CHILD_TEST_FIXTURES_DIR nor the stand-in under fixtures/whatsapp/niete/media/child-test (make-stand-in-fixtures.sh)'));
    } else {
      { const f = await stack.faults(FAULTS); if (!f || !f.ok) console.error('child-test: faults not written: ' + JSON.stringify(f)); }
      // ── CT14: "No printed card" on child 1's Urdu block — ≤ 3 card images, then the count line; the next tap the next 3
      s = t();
      const fb1 = await turn(() => api.tapAndWait('No printed card'));
      const fb2 = await turn(() => api.tapAndWait('No printed card'));
      const imgs1 = fb1.items.filter(isImg).length, imgs2 = fb2.items.filter(isImg).length;
      const cards1 = /Cards\s*1[–-]3 of (\d+)/.exec(fb1.txt), cards2 = /Cards\s*4[–-]6 of (\d+)|Cards\s*\d+[–-]\d+ of (\d+)/.exec(fb2.txt);
      const [ub0] = sess1 ? await get(`child_test_blocks?select=audio_r2_key&session_id=eq.${sess1.id}&block=eq.urdu`) : [];
      record('CT14', ...V(imgs1 >= 1 && imgs1 <= 3 && !!cards1 && imgs2 >= 1 && imgs2 <= 3 && !!cards2 && cards2[0] !== cards1[0] && !(ub0 && ub0.audio_r2_key),
        { tap1: { images: imgs1, line: cards1 && cards1[0] }, tap2: { images: imgs2, line: cards2 && cards2[0] }, urduAudioBeforeNote: (ub0 && ub0.audio_r2_key) || null, reply1: fb1.txt.slice(0, 120) }), t() - s);

      s = t();
      const u = await turn(() => api.upload(v.urdu, 'Audio'));
      // CT40: with the printed card (CHILD_TEST_INCHAT_CARDS not on), a block costs two messages: the ack and the next line.
      record('CT40', ...V(u.items.length === 2 && RX.ack.test(u.items[0].txt || '') && RX.english.test(u.items[1].txt || ''),
        { messages: u.items.length, texts: u.items.map((x) => String(x.txt || '').slice(0, 60)) }), t() - s);
      const e = await turn(() => api.upload(v.english, 'Audio'));
      const m = await turn(() => api.upload(v.maths, 'Audio'));
      await new Promise((r) => setTimeout(r, 2500));
      const blocks1 = sess1 ? await get(`child_test_blocks?select=block,audio_r2_key,ai_status,ai_marks,ai_reason&session_id=eq.${sess1.id}`) : [];
      const urduRow = blocks1.find((b) => b.block === 'urdu') || {};
      const mathsRow = blocks1.find((b) => b.block === 'maths') || {};
      const ev5 = { urduAck: u.txt.slice(0, 80), urduKey: urduRow.audio_r2_key || null, urduStatus: urduRow.ai_status || null, urduReason: urduRow.ai_reason || null };
      const ok5 = RX.ack.test(u.txt) && RX.english.test(u.txt) && RX.ack.test(e.txt) && RX.maths.test(e.txt) && /\/urdu\.ogg$/.test(urduRow.audio_r2_key || '');
      if (usingStandIn) half('CT05', ok5, ev5, t() - s); else record('CT05', ...V(ok5 && ['scored', 'partial'].includes(urduRow.ai_status), ev5), t() - s);

      // child 2 starts BEFORE child 1's strip photo: CT23 (a note while nothing waits for one), CT15 (child 1's photo
      // after child 2's Urdu note lands on child 1), CT06 (the ask, then the photo completes child 1), CT16 (no photo).
      const c2 = main1[1];
      const pic = strip();
      if (!c2 || !pic) {
        for (const id of ['CT06', 'CT15', 'CT16', 'CT23']) record(id, ...B(!c2 ? 'the list had fewer than 2 children' : 'no strip photo fixture (CHILD_TEST_FIXTURES_DIR/strips or the stand-in)'));
      } else {
        s = t();
        const stray = await turn(() => api.upload(v.urdu, 'Audio'));
        const strayClaimed = RX.ack.test(stray.txt) && /Urdu|اردو/.test(stray.txt);
        const keysAfterStray = sess1 ? (await get(`child_test_blocks?select=block,audio_r2_key&session_id=eq.${sess1.id}`)).map((b) => b.block + ':' + (b.audio_r2_key || '')).sort() : [];
        record('CT23', ...V(!strayClaimed && JSON.stringify(keysAfterStray) === JSON.stringify(blocks1.map((b) => b.block + ':' + (b.audio_r2_key || '')).sort()),
          { reply: stray.txt.slice(0, 160), child1KeysUnchanged: true }), t() - s);
        await api.freshReset();
        s = t();
        await tapChild(c2); await turn(() => api.tapAndWait('Present'));
        const u2 = await turn(() => api.upload(v.urdu, 'Audio'));
        // child 1's strip with "1" written in its Child no. box (make-strip-fixtures.js), when the fixture is there
        const ph = await turn(() => api.upload((usingStandIn && standIn('strip-no-1.jpg')) || pic, 'Photos & videos'));
        await new Promise((r) => setTimeout(r, 1500));
        const [sess2] = await get(`child_test_sessions?select=id&draw_id=eq.${drawIds[1]}`);
        const [mb] = sess1 ? await get(`child_test_blocks?select=photo_r2_key,ai_status&session_id=eq.${sess1.id}&block=eq.maths`) : [];
        const b2 = sess2 ? await get(`child_test_blocks?select=block,audio_r2_key,photo_r2_key&session_id=eq.${sess2.id}`) : [];
        const c2photo = b2.some((b) => !!b.photo_r2_key), c2english = b2.find((b) => b.block === 'english');
        const ok15 = RX.ack.test(u2.txt) && RX.english.test(u2.txt) && /maths-strip\.jpg$/.test((mb && mb.photo_r2_key) || '') && !c2photo && !(c2english && c2english.audio_r2_key);
        const ev15 = { photoReply: ph.txt.slice(0, 200), child1PhotoKey: (mb && mb.photo_r2_key) || null, child2Photo: c2photo, child2EnglishAudio: !!(c2english && c2english.audio_r2_key) };
        // "📷 Strip no. 1 saved for <child 1>" needs a strip whose child number is READ; the blank stand-in has none, so
        // the read fails and the photo takes the next child in order (CT48's line). Where it lands is checked either way.
        if (usingStandIn && !/📷\s*Strip no\.\s*1\b/.test(ph.txt)) record('CT15', ...(ok15 ? ['BLOCKED', { reason: 'needs a strip photo whose child number can be read (CT47\'s strips-childno fixtures + an OpenRouter cassette): the blank stand-in has none, so the reply is the unreadable-number line; the photo did land on child 1 with child 2 still on English', ...ev15 }] : ['FAIL', ev15]), t() - s);
        else record('CT15', ...V(ok15 && /📷\s*Strip no\.\s*1\b/.test(ph.txt), ev15), t() - s);
        const ok6 = RX.photoAsk.test(m.txt) && !mathsRow.ai_marks && mathsRow.ai_status === 'pending' && [null, 'awaiting_photo'].includes(mathsRow.ai_reason || null) && RX.photoSaved.test(ph.txt) && RX.allIn.test(ph.txt)
          && /maths-strip\.jpg$/.test((mb && mb.photo_r2_key) || '');
        const ev6 = { ask: m.txt.slice(0, 160), mathsBeforePhoto: { status: mathsRow.ai_status || null, reason: mathsRow.ai_reason || null }, photoReply: ph.txt.slice(0, 160), photoKey: (mb && mb.photo_r2_key) || null };
        if (usingStandIn) half('CT06', ok6, ev6, t() - s); else record('CT06', ...V(ok6, ev6), t() - s);

        s = t();
        await turn(() => api.upload(v.english, 'Audio')); await turn(() => api.upload(v.maths, 'Audio'));
        const np = await turn(() => api.tapAndWait('No strip photo'));
        await new Promise((r) => setTimeout(r, 2500));
        const [mb2] = sess2 ? await get(`child_test_blocks?select=ai_status,ai_marks,ai_reason&session_id=eq.${sess2.id}&block=eq.maths`) : [];
        const written = (mb2 && mb2.ai_marks && mb2.ai_marks.maths && mb2.ai_marks.maths.written) || [];
        const ev16 = { ack: np.txt.slice(0, 120), mathsStatus: mb2 && mb2.ai_status, mathsReason: mb2 && mb2.ai_reason };
        if (usingStandIn) half('CT16', RX.noPhotoAck.test(np.txt) && !!mb2 && mb2.ai_reason !== 'awaiting_photo', ev16, t() - s);
        else record('CT16', ...V(RX.noPhotoAck.test(np.txt) && !!mb2 && mb2.ai_status === 'partial' && written.every((w) => w.verdict === 'unreadable'), ev16), t() - s);
      }

      // Marks + check Flow: need real marks and the stored Flow fixture.
      // `repo` is .claude here (three levels up from features/), so the fixture is named from this file (bd-kbo9h0.31.13):
      // the old path never existed and every run printed "no stored check Flow" with the Flow stored.
      const flowFixture = path.join(__dirname, '..', '..', 'fixtures', 'flows', 'CHILD_TEST_CHECK_FLOW_ID.json');
      const scored = sess1 ? (await get(`child_test_blocks?select=ai_status&session_id=eq.${sess1.id}`)).filter((b) => b.ai_status === 'scored' || b.ai_status === 'partial').length : 0;
      if (!fs.existsSync(flowFixture)) {
        const noFlow = B('no stored check Flow: register CHILD_TEST_CHECK_FLOW_ID on the sandbox WABA (L6/L0), then bot/scripts/e2e/flow-inventory.js fetch');
        record('CT07', ...noFlow); record('CT08', ...noFlow); record('CT17', ...noFlow); record('CT01', ...noFlow);
      }
      if (scored < 3) {
        const noMarks = B(usingStandIn ? MARKS : `child 1 has ${scored}/3 blocks scored on this lane — the vendor answers are not recorded (commit-e2e.sh --features child-test --record, sandbox only)`);
        // The check Flow is stored and the emulator plays it, but its message is sent only once the scorer has marked the
        // child's three blocks, and here the scorer is what stops: nothing opens it.
        const noCheck = B('the check Flow is stored (fixtures/flows/CHILD_TEST_CHECK_FLOW_ID.json) and the emulator plays it, but the check message that opens it is sent only after the scorer has marked all three blocks, and on this lane child 1 has ' + scored + '/3 scored: ' + (usingStandIn ? MARKS : 'the vendor answers are not recorded'));
        // CT27 and CT18 (pending marks, checks waiting) are driven on their own school by child-test-more.cjs (bd-kbo9h0.31.21).
        record('CT07', ...noCheck); record('CT08', ...noCheck); record('CT17', ...noCheck); record('CT01', ...noCheck);
      }
      if (fs.existsSync(flowFixture) && scored === 3) {
        s = t();
        // With real marks every scored child gets a Check message, and openFlow takes the newest — child 2's by now.
        // Tapping child 1 (tested, check unfinished) re-sends ITS check (machine.js), so the walk below is child 1's.
        const waiting = (txt) => { const m = String(txt || '').match(/Checks waiting:\s*(\d+)/i); return m ? Number(m[1]) : null; };
        const waitingBefore = usingStandIn ? null : waiting((await turn(() => api.sendWait('/egra'))).txt);
        const tap1 = usingStandIn ? null : await tapChild(c1);
        const card1 = tap1 && tap1.all.find((m) => (m.btns || []).some((b) => /جانچ کریں|Check/i.test(b)));
        const op = await api.openFlow('جانچ کریں|Check', card1 ? { from: card1 } : undefined);
        const probe = op && op.ok ? await api.flowProbe() : { text: '' };
        record('CT07', ...V(!!(op && op.ok) && probe.screen === 'URDU', { open: op && (op.err || 'ok'), screen: probe.screen }), t() - s);
        // CT61 (bd-kbo9h0.36): the check message child 1's tap re-sent, and the Flow's heading. The Urdu story count is
        // never pre-filled (thresholds.js NEVER), so the Given "under its bar" holds for every child on this lane.
        if (card1) {
          const lines = String(card1.txt || '').split('\n').map((l) => l.trim()).filter(Boolean);
          const head = lines[0] || '';
          const filledLine = lines.find((l) => /^Filled in:/i.test(l)) || '';
          const youLine = lines.find((l) => /^You fill in:/i.test(l)) || '';
          const heading = probe.text || '';
          const m = head.match(/^Check: (.+) · (\d)-([A-Z])$/);
          record('CT61', ...V(!!m && [...head].length <= 60 && !/Roll|رول/.test(head) && m[1] === c1.title
            && /English \d+ words/.test(filledLine) && !/Urdu/i.test(filledLine) && /^You fill in: Urdu: story count/i.test(youLine)
            && !(/quick sums count/.test(youLine) && /quick sums/i.test(filledLine))   // a count left to the coach is never stated
            && /About 2 minutes\.?$/i.test(lines[lines.length - 1] || '')
            && heading.includes(`${c1.title} · ${m[2]}-${m[3]} · Grade ${m[2]}`),
            { head, filledLine, youLine, last: lines[lines.length - 1], child: c1.title, heading: heading.slice(0, 160) }));
        }
        const em = op && op.ok ? api.flow() : null;
        if (!em) { const walk = B('the check Flow did not open: ' + JSON.stringify(op)); record('CT08', ...walk); record('CT17', ...walk); }
        else {
          // CT17 + CT08 in one walk (bd-kbo9h0.36): on arrival the unsure fields are empty and hold the Footer; the coach
          // answers them, ticks one story chip (chips are shown, never pre-ticked: thresholds.js story.flagged), changes the
          // English words-correct count, and submits through DONE.
          s = t();
          // The child whose check is open, from the Flow's own data — not assumed (several checks may be waiting).
          const sid = (em.data && em.data().session_id) || sess1.id;
          const blocksBefore = await get(`child_test_blocks?select=block,ai_marks&session_id=eq.${sid}`);
          const footerOf = (p) => p.items.find((x) => x.kind === 'footer') || {};
          const valueOf = (p, name) => { const i = p.items.find((x) => x.kind === 'input' && x.name === name); return i ? (i.value === undefined ? '' : String(i.value)) : null; };
          const arrival = {}; const answered = []; let tickedChip = null, eWc = null, refused = null;
          for (let i = 0; i < 6 && em.isOpen(); i++) {
            const p = em.probe();
            if (p.screen === 'DONE') { await api.flowClick(footerOf(p).text || 'Done'); break; }
            arrival[p.screen] = { empty: em.missingFields().map((m) => m.name), footerDisabled: !!footerOf(p).disabled,
              filled: p.items.filter((x) => x.kind === 'input' && x.value !== undefined && x.value !== '').map((x) => x.name) };
            if (p.screen === 'URDU') {
              const chip = p.items.find((x) => x.kind === 'option' && x.name === 'u_flag' && !x.disabled);
              if (chip) { em.pick(chip.title || chip.text, { field: 'u_flag', exact: true }); tickedChip = chip.title || chip.text; }
            }
            if (p.screen === 'ENGLISH' && valueOf(p, 'e_wc') != null) { eWc = String(Math.max(0, Number(valueOf(p, 'e_wc') || 0) - 2)); em.type(eWc, { field: 'e_wc' }); }
            for (let k = 0; k < 60; k++) {
              const miss = em.missingFields(); if (!miss.length) break;
              const m = miss[0];
              if (m.type === 'TextInput') em.type(/_wa$|_qa$/.test(m.name) ? '12' : '10', { field: m.name });
              else { const first = em.probe().items.find((x) => x.kind === 'option' && x.name === m.name && !x.disabled); if (!first) break; em.pick(first.title || first.text, { field: m.name, exact: true }); }
              answered.push(m.name);
            }
            const r = await api.flowClick(footerOf(em.probe()).text);
            if (!r.ok) { refused = { screen: p.screen, err: r.err }; break; }
          }
          api.closeFlow();
          await new Promise((r) => setTimeout(r, 4000));
          const blocksAfter = await get(`child_test_blocks?select=block,ai_marks,coach_marks,coach_edits,checked_at&session_id=eq.${sid}`);
          const waitingAfter = waiting((await turn(() => api.sendWait('/egra'))).txt);
          const aiSame = blocksBefore.every((b) => JSON.stringify((blocksAfter.find((a) => a.block === b.block) || {}).ai_marks) === JSON.stringify(b.ai_marks));
          const edits = blocksAfter.flatMap((b) => (b.coach_edits || []).map((e) => ({ block: b.block, ...e })));
          const editsOk = edits.length > 0 && edits.every((e) => 'path' in e && 'ai' in e && 'coach' in e);
          const unsure = ['u_q3', 'e_q3'];
          const ev17 = { arrival, answered, refused, aiQuestions: blocksBefore.map((b) => [b.block, ((b.ai_marks && b.ai_marks.questions) || []).map((q) => `${q.id}:${q.verdict}:${q.confidence}`)]) };
          record('CT17', ...V(!refused && unsure.every((n) => Object.values(arrival).some((a) => a.empty.includes(n)))
            && ['u_q1', 'e_q1'].every((n) => !Object.values(arrival).some((a) => a.empty.includes(n)))
            && Object.values(arrival).filter((a) => a.empty.length).every((a) => a.footerDisabled)
            && unsure.every((n) => edits.some((e) => String(e.path).includes(n.slice(2)) || answered.includes(n))), ev17), t() - s);
          record('CT08', ...V(!refused && blocksAfter.length === 3 && blocksAfter.every((b) => b.coach_marks && b.checked_at) && aiSame && editsOk
            && edits.some((e) => /words_correct/.test(e.path) && e.block === 'english') && !!tickedChip
            && waitingBefore != null && waitingAfter === waitingBefore - 1,
            { session: sid, waitingBefore, waitingAfter, tickedChip, eWc, aiSame, edits: edits.slice(0, 8), checked: blocksAfter.map((b) => b.block + ':' + !!b.checked_at) }), t() - s);
          // CT43 (bd-kbo9h0.36): assist mode on child 2's still-waiting check, then back to the v1 switches. Only looked at,
          // never submitted, so the visit's state is as CT08 left it.
          const c2 = main1[1];
          const as = c2 ? await stack.restart('bot', { ...V1, CHILD_TEST_PREFILL_MODE: 'assist' }) : null;
          if (!c2 || !as || !as.ok) record('CT43', ...B(!c2 ? 'the list had fewer than 2 children' : 'could not restart the bot with CHILD_TEST_PREFILL_MODE=assist: ' + JSON.stringify(as).slice(0, 120)));
          else {
            s = t();
            const tap2 = await tapChild(c2);
            const card2 = tap2.all.find((m) => (m.btns || []).some((b) => /جانچ کریں|Check/i.test(b)));
            const op2 = card2 ? await api.openFlow('جانچ کریں|Check', { from: card2 }) : { ok: false, err: 'no check card for child 2' };
            const em2 = op2 && op2.ok ? api.flow() : null;
            const screens = {};
            for (let i = 0; em2 && i < 4 && em2.isOpen(); i++) {
              const p = em2.probe();
              if (p.screen === 'DONE') break;
              const chips = p.items.filter((x) => x.kind === 'option' && /_flag$/.test(x.name));
              screens[p.screen] = { empty: em2.missingFields().map((m) => m.name), unsureLine: (String(p.text).match(/Unsure, please check:[^\n]*/) || [null])[0],
                chips: chips.length, chipsOn: chips.filter((x) => x.selected).length };
              // move on without changing anything: fill what is still empty only to get past the Footer, never submit DONE
              for (let k = 0; k < 60; k++) { const miss = em2.missingFields(); if (!miss.length) break; const m = miss[0];
                if (m.type === 'TextInput') em2.type('10', { field: m.name }); else { const o = em2.probe().items.find((x) => x.kind === 'option' && x.name === m.name && !x.disabled); if (!o) break; em2.pick(o.title || o.text, { field: m.name, exact: true }); } }
              const f = em2.probe().items.find((x) => x.kind === 'footer');
              if (!f || !(await api.flowClick(f.text)).ok) break;
            }
            api.closeFlow();
            await stack.restart('bot', V1);
            const sc = Object.values(screens);
            record('CT43', ...V(sc.length >= 3 && ['u_q3', 'e_q3'].every((n) => !sc.some((x) => x.empty.includes(n)))
              && sc.every((x) => x.chips === x.chipsOn) && sc.some((x) => x.chips > 0)
              && ['URDU', 'ENGLISH'].every((k) => screens[k] && screens[k].unsureLine)
              && sc.some((x) => x.empty.length > 0),
              { child: c2.title, open: op2 && (op2.err || 'ok'), screens }), t() - s);
          }
        }
      }
    }

    // ── /cancel and /menu never release a drawn child (also clears a child left mid-block) ──
    // CT28 is driven in its "Urdu block waiting" row (the state the known finding bd-q8wt5e.12 is about): with the voice
    // notes now driven, no child is left mid-block here, so child 4 is put on its Urdu block first.
    const c4 = main1[3];
    if (c4) { await tapChild(c4); await turn(() => api.tapAndWait('Present')); }
    s = t();
    const statusBefore = await get(`child_test_draws?select=id,status&id=in.(${drawIds.join(',')})&order=id`);
    const cx = await turn(() => api.sendWait('/cancel'));
    const statusAfter = await get(`child_test_draws?select=id,status&id=in.(${drawIds.join(',')})&order=id`);
    record('CT28', ...V(RX.closed.test(cx.txt) && JSON.stringify(statusBefore) === JSON.stringify(statusAfter), { reply: cx.txt.slice(0, 120) }), t() - s);

    // ── reopen = same list, no redraw ──
    s = t();
    const L2 = await turn(() => api.sendWait('/egra'));
    const sameIds = rowsOf(L2.list).filter((r) => /^ctst_(child|alt):/.test(r.id)).map((r) => r.id.split(':')[1]);
    record('CT11', ...V(drawIds.length > 0 && drawIds.every((d) => sameIds.includes(d)), { firstList: drawIds.length, reopened: sameIds.length }), t() - s);

    // ── absent → reason saved, no session, first alternate promoted ──
    const c3 = main1[2], firstAlt = alt1[0];
    if (c3 && firstAlt) {
      s = t();
      await tapChild(c3);
      const ab = await turn(() => api.tapAndWait('Absent'));
      const [d3] = await get(`child_test_draws?select=status,attempts&id=eq.${drawIds[2]}`);
      const [sx] = await get(`child_test_sessions?select=id&draw_id=eq.${drawIds[2]}`);
      record('CT12', ...V(RX.absent.test(ab.txt) && RX.promoted.test(ab.txt) && !!d3 && d3.status === 'absent' && !sx, { reply: ab.txt.slice(0, 160), status: d3 && d3.status }), t() - s);
    } else record('CT12', ...B('the list had fewer than 3 children or no alternate'));

    // ── a done child is not retested; a stale button is refused ──
    const [d1] = await get(`child_test_draws?select=status&id=eq.${drawIds[0]}`);
    const [s1now] = sess1 ? await get(`child_test_sessions?select=status&id=eq.${sess1.id}`) : [];
    if (!(s1now && s1now.status === 'completed')) record('CT29', ...B('child 1 is not completed on this run (needs the fixture voice notes and strip photo), so "already done" cannot be asked'));
    else {
      s = t();
      // "Done ✓" means checked too: with real marks child 1's Check was sent, and a done child whose blocks are not all
      // checked reopens the Check instead (machine.js, child.status tested). The Given is set, not walked: the check
      // walk is CT08's.
      if (!usingStandIn) await write('PATCH', `child_test_blocks?session_id=eq.${sess1.id}&checked_at=is.null`, { checked_at: new Date().toISOString() });
      const again = await tapChild(c1);
      await api.freshReset();
      await api.tapId('button', 'ctst_pres:00000000-0000-0000-0000-000000000000:p', 'Present');
      await new Promise((r) => setTimeout(r, 3000));
      const stale = (await api.fresh()).map((x) => x.txt).join('\n');
      const sessions1 = await get(`child_test_sessions?select=id&draw_id=eq.${drawIds[0]}`);
      record('CT29', ...V(RX.done.test(again.txt) && RX.oldBtn.test(stale) && sessions1.length === 1 && d1 && d1.status === 'tested',
        { again: again.txt.slice(0, 120), stale: stale.slice(0, 120) }), t() - s);
    }

    // ── Urdu coach: copy in Urdu; the mock rejects any over-cap field, so an arriving list proves caps ──
    s = t();
    await api.setUser({ preferred_language: 'ur' });
    const ur = await turn(() => api.sendWait('/egra'));
    record('CT19', ...V(!!ur.list && /[؀-ۿ]/.test(ur.txt) && !/Today's children/.test(ur.txt), { reply: ur.txt.slice(0, 120) }), t() - s);

    await api.setUser({ preferred_language: me.preferred_language || 'en' });

    // ── the v2 journey (CT81–CT88) and battery v3 (CT51–CT56) ── each on its OWN synthetic coach: the visit key is
    // day:<coach>:<school>:<date>, so a second coach at the SIM school gets a fresh draw of 5 + 2 alternates while the
    // driver's v1 draw above stays as its scenarios left it. Created only on the run's own local database.
    const V2_IDS = ['CT81', 'CT82', 'CT83', 'CT84', 'CT85', 'CT86', 'CT87', 'CT88'];
    const V3_IDS = ['CT51', 'CT52', 'CT53', 'CT54', 'CT55', 'CT56'];
    const isLocal = require(path.join(__dirname, '..', '..', 'engine', 'bin', 'db-target.cjs')).dbCreds(env).kind === 'local';
    const cloneCoach = async (tag) => {
      const [row] = await get(`users?select=*&id=eq.${me.id}`);
      if (!row) return { err: 'driver row unreadable' };
      const phone = '9239' + String(Date.now()).slice(-7) + tag;
      const body = { ...row, phone_number: phone, preferred_language: 'en' };
      for (const k of ['id', 'created_at', 'updated_at']) delete body[k];
      const r = await fetch(`${sbUrl}/rest/v1/users`, { method: 'POST', headers: { ...H, Prefer: 'return=representation' }, body: JSON.stringify(body) }).catch((e) => ({ ok: false, text: async () => e.message }));
      if (!r.ok) return { err: 'users insert: ' + String(await r.text()).slice(0, 160) };
      const [u] = await r.json();
      const ext = 'E2E-CT-' + phone;
      await write('POST', 'leader_schools', { leader_user_id: u.id, school_ext_id: ext, school_id: sim.id, school_name: sim.name, emis: sim.emis, source: 'niete_ict' });
      clones.push({ id: u.id, ext });
      return { user: u, phone, api: api.as(phone) };
    };
    const waitFor = async (a, re, ms) => { const end = Date.now() + ms; const seen = []; while (Date.now() < end) { await a.sleep(Math.min(15000, end - Date.now())); for (const m of await a.fresh()) { seen.push(m); if (re.test(m.txt || '')) return { hit: m, seen }; } } return { hit: null, seen }; };
    // v2 notes in step order (Urdu, English, Maths), each child of the visit on the next sample child (bd-kbo9h0.36): the
    // old one-note-for-every-step sent the Urdu recording as the English and maths parts.
    let notesSent = 0;
    const V2_BLOCKS = ['urdu', 'english', 'maths'];
    // sample children 02-06 (index 1-5) are the v2 visit's Grade 5 children; 01 is the v1 visit's
    const noteOf = (a) => { const n = notesSent++; return turn(() => a.upload(voice(V2_BLOCKS[n % 3], 1 + Math.floor(n / 3)), 'Audio'), a); };
    const tapB = (a, label) => turn(() => a.tapAndWait(label), a);
    const sayB = (a, text) => turn(() => a.sendWait(text), a);

    if (want(V2_IDS)) {
      if (!isLocal) for (const id of V2_IDS) record(id, ...B('needs a second synthetic coach (a fresh visit and draw); created only on the run\'s own local database, never on the shared sandbox'));
      else if (!voice('urdu')) for (const id of V2_IDS) record(id, ...B('no voice-note fixture (stand-in missing)'));
      else {
        const V2 = { CHILD_TEST_ENABLED: 'true', CHILD_TEST_DRAW_SECRET: env.CHILD_TEST_DRAW_SECRET || 'e2e-mock-lane-only', CHILD_TEST_STEP_NUDGE_MS: '15000' };
        const r2 = await stack.restart('bot', V2); await stack.restart('worker', V2);
        const cb = r2 && r2.ok ? await cloneCoach('b') : { err: 'bot restart on the v2 defaults failed: ' + JSON.stringify(r2).slice(0, 100) };
        if (cb.err) for (const id of V2_IDS) record(id, ...B('could not set up the v2 coach: ' + cb.err));
        else {
          const b = cb.api;
          await stack.faults(FAULTS);
          const L = await sayB(b, '/egra');
          const listMsg = L.items.find((m) => RX.listV2Head.test(m.txt || '')) || {};
          const rooms = (String(listMsg.txt || '').match(/^\*[^*\n]+\*\s*·\s*(?:Teacher:|ask the head teacher)/gm) || []);
          const names = (String(listMsg.txt || '').match(/^\d+\.\s+(.+)$/gm) || []).map((x) => x.replace(/^\d+\.\s+/, '').replace(/\s*\(\d+ in this class\)$/, ''));
          const sawCheck = [];   // CT86: no per-child check during the visit
          // the visit's own results + review message ("N answers need your ear", "Check answers") is not a per-child check
          const VISIT_END = /answers? needs? your ear|^Results:/m;
          const noteCheck = (r) => { for (const m of r.items) if (!VISIT_END.test(m.txt || '') && (m.flow || /\bCheck\b|جانچ/.test((m.btns || []).join(' ')))) sawCheck.push(String(m.txt || '').slice(0, 60)); return r; };
          let lastNoteItems = [];

          // CT81 — Send to the teachers
          s = t();
          const teachers = await simTeachers();
          const tApis = teachers.map((tc) => ({ tc, ta: api.as(tc.phone_number) }));
          for (const { ta } of tApis) await ta.freshReset();   // CT62 already messaged the Grade 3 teacher
          const st = await tapB(b, 'Send to the teachers');
          const got = [];
          for (const { tc, ta } of tApis) { const out = await ta.fresh(); if (out.length) got.push({ teacher: tc.id, lang: tc.preferred_language, messages: out.length, children: (out[0].txt.match(/^\s*[\d۰-۹]+[.۔)]\s*(.+)$/gm) || []).length, ur: /[؀-ۿ]/.test(out[0].txt) }); }
          const ev81 = { reply: st.txt.slice(0, 120), rooms: rooms.length, teachersMessaged: got };
          const ok81 = /^Sent to .+\.$/m.test(st.txt) && got.length === rooms.length && got.every((g) => g.messages === 1 && g.ur === (g.lang !== 'en'));
          // The SIM school seeds one classroom per grade: with one room the two-room Given is not met here, so CT81 is
          // driven on its own two-room school by child-test-more.cjs (bd-kbo9h0.31.21); a run whose SIM list does span
          // two rooms is still judged here.
          if (rooms.length >= 2) record('CT81', ...V(ok81, ev81), t() - s);

          // CT82 — Start: the setup picture once, "Start with <first name>"
          s = t();
          const sp = noteCheck(await tapB(b, 'Start'));
          const pic = sp.items.find(isImg) || sp.items.find((m) => /You need the \*/.test(m.txt || '')) || {};
          const startWith = (pic.btns || [])[0] || '';
          const okPic = isImg(pic) && /You need the \*(?:🟩 Green Grade 3|🟦 Blue Grade 5|Grade \d)\* cards/.test(pic.txt || '') && /^Start with \S+/.test(startWith) && (pic.btns || []).length === 1;
          // CT83 — presence: "Child 1 of 5 · <name · class · teacher>", the greeting, three buttons; Absent → reason, alternate, next prompt
          const pr = noteCheck(await tapB(b, startWith || 'Start with'));
          const presRe = /^\*Child (\d+) of (\d+) · (.+) · (.+) · Teacher: (.+)\*\nBefore recording, say:\n.*«.+»/m;
          const p1m = pr.items.find((m) => presRe.test(m.txt || '')) || {};
          const presOk = (m) => presRe.test(m.txt || '') && JSON.stringify(m.btns || []) === JSON.stringify(['Here, start', 'Absent', "Doesn't want to"]);
          const firstName = base((presRe.exec(p1m.txt || '') || [])[3]);
          const ab = noteCheck(await tapB(b, 'Absent'));
          const abTxt = ab.items.map((m) => m.txt || '').join('\n');
          const p2m = ab.items.find((m) => presRe.test(m.txt || '')) || {};
          record('CT83', ...V(presOk(p1m) && startWith === 'Start with ' + firstName.split(/\s+/)[0] && new RegExp(`${firstName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: absent\\.`).test(abTxt)
            && /joins today's children\./.test(abTxt) && presOk(p2m) && /^\*Child 1 of/.test(p2m.txt || '') && !ab.items.some((m) => m.list),
            { prompt: String(p1m.txt || '').split('\n')[0], buttons: p1m.btns, afterAbsent: abTxt.slice(0, 200) }), t() - s);

          // CT84 / CT88 / CT87 / CT85 — child 1 (the promoted line-up's first): three plain steps, resume mid-child, the nudge, auto-advance
          s = t();
          const childName = base((presRe.exec(p2m.txt || '') || [])[3]);
          const stepRe = (bn, part) => new RegExp(`^\\*${bn}\\/3 ${part} · ${childName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\*`, 'm');
          const plain = (m) => !(m.btns || []).length && !m.list && !m.flow;
          const banned = /\broll\b|child no\.|\bForm [AB]\b|\bstrip\b|\bphoto\b/i;
          const h = noteCheck(await tapB(b, 'Here, start'));
          const s1 = h.items.find((m) => stepRe(1, 'Urdu story').test(m.txt || '')) || {};
          const n1 = noteCheck(await noteOf(b));
          const s2 = n1.items.find((m) => stepRe(2, 'English story').test(m.txt || '')) || {};
          // CT88 — /egra on part 2: where the child is, Continue / Stop this child; Continue re-sends the English step
          const t88 = t();
          const rs = noteCheck(await sayB(b, '/egra'));
          const rsm = rs.items.find((m) => /is on part 2\/3 \(English/.test(m.txt || '')) || {};
          const co = noteCheck(await tapB(b, 'Continue'));
          const last = co.items[co.items.length - 1] || {};
          record('CT88', ...V(new RegExp(`^${childName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} is on part 2\\/3 \\(English`).test(rsm.txt || '') && JSON.stringify(rsm.btns || []) === JSON.stringify(['Continue', 'Stop this child'])
            && stepRe(2, 'English story').test(last.txt || '') && plain(last), { resume: rsm.txt || rs.txt.slice(0, 120), buttons: rsm.btns, resent: String(last.txt || '').split('\n')[0] }), t() - t88);
          const n2 = noteCheck(await noteOf(b));
          const s3 = n2.items.find((m) => stepRe(3, 'Maths').test(m.txt || '')) || {};
          const steps3 = [s1, s2, s3];
          record('CT84', ...V(steps3.every((m) => m.txt && plain(m) && !banned.test(m.txt)) && /«.+»/.test(s1.txt || '') && /«.+»/.test(s2.txt || '')
            && /pair \*A–D\*/.test(s3.txt || '') && /sum \*1–4\*/.test(s3.txt || '') && /word problem/i.test(s3.txt || '') && /🎧 Got it · Urdu/.test(n1.txt) && /🎧 Got it · English/.test(n2.txt),
            { titles: steps3.map((m) => String(m.txt || '').split('\n')[0]), buttons: steps3.map((m) => (m.btns || []).length), banned: steps3.map((m) => (banned.exec(m.txt || '') || [])[0] || null) }), t() - s);
          // CT87 — the maths step is the last bubble and no note comes: one nudge after CHILD_TEST_STEP_NUDGE_MS (15 s here), never repeated
          s = t();
          await b.freshReset();
          const nd = await waitFor(b, /Did the recording stop\?/, 80000);
          const again = await waitFor(b, /Did the recording stop\?/, 40000);
          record('CT87', ...V(!!nd.hit && stepRe(3, 'Maths').test(nd.hit.txt || '') && /Look for an unsent voice note above the keyboard and press send\. If it's gone, record this part again\./.test(nd.hit.txt || '') && !again.hit,
            { nudge: nd.hit && nd.hit.txt, repeated: !!again.hit, nudgeMs: 15000 }), t() - s);
          // CT85 — the maths note: scored at once, no photo; "✅ <name> done. Thank the child." above the next prompt
          s = t();
          const n3 = noteCheck(await noteOf(b));
          await new Promise((r) => setTimeout(r, 2000));
          const drawB = (await get(`child_test_sessions?select=id,status,draw_id&coach_user_id=eq.${cb.user.id}&order=created_at`));
          const sessB = drawB[0];
          const [mB] = sessB ? await get(`child_test_blocks?select=ai_status,ai_reason,photo_r2_key&session_id=eq.${sessB.id}&block=eq.maths`) : [];
          const doneMsg = n3.items.find((m) => /^✅ .+ done\. Thank the child\./.test(m.txt || '')) || {};
          record('CT85', ...V(!!mB && mB.ai_reason !== 'awaiting_photo' && mB.ai_status !== 'pending' && !/strip|photo/i.test(n3.txt) && n3.items.length === 1
            && new RegExp(`^✅ ${childName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} done\\. Thank the child\\.\\n\\n\\*Child 2 of`).test(doneMsg.txt || '') && presOk(doneMsg),
            { reply: String(doneMsg.txt || n3.txt).slice(0, 160), messages: n3.items.length, maths: mB || null, session: sessB && sessB.status }), t() - s);
          // CT82 (second half) — Start again later in the visit: no picture, the next child's prompt
          const sp2 = noteCheck(await turn(async () => { await b.tapId('button', 'ctst_start', 'Start'); await b.sleep(4000); return null; }, b));
          record('CT82', ...V(okPic && !sp2.items.some(isImg) && sp2.items.some((m) => presOk(m) && /^\*Child 2 of/.test(m.txt || '')),
            { caption: String(pic.txt || '').split('\n')[0], image: isImg(pic), button: startWith, secondStart: sp2.items.map((m) => String(m.txt || '').split('\n')[0]) }), t() - s);
          // CT86 — the rest of the visit: every child here, three notes each; the visit end once, no per-child check
          s = t();
          let endMsg = null, kids = 1;
          for (let k = 0; k < 6 && !endMsg; k++) {
            const hs = noteCheck(await tapB(b, 'Here, start'));
            if (!hs.items.some((m) => /^\*1\/3 /.test(m.txt || ''))) break;
            noteCheck(await noteOf(b)); noteCheck(await noteOf(b));
            const fin = noteCheck(await noteOf(b));
            lastNoteItems = fin.items;
            kids += 1;
            endMsg = fin.items.find((m) => /^🎉 All \d+ children done \(\d+ min\)\. Thank the teachers\./.test(m.txt || '')) || null;
          }
          // the summary waits (off the critical path) for every child's marks; on this lane the stand-in's scoring fails
          // and is retried to its terminal state, so the summary comes after the retries (≤ ~3 min)
          const resultsIn = lastNoteItems.some((m) => /^Results:/m.test(m.txt || ''));   // replayed marks: already here
          const tail = endMsg && !resultsIn ? await waitFor(b, /not scored|Results:|answers need your ear|—/, 240000) : { hit: null, seen: [] };
          const ev86 = { end: endMsg && endMsg.txt, children: kids, perChildChecks: sawCheck, summary: tail.hit ? String(tail.hit.txt).slice(0, 200) : null, after: tail.seen.length };
          if (!usingStandIn && endMsg) {
            // real marks (bd-kbo9h0.36): replayed marks are in at once, so the results + review message can land in the
            // same turn as the last note; it must come AFTER the end message, once.
            const after = [...lastNoteItems.slice(lastNoteItems.indexOf(endMsg) + 1), ...(tail.seen || []), ...(tail.hit ? [tail.hit] : [])];
            const ends = after.filter((m) => /^Results:/m.test(m.txt || ''));
            const rv = ends[0] || null;
            ev86.results = rv ? { txt: String(rv.txt).slice(0, 300), btns: rv.btns } : null;
            ev86.resultsMessages = new Set(ends.map((m) => m.txt)).size;
            record('CT86', ...V(sawCheck.length === 0 && !!rv && ev86.resultsMessages === 1 && /^\d+ answers? needs? your ear/.test(rv.txt || '')
              && (rv.btns || []).some((x) => /Check answers/i.test(x)), ev86), t() - s);
            // CT90–CT92 (bd-kbo9h0.36): the review form from that message — its items, one save, a second save refused.
            if (rv) {
              s = t();
              const need = Number((String(rv.txt).match(/^(\d+) answers? needs? your ear/) || [])[1]);
              const sessV = await get(`child_test_sessions?select=id&coach_user_id=eq.${cb.user.id}`);
              const blocksOf = async () => (sessV.length ? await get(`child_test_blocks?select=session_id,block,ai_marks,coach_marks,coach_edits,checked_at&session_id=in.(${sessV.map((x) => x.id).join(',')})`) : []);
              const before = await blocksOf();
              const opR = await b.openFlow('Check answers', { from: rv });
              const emR = opR && opR.ok ? b.flow() : null;
              const p = emR ? emR.probe() : { items: [], text: '' };
              const radios = [...new Set(p.items.filter((x) => x.kind === 'option').map((x) => x.name))];
              const opts = (n) => p.items.filter((x) => x.kind === 'option' && x.name === n);
              const items = radios.map((n) => ({ name: n, options: opts(n).map((o) => o.title), selected: opts(n).some((o) => o.selected) }));
              // who / question / heard come from the screen's data: the item's "Heard" line is the radio's description,
              // which the emulator's text does not carry.
              const dR = emR ? emR.data() : {};
              const shown = Array.from({ length: 15 }, (_, i) => i + 1).filter((i) => dR[`i${i}_v`] === true || dR[`i${i}_v`] === 'true');
              const who = shown.map((i) => String(dR[`i${i}_who`] || '')).filter((w) => / · (?:Urdu|English|Maths) /.test(w));
              const heard = shown.map((i) => String(dR[`i${i}_h`] || '')).filter((h) => /^Heard: (?:«.*»|nothing clear)$/.test(h));   // ux-strings childTestReviewHeard / …HeardNothing
              const ev90 = { need, open: opR && (opR.err || 'ok'), items: items.length, shown: shown.length, who: who.slice(0, 4), heard: heard.slice(0, 2), sample: items.slice(0, 2),
                inputs: p.items.filter((x) => x.kind === 'input').map((x) => x.name) };
              record('CT90', ...V(!!emR && need > 0 && items.length === need && shown.length === need && who.length === need && heard.length === need
                && items.every((it) => JSON.stringify(it.options) === JSON.stringify(['Right', 'Wrong', "Didn't answer"]) && !it.selected)
                && ev90.inputs.length === 0, ev90), t() - s);
              // CT91 — mark every item (Right) and save once
              s = t();
              let saved = null;
              if (emR) {
                for (const n of radios) emR.pick('Right', { field: n, exact: true });
                const f = emR.probe().items.find((x) => x.kind === 'footer');
                const c = f ? await b.flowClick(f.text) : { ok: false };
                saved = c.ok ? await b.flowComplete(60000) : null;
              }
              await new Promise((r) => setTimeout(r, 3000));
              const after = await blocksOf();
              const aiSame = before.every((x) => JSON.stringify((after.find((y) => y.session_id === x.session_id && y.block === x.block) || {}).ai_marks) === JSON.stringify(x.ai_marks));
              const allChecked = after.length > 0 && after.every((x) => x.coach_marks && x.checked_at);
              record('CT91', ...V(!!saved && /✓ Saved\. The marks for this visit are complete\. Thank you\./.test(saved.txt || '') && allChecked && aiSame
                && after.some((x) => (x.coach_edits || []).length > 0),
                { reply: saved && String(saved.txt).slice(0, 120), blocks: after.length, allChecked, aiSame, edits: after.reduce((n, x) => n + (x.coach_edits || []).length, 0) }), t() - s);
              // CT92 — the same form again, different answers: refused, nothing changes
              s = t();
              const op2 = await b.openFlow('Check answers', { from: rv });
              const em3 = op2 && op2.ok ? b.flow() : null;
              let again = null;
              if (em3) {
                for (const n of radios) em3.pick('Wrong', { field: n, exact: true });
                const f = em3.probe().items.find((x) => x.kind === 'footer');
                const c = f ? await b.flowClick(f.text) : { ok: false };
                again = c.ok ? await b.flowComplete(60000) : null;
              }
              await new Promise((r) => setTimeout(r, 3000));
              const after2 = await blocksOf();
              record('CT92', ...V(!!again && /These answers were saved earlier\. Nothing was changed\./.test(again.txt || '')
                && JSON.stringify(after2.map((x) => [x.session_id, x.block, x.coach_marks]).sort()) === JSON.stringify(after.map((x) => [x.session_id, x.block, x.coach_marks]).sort()),
                { reply: again && String(again.txt).slice(0, 120), open: op2 && (op2.err || 'ok') }), t() - s);
              // CT95–CT97 (bd-kbo9h0.36): reach, on the sample children 03 (whole story, all asked), 04 (stops before ③'s
              // line, ① ② asked) and 05 (stops there, all asked) — the visit's 2nd, 3rd and 4th sessions.
              s = t();
              const sessO = await get(`child_test_sessions?select=id,created_at&coach_user_id=eq.${cb.user.id}&order=created_at`);
              const urduOf = async (k) => { const x = sessO[k]; if (!x) return null; const [u] = await get(`child_test_blocks?select=ai_marks,coach_marks&session_id=eq.${x.id}&block=eq.urdu`); return u || null; };
              const [u03, u04, u05] = [await urduOf(1), await urduOf(2), await urduOf(3)];
              const q3 = (u) => ((u && u.ai_marks && u.ai_marks.questions) || []).find((q) => /-q3$/.test(q.id)) || null;
              const lines = String(rv.txt).split('\n').filter((l) => /^Child /.test(l));
              const urduPart = (l) => (l.split(' · ').find((x) => /\bUrdu \d+ words\/min/.test(x)) || l);
              const step = String((s1 && s1.txt) || '');
              const noQ3Item = !who.some((w) => /Urdu question 3$/.test(w));
              const evR = { lines: lines.map(urduPart), step: step.split('\n').filter((l) => /finger|Only if|①|②|③/.test(l)),
                u03: u03 && { asked: u03.ai_marks.comp_asked, notReached: u03.ai_marks.comp_not_reached },
                u04: u04 && { asked: u04.ai_marks.comp_asked, notReached: u04.ai_marks.comp_not_reached, q3: q3(u04), coachQ3: ((u04.coach_marks && u04.coach_marks.questions) || []).find((q) => /-q3$/.test(q.id)) || null },
                u05: u05 && { asked: u05.ai_marks.comp_asked, notReached: u05.ai_marks.comp_not_reached, q3: q3(u05) }, noQ3Item };
              // each condition names where its line ends: the last printed word of the line ② / ③ needs (reach.js anchorFor)
              const G5U = require(path.join(__dirname, '..', '..', '..', '..', 'bot', 'shared', 'data', 'child-test', 'item-bank.v1.json')).grades['5'].forms.A.urdu;
              const lastWord = (k) => String(G5U.story.tokens[G5U.story.lines[k - 1].to] || '').replace(/[۔،؟!.,]+$/, '');
              const stepOk = /Look where the child's finger is/.test(step) && (step.match(/Only if the child read past:/g) || []).length === 2
                && !/Only if the child read past:[^\n]*\n[^\n]*①/.test(step)
                && [2, 3].every((n) => step.includes(lastWord(G5U.questions[n - 1].needs_line)));
              record('CT95', ...V(stepOk && !!u03 && u03.ai_marks.comp_asked === 3 && !u03.ai_marks.comp_not_reached
                && lines.some((l) => /Urdu \d+ words\/min, answers \d of 3 asked$/.test(urduPart(l))), evR), t() - s);
              record('CT96', ...V(!!u04 && u04.ai_marks.comp_asked === 2 && u04.ai_marks.comp_not_reached === 1 && !!q3(u04) && q3(u04).asked === false && q3(u04).verdict !== 'wrong'
                && noQ3Item && lines.some((l) => /answers \d of 2 asked \(1 not reached\)$/.test(urduPart(l))), evR), 0);
              record('CT97', ...V(!!u05 && u05.ai_marks.comp_asked === 2 && u05.ai_marks.comp_not_reached === 1 && !!q3(u05) && q3(u05).asked === true
                && q3(u05).beyond_reach === true && q3(u05).verdict === 'correct' && noQ3Item, evR), 0);
            }
          }
          if (!endMsg || sawCheck.length) record('CT86', 'FAIL', ev86, t() - s);
          else record('CT86', 'BLOCKED', { reason: MARKS + ' (the summary "once the marks are in" and the review need real marks)', conversationHalf: 'held', ...ev86 }, t() - s);
        }
      }
    }

    // CT93 / CT94 (bd-kbo9h0.36): two more v2 visits, each on its own coach and its own run of sample children —
    // 07-11 (Grade 5) / 17-21 (Grade 3) are sure of every answer, 12-16 / 22-26 leave 18 under their bars
    // (make-sample-child-cassettes.js). A visit's grade alternates with the school's visits that day (draw/index.js), so
    // the set is chosen from the grade the first child's prompt names.
    if (want(['CT93', 'CT94'])) {
      if (!isLocal || usingStandIn || KIDS.length < 26) for (const id of ['CT93', 'CT94']) record(id, ...B(!isLocal ? 'needs fresh coaches on the run\'s own local database' : 'needs the sample children 07-26 (CHILD_TEST_FIXTURES_DIR, make-sample-child-fixtures.sh)'));
      else {
        const V2E = { CHILD_TEST_ENABLED: 'true', CHILD_TEST_DRAW_SECRET: env.CHILD_TEST_DRAW_SECRET || 'e2e-mock-lane-only', CHILD_TEST_STEP_NUDGE_MS: '15000' };
        await stack.restart('bot', V2E); await stack.restart('worker', V2E);
        const visitWith = async (tag, first5, first3) => {
          const cc = await cloneCoach(tag);
          if (cc.err) return { err: cc.err };
          const a = cc.api;
          await sayB(a, '/egra');
          const sp = await tapB(a, 'Start');
          const go = sp.items.flatMap((m) => m.btns || []).find((x) => /^Start with /.test(x));
          if (!go) return { err: 'no "Start with" button', got: sp.txt.slice(0, 160) };
          const pr = await tapB(a, go);
          // the setup picture names the cards ("You need the *🟦 Blue Grade 5* cards"), the first prompt the class ("· Grade 5 - A ·")
          const grade = ((sp.txt.match(/Grade (\d)\* cards/) || pr.txt.match(/· Grade (\d) - [A-Z] ·/) || [])[1]) || null;
          const first = grade === '3' ? first3 : first5;
          // the results message: "N answers need your ear\nResults:…" with a review, else the child lines alone
          const RESULTS = /^Results:|^Child .+ · \d-[A-Z] — (?:Urdu|English|Maths)/m;
          let end = null, results = null, kids = 0;
          for (let k = 0; k < 6 && !end; k++) {
            const hs = await tapB(a, 'Here, start');
            if (!hs.items.some((m) => /^\*1\/3 /.test(m.txt || ''))) break;
            for (const blk of ['urdu', 'english', 'maths']) {
              const r = await turn(() => a.upload(voice(blk, first + k), 'Audio'), a);
              for (const m of r.items) { if (/^🎉 All \d+ children done/.test(m.txt || '')) end = m; else if (end && RESULTS.test(m.txt || '')) results = m; }
            }
            kids += 1;
          }
          if (end && !results) { const w = await waitFor(a, RESULTS, 120000); results = w.hit; }
          const sess = await get(`child_test_sessions?select=id&coach_user_id=eq.${cc.user.id}`);
          const blocks = sess.length ? await get(`child_test_blocks?select=session_id,block,checked_at,coach_marks&session_id=in.(${sess.map((x) => x.id).join(',')})`) : [];
          return { a, end, results, kids, blocks, grade };
        };
        if (want('CT93')) {
          s = t();
          const v = await visitWith('d', 6, 16);
          const ev = v.err ? { err: v.err, got: v.got } : { grade: v.grade, kids: v.kids, end: v.end && v.end.txt, results: v.results && String(v.results.txt).slice(0, 200), btns: v.results && v.results.btns,
            blocks: v.blocks.length, sources: [...new Set(v.blocks.map((x) => x.coach_marks && x.coach_marks.meta && x.coach_marks.meta.source))] };
          record('CT93', ...V(!v.err && !!v.results && !/need(?:s)? your ear/.test(v.results.txt || '') && !(v.results.btns || []).some((x) => /Check answers/i.test(x))
            && v.blocks.length === 15 && v.blocks.every((x) => x.checked_at && x.coach_marks && x.coach_marks.meta && x.coach_marks.meta.source === 'ai_unreviewed'), ev), t() - s);
        }
        if (want('CT94')) {
          s = t();
          const v = await visitWith('e', 11, 21);
          let ev = v.err ? { err: v.err, got: v.got } : { grade: v.grade, kids: v.kids, results: v.results && String(v.results.txt).slice(0, 120) };
          let ok = false;
          if (!v.err && v.results) {
            const need = Number((String(v.results.txt).match(/^(\d+) answers? needs? your ear/) || [])[1]);
            const op = await v.a.openFlow('Check answers', { from: v.results });
            const em = op && op.ok ? v.a.flow() : null;
            const d = em ? em.data() : {};
            const shown = Array.from({ length: 15 }, (_, i) => i + 1).filter((i) => d[`i${i}_v`] === true || d[`i${i}_v`] === 'true');
            const who = shown.map((i) => String(d[`i${i}_who`] || ''));
            // "in the order the children were tested": the child names, in item order, never go back to an earlier child
            const order = []; for (const w of who) { const c = w.split(' · ')[0]; if (order[order.length - 1] !== c) order.push(c); }
            // save, so the 3 most certain land as AI-only on the blocks
            for (const r of [...new Set((em ? em.probe().items : []).filter((x) => x.kind === 'option').map((x) => x.name))]) em.pick('Right', { field: r, exact: true });
            const f = em && em.probe().items.find((x) => x.kind === 'footer');
            if (f) { await v.a.flowClick(f.text); await v.a.flowComplete(60000); }
            await new Promise((r) => setTimeout(r, 3000));
            const blocks = v.blocks.length ? await get(`child_test_blocks?select=coach_marks&session_id=in.(${[...new Set(v.blocks.map((x) => x.session_id))].join(',')})`) : [];
            const aiOnly = blocks.reduce((n, x) => n + ((x.coach_marks && x.coach_marks.meta && x.coach_marks.meta.ai_only) || []).length, 0);
            ev = { ...ev, need, items: shown.length, firstItems: who.slice(0, 3), order, aiOnly };
            ok = shown.length === 15 && aiOnly === 3 && shown.length + aiOnly === 18 && new Set(order).size === order.length;
          }
          record('CT94', ...V(ok, ev), t() - s);
        }
      }
    }

    // CT41 (bd-kbo9h0.36): a stored Urdu note whose scoring job is lost, then a real restart. The lane cannot kill the
    // bot inside the milliseconds between the save and the (replayed) score, so the first attempt is made to fail — the
    // state a dead process leaves: a stored note with no marks — and the bot and worker are then restarted for real.
    // The restarted bot's sweep (conversation/recovery.js) must mark it once, within about a minute, and send the check once.
    if (want('CT41')) {
      if (!isLocal || usingStandIn) record('CT41', ...B(!isLocal ? 'needs a fresh coach on the run\'s own local database' : 'needs the sample child notes (CHILD_TEST_FIXTURES_DIR)'));
      else {
        s = t();
        const V1R = { CHILD_TEST_ENABLED: 'true', CHILD_TEST_DRAW_SECRET: env.CHILD_TEST_DRAW_SECRET || 'e2e-mock-lane-only', CHILD_TEST_BATTERY: 'v1', CHILD_TEST_MATHS_MODE: 'strip' };
        await stack.restart('bot', V1R); await stack.restart('worker', V1R);
        const cf = await cloneCoach('f');
        if (cf.err) record('CT41', ...B('could not set up the coach: ' + cf.err));
        else {
          const a = cf.api;
          const L = await sayB(a, '/egra');
          const row = rowsOf(L.list).find((r) => /^ctst_child:/.test(r.id));
          await turn(async () => { await a.tapId('list', row.id, row.title); await a.sleep(3000); return null; }, a);
          await tapB(a, 'Present');
          const urduSha = require('crypto').createHash('sha256').update(fs.readFileSync(voice('urdu', 0))).digest('hex');
          await stack.faults([{ kind: 'asr', match: urduSha, times: 1, throw: 'e2e: the scoring job died with its process (CT41)' }]);
          await turn(() => a.upload(voice('urdu', 0), 'Audio'), a);
          await a.sleep(2000);
          const [sess] = await get(`child_test_sessions?select=id&draw_id=eq.${row.id.split(':')[1]}`);
          const urduRow = async () => ((sess ? await get(`child_test_blocks?select=ai_status,ai_marks&session_id=eq.${sess.id}&block=eq.urdu`) : [])[0]) || {};
          const before = await urduRow();
          const restarted = Date.now();
          await stack.restart('bot', V1R); await stack.restart('worker', V1R);
          await turn(() => a.upload(voice('english', 0), 'Audio'), a);
          await turn(() => a.upload(voice('maths', 0), 'Audio'), a);
          await a.freshReset();
          await turn(() => a.upload(path.join(STAND_IN, 'strip-no-1.jpg'), 'Photos & videos'), a);
          let after = {}, markedAt = null; const checks = [];
          for (const end = Date.now() + 150000; Date.now() < end;) {
            await a.sleep(10000);
            for (const m of await a.fresh()) if ((m.btns || []).some((b) => /^(?:Check|جانچ)/.test(b))) checks.push(String(m.txt || '').split('\n')[0]);
            after = await urduRow();
            if (after.ai_marks && !markedAt) markedAt = Date.now();
            if (markedAt && checks.length && Date.now() - markedAt > 20000) break;
          }
          const log = (() => { try { return fs.readFileSync(path.join(stack.runDir(), 'bot.log'), 'utf8').replace(/\x1b\[[0-9;]*m/g, ''); } catch (_) { return ''; } })();
          const count = (re) => (log.match(re) || []).length;
          const sid = sess ? sess.id : 'none';
          const scoredUrdu = count(new RegExp(`child_test\\.block\\.scored"[\\s\\S]{0,400}?${sid}[\\s\\S]{0,200}?block: "urdu"`, 'g'));
          const sent = count(new RegExp(`child_test\\.check_sent"[\\s\\S]{0,300}?${sid}`, 'g'));
          const ev41 = { before: { status: before.ai_status, marked: !!before.ai_marks }, after: after.ai_status, secondsToMarks: markedAt ? Math.round((markedAt - restarted) / 1000) : null,
            urduScoredEvents: scoredUrdu, checksSeen: checks.length, checkSentLogs: sent };
          record('CT41', ...V(!before.ai_marks && !!after.ai_marks && markedAt && markedAt - restarted <= 90000 && checks.length === 1 && sent === 1, ev41), t() - s);
        }
      }
    }

    if (want(V3_IDS)) {
      if (!isLocal) for (const id of V3_IDS) record(id, ...B('needs a third synthetic coach (a fresh visit and draw); created only on the run\'s own local database, never on the shared sandbox'));
      else if (!voice('urdu')) for (const id of V3_IDS) record(id, ...B('no voice-note fixture (stand-in missing)'));
      else {
        const V3 = { CHILD_TEST_ENABLED: 'true', CHILD_TEST_DRAW_SECRET: env.CHILD_TEST_DRAW_SECRET || 'e2e-mock-lane-only', CHILD_TEST_BATTERY: 'v3', CHILD_TEST_STEP_NUDGE_MS: '15000' };
        const r3 = await stack.restart('bot', V3); await stack.restart('worker', V3);
        const cc = r3 && r3.ok ? await cloneCoach('c') : { err: 'bot restart with CHILD_TEST_BATTERY=v3 failed: ' + JSON.stringify(r3).slice(0, 100) };
        if (cc.err) for (const id of V3_IDS) record(id, ...B('could not set up the v3 coach: ' + cc.err));
        else {
          const c = cc.api;
          await stack.faults(FAULTS);
          await sayB(c, '/egra');
          const sp = await tapB(c, 'Start');
          const sw = ((sp.items.find((m) => (m.btns || []).some((x) => /^Start with /.test(x))) || {}).btns || [])[0];
          const pr = await tapB(c, sw || 'Start with');
          const presRe = /^\*Child (\d+) of (\d+) · (.+?) · /m;
          const pm = pr.items.find((m) => presRe.test(m.txt || '')) || {};
          const nm = base((presRe.exec(pm.txt || '') || [])[3]);
          const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const head = (blk, k, n, title, who = nm) => new RegExp(`^\\*${esc(who)}\\* · ${blk} ${k} of ${n} · ${esc(title)}`, 'm');
          const headOf = (m) => (m && /^\*.+?\* · ((?:Urdu|English|Maths) \d+ of \d+) · ([^\n]+)/m.exec(m.txt)) || null;
          const HARDER_ADD = /^(?:Harder addition|Addition, harder)$/;   // the step's title is the bank's ("Addition, harder")
          /** One child through the v3 battery. `act(title)` → null (send a note) or the text to type instead. */
          const runChild = async (who, act, onStep = async () => {}) => {
            const stepOf = (r) => r.items.filter((m) => new RegExp(`^\\*${esc(who)}\\* · (Urdu|English|Maths) \\d+ of \\d+ · `, 'm').test(m.txt || '') && !/Did the recording stop\?/.test(m.txt || '')).pop() || null;
            const o = { order: [], acks: [], gaps: [], typed: [], steps: {}, first: null, done: null, next: null, items: [] };
            let cur = stepOf(await tapB(c, 'Here, start'));
            o.first = cur;
            for (let i = 0; i < 24 && cur; i++) {
              const hd = headOf(cur); if (!hd) break;
              o.order.push(hd[1] + ' · ' + hd[2]);
              if (!o.steps[hd[2]]) o.steps[hd[2]] = cur;
              await onStep(hd, cur);
              const typed = act(hd[2]);
              // v3: one note per step, the step's own block's note (the stand-in is one note for all)
              const blockNote = /^English/.test(hd[1]) ? 'english' : /^Maths/.test(hd[1]) ? 'maths' : 'urdu';
              const nx = typed ? await sayB(c, typed) : await turn(() => c.upload(voice(blockNote), 'Audio'), c);
              o.items.push(...nx.items);
              const txt = nx.items.map((m) => m.txt || '').join('\n');
              if (typed) o.typed.push({ word: typed, title: hd[2], replies: nx.items.length, first: (nx.items[0] || {}).txt || '' });
              else o.acks.push({ task: hd[2], ok: new RegExp(`🎧 Got it · ${esc(hd[2])}`).test(txt), last: false });
              for (const g of txt.match(/⏭️ [^\n]+: not part of this test yet, so it is skipped\./g) || []) o.gaps.push(g);
              o.done = nx.items.find((m) => new RegExp(`^✅ ${esc(who)} done\\. Thank the child\\.`).test(m.txt || '')) || null;
              if (o.done) { if (!typed && o.acks.length) o.acks[o.acks.length - 1].last = true; o.next = base((presRe.exec(o.done.txt) || [])[3]) || null; }
              cur = o.done ? null : stepOf(nx);
            }
            return o;
          };
          // child 1: one note per step (CT51), the timed and untimed steps (CT52, CT53), the nudge and resume at Letters (CT56)
          let resume = null, nudge = null;
          const k1 = await runChild(nm, () => null, async (hd) => {
            if (hd[2] !== 'Letters' || !/^Urdu/.test(hd[1]) || nudge !== null) return;
            await c.freshReset();
            const nd = await waitFor(c, /Did the recording stop\?/, 80000);
            const rs = await sayB(c, '/egra');
            const co = await tapB(c, 'Continue');
            nudge = nd.hit || false;
            resume = { line: (rs.items.find((m) => /is on Urdu \d+ of \d+ \(Letters\)/.test(m.txt || '')) || {}), resent: co.items[co.items.length - 1] || {} };
          });
          const { order, acks, gaps, first, done } = k1;
          const letters = k1.steps.Letters || null;
          const bigger = k1.steps['Which is bigger'] || null;
          // child 2 (CT54): "skip" with no step open is not the child test's; «چھوڑیں», "next", «اگلا» on Urdu 1–3; "skip" at harder addition
          let k2 = null, idle = null;
          const k2seen = new Set();   // child 2 types each alias once: on Urdu 1–3 only, not on English's same-named tasks
          if (k1.next) {
            idle = await sayB(c, 'skip');
            const words = { Listening: 'چھوڑیں', Letters: 'next', 'Made-up words': 'اگلا' };
            k2 = await runChild(k1.next, (title) => (HARDER_ADD.test(title) ? 'skip' : (words[title] && !k2seen.has(title) ? (k2seen.add(title), words[title]) : null)));
          }
          const sessC = (await get(`child_test_sessions?select=id&coach_user_id=eq.${cc.user.id}&order=created_at&limit=1`))[0];
          const rowsC = sessC ? await get(`child_test_blocks?select=block,audio_r2_key,ai_status,ai_marks&session_id=eq.${sessC.id}`) : [];
          const want18 = [...Array(5)].map((_, i) => `Urdu ${i + 1} of 5`).concat([...Array(5)].map((_, i) => `English ${i + 1} of 5`), [...Array(8)].map((_, i) => `Maths ${i + 1} of 8`));
          const seenPos = order.map((o) => o.split(' · ')[0]);
          const gapCount = gaps.length;
          // CT51: every position in order (a gap task is named by its line instead of a step), one note each, the done line
          record('CT51', ...V(!!first && head('Urdu', 1, 5, 'Listening').test(first.txt || '') && !(first.btns || []).length
            && want18.filter((x) => seenPos.includes(x)).join('|') === seenPos.join('|') && seenPos.length + gapCount === 18 && acks.filter((a) => !a.last).every((a) => a.ok)
            && rowsC.filter((r) => r.audio_r2_key).length === seenPos.length && rowsC.filter((r) => r.audio_r2_key).every((r) => r.ai_status && r.ai_status !== 'pending') && !!done,
            { order, gaps, acks: acks.filter((a) => a.ok).length + '/' + acks.filter((a) => !a.last).length, scoringStarted: rowsC.filter((r) => r.audio_r2_key && r.ai_status !== 'pending').length, rows: rowsC.length, withAudio: rowsC.filter((r) => r.audio_r2_key).length, done: done && done.txt.split('\n')[0] }), 0);
          // CT52: the Urdu letters step (timed). The words to the child come verbatim from the item bank's script (spec,
          // L36 header), so the lines are read from the bank on the commit under test, not copied into this driver.
          const L52 = String((letters && letters.txt) || '').replace(/[\u2066-\u2069]/g, '');
          let sc = {}, practice = [];
          try { const bk = JSON.parse(fs.readFileSync(path.join(root, 'bot/shared/data/child-test/item-bank.v3.json'), 'utf8')); const ls = bk.sets.A.reading.ur.letters; sc = Object.fromEntries(Object.entries(ls.script || {}).map(([k, x]) => [k, (x && x.ur) || x])); practice = ls.practice || []; } catch (_) { sc = {}; }
          const q = (x) => `«${x}»`;
          record('CT52', ...V(!!sc.begin && /📖 Urdu booklet, page 1: letters/.test(L52) && L52.includes(`Before recording, say:\n   ${q(sc.intro)}`) && L52.includes(q(sc.instructions))
            && (!practice.length || /Practice row first \(not recorded\)/.test(L52)) && /Tap 🎤 and slide up to lock\./.test(L52) && L52.includes(q(sc.begin))
            && L52.includes(`Stuck for 3 seconds? Point to the next one and say:\n   ${q(sc.go_on)}`) && L52.includes(`At *1:00* on the mic, say:\n   ${q(sc.stop)}`)
            && /Send ➤ at about \*1:05\*\./.test(L52) && L52.includes(`_Nothing right in the first row? Say ${q(sc.early_stop || sc.stop)} and send._`),
            { bank: { begin: sc.begin, go_on: sc.go_on, stop: sc.stop, early_stop: sc.early_stop, practice: practice.length }, step: L52.slice(0, 900) }), 0);
          // CT53: which is bigger (untimed)
          const L53 = (bigger && bigger.txt) || '';
          record('CT53', ...V(/Maths 2 of 8 · Which is bigger/.test(L53) && /📖 Maths booklet Grade \d, page 2/.test(L53) && /Record the whole task\./.test(L53)
            && /«اگلا»/.test(L53) && /Stop after 4 wrong in a row/.test(L53) && !/1:00|1:05/.test(L53) && L53.indexOf('Practice') > -1 && L53.indexOf('Practice') < L53.indexOf('Record the whole task'),
            { step: L53.slice(0, 600) }), 0);
          // CT54: skip — "skip" at harder addition (child 2), the three aliases, and "skip" with no step open
          const sessC2 = k2 ? (await get(`child_test_sessions?select=id&coach_user_id=eq.${cc.user.id}&order=created_at&offset=1&limit=1`))[0] : null;
          const rows2 = sessC2 ? await get(`child_test_blocks?select=block,audio_r2_key,ai_status,ai_marks&session_id=eq.${sessC2.id}`) : [];
          const sk = k2 && k2.typed.find((x) => x.word === 'skip');
          const aliases = k2 ? k2.typed.filter((x) => x.word !== 'skip') : [];
          const skRow = rows2.find((r) => r.block === 'ma.add2') || {};
          const skippedRows = rows2.filter((r) => r.ai_marks && r.ai_marks.skipped_by_coach === true && !r.audio_r2_key).map((r) => r.block);
          if (!k2) record('CT54', ...B('child 1 did not finish on this run, so there was no next child to skip on'));
          else record('CT54', ...V(!!sk && new RegExp(`^⏭️ Skipped: ${esc(sk.title)}\\.\\n\\*${esc(k1.next)}\\* · Maths 7 of 8 · `).test(sk.first) && sk.replies === 1
            && !skRow.audio_r2_key && !!(skRow.ai_marks && skRow.ai_marks.skipped_by_coach)
            && aliases.length === 3 && aliases.every((x) => new RegExp(`^⏭️ Skipped: ${esc(x.title)}\\.\\n`).test(x.first) && x.replies === 1)
            && ['ur.listening', 'ur.letters', 'ur.nonwords'].every((b2) => skippedRows.includes(b2)) && !!idle && !/⏭️/.test(idle.txt),
            { skip: sk && sk.first.split('\n').slice(0, 2), aliases: aliases.map((x) => x.word + ' → ' + x.first.split('\n')[0]), idleSkip: idle && idle.txt.slice(0, 120),
              row: { block: skRow.block, audio: !!skRow.audio_r2_key, aiStatus: skRow.ai_status || null, marks: skRow.ai_marks || null }, skippedRows }), 0);
          // CT55: a gap task (only when the bank on this commit marks one)
          // with no gap in this commit's bank, CT55 is driven by child-test-more.cjs on a bank with one gap (bd-kbo9h0.31.25)
          if (gapCount) {
            const gRows = rowsC.filter((r) => r.ai_marks && r.ai_marks.gap);
            record('CT55', ...V(gRows.length === gapCount && gRows.every((r) => r.ai_marks.skipped_by_coach === true && !r.audio_r2_key), { gaps, rows: gRows.map((r) => r.block) }), 0);
          }
          // CT56
          const rl = (resume && resume.line && resume.line.txt) || '';
          record('CT56', ...V(!!nudge && head('Urdu', 2, 5, 'Letters').test(nudge.txt || '') && /Did the recording stop\?/.test(nudge.txt || '')
            && new RegExp(`^${esc(nm)} is on Urdu 2 of 5 \\(Letters\\)\\.`).test(rl) && JSON.stringify((resume.line && resume.line.btns) || []) === JSON.stringify(['Continue', 'Stop this child'])
            && head('Urdu', 2, 5, 'Letters').test((resume.resent && resume.resent.txt) || ''), { nudge: nudge && nudge.txt.split('\n')[0], resume: rl, resent: String((resume && resume.resent && resume.resent.txt) || '').split('\n')[0] }), 0);
          // CT57 / CT58 (bd-kbo9h0.36): children 3-5 by notes, then the results text and the paged review
          if (want(['CT57', 'CT58']) && !usingStandIn) {
            s = t();
            let next = k2 && k2.next, kids = k2 ? 2 : 1;
            await c.freshReset();
            let lastKid = null;
            while (next && kids < 5) { lastKid = await runChild(next, () => null); kids += 1; next = lastKid.next; }
            // the results (one block per child: a header and its Urdu / English / Maths lines), then the review if any item
            // needs the coach's ear ("N answers need your ear · 1/2")
            // the results can land in the last child's own last turn (replayed marks are in at once)
            const got = lastKid ? lastKid.items.slice(lastKid.items.indexOf(lastKid.done) + 1) : [];
            let resultsAt = null;
            for (const end = Date.now() + 180000; Date.now() < end && !got.some((m) => /answers? needs? your ear/.test(m.txt || '')); ) {
              await c.sleep(10000); got.push(...(await c.fresh()));
              if (!resultsAt && got.some((m) => /^\*Child /.test(m.txt || ''))) resultsAt = Date.now();
              if (resultsAt && Date.now() - resultsAt > 60000) break;   // results in, no review within a minute
            }
            const resMsgs = got.filter((m) => /^\*Child .+\*\nUrdu: /.test(m.txt || ''));
            const blocks = resMsgs.flatMap((m) => String(m.txt).split(/\n(?=\*Child )/));
            const TASK = (names, rx) => names.map((n) => `${n} (?:${rx}|skipped|not scored)`).join(' · ');
            const URDU = new RegExp(`^Urdu: ${TASK(['listening'], '≈?\\d+\\/\\d+')} · ${TASK(['letters', 'made-up'], '≈?\\d+\\/min')} · ${TASK(['words'], '≈?\\d+\\/min')} · story (?:\\d+\\/min, (?:answers \\d+ of \\d+ asked(?: \\(\\d+ not reached\\))?|no questions asked)|skipped|not scored)$`);
            const blockOk = (b) => { const l = b.split('\n'); return l.length === 4 && /^\*Child .+ · \d-[A-Z]\*$/.test(l[0]) && URDU.test(l[1]) && /^English: /.test(l[2]) && /^Maths: /.test(l[3]); };
            const ev57 = { kids, messages: resMsgs.length, lengths: resMsgs.map((m) => m.txt.length), children: blocks.length, sample: blocks.slice(0, 2),
              bad: blocks.filter((b) => !blockOk(b)).slice(0, 2), notScored: blocks.filter((b) => /not scored/.test(b)).length };
            record('CT57', ...V(kids === 5 && blocks.length === 5 && resMsgs.every((m) => m.txt.length <= 4096) && blocks.every(blockOk)
              && ev57.notScored === 0 && blocks.some((b) => /harder \+ skipped/.test(b)) && blocks.some((b) => /≈\d+\/min/.test(b)), ev57), t() - s);
            // CT58 — the review, in pages of 15, each page saved once
            s = t();
            const rv1 = got.find((m) => /answers? needs? your ear · 1\/\d+/.test(m.txt || '')) || null;
            const total = rv1 ? Number((String(rv1.txt).match(/^(\d+) answers? needs? your ear · 1\/(\d+)/) || [])[1]) : null;
            const pagesN = rv1 ? Number((String(rv1.txt).match(/· 1\/(\d+)/) || [])[1]) : null;
            const pages = [];
            let page = rv1, savedMsg = null;
            for (let p = 1; page && p <= (pagesN || 0); p++) {
              const op = await c.openFlow(String((page.btns || [])[0] || 'Check answers'), { from: page });
              const em = op && op.ok ? c.flow() : null;
              const d = em ? em.data() : {};
              const shown = Array.from({ length: 15 }, (_, i) => i + 1).filter((i) => d[`i${i}_v`] === true || d[`i${i}_v`] === 'true');
              const pr = { page: p, open: op && (op.err || 'ok'), items: shown.length, who: shown.slice(0, 2).map((i) => d[`i${i}_who`]), q: shown.slice(0, 1).map((i) => d[`i${i}_q`]), heard: shown.slice(0, 1).map((i) => d[`i${i}_h`]),
                options: em ? [...new Set(em.probe().items.filter((x) => x.kind === 'option').map((x) => x.title))] : [] };
              if (em) for (const r of [...new Set(em.probe().items.filter((x) => x.kind === 'option').map((x) => x.name))]) em.pick('Right', { field: r, exact: true });
              const f = em && em.probe().items.find((x) => x.kind === 'footer');
              if (f) await c.flowClick(f.text);
              const nxt = await waitFor(c, new RegExp(`· ${p + 1}\\/${pagesN}|✓ Saved\\.`), 60000);
              pr.reply = nxt.hit ? String(nxt.hit.txt).split('\n')[0] : null;
              pages.push(pr);
              if (nxt.hit && /✓ Saved\./.test(nxt.hit.txt || '')) { savedMsg = nxt.hit; page = null; } else page = nxt.hit;
            }
            const sessV3 = await get(`child_test_sessions?select=id&coach_user_id=eq.${cc.user.id}`);
            const rowsV3 = sessV3.length ? await get(`child_test_blocks?select=block,checked_at,coach_marks&session_id=in.(${sessV3.map((x) => x.id).join(',')})`) : [];
            // the header counts the page's items (review.js sendPage): 25 over the visit = 15 on page 1, 10 on page 2
            const ev58 = { total, pagesN, pages, saved: savedMsg && savedMsg.txt.slice(0, 100), rows: rowsV3.length, unchecked: rowsV3.filter((r) => !r.checked_at).map((r) => r.block).slice(0, 6) };
            record('CT58', ...V(total === 15 && pagesN === 2 && pages.length === 2 && pages[0].items === 15 && pages[1].items === 10 && /^10 answers need your ear · 2\/2/.test(pages[0].reply || '')
              && pages.every((x) => JSON.stringify(x.options) === JSON.stringify(['Right', 'Wrong', "Didn't answer"]))
              && /· 2\/2/.test(pages[0].reply || '') && /^✓ Saved\. The marks for this visit are complete\. Thank you\./.test((savedMsg && savedMsg.txt) || '')
              && rowsV3.length > 0 && rowsV3.every((r) => r.checked_at), ev58), t() - s);
          }
        }
      }
    }

    // ── own-school scenarios (bd-kbo9h0.31.2/.3/.10): rosters the SIM school does not have, and the v1 notes and strips
    // that need a fresh visit — each on a small school and a synthetic coach of its own, local database only.
    const MORE = ['CT34', 'CT35', 'CT36', 'CT37', 'CT38', 'CT45', 'CT46', 'CT47', 'CT48', 'CT49', 'CT70', 'CT71', 'CT72', 'CT73', 'CT74', 'CT75', 'CT76',
      'CT81', 'CT13', 'CT31', 'CT50', 'CT24', 'CT39', 'CT27', 'CT42', 'CT18', 'CT63', 'CT25', 'CT26', 'CT55'];
    if (want(MORE)) {
      if (!isLocal) for (const id of MORE) record(id, ...B('builds its own school and coach (rosters the SIM school does not have); created only on the run\'s own local database, never on the shared sandbox'));
      else {
        await require(path.join(__dirname, '..', 'child-test-more.cjs')).drive({ api, record, want, done, env, stack, sbUrl, H, me, turn, rowsOf, B, V, get,
          STAND_IN, MARKS, faults: FAULTS, voice: usingStandIn ? null : voice, secret: env.CHILD_TEST_DRAW_SECRET || 'e2e-mock-lane-only' });
      }
    }

    // Whatever the own-school drive did not record (not selected, or it stopped early) is BLOCKED by name here.
    const NOT_REACHED = 'driven on its own school by child-test-more.cjs; not reached on this run (not selected, or an earlier own-school step stopped)';
    record('CT34', ...B(NOT_REACHED));
    record('CT35', ...B(NOT_REACHED));
    record('CT36', ...B(NOT_REACHED));
    record('CT37', ...B(NOT_REACHED));
    record('CT38', ...B(NOT_REACHED));
    record('CT45', ...B(NOT_REACHED));
    record('CT46', ...B(NOT_REACHED));
    record('CT47', ...B(NOT_REACHED));
    record('CT48', ...B(NOT_REACHED));
    record('CT49', ...B(NOT_REACHED));
    record('CT70', ...B(NOT_REACHED));
    record('CT71', ...B(NOT_REACHED));
    record('CT72', ...B(NOT_REACHED));
    record('CT73', ...B(NOT_REACHED));
    record('CT74', ...B(NOT_REACHED));
    record('CT75', ...B(NOT_REACHED));
    record('CT76', ...B(NOT_REACHED));
    record('CT81', ...B(NOT_REACHED));
    record('CT13', ...B(NOT_REACHED));
    record('CT31', ...B(NOT_REACHED));
    record('CT50', ...B(NOT_REACHED));
    record('CT24', ...B(NOT_REACHED));
    record('CT39', ...B(NOT_REACHED));
    record('CT27', ...B(NOT_REACHED));
    record('CT42', ...B(NOT_REACHED));
    record('CT18', ...B(NOT_REACHED));
    record('CT63', ...B(NOT_REACHED));
    record('CT25', ...B(NOT_REACHED));
    record('CT26', ...B(NOT_REACHED));
    record('CT55', ...B(NOT_REACHED));

    record('CT02', ...B('needs the /observe2 field form and check walked to the brief inside THIS driver, with the stack on CHILD_TEST_OBSERVE_LINK=true: the Flows are stored and the walk exists (../niete_observe2_form.cjs, run by observe.cjs, which reaches "Debrief now" and the brief), but it is not wired into the child-test run'));
    record('CT33', ...B('needs an observe2 visit of the drawn class\'s teacher with CHILD_TEST_OBSERVE_LINK=true; the field-form walk that makes one runs in observe.cjs, not here (as CT02). The no-observation send is CT62'));
    // Restart recovery and pre-fill modes (L17, L16): proven by tests/child-test/L17 + L16 and the L17 kill/restart mock run.
    record('CT41', ...B('"is still marked" needs real marks — ' + MARKS + '; the restart half (the bot killed between audio_saved and scoring) is done outside this driver by lanes/L17/killproof.sh'));
    record('CT43', ...B('the stack can be restarted with CHILD_TEST_PREFILL_MODE=assist (stack.restart), but "every field Rumi marked arrives filled" and "the unsure ones are named" need marks Rumi made — ' + MARKS));
    // Separation (bd-s1oo0.25): proven by tests/child-test/L3b/machine-visit-key + L4 offer suites.
    record('CT44', ...B('needs the /observe2 visit walked to the brief end inside this driver (as CT02): the Flows are stored and the walk runs in observe.cjs, not wired here'));
    // L21 (bd-s1oo0.27/.28): proven by tests/child-test/L21 (check-message, teacher-offer).
    record('CT61', ...B('the check message and the Flow\'s heading come only once a child\'s three blocks are scored, and the lane has no marks: child speech is never recorded into a cassette, so the stand-in\'s scoring is a scripted failure (as CT07). The check Flow itself is stored (fixtures/flows/CHILD_TEST_CHECK_FLOW_ID.json)'));
    // L28 (bd-s1oo0.46.4): proven by tests/child-test/L28 (review.test.js). The drive needs L26's end-of-visit
    // call to sendReview and the review Flow PUBLISHED on sandbox (CHILD_TEST_REVIEW_FLOW_ID); its submit is an nfm_reply.
    record('CT90', ...B('needs real marks — which answers are doubtful comes from the scorer, and child speech is never recorded into a cassette; the review Flow is stored (fixtures/flows/CHILD_TEST_REVIEW_FLOW_ID.json) and the emulator plays it, so the scorer alone stops it; the v2 visit end is driven in CT86; jest-proven in tests/child-test/L28'));
    record('CT91', ...B('needs real marks — which answers are doubtful comes from the scorer, and child speech is never recorded into a cassette; the review Flow is stored (fixtures/flows/CHILD_TEST_REVIEW_FLOW_ID.json) and the emulator plays it, so the scorer alone stops it; the v2 visit end is driven in CT86; jest-proven in tests/child-test/L28'));
    record('CT92', ...B('needs real marks — which answers are doubtful comes from the scorer, and child speech is never recorded into a cassette; the review Flow is stored (fixtures/flows/CHILD_TEST_REVIEW_FLOW_ID.json) and the emulator plays it, so the scorer alone stops it; the v2 visit end is driven in CT86; jest-proven in tests/child-test/L28'));
    record('CT93', ...B('needs real marks above every confidence bar; on this lane the stand-in\'s scoring is a scripted failure, so its parts read "not scored" (CT86 evidence); jest-proven in tests/child-test/L28'));
    record('CT94', ...B('needs real marks — which answers are doubtful comes from the scorer, and child speech is never recorded into a cassette; the review Flow is stored (fixtures/flows/CHILD_TEST_REVIEW_FLOW_ID.json) and the emulator plays it, so the scorer alone stops it; the v2 visit end is driven in CT86; jest-proven in tests/child-test/L28'));
    // L34 (bd-s1oo0.47, CONTRACT §20): proven by tests/child-test/L34 (reach, comprehension-reach, step-reach,
    // coach-card-reach, review-reach). The drive needs fixtures of a child stopping before a question's line.
    record('CT95', ...B('needs real marks — reach and the comprehension answers are read off the transcript, and child speech is never recorded into a cassette — plus a reader stopping before a question\'s line; jest-proven in tests/child-test/L34'));
    record('CT96', ...B('needs real marks — reach and the comprehension answers are read off the transcript, and child speech is never recorded into a cassette — plus a reader stopping before a question\'s line; jest-proven in tests/child-test/L34'));
    record('CT97', ...B('needs real marks — reach and the comprehension answers are read off the transcript, and child speech is never recorded into a cassette — plus a reader stopping before a question\'s line; jest-proven in tests/child-test/L34'));
    // L36/L39 (bd-s1oo0.50.2, .50.5): the v3 visit is driven above (CT51–CT56); the results and the review need marks.
    record('CT57', ...B('needs real marks for every task (rates, ≈ provisional, answers asked); on this lane the stand-in\'s scoring is a scripted failure; the v3 visit itself is driven in CT51–CT56; jest-proven in tests/child-test/L39 + tests/e2e-mock/child-test-v3-visit'));
    record('CT58', ...B('needs real marks (the unsettled items come from the scorer); the review Flow is stored (fixtures/flows/CHILD_TEST_REVIEW_FLOW_ID.json) and the emulator plays it, so the scorer alone stops it; jest-proven in tests/child-test/L39 + tests/e2e-mock/child-test-v3-visit'));
} catch (e) {
    // a driver bug must say where it stopped, not only "not reached" for every later scenario
    console.error('child-test: the run stopped on an error: ' + (e && e.stack ? e.stack : e));
    throw e;
  } finally {
    await unassignSim();
    for (const c of clones) await write('DELETE', `leader_schools?school_ext_id=eq.${c.ext}`);
    try { await api.setUser({ preferred_language: me.preferred_language, region: me.region }); } catch (_) {}
    blockRest('not reached: an earlier step stopped the run');
  }
};
