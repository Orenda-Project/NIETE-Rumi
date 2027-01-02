'use strict';
/**
 * coaching-ext — the 40 coaching scenarios coaching.cjs did not drive (COA18–COA56), on the mock lane.
 *
 * coaching.cjs owns the first pipeline run (COA01–COA15) and hands its observations here (`r1`). This
 * module then drives SIX more pipeline runs, each on one branch of the flow the first run could not take
 * (a typed plan, Urdu, v2 photos with a screenshot, a scripted grader fault, a scripted ASR fault, a
 * nameless teacher with the voice note down), and the coaching-ask family (the teacher_nudges sweeper
 * run in-process through bot/scripts/e2e/sweep.js, with rows seeded straight into the sandbox DB).
 *
 * Every scenario is isolated: a throw records BLOCKED with the error, never aborts the feature. Results
 * come back as a Map id → [verdict, evidence]; coaching.cjs emits them with literal ids so the coverage
 * gate can see every one. Levers: stack-control.cjs (restart, redis, sweep, job, faults) and the
 * niete_coaching_db.py commands (session-get, seed-nudge, nudge-rows, purge-nudges, age-sessions …).
 */
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { promisify } = require('util');
const run = promisify(execFile);
const SC = require(path.join(__dirname, '..', 'engine', 'bin', 'stack-control.cjs'));   // the shared engine, linked in at .claude/qa/engine (scripts/qa/link-engine.sh)

const MEDIA = path.resolve(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'media');
const FX = {
  classroom : MEDIA + '/hameeda_16min.m4a',
  alt       : MEDIA + '/hameeda_15min_alt.m4a',   // 15.5 min, different bytes → a new hash (COA23)
  eleven    : MEDIA + '/hameeda_11min.m4a',       // 11 min, 2.8 MB → probed, "too short to coach" (COA45)
  photo     : MEDIA + '/textbook_page.png',
  screenshot: MEDIA + '/phone_screenshot.png',
  lpPdf     : MEDIA + '/lesson_plan_fractions_g5.pdf',
  board     : MEDIA + '/board_fractions.png',            // a board that matches the fractions plan (COA20 needs a photo-credited move)
  notAPlan  : MEDIA + '/staff_meeting_notes.txt',
};
// bd-kbo9h0.31.7/.31.9: the lane data COA49/COA66/COA67 need (a lesson plan, a prior commitment, stale sessions)
const Seed = require(path.join(__dirname, 'niete_lane_seed.cjs'));
const plain = (x) => x.replace(/\x1b\[[0-9;]*m/g, '');   // a log without its colours
// The worker's log from now on: each call returns everything it has written since this was made.
function workerLogFromHere() {
  const file = path.join(SC.runDir(), 'worker.log');
  let at = fs.statSync(file).size; let text = '';
  return () => {
    const end = fs.statSync(file).size;
    if (end > at) {
      const buf = Buffer.alloc(end - at); const fd = fs.openSync(file, 'r');
      try { fs.readSync(fd, buf, 0, buf.length, at); } finally { fs.closeSync(fd); }
      text += buf.toString('utf8'); at = end;
    }
    return text;
  };
}
// How often the worker picked up a job of this type (its "Received job" line names the type).
const pickUps = (log, type) => [...plain(log).matchAll(/Received job \(bullmq\)[\s\S]*?jobType: "([a-z_]+)"/g)].filter((m) => m[1] === type).length;
// A reaction is a signal, not an outbox message: the mock logs one line per reaction ("signal reaction → <to>").
const runLog = (f) => { try { return fs.readFileSync(path.join(SC.runDir(), f), 'utf8'); } catch (_) { return ''; } };
const reactionsTo = (to) => (runLog('mock.log').match(new RegExp('signal reaction → ' + String(to || 'none'), 'g')) || []).length;
const surveyReactionAcks = () => (runLog('bot.log').match(/ack sent as a reaction[\s\S]{0,200}?lp_feedback_(yes|repeat_yes|answered)/g) || []).length;
const UR = /[\u0600-\u06FF]/;
const RX = {
  detected     : /I detected a (\d+)-minute audio recording|آڈیو ریکارڈنگ ملی/i,
  yesAnalyze   : /Yes,? Analyze|تجزیہ کریں/i,
  no           : /^(No|نہیں)$/i,
  yes          : /^(Yes|ہاں|جی ہاں)$/i,
  stepAny      : /Step (\d)\/5|مرحلہ\s*\u2066?(\d)\s*\/\s*5/,
  photoPrompt  : /add up to \d+ photos|تصاویر بھی شامل|تصویر/i,
  photoSend    : /Send the photos now|تصاویر بھیجیں|بورڈ/i,
  addAnother   : /Add another|مزید تصویر/i,
  done         : /^Done$|مکمل/i,
  lpPrompt     : /lesson plan for this class|do you have a lesson plan|link a recent lesson plan|سبق کا منصوبہ ہے|حالیہ سبق/i,
  lpSend       : /Send your lesson plan as a document|paste it here|منصوبہ .*بھیجیں/i,
  lpReceived   : /Lesson plan received|منصوبہ موصول/i,
  notLessonPlan: /doesn'?t look like a lesson plan|not a lesson plan|isn'?t a lesson plan|منصوبے جیسا نہیں لگتا/i,
  noPlanAck    : /without the lesson plan|بغیر.*منصوبہ|منصوبے کے بغیر/i,
  reportReady  : /Observation Report is ready|رپورٹ تیار/i,
  // the report survey: "Was this coaching report useful to you?" until bd-v0toag.79 (16 Oct), "What do you think of this
  // report?" (Accurate / Not accurate) since — the walker must see either, or COA31 reads "no survey arrived"
  survey       : /Was this coaching report useful|What do you think of this report|کوچنگ رپورٹ .*مفید|مفید|اس رپورٹ کے بارے میں آپ کی کیا رائے/i,
  complete     : /coaching session is complete|کوچنگ سیشن یہاں مکمل/i,
  commit       : /Will you commit|عہد کریں/i,
  quizOffer    : /quiz for your (class|students)|make a quiz|کوئز/i,
  duplicate    : /heard this recording before|پہلے بھی سنی/i,
  awaitingAudio: /Please send your classroom audio or video/i,
  tooShort     : /too short to coach|sounds like a classroom recording, but it is about \d+ minutes|بہت مختصر/i,
  lpAsk        : /You planned (a|this) lesson with me|میرے ساتھ .*سبق کی تیاری/i,
  lpAskDeclined: /Classroom Coaching is in the menu|مینو میں کلاس روم کوچنگ/i,
  menuAsks     : /WhatsApp mic|واٹس ایپ کے مائیک/i,
  menuLength   : /20 to 45 minutes|20 سے 45 منٹ/i,
  cancelledTap : /This session was cancelled|سیشن منسوخ ہو چکا/i,
  resumeOffer  : /we did not finish|مکمل نہیں کر سکے/i,
  sendAsDoc    : /send (it|the recording) as a document|document instead|بطور دستاویز/i,
  reflectNudge : /Continue Now|Get Report Now/i,
};
// What the walker keeps of the photo offer, and COA56's reading of it (exported for tests/e2e-mock).
// The WHOLE text: with a previous commitment the offer opens with the reminder and her commitment in English, which
// pushed «… شامل کریں؟» past character 240 (run 20261126-2322-par, COA56). Evidence fields shorten it themselves.
const photoPromptRecord = (x, btns) => ({ txt: String(x == null ? '' : x), btns });
// COA30 needs the lesson's move list: without it lp-fidelity stops at lp_absent before the no-timestamps guard runs,
// so the scenario cannot be judged (the local seed lacks niete_lp_fidelity_moves rows until it is re-published).
const lpMovesMissing = (fid) => (fid && fid.status === 'lp_absent'
  ? 'lp_fidelity stopped at lp_absent: the local DB has no niete_lp_fidelity_moves row for the linked lesson, so the no-timestamps guard never ran (re-publish the seed: supabase/baseline/seed-release.txt)'
  : null);
const GENDERED_UR = /چاہیں گے|چاہتے ہوں|کریں گے|چاہتی ہوں|کرتے ہیں|کرتی ہیں/;
const photoOfferNeutral = (txt) => /شامل کریں؟/.test(String(txt || '')) && !GENDERED_UR.test(String(txt || ''));

const PASTE_PLAN = [
  'Lesson Plan: Grade 5 Maths — Equivalent Fractions (40 minutes)',
  'Objectives: students identify equivalent fractions with strips and explain why 1/2 = 2/4.',
  'Materials: fraction strips, chart paper, markers, whiteboard.',
  'Activities: 1) warm-up with 1/2 shaded on the board; 2) fold strips into halves, quarters, eighths;',
  '3) pairs find three fractions equal to 1/2; 4) pairs share, teacher records on chart.',
  'Assessment: exit ticket — write two fractions equivalent to 2/3 and explain one.',
].join('\n');
const BRIEF_PLAN = 'Topic: equivalent fractions\nActivity: fold paper strips into halves and quarters, pairs find three fractions equal to 1/2\nCheck: exit ticket, two fractions equal to 2/3';
const NONPLAN_TEXT = 'Reminder for all staff: the monthly meeting is on Friday at 2 pm in the main hall. '
  + 'Agenda: attendance registers, the sports day rota, the parent-teacher evening, and the new duty timetable. '
  + 'Please bring your class registers and the completed leave forms. Tea will be served after the meeting. '
  + 'Anyone unable to attend should inform the office by Thursday noon.';
const REFLECT_ANSWER = 'I think the pacing worked well, and next time I would give the quieter students more time to answer.';
const MID_QUESTION = 'Quick question while that runs: what is a good way to explain place value to grade 3?';
const HOWTO_URL = 'https://pub-0000.r2.dev/feature_videos/coaching_intro.mp4';   // any URL: the mock never fetches it

const V = (c, ev) => [c ? 'PASS' : 'FAIL', ev];
const B = (reason, extra = {}) => ['BLOCKED', { reason, ...extra }];
const short = (s, n = 220) => String(s == null ? '' : s).replace(/\s+/g, ' ').slice(0, n);
const digits = (s) => (String(s || '').match(/\d+(?:\.\d+)?\s*%|\bout of\b|\bmarks?\b|\d+\s*\/\s*\d+/gi) || []);
const bandWords = /Excellent|Good|Average|Below average|Needs support|بہترین|اچھا|اوسط|مدد درکار/;
const latinOnly = (s) => !UR.test(s || '');

/** JSON from a db lever (the last JSON line the script printed). */
function dbJson(api, action, extra) {
  const r = api.db(action, extra || []);
  const line = String(r.out || '').trim().split('\n').reverse().find((l) => l.trim().startsWith('{') || l.trim().startsWith('['));
  try { return line ? JSON.parse(line) : { ok: false, raw: short(r.out || r.err, 200) }; } catch (_) { return { ok: false, raw: short(r.out || r.err, 200) }; }
}
async function pdfText(mediaId) {
  const p = SC.ports(); if (!p || !mediaId) return { ok: false, err: 'no port/media' };
  try {
    const { stdout } = await run('python3', [path.join(__dirname, 'pdf_text.py'), `http://127.0.0.1:${p.mock}/media/${mediaId}/bytes`], { encoding: 'utf8', timeout: 60000 });
    return JSON.parse(String(stdout).trim().split('\n').pop());
  } catch (e) { return { ok: false, err: short(e.message, 200) }; }
}
async function reportTextOf(report, sessionId) {
  if (!report) return { ok: false, err: 'no report' };
  if (report.kind === 'image') { const h = await SC.heroText(sessionId); return h && h.ok ? { ok: true, text: h.text, caption: h.caption, via: 'hero-text re-render' } : { ok: false, err: 'hero re-render: ' + (h && (h.err || h.out)) }; }
  return pdfText(report.mediaId);
}
const mediaIdOf = (r) => (r && r.media && (r.media.id || r.media.mediaId)) || (r && r.raw && r.raw.document && r.raw.document.id) || (r && r.raw && r.raw.image && r.raw.image.id) || null;
const faultFired = (sinceMs) => { try { const log = fs.readFileSync(path.join(SC.runDir(), 'worker.log'), 'utf8'); const lines = log.split('\n').filter((l) => l.includes('scripted FAULT answered')); const last = lines[lines.length - 1] || ''; const m = last.match(/\[(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)/); return !!m && (Date.parse(m[1].replace(' ', 'T') + '+05:00') >= sinceMs - 5000); } catch (_) { return false; } };
const notAssessedReason = (sessionId) => { try { const log = fs.readFileSync(path.join(SC.runDir(), 'worker.log'), 'utf8'); const i = log.indexOf(String(sessionId)); const seg = log.slice(Math.max(0, i - 200000)); const m = seg.match(/not_assessed_reason[^"]*"([a-z_]+)"/); return m ? m[1] : null; } catch (_) { return null; } };
const rowKind = (r) => r.audio ? 'audio' : r.doc ? 'document' : r.img ? 'image' : (r.raw && r.raw.type === 'interactive' ? 'interactive' : 'text');
const btnOf = (r, rx) => (r.btns || []).find((b) => rx.test(b));

module.exports.run = async function runExt(ctx) {
  const { api, rec, sleep, fresh, r1, mainRec } = ctx;
  const want = ctx.want || (() => true);
  const out = new Map();
  // Each verdict carries the window of the guarded block it was decided in, so the runner's rec() can place
  // the scenario span in time — without it the shards' profiles showed nothing (bd-1r3k2h).
  let blockStart = 0;
  const set = (id, verdict, ev) => out.set(id, [verdict, ev, { t1: Date.now(), ms: blockStart ? Date.now() - blockStart : 0 }]);
  // A block runs when one of ITS scenarios is selected for this commit — or one of `also`, the later blocks
  // that read state this block produces (run 2, the Urdu run, the ask set-up). [] = housekeeping, always runs.
  const guard = async (ids, fn, also = []) => {
    const mine = [].concat(ids);
    if (mine.length && !want(mine.concat(also))) return;
    blockStart = t();
    try { await fn(); }
    catch (e) { for (const id of [].concat(ids)) if (!out.has(id)) set(id, ...B('threw: ' + short(e && e.message, 240), { stack: short(e && e.stack, 300) })); }
    finally { blockStart = 0; }
  };
  const env = process.env.E2E_ENV || 'sandbox';
  const driver = process.env.E2E_DRIVER || '';
  const LS = Seed.laneClient();   // the run's own local database only; { refused } anywhere else
  const t = () => Date.now();
  const stateOf = (u) => JSON.stringify((u && u.conversation_state) || null);

  // ── the one-run pipeline walker ─────────────────────────────────────────────────────────────────
  async function collect(pred, ms) {
    const t0 = t(); const seen = [];
    while (t() - t0 < ms) {
      const batch = await fresh();
      for (const r of batch) { seen.push(r); if (pred(r)) return { ok: true, hit: r, seen }; }
      await sleep(1000);
    }
    return { ok: false, hit: null, seen };
  }
  async function tapRow(r, rx, ms = 60000) { const b = btnOf(r, rx); if (!b) return null; return api.tapAndWait(b, ms); }

  /**
   * One coaching pipeline on the given branches. Returns everything it saw, in order.
   *  photo   : 'no' | 'yes' | 'screenshot' | 'ignore'
   *  lp      : 'no' | 'paste' | 'brief' | 'nonplan' | 'pdf' | 'recent'   (recent = pick the seeded lesson-plan download from the list)
   *  reflect : 'answer' | 'report' | 'none'
   *  viaMenu : open the menu's Classroom Coaching row first (sets the AWAITING_CLASSROOM_AUDIO wait)
   *  midQuestion : a text sent right after "Yes, Analyze" (COA50)
   */
  async function pipeline(o) {
    const obs = { label: o.label, rows: [], steps: [], events: [], sessionId: null, photoPrompt: null, photoReply: null,
      lpPrompt: null, lpSend: null, lpReply: null, reflective: null, reflectiveAck: null, report: null, reportText: null,
      survey: [], complete: [], commit: null, quizOffer: null, midReply: null, greeting: null, stalled: null, confirmed: false };
    const note = (k, r) => obs.events.push({ k, i: obs.rows.length - 1, kind: rowKind(r), txt: short(r.txt, 120), btns: r.btns });
    await fresh();
    if (o.viaMenu) { const m = await api.sendWait('/menu'); await api.openList(btnOf(m, /See what I do|فہرست دیکھیں/) || 'See what I do'); await api.pickRowAndWait(UR.test(m.txt || '') ? 'کلاس روم کوچنگ' : 'Classroom Coaching'); await fresh(); }
    if (o.faults) SC.faults(o.faults); else SC.clearFaults();
    const up = await api.upload(o.file || FX.classroom, o.asVoiceNote ? 'Audio' : 'Document', 180000);
    let card = up; const t0 = t();
    while (!btnOf(card, RX.yesAnalyze) && t() - t0 < 30000) { const b = (await fresh()).find((r) => btnOf(r, RX.yesAnalyze)); if (b) { card = b; break; } await sleep(1000); }
    obs.card = { txt: short(up.txt || card.txt, 200), btns: card.btns };
    if (!btnOf(card, RX.yesAnalyze)) { obs.stalled = 'no Yes/Analyze card after the upload'; return obs; }
    await fresh();
    const yes = await api.tapAndWait(btnOf(card, RX.yesAnalyze), 120000);
    obs.confirmed = true; obs.confirmReply = short(yes.txt, 160);
    const sess = dbJson(api, 'session-get'); obs.sessionId = sess && sess.id;
    if (o.midQuestion) { const mr = await api.sendWait(o.midQuestion, 90000); obs.midReply = short(mr.txt, 240); }
    // 240 s stall budget: live (uncached) analysis + hero render run ~100 s each. On the mock lane every vendor answer is
    // a replay and a working step takes seconds, so run-suite sets E2E_COACHING_STALL_MS=90000: a run that has gone
    // silent is declared BLOCKED after 90 s, not 240 — COA04's first run is genuinely stuck at steps 2/3/5 on the lane
    // and every coaching shard paid the full 240 s before (bd-r09cmx).
    const STALL_DEFAULT_MS = Number(process.env.E2E_COACHING_STALL_MS) || 240000;
    const POST_REPORT_MS = Number(process.env.E2E_COACHING_POST_REPORT_MS) || 30000;
    const budget = o.budgetMs || 15 * 60 * 1000; const stallMs = o.stallMs || STALL_DEFAULT_MS;
    const t1 = t(); let lastProgress = t(); let prevSig = ''; let reportAt = 0;
    const sendLp = async () => {
      if (o.lp === 'pdf') { const d = await api.upload(FX.lpPdf, 'Document', 120000); obs.lpReply = { via: 'pdf', txt: short(d.txt, 200), btns: d.btns }; }
      else { const text = o.lp === 'paste' ? PASTE_PLAN : o.lp === 'brief' ? BRIEF_PLAN : NONPLAN_TEXT;
             const d = await api.sendWait(text, 120000); obs.lpReply = { via: o.lp, txt: short(d.txt, 200), btns: d.btns }; }
    };
    while (t() - t1 < budget) {
      const batch = await fresh();
      for (const r of batch) {
        obs.rows.push(r); const x = r.txt || '';
        const m = RX.stepAny.exec(x); const stepNo = m && (m[1] || m[2] || m[3]);
        if (stepNo && !obs.steps.includes(stepNo)) { obs.steps.push(stepNo); note('step' + stepNo, r); }
        if (!obs.photoPrompt && RX.photoPrompt.test(x) && (r.btns || []).length) {
          obs.photoPrompt = photoPromptRecord(x, r.btns); note('photoPrompt', r);
          if (o.photo === 'no') { const rep = await tapRow(r, RX.no); obs.photoReply = short(rep && rep.txt, 200); }
          else if (o.photo === 'ignore') { obs.photoAt = t(); }
          else if (o.photo === 'yes' || o.photo === 'screenshot') {
            // "Yes" and "Add another" are answered with a reaction since the bill cut: the 60 s default wait ran out
            // in full twice per fidelity run (run 20261027-1040-par coaching#2: 8 × 60 s). A few seconds catch a text.
            await tapRow(r, RX.yes, 4000);
            const p1 = await api.upload(o.firstPhoto || FX.photo, 'Photos & videos', 120000);
            let last = p1;
            if (o.photo === 'screenshot') { await tapRow(p1, RX.addAnother, 4000); last = await api.upload(FX.screenshot, 'Photos & videos', 120000); }
            const d = await tapRow(last, RX.done, 90000);
            obs.photoReply = { first: short(p1.txt, 160), afterDone: short(d && d.txt, 200), doneBtns: last.btns };
          }
          continue;
        }
        if (!obs.lpPrompt && RX.lpPrompt.test(x)) {
          obs.lpPrompt = { txt: short(x, 240), btns: r.btns, list: r.list ? 'list' : 'buttons' }; note('lpPrompt', r);
          if (o.lp === 'no') {
            if (btnOf(r, RX.no)) { const rep = await tapRow(r, RX.no, 90000); obs.lpReply = { via: 'No', txt: short(rep && rep.txt, 200) }; }
            else { const opener = btnOf(r, /Select|منتخب/i); if (opener) { await api.openList(opener); const rep = await api.pickRowAndWait('نہیں', 90000); obs.lpReply = { via: 'list:No', txt: short(rep && rep.txt, 200) }; } }
          } else if (o.lp === 'recent') {
            const opener = btnOf(r, /Select|منتخب/i);
            if (!opener) { obs.lpReply = { via: 'recent', err: 'the LP prompt was Yes/No, not a list — no recent lesson plan was offered', btns: r.btns }; const rep = await tapRow(r, RX.no, 90000); obs.lpSend = short(rep && rep.txt, 120); }
            else {
              const list = await api.openList(opener); const rows = (list && list.rows) || []; const pick = o.lpPick ? rows.find((x) => o.lpPick.test(x)) : rows.find((x) => !/upload|اپلوڈ|^No\b|^نہیں|new|none|no lesson/i.test(x));
              const rep = pick ? await api.pickRowAndWait(pick, 90000) : null;
              // bd-2c1gj (sandbox, 2026-09-30): the pick is CONFIRMED first — "You have selected *<plan>* … Do you want to proceed?"
              // with Yes / Change lesson plan. COA59 is judged from this exchange.
              let confirm = null;
              if (rep && /proceed|آگے بڑھ|جاری/i.test(rep.txt || '') && btnOf(rep, RX.yes)) { const y = await tapRow(rep, RX.yes, 90000); confirm = { prompt: short(rep.txt, 200), btns: rep.btns, afterYes: short(y && y.txt, 200) }; }
              obs.lpReply = { via: 'recent', rows, picked: pick || null, txt: short(rep && rep.txt, 200), confirm }; obs.lpSend = 'picked from the list';
            }
          } else {
            const rep = await tapRow(r, RX.yes, 90000);
            // whatever the ask's wording (English or Urdu), "Yes" is answered by sending the plan
            if (rep) { obs.lpSend = short(rep.txt, 200); await sendLp(); }
            else obs.lpSend = 'no reply after Yes';
          }
          continue;
        }
        if (obs.lpPrompt && !obs.lpSend && RX.lpSend.test(x) && o.lp !== 'no') { obs.lpSend = short(x, 200); await sendLp(); continue; }
        if (RX.lpReceived.test(x) || RX.notLessonPlan.test(x)) { note(RX.notLessonPlan.test(x) ? 'lpRejected' : 'lpReceived', r); obs.lpVerdict = short(x, 240); }
        if (/putting together your coaching report|کوچنگ رپورٹ تیار کر/i.test(x)) { obs.greeting = short(x, 200); note('greeting', r); }
        const voiceQ = r.audio && obs.steps.includes('3') && !obs.report && !obs.reflective;
        const textQ = !obs.reflective && obs.steps.includes('3') && /\?/.test(x) && !RX.reflectNudge.test(x) && !stepNo && !RX.photoPrompt.test(x) && !RX.lpPrompt.test(x);
        if ((voiceQ || textQ) && !obs.report) {
          obs.reflective = { kind: voiceQ ? 'audio' : 'text', txt: short(x, 260) }; note('reflectiveQ', r);
          if (o.reflect === 'answer') { const a = await api.sendWait(REFLECT_ANSWER, 120000); obs.reflectiveAck = short(a.txt, 200); }
          else if (o.reflect === 'slash') { const m = await api.sendWait('/menu', 90000); obs.slashEnded = { reply: short(m.txt, 200), btns: m.btns, kind: rowKind(m) }; obs.session = dbJson(api, 'session-get', ['--session-id', obs.sessionId || 'latest']); obs.stalled = null; return Object.assign(obs, { elapsedSec: Math.round((t() - t1) / 1000) }); }
          else if (o.reflect === 'report') { await api.tapId('button', 'coaching_finish_' + obs.sessionId, 'Get Report Now'); obs.reflectiveAck = 'tapped coaching_finish_'; }
          continue;
        }
        if (!obs.report && (r.doc || r.img) && obs.steps.length) { obs.report = { kind: rowKind(r), mediaId: mediaIdOf(r), caption: short(x, 200), btns: r.btns }; note('report', r); reportAt = t(); continue; }
        if (RX.reportReady.test(x)) note('reportReady', r);
        if (r.audio && obs.report) note('audio-after-report', r);
        if (RX.survey.test(x) && (r.btns || []).length) { obs.survey.push({ i: obs.rows.length - 1, txt: short(x, 160), btns: r.btns }); note('survey', r); continue; }
        if (RX.complete.test(x) || RX.commit.test(x)) { obs.complete.push({ i: obs.rows.length - 1, txt: short(x, 260), btns: r.btns, hasComplete: RX.complete.test(x), hasCommit: RX.commit.test(x) }); note('complete/commit', r); if (RX.commit.test(x)) obs.commit = obs.complete[obs.complete.length - 1]; continue; }
        if (obs.report && RX.quizOffer.test(x) && (r.btns || r.list)) { obs.quizOffer = { i: obs.rows.length - 1, txt: short(x, 160) }; note('quizOffer', r); }
      }
      if (o.photo === 'ignore' && obs.photoAt && !obs.gateSwept && t() - obs.photoAt > 63000) {
        obs.gateSwept = await SC.sweep('stale', { COACHING_PHOTO_GATE_MINUTES: '1', COACHING_REMINDER_MINUTES: '60', COACHING_AUTO_COMPLETE_MINUTES: '720' });
        lastProgress = t();
      }
      if (obs.commit && obs.quizOffer) break;
      // after the commitment card the walk only waits for the quiz offer (TRANSCRIPT_QUIZ_OFFER_DELAY_SECS, 5 s on the
      // lane); 30 s was tuned for the production delay — every pipeline run idled ~30 s with the bot silent
      // (run 20261027-1051-par, bd-1r3k2h). E2E_COACHING_POST_REPORT_MS on the lane.
      if (obs.commit && t() - reportAt > POST_REPORT_MS) break;
      if (obs.report && t() - reportAt > 90000) break;
      const sig = [obs.steps.length, !!obs.photoPrompt, !!obs.lpPrompt, !!obs.reflective, !!obs.report, obs.survey.length, obs.complete.length].join('/');
      if (sig !== prevSig) { prevSig = sig; lastProgress = t(); }
      if (t() - lastProgress > stallMs) { obs.stalled = `no progress for ${Math.round((t() - lastProgress) / 1000)}s at steps [${obs.steps}]`; break; }
      // a scripted vendor fault that leaves the pipeline silent at Step 3/5 is the finding itself — do not wait the full budget for it
      if (o.faults && obs.steps.includes('3') && !obs.reflective && t() - lastProgress > (o.faultStallMs || 90000)) { obs.stalled = `no question for ${Math.round((t() - lastProgress) / 1000)}s after Step 3/5 with a scripted fault armed`; break; }
      await sleep(1500);
    }
    obs.elapsedSec = Math.round((t() - t1) / 1000);
    if (obs.report) obs.reportText = await reportTextOf(obs.report, obs.sessionId);
    obs.session = dbJson(api, 'session-get', ['--session-id', obs.sessionId || 'latest']);
    SC.clearFaults();
    return obs;
  }
  // nothing in flight AND no completed session left behind: the audio-hash cache (bd-7beiz) answers every later
  // upload of the same file with "I've heard this recording before" + the old report (run 20260930-0621: runs 3–7
  // never started). reset-history archives them (status completed → archived), which the cache's filter skips.
  const cleanSlate = async () => { try { api.db('cancel-stuck'); api.db('reset-history'); } catch (_) {} SC.clearFaults(); await api.resetFlow(); await fresh(); };

  // ══════════════════════════════════════════════════════════════════════════════════════════════
  // A — judged from the FIRST run (coaching.cjs handed us its rows + session)
  // ══════════════════════════════════════════════════════════════════════════════════════════════
  // the account must be English for every English run: the previous run left it locked to Urdu once
  // (run 20260930-0649: the menu came out in Urdu and run 2 could not find its row)
  const pickLanguage = async (row) => {
    const r = await api.sendWait('/language');
    const opener = (r.btns || []).find((b) => /Languages|زبانیں/.test(b)) || 'Languages';
    await api.openList(opener); const p = await api.pickRowAndWait(row, 60000); return p;
  };
  try { const u0 = dbJson(api, 'user-get'); if (u0.preferred_language !== 'en' || u0.language_locked) { await pickLanguage('English'); } } catch (_) {}
  await guard(['COA58', 'COA26', 'COA31', 'COA32'], async () => {
    const sess = dbJson(api, 'session-get', ['--status', 'completed']);
    const rows = (r1 && r1.rows) || [];
    const rep = rows.find((r) => r.doc || r.img);
    const text = rep ? await reportTextOf({ kind: rep.img ? 'image' : 'document', mediaId: mediaIdOf(rep) }, sess.id) : { ok: false, err: 'no report row in run 1' };
    const debrief = String((sess.analysis || {}).voice_debrief_script || '');
    const nums = text.ok ? digits(text.text) : [];
    // bd-895yd (2026-10-01): bands are portal-only; the WhatsApp report, card and voice note show NUMBERS again.
    // PASS = the report text carries a percentage and "out of" / x/y section scores, the voice note says a score,
    // and no band word is used as a score label (a band word inside prose is not a label).
    const pct = text.ok ? (text.text.match(/\d+(?:\.\d+)?\s*%/g) || []) : [];
    const outOf = text.ok ? (text.text.match(/\d+(?:\.\d+)?\s*(?:\/|out of)\s*\d+/g) || []) : [];
    const bandLabel = text.ok ? (text.text.match(/(?:Overall|Score|Rating)\s*[:：]\s*(Excellent|Good|Average|Below average|Needs support)\b/i) || [])[0] : null;
    const debriefNum = /\d+\s*%|out of \d+|\d+\s*\/\s*\d+|فیصد/.test(debrief);
    set('COA58', ...(text.ok
      ? V(pct.length > 0 && outOf.length > 0 && !bandLabel && debriefNum,
          { reportKind: rep.doc ? 'document' : 'image', textVia: text.via || 'pdf', percentages: pct.slice(0, 4), sectionScores: outOf.slice(0, 6), bandUsedAsScoreLabel: bandLabel, debriefSaysScore: debriefNum, debriefHead: short(debrief, 160) })
      : B('the report text could not be read: ' + text.err)));
    const q = (sess.questions || [])[0];
    set('COA26', ...(q ? V(latinOnly(q.question) && String(q.language || 'en').startsWith('en'), { question: short(q.question, 200), language: q.language, transcriptLanguage: sess.transcript_language })
                       : B('run 1 stored no reflective question on the session', { sessionId: sess.id, state: sess.conversation_state })));
    const idx = (rx, from = 0) => rows.findIndex((r, i) => i >= from && rx.test(r.txt || ''));
    const iReport = rows.findIndex((r) => r.doc || r.img);
    const iDebrief = rows.findIndex((r, i) => i > iReport && r.audio);
    const iSurvey = idx(RX.survey, Math.max(iReport, 0)); const nSurvey = rows.filter((r) => RX.survey.test(r.txt || '')).length;
    const iComplete = idx(RX.complete, Math.max(iReport, 0));
    const iQuiz = idx(RX.quizOffer, Math.max(iReport, 0));
    // The Then quotes the survey ("What do you think of this report?", Accurate / Not accurate, bd-v0toag.79): judged as
    // written, so any other copy is a FAIL with the drift named, for the spec owner.
    const SPEC_SURVEY = 'What do you think of this report?';
    const surveyCopy = iSurvey >= 0 && String(rows[iSurvey].txt || '').trim() === SPEC_SURVEY;
    set('COA31', ...(iSurvey >= 0 ? V(iDebrief >= 0 && iSurvey > iDebrief && (iComplete < 0 || iSurvey < iComplete) && nSurvey === 1 && surveyCopy,
        { reportIdx: iReport, debriefAudioIdx: iDebrief, surveyIdx: iSurvey, completeIdx: iComplete, surveyCount: nSurvey, survey: short(rows[iSurvey].txt, 120), btns: rows[iSurvey].btns,
          orderOk: iDebrief >= 0 && iSurvey > iDebrief && (iComplete < 0 || iSurvey < iComplete) && nSurvey === 1, surveyCopyAsSpec: surveyCopy,
          drift: surveyCopy ? undefined : 'the survey reads "' + short(rows[iSurvey].txt, 60) + '" (bd-v0toag.79, 16 Oct), not the spec\'s "' + SPEC_SURVEY + '"' })
      : B('no "What do you think of this report?" survey arrived in run 1', { rowsAfterReport: rows.slice(iReport).map((r) => short(r.txt, 60)) })));
    const comp = iComplete >= 0 ? rows[iComplete] : null;
    const separateComplete = rows.filter((r) => RX.complete.test(r.txt || '') && !RX.commit.test(r.txt || '')).length;
    set('COA32', ...(comp ? V(RX.commit.test(comp.txt) && separateComplete === 0 && (iQuiz < 0 || iComplete < iQuiz) && latinOnly(comp.txt),
        { message: short(comp.txt, 240), btns: comp.btns, separateCompleteMessages: separateComplete, quizOfferIdx: iQuiz, completeIdx: iComplete })
      : B('no session-complete message arrived in run 1')));
  });

  // COA58 — the known issue: two doors, two minimum lengths (documented, asserted as "they differ")
  await guard('COA60', async () => {
    // the menu list can land a beat after the reply settles (run 20261001-0614: rows=null once) — open it on a second try
    let row = null;
    for (let i = 0; i < 2 && !row; i++) { try { const m = await api.sendWait('/menu'); await api.openList(btnOf(m, /See what I do|فہرست دیکھیں/) || 'See what I do'); row = await api.pickRowAndWait('Classroom Coaching'); } catch (e) { if (i) throw e; await sleep(2000); } }
    await api.resetFlow();
    const kw = await api.sendWait('Can you give me feedback on my teaching?', 60000);
    const menuMin = (row.txt || '').match(/\d+ to \d+ minutes|at least \d+ minutes/i); const kwMin = (kw.txt || '').match(/up to \d+ minutes|at least \d+ minutes|\d+ to \d+ minutes/i);
    set('COA60', ...V(!!menuMin && (!kwMin || kwMin[0] !== menuMin[0]),
      { menuDoor: menuMin && menuMin[0], keywordDoor: kwMin ? kwMin[0] : '(no length stated)', keywordReply: short(kw.txt, 160), note: '@known-issue — the spec documents that the two doors differ; PASS = still differ, FAIL = they now agree (retire the known issue)' }));
    await api.resetFlow();
  });

  // ══════════════════════════════════════════════════════════════════════════════════════════════
  // B — run 2 (English): the menu wait, a brief typed plan, a report without the reflection, a question mid-run
  // ══════════════════════════════════════════════════════════════════════════════════════════════
  let r2 = null;
  await guard(['COA36', 'COA19', 'COA50'], async () => {
    await cleanSlate();
    r2 = await pipeline({ label: 'run2', viaMenu: true, photo: 'no', lp: 'brief', reflect: 'report', midQuestion: MID_QUESTION });
    const s = r2.session || {};
    const step2AfterPlan = r2.events.some((e) => e.k === 'step2');
    set('COA36', ...(r2.lpPrompt
      ? V(step2AfterPlan && !r2.events.some((e) => e.k === 'lpReceived') && !r2.events.some((e) => e.k === 'lpRejected') && s.has_lesson_plan === true && s.lesson_plan_link_method === 'pasted',
          { planSent: r2.lpReply, stepsSeen: r2.steps, lpReceivedAck: r2.events.some((e) => e.k === 'lpReceived'), rejected: r2.events.some((e) => e.k === 'lpRejected'),
            has_lesson_plan: s.has_lesson_plan, link_method: s.lesson_plan_link_method, extraction: s.lesson_plan_extraction_status, lpTextLen: s.lesson_plan_text_len })
      : B(r2.stalled || 'the pipeline never asked for a lesson plan', { steps: r2.steps, card: r2.card })));
    const txt = r2.reportText && r2.reportText.ok ? r2.reportText.text : '';
    set('COA19', ...(r2.report
      ? (r2.reportText && r2.reportText.ok
          ? V(/based on classroom audio analysis only|reflective conversation was skipped/i.test(txt) && !/[0-3]\/3 reflective|of 3 reflective|all three reflection|three reflect/i.test(txt),
              { reflectTap: r2.reflectiveAck, noteFound: (txt.match(/Note: [^\n]{0,160}/) || [])[0] || null, claimsThree: /[0-3]\/3 reflective|of 3 reflective|three reflect/i.test(txt), reportKind: r2.report.kind, reflectMentions: (txt.match(/[^.]{0,80}reflect[^.]{0,80}/gi) || []).slice(0, 3), textVia: r2.reportText.via, note: 'the hero (FICO) report carries no partial-report note at all when the reflection is skipped — the transformer builds one (buildPartialNote) that the hero template does not show' })
          : B('report arrived but its text could not be read: ' + (r2.reportText && r2.reportText.err), { report: r2.report }))
      : B(r2.stalled || 'no report arrived after Get Report Now', { steps: r2.steps, reflective: r2.reflective })));
    set('COA50', ...(r2.confirmed
      ? V(!!r2.midReply && !RX.awaitingAudio.test(r2.midReply), { question: MID_QUESTION, reply: r2.midReply, waitWasSet: 'menu row opened first (AWAITING_CLASSROOM_AUDIO)', note: 'spec places this after the report; the contract — the recording ended the wait — is checked right after "Yes, Analyze"' })
      : B('the recording was never confirmed', { card: r2.card })));
  }, ['COA21', 'COA23', 'COA24']);

  // COA21 / COA23 / COA24 — after run 2 completed
  await guard(['COA21', 'COA23', 'COA24'], async () => {
    if (!r2 || !r2.report) { set('COA21', ...B('needs a completed report from run 2')); set('COA23', ...B('needs run 2')); }
    else {
      await fresh();
      // The hash check lives in the transcription job (bd-7beiz), so the detection card and "Yes, Analyze" still
      // come first; the short-circuit answers the confirmation — no transcription, no Step 2, the old report back.
      const dup = await api.upload(FX.classroom, 'Document', 120000);
      let dcard = dup; const td = t();
      while (!btnOf(dcard, RX.yesAnalyze) && t() - td < 30000) { const b = (await fresh()).find((r) => btnOf(r, RX.yesAnalyze)); if (b) { dcard = b; break; } await sleep(1000); }
      let all = [dup, dcard];
      if (btnOf(dcard, RX.yesAnalyze)) { await fresh(); const y = await api.tapAndWait(btnOf(dcard, RX.yesAnalyze), 90000); all.push(y); const seen = await collect((r) => (r.doc || r.img), 60000); all = all.concat(seen.seen); const tail = await collect(() => false, 8000); all = all.concat(tail.seen); }
      const said = all.find((r) => RX.duplicate.test(r.txt || ''));
      const resent = all.find((r) => r.doc || r.img);
      const step2 = all.some((r) => /Step 2\/5|مرحلہ\s*\u2066?2/.test(r.txt || ''));
      const sess = dbJson(api, 'session-get');
      set('COA21', ...V(!!said && !!resent && !step2 && !!sess.duplicate_of_session_id && !!resent.img,
        { saidHeardBefore: !!said, reply: short(said && said.txt, 160), resentKind: resent ? rowKind(resent) : null, resentAsImage: !!(resent && resent.img), step2Started: step2,
          duplicate_of: sess.duplicate_of_session_id, status: sess.status, step1MessageStillSent: all.some((r) => /Step 1\/5/.test(r.txt || '')),
          note: 'the resend must be an IMAGE (spec, bd-5tgzv); a PDF resend is the FEAT-098 shape. The check runs after confirmation on this build, so the detection card and Step 1/5 still go out first.' }));
      await fresh();
      const alt = await api.upload(FX.alt, 'Document', 120000);
      let altCard = alt; const t0 = t();
      while (!btnOf(altCard, RX.yesAnalyze) && t() - t0 < 30000) { const b = (await fresh()).find((r) => btnOf(r, RX.yesAnalyze)); if (b) { altCard = b; break; } await sleep(1000); }
      const altDup = RX.duplicate.test(alt.txt || '') || RX.duplicate.test(altCard.txt || '');
      set('COA23', ...V(!!btnOf(altCard, RX.yesAnalyze) && !altDup, { reply: short(altCard.txt, 160), btns: altCard.btns, saidHeardBefore: altDup, fixture: 'hameeda_15min_alt.m4a (15.5 min, different bytes)' }));
      let cancelledId = null;
      if (btnOf(altCard, RX.yesAnalyze)) { await tapRow(altCard, RX.no, 60000); cancelledId = (dbJson(api, 'session-get') || {}).id; }
      if (!cancelledId) set('COA24', ...B('no cancelled session to tap against'));
      else {
        await fresh();
        const taps = [['photo_yes_' + cancelledId, 'Yes'], ['coaching_continue_' + cancelledId, 'Continue Now'], ['coaching_finish_' + cancelledId, 'Get Report Now']];
        const replies = [];
        for (const [id, title] of taps) { await api.tapId('button', id, title); const c = await collect((r) => !!(r.txt || '').trim(), 20000); replies.push({ id: id.split('_').slice(0, 2).join('_'), reply: short(c.hit && c.hit.txt, 140), refused: !!(c.hit && RX.cancelledTap.test(c.hit.txt)) }); }
        const after = dbJson(api, 'session-get', ['--session-id', cancelledId]);
        set('COA24', ...V(replies.every((x) => x.refused) && after.status === 'cancelled', { taps: replies, statusAfter: after.status, photos: after.conversation_state && after.conversation_state.classroom_photos }));
      }
    }
  });

  // ══════════════════════════════════════════════════════════════════════════════════════════════
  // C — run 3 (Urdu): five steps in Urdu with digits; gender-neutral copy; the Urdu duplicate answer
  // ══════════════════════════════════════════════════════════════════════════════════════════════
  let r3ref = null;
  await guard(['COA25', 'COA56'], async () => {
    await cleanSlate();
    const sw = await pickLanguage('اردو');
    const u = dbJson(api, 'user-get');
    if (u.preferred_language !== 'ur') throw new Error('language switch to Urdu did not take: ' + short(sw.txt, 100) + ' db=' + u.preferred_language);
    const r3 = await pipeline({ label: 'run3-ur', photo: 'no', lp: 'paste', reflect: 'answer' });
    r3ref = r3;
    const stepRows = r3.rows.filter((r) => RX.stepAny.test(r.txt || '')).map((r) => r.txt);
    const urduSteps = stepRows.filter((x) => UR.test(x)); const englishSteps = stepRows.filter((x) => /Step \d\/5/.test(x));
    const counters = stepRows.map((x) => (x.match(/\u2066?\d\u2069?\/5|[۰-۹] از [۰-۹]|\d\s*\/\s*5/) || [''])[0]);
    const urduGlyphs = stepRows.some((x) => /[۰-۹]/.test(x));
    const lri = stepRows.filter((x) => /\u2066\d\/5\u2069/.test(x)).length;
    set('COA25', ...(stepRows.length
      // Step 1/5 is replaced by the reaction on the recording (coaching-orchestrator step1Announced, NC1), so a run
      // has four counters by design: steps 2–5, every one in Urdu.
      ? V(['2', '3', '4', '5'].every((n) => (r3.steps || []).includes(n)) && englishSteps.length === 0 && urduSteps.length === stepRows.length && !urduGlyphs,
          { stepsSeen: r3.steps, step1ReplacedByReaction: !(r3.steps || []).includes('1'), stepMessages: stepRows.map((x) => short(x, 70)), englishStepMessages: englishSteps.length, urduNumeralGlyphs: urduGlyphs, countersWrappedLriPdi: lri, counters })
      : B(r3.stalled || 'no step messages arrived', { card: r3.card })));
    // gender-neutral copy: photo offer, commitment, LP prompt, duplicate answer
    let dupTxt = '';
    if (r3.report) {
      await fresh(); const d = await api.upload(FX.classroom, 'Document', 120000);
      let dc = d; const td = t(); while (!btnOf(dc, RX.yesAnalyze) && t() - td < 30000) { const b = (await fresh()).find((r) => btnOf(r, RX.yesAnalyze)); if (b) { dc = b; break; } await sleep(1000); }
      if (btnOf(dc, RX.yesAnalyze)) { await fresh(); await api.tapAndWait(btnOf(dc, RX.yesAnalyze), 90000); }
      const c = await collect((r) => RX.duplicate.test(r.txt || ''), 45000); dupTxt = (c.hit && c.hit.txt) || '';
    }
    const gendered = GENDERED_UR;
    const photoTxt = (r3.photoPrompt && r3.photoPrompt.txt) || ''; const commitTxt = (r3.commit && r3.commit.txt) || ''; const lpTxt = (r3.lpPrompt && r3.lpPrompt.txt) || '';
    const checks = { photoOffer: { txt: short(photoTxt, 120), neutral: photoOfferNeutral(photoTxt) },
      commitment: { txt: short(commitTxt, 160), neutral: /عہد کریں؟/.test(commitTxt) && !gendered.test(commitTxt) },
      lpPrompt: { txt: short(lpTxt, 120), neutral: !!lpTxt && !gendered.test(lpTxt) },
      duplicate: { txt: short(dupTxt, 160), neutral: !!dupTxt && !gendered.test(dupTxt) } };
    const flowTexts = r3.rows.map((r) => r.txt || '').filter((x) => UR.test(x));
    const anyGendered = flowTexts.filter((x) => gendered.test(x)).map((x) => short(x, 100));
    set('COA56', ...(r3.confirmed
      ? V(checks.photoOffer.neutral && checks.commitment.neutral && checks.lpPrompt.neutral && checks.duplicate.neutral && anyGendered.length === 0,
          { ...checks, genderedMessagesInFlow: anyGendered.slice(0, 5), reportDelivered: !!r3.report })
      : B(r3.stalled || 'the Urdu run never started', { card: r3.card })));
  }, ['COA33']);
  // back to English whatever run 3 did (run 20260930-0832 stayed Urdu: the picker row is 'انگریزی' on an Urdu account)
  await guard([], async () => {
    try { const r = await api.sendWait('/language'); const opener = (r.btns || []).find((b) => /Languages|زبانیں/.test(b)) || 'Languages'; const list = await api.openList(opener); const row = ((list && list.rows) || []).find((x) => /English|انگریزی/.test(x)) || 'English'; await api.pickRowAndWait(row, 60000); } catch (_) {}
    const back = dbJson(api, 'user-get'); if (back.preferred_language !== 'en' || back.language_locked) await api.setUser({ preferred_language: 'en', language_locked: false });
    await fresh();
  });

  // ══════════════════════════════════════════════════════════════════════════════════════════════
  // D — run 4 (English, worker on COACHING_PHOTO_VISION=v2 + LP_FIDELITY_PHOTO=on): a real LP PDF, a board
  //     photo + a screenshot, and the fidelity grader's first answer scripted empty
  // ══════════════════════════════════════════════════════════════════════════════════════════════
  await guard(['COA20', 'COA28', 'COA29', 'COA59'], async () => {
    await cleanSlate();
    // LP_FIDELITY_ENABLED gates BOTH the recent-plan list (bot, lp-step _recentLpsFor) and the grading (worker); the lane
    // env does not set it (production sets it on Railway), so both processes get it for the two fidelity runs
    const rs = await SC.restart('worker', { COACHING_PHOTO_VISION: 'v2', LP_FIDELITY_PHOTO: 'on', LP_FIDELITY_ENABLED: 'true' });
    if (!rs.ok) throw new Error('worker restart failed: ' + rs.err);
    const rb4 = await SC.restart('bot', { LP_FIDELITY_ENABLED: 'true' }); if (!rb4.ok) throw new Error('bot restart failed: ' + rb4.err);
    let lpSeed = null; try { lpSeed = dbJson(api, 'seed-lp-download', ['--lesson-id', 'grade_4_math_ch5_seg1']); } catch (_) {}   // the recording teaches types of fractions
    const r4 = await pipeline({ label: 'run4-v2', photo: 'screenshot', firstPhoto: FX.board, lp: 'recent', reflect: 'answer', budgetMs: 15 * 60 * 1000,
      faults: [{ kind: 'llm', match: '/FIDELITY GRADER/', times: 1, content: '' }] });
    const a = (r4.session && r4.session.analysis) || {};
    const reads = a.photo_reads || []; const fid = a.lp_fidelity || {};
    const excluded = (Array.isArray(reads) ? reads : Object.values(reads)).find((p) => p && p.status === 'excluded');
    const boardRead = (Array.isArray(reads) ? reads : Object.values(reads)).find((p) => p && p.status === 'read');
    const captions = r4.reportText && r4.reportText.ok ? (r4.reportText.text.match(/From your photo[^\n]{0,80}/g) || []) : null;
    set('COA28', ...(r4.report
      ? V(!!excluded && /not_a_classroom_photo|instruction_text/.test(String(excluded && excluded.kind || excluded && excluded.reason)) && !!boardRead && (captions === null || captions.length <= 1),
          { photo_vision: a.photo_vision, photo_reads: reads, photo_mode: a.photo_mode, photo_count_analysed: a.photo_count_analysed, fromYourPhotoCaptions: captions, reportKind: r4.report.kind })
      : B(r4.stalled || 'no report arrived on run 4', { steps: r4.steps, photo: r4.photoReply, lp: r4.lpReply })));
    const cites = JSON.stringify(fid).match(/\[photo \d+\]/g) || [];
    const pe = a.photo_evidence; const moves = (fid.moves || fid.per_move || []);
    const notDoneCitingPhoto = (Array.isArray(moves) ? moves : []).filter((m) => /not_done/.test(String(m.verdict || m.status)) && /\[photo/.test(JSON.stringify(m)));
    set('COA20', ...(r4.report && r4.session.has_lesson_plan
      ? (cites.length ? V(notDoneCitingPhoto.length === 0, { photoCitations: cites, photo_evidence: short(JSON.stringify(pe), 200), photo_citations: fid.photo_citations, fidelity_pct: fid.fidelity_pct, notDoneCitingPhoto: notDoneCitingPhoto.length })
                      : B(Object.keys(fid).length ? 'content-driven: no lesson-plan move was credited from a photo in this lesson (the contract cannot be asserted without one)' : 'the fidelity grader never ran (worker: not_assessed_reason ' + notAssessedReason(r4.sessionId) + '), so no move could be credited from the photo', { photo_evidence: short(JSON.stringify(pe), 200), fidelity_status: fid.status, fidelity_pct: fid.fidelity_pct, photo_reads: reads, lpLink: r4.lpReply }))
      : B(r4.stalled || (r4.report ? 'the lesson plan was not linked (has_lesson_plan false)' : 'no report arrived'), { lp: r4.lpReply, lpVerdict: r4.lpVerdict, extraction: r4.session && r4.session.lesson_plan_extraction_status })));
    const cf = r4.lpReply && r4.lpReply.confirm; const s4 = r4.session || {};
    set('COA59', ...(r4.lpReply && r4.lpReply.via === 'recent' && r4.lpReply.picked
      ? V(!!cf && /You have selected|منتخب/.test(cf.prompt) && cf.prompt.includes(String(r4.lpReply.picked).replace(/…$/, '').slice(0, 12)) && (cf.btns || []).some((b) => /Change lesson plan|تبدیل/i.test(b)) && s4.has_lesson_plan === true && s4.lesson_plan_link_method === 'selected_recent',
          { picked: r4.lpReply.picked, confirmation: cf, has_lesson_plan: s4.has_lesson_plan, link_method: s4.lesson_plan_link_method })
      : B('no recent lesson plan was offered to pick, so there was nothing to confirm', { lp: r4.lpReply })));
    const left = SC.faultsLeft();
    set('COA29', ...(r4.report && r4.session.has_lesson_plan
      ? V(fid.empty_retry === true || !!fid.empty_retry, { empty_retry: fid.empty_retry, framework: a.framework, fidelityKeys: Object.keys(fid), reasoning_effort: fid.reasoning_effort || (fid.runs && fid.runs.map((x) => x.reasoning_effort)), runs: Array.isArray(fid.runs) ? fid.runs.length : fid.runs, model: fid.model, status: fid.status, faultConsumed: left.length === 0,
          note: 'the scripted fault answered the first grader call with an empty completion; the blob must record empty_retry and the retry must not carry effort "low"' })
      : B(r4.stalled || 'no graded lesson on run 4', { faultsLeft: left, fidelity: short(JSON.stringify(fid), 200), analysisKeys: Object.keys(a) })));
    if (r4.report && r4.session.has_lesson_plan && !Object.keys(fid).length) { const why = notAssessedReason(r4.sessionId); set('COA29', ...B('Section B was not assessed (worker: not_assessed_reason ' + why + '): the analysis read the session before the lesson-plan extraction had finished — on this lane the cassette makes transcription instant, so the analysis job runs seconds after the PDF lands. The grader never ran, so the empty-answer retry cannot be observed here.', { not_assessed_reason: why, extraction: r4.session.lesson_plan_extraction_status, faultsLeft: left })); }
    await SC.restart('worker', {});
    try { api.db('seed-lp-download', ['--restore']); } catch (_) {}
  });

  // ══════════════════════════════════════════════════════════════════════════════════════════════
  // E — run 5 (English): the ASR answer scripted WITHOUT timestamps, a real LP PDF → "not scored", never 0%
  // ══════════════════════════════════════════════════════════════════════════════════════════════
  await guard('COA30', async () => {
    await cleanSlate();
    // the recorded Soniox answer for this fixture, with every token's timing removed
    const cas = fs.readdirSync(path.resolve(__dirname, '..', 'fixtures', 'cassettes')).filter((f) => f.startsWith('asr-')).map((f) => path.resolve(__dirname, '..', 'fixtures', 'cassettes', f));
    const pick = cas.map((f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } }).find((c) => c && c.value && Array.isArray(c.value.tokens) && c.value.tokens.length > 200);
    if (!pick) throw new Error('no recorded ASR cassette with tokens to derive a stamp-less answer from');
    const value = { text: pick.value.text, language: pick.value.language, tokens: [] };
    try { dbJson(api, 'seed-lp-download', ['--lesson-id', 'grade_4_math_ch5_seg1']); } catch (_) {}
    { const rw = await SC.restart('worker', { LP_FIDELITY_ENABLED: 'true' }); if (!rw.ok) throw new Error('worker restart failed: ' + rw.err); const rb = await SC.restart('bot', { LP_FIDELITY_ENABLED: 'true' }); if (!rb.ok) throw new Error('bot restart failed: ' + rb.err); }
    const r5 = await pipeline({ label: 'run5-nostamps', photo: 'no', lp: 'recent', reflect: 'answer', budgetMs: 15 * 60 * 1000,
      faults: [{ kind: 'asr', match: '/./', times: 1, value }] });
    const a = (r5.session && r5.session.analysis) || {}; const fid = a.lp_fidelity || {};
    const txt = r5.reportText && r5.reportText.ok ? r5.reportText.text : '';
    const pctInLp = (txt.match(/[Ll]esson [Pp]lan[\s\S]{0,400}?(\d+\s*%)/) || [])[1] || null;
    const movesMissing = lpMovesMissing(fid);
    set('COA30', ...(r5.report && r5.session.has_lesson_plan && movesMissing
      ? B(movesMissing, { status: fid.status, lpSectionPercent: pctInLp, transcriptHasStamps: /\[\d\d:\d\d\]/.test(String(r5.session.transcript_head || '')) })
      : r5.report && r5.session.has_lesson_plan
      ? V(fid.status === 'ok' && (fid.fidelity_pct === null || fid.fidelity_pct === undefined) && fid.recording_unusable === true && String((fid.moderators || {}).note || fid.unusable_guard || '').length > 0 && !fid.model && !pctInLp,
          { status: fid.status, fidelity_pct: fid.fidelity_pct, recording_unusable: fid.recording_unusable, moderators: fid.moderators, unusable_guard: fid.unusable_guard, model: fid.model, runs: fid.runs, lpSectionPercent: pctInLp, framework: a.framework, analysisKeys: Object.keys(a), transcriptHasStamps: /\[\d\d:\d\d\]/.test(String(r5.session.transcript_head || '')), transcriptHead: short(r5.session.transcript_head, 120) })
      : B(r5.stalled || (r5.report ? 'lesson plan not linked on run 5' : 'no report on run 5 (the stamp-less ASR answer may have broken transcription)'), { steps: r5.steps, lp: r5.lpReply, faultsLeft: SC.faultsLeft() })));
    try { api.db('seed-lp-download', ['--restore']); } catch (_) {}
    await SC.restart('worker', {}); await SC.restart('bot', {});
    if (r5.report && r5.session.has_lesson_plan && !Object.keys(fid).length) { const why = notAssessedReason(r5.sessionId); set('COA30', ...B('Section B was not assessed (worker: not_assessed_reason ' + why + '): the analysis read the session before the lesson-plan extraction had finished, so the no-timestamps guard never ran. The transcript itself DID arrive without stamps (the scripted ASR answer worked).', { not_assessed_reason: why, transcriptHasStamps: /\[\d\d:\d\d\]/.test(String(r5.session.transcript_head || '')), extraction: r5.session.lesson_plan_extraction_status })); }
  });

  // ══════════════════════════════════════════════════════════════════════════════════════════════
  // F — run 6 (English, no saved name, voice note down): the photo gate closed by the sweep with a greeting
  //     that never says "null"; the reflective question arrives as TEXT; a full typed plan is attached
  // ══════════════════════════════════════════════════════════════════════════════════════════════
  await guard('COA27', async () => {
    await cleanSlate();
    await api.setUser({ name: null });
    // photo:'ignore' — the walker leaves the photo prompt unanswered and, 70 s later, runs the stale-session
    // sweep itself (COACHING_PHOTO_GATE_MINUTES=1), which closes the gate with the greeting under test
    const r6 = await pipeline({ label: 'run6a-nameless', photo: 'ignore', lp: 'no', reflect: 'answer', budgetMs: 12 * 60 * 1000 });
    const greetings = r6.rows.map((r) => r.txt || '').filter((x) => /putting together your coaching report/i.test(x));
    set('COA27', ...(r6.greeting
      ? V(greetings.every((g) => !/null|Hi !|Hi\s*!/.test(g)), { greeting: r6.greeting, allGreetings: greetings.map((g) => short(g, 100)), savedName: null, gateSweep: r6.gateSwept && (r6.gateSwept.result || r6.gateSwept), note: greetings.length > 1 ? 'the recovery sweep advanced the same session more than once (each sub-sweep queued the analysis) — reported as evidence, not judged here' : undefined })
      : B(r6.stalled || 'no report-preparation greeting arrived (the photo gate was not closed by the sweep)', { steps: r6.steps, photoPrompt: !!r6.photoPrompt, gateSweep: r6.gateSwept })));
    await api.setUser({ name: 'E2E Driver' });
  });
  await guard('COA16', async () => {
    await cleanSlate();
    const t6b = Date.now();
    const r6b = await pipeline({ label: 'run6b-tts-down', photo: 'no', lp: 'no', reflect: 'answer', budgetMs: 12 * 60 * 1000,
      faults: [{ kind: 'tts', match: '/./', times: 6, throw: 'e2e: voice note delivery down' }] });
    const fired = faultFired(t6b);
    set('COA16', ...(r6b.reflective
      ? V(r6b.reflective.kind === 'text' && !!r6b.reflectiveAck, { question: r6b.reflective, acknowledgement: r6b.reflectiveAck, delivery: ((r6b.session || {}).questions || []).map((q) => q.delivery || q.format), faultFired: fired, reportDelivered: !!r6b.report })
      : (fired && r6b.steps.includes('3')
          ? V(false, { reason: 'the voice step failed (scripted TTS fault answered "Generating voice for reflective question") and NO text question followed — the session sat at Step 3/5 until the walker gave up', steps: r6b.steps, events: r6b.events.map((e) => e.k), faultFired: true, note: 'the text fallback (bd-dsx0c) covers a voice send that returns false; a throw from speech generation leaves the teacher with no question' })
          : B(r6b.stalled || 'the reflective step was not reached', { steps: r6b.steps, events: r6b.events.map((e) => e.k), faultFired: fired }))));
  });
  await guard('COA33', async () => {
    const s3 = (r3ref && r3ref.session) || {};
    set('COA33', ...(r3ref && r3ref.lpPrompt
      ? V(r3ref.events.some((e) => e.k === 'step2') && !r3ref.events.some((e) => e.k === 'lpReceived') && s3.has_lesson_plan === true && s3.lesson_plan_link_method === 'pasted',
          { run: 'run3 (Urdu account)', planSent: r3ref.lpReply, has_lesson_plan: s3.has_lesson_plan, link_method: s3.lesson_plan_link_method, lpReceivedAck: r3ref.events.some((e) => e.k === 'lpReceived'), reAsked: r3ref.rows.filter((r) => RX.lpSend.test(r.txt || '')).length })
      : B('run 3 never reached the lesson-plan prompt', { steps: r3ref && r3ref.steps })));
  });

  // ══════════════════════════════════════════════════════════════════════════════════════════════
  // G — run 7 (English): pasted text that is NOT a plan → the same rejection a file gets, recording still analysed
  // ══════════════════════════════════════════════════════════════════════════════════════════════
  // ══ run 7b — a slash command during the reflective step ends the session (COA10; mutually exclusive with COA06's answer) ══
  await guard('COA10', async () => {
    await cleanSlate();
    const r = await pipeline({ label: 'run7b-slash', photo: 'no', lp: 'no', reflect: 'slash' });
    const st = (r.session || {}).status; const cs = (r.session || {}).conversation_state || {};
    set('COA10', ...(r.reflective && r.slashEnded
      ? V(/See what I do|فہرست دیکھیں|NIETE Teaching Assistant|ٹیچنگ اسسٹنٹ/.test((r.slashEnded.reply || '') + ' ' + (r.slashEnded.btns || []).join(' ')) && !/\?/.test(r.slashEnded.reply || '') && /abandoned|cancelled|completed/.test(String(st)),
          { question: r.reflective, command: '/menu', reply: r.slashEnded, sessionStatus: st, state: cs.current_state, note: 'the command must run (the menu arrives) and the reflective conversation must end (session status abandoned, no re-ask)' })
      : B(r.stalled || 'the reflective step was not reached', { steps: r.steps })));
    try { api.db('cancel-stuck'); } catch (_) {}
  });

  await guard('COA35', async () => {
    await cleanSlate();
    const r7 = await pipeline({ label: 'run7-nonplan', photo: 'no', lp: 'nonplan', reflect: 'answer' });
    const s7 = r7.session || {};
    set('COA35', ...(r7.lpPrompt
      ? V(r7.events.some((e) => e.k === 'lpRejected') && r7.steps.includes('2') && s7.has_lesson_plan !== true,
          { pasted: short(NONPLAN_TEXT, 80), rejection: r7.lpVerdict, stepsSeen: r7.steps, has_lesson_plan: s7.has_lesson_plan, extraction: s7.lesson_plan_extraction_status, reportDelivered: !!r7.report })
      : B(r7.stalled || 'the pipeline never asked for a lesson plan', { steps: r7.steps })));
  });

  // ══════════════════════════════════════════════════════════════════════════════════════════════
  // H — the coaching ask (teacher_nudges) family: rows seeded on the sandbox DB, the sweeper run in-process
  // ══════════════════════════════════════════════════════════════════════════════════════════════
  const ASK_ENV = { TEACHER_NUDGES_ENABLED: 'true', LP_COACHING_ASK_ENABLED: 'true', LP_COACHING_ASK_WEEKLY_CAP: '99', LP_COACHING_HOWTO_VIDEO_EN: HOWTO_URL, NUDGE_QUIET_HOURS_PKT: 'off' };
  const NOW10 = () => new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const sweepAsk = (extra = {}) => SC.sweep('teacher-nudges', { ...ASK_ENV, E2E_SWEEP_NOW: NOW10(), ...extra });
  const nudgeRows = (kind) => dbJson(api, 'nudge-rows', kind ? ['--kind', kind] : []);
  const uid = (dbJson(api, 'user-get') || {}).id;
  const seedAsk = (o = {}) => { try { api.db('age-sessions'); } catch (_) {} return dbJson(api, 'seed-nudge', [].concat(o.deliveredAt ? ['--delivered-at', o.deliveredAt] : [], o.nudgeDate ? ['--nudge-date', o.nudgeDate] : [], o.firstTime ? ['--first-time'] : [])); };
  // lp-coaching-ask offeredToday() skips the ask when a quiz with meta.offered_at today exists — the transcript-quiz
  // offers the pipeline runs on this shard leave behind did exactly that (skip_reason offered_today on every ask of
  // run 20261026-2335-par, bd-1r3k2h). The driver's own run quizzes go before every ask.
  const purgeRunQuizzes = () => { try { api.db('purge-run-quizzes', ['--since', new Date(Date.now() - 48 * 3600 * 1000).toISOString()]); } catch (_) {} };
  const askOnScreen = async () => { api.db('purge-nudges'); purgeRunQuizzes(); const s = seedAsk(); const sw = await sweepAsk(); const c = await collect((r) => RX.lpAsk.test(r.txt || ''), 25000); return { seed: s, sweep: sw, ask: c.hit, seen: c.seen }; };
  let askReady = false;
  await guard(['COA39', 'COA44'], async () => {
    await cleanSlate();
    purgeRunQuizzes();
    const rb = await SC.restart('bot', ASK_ENV); if (!rb.ok) throw new Error('bot restart failed: ' + rb.err);
    askReady = true;
    api.db('age-sessions'); api.db('purge-nudges'); api.db('purge-first-use', ['--feature', 'lp_coaching_howto']);
    await fresh();
    const seed = seedAsk();
    const sw = await sweepAsk();
    const c = await collect((r) => RX.lpAsk.test(r.txt || ''), 25000);
    const ask = c.hit; const rows = nudgeRows('coaching_after_lp'); const row = Array.isArray(rows) ? rows[0] : null;
    set('COA39', ...(ask
      ? V(/^You planned a lesson with me today/.test(ask.txt || '') && btnOf(ask, /^Record my lesson$/) && btnOf(ask, /^Not today$/) && c.seen.filter((r) => RX.lpAsk.test(r.txt || '')).length === 1,
          { ask: short(ask.txt, 160), btns: ask.btns, seed, sweep: sw.result || sw, row: row && { status: row.status, sent_at: row.sent_at, context: row.context } })
      : B('no coaching ask arrived after the sweep', { seed, sweep: sw, rows: Array.isArray(rows) ? rows.slice(0, 2) : rows, seen: c.seen.map((r) => short(r.txt, 60)) })));
    const raw = ask && ask.raw; const hdr = raw && raw.interactive && raw.interactive.header;
    const videoMsgs = c.seen.filter((r) => r.raw && r.raw.type === 'video').length;
    set('COA44', ...(ask
      ? V(!!hdr && hdr.type === 'video' && /How to record a lesson with the WhatsApp mic/.test((raw.interactive.footer && raw.interactive.footer.text) || '') && videoMsgs === 0 && !!(row && row.context && row.context.howto === true) && Array.isArray(row.context.message_ids) && row.context.message_ids.length > 0,
          { headerType: hdr && hdr.type, headerLink: hdr && hdr.video && hdr.video.link, footer: raw.interactive.footer && raw.interactive.footer.text, separateVideoMessages: videoMsgs, rowContext: row && row.context })
      : B('no ask to inspect')));
  }, ['COA42', 'COA41', 'COA40', 'COA43', 'COA45', 'COA52', 'COA48', 'COA55', 'COA49', 'COA47', 'COA46', 'COA51', 'COA54']);
  await guard('COA42', async () => {
    if (!askReady) throw new Error('ask block not ready');
    const c = await collect(() => false, 1); void c;
    const rows = nudgeRows('coaching_after_lp'); const row = Array.isArray(rows) ? rows[0] : null;
    if (!row || row.status !== 'sent') throw new Error('no sent ask on screen to decline');
    await fresh();
    const rep = await api.tapId('button', 'lpask_no_' + row.id, 'Not today');
    const c2 = await collect((r) => !!(r.txt || '').trim(), 20000);
    const after = (nudgeRows('coaching_after_lp') || [])[0] || {};
    const more = await collect((r) => /coach/i.test(r.txt || ''), 8000);
    set('COA42', ...V(!!(c2.hit && RX.lpAskDeclined.test(c2.hit.txt)) && after.choice === 'no' && !more.hit,
      { reply: short(c2.hit && c2.hit.txt, 160), choice: after.choice, answered_at: after.answered_at, furtherCoachingMessages: !!more.hit, tap: rep }));
  });
  await guard('COA41', async () => {
    if (!askReady) throw new Error('ask block not ready');
    const second = seedAsk();
    const sw = await sweepAsk();
    const c = await collect((r) => RX.lpAsk.test(r.txt || ''), 12000);
    set('COA41', ...V(second.created === false && !c.hit, { secondSeed: second, sweep: sw.result || sw, secondAskArrived: !!c.hit, note: 'the teacher_nudges UNIQUE (user_id, nudge_date, kind) refuses the second booking — that refusal is the mechanism' }));
  });
  await guard(['COA40', 'COA43'], async () => {
    if (!askReady) throw new Error('ask block not ready');
    api.db('purge-nudges'); await fresh();
    const y = new Date(Date.now() - 24 * 3600 * 1000); y.setUTCHours(11, 30, 0, 0);   // 16:30 PKT yesterday
    const seed = seedAsk({ deliveredAt: y.toISOString() });
    const sw = await sweepAsk();
    const c = await collect((r) => RX.lpAsk.test(r.txt || ''), 25000);
    const ask = c.hit;
    set('COA40', ...(ask
      // "yesterday" when the send day is the next PKT day; the date form ("on 29 Sep") when the run crossed PKT midnight and
      // the planning day is two days back — both are the NextDay body, and neither may say "today" (run 20260930-1915)
      ? V(/^You planned this lesson with me (yesterday|on \d{1,2} [A-Z][a-z]{2})/.test(ask.txt || '') && !/\btoday\b/i.test(ask.txt || '') && btnOf(ask, /^Record my lesson$/) && btnOf(ask, /^Not today$/),
          { ask: short(ask.txt, 160), btns: ask.btns, deliveredAt: y.toISOString(), seed, sendDayPkt: seed.nudge_date })
      : B('no ask arrived for the yesterday-16:30 booking', { seed, sweep: sw })));
    if (!ask) { set('COA43', ...B('no ask on screen')); return; }
    const row = (nudgeRows('coaching_after_lp') || [])[0];
    await fresh();
    await api.tapId('button', 'lpask_yes_' + row.id, 'Record my lesson');
    const rep = await collect((r) => RX.menuAsks.test(r.txt || ''), 20000);
    const u = dbJson(api, 'user-get');
    const fu = dbJson(api, 'first-use-rows');
    const howtoRow = Array.isArray(fu) ? fu.find((x) => x.feature === 'lp_coaching_howto') : null;
    set('COA43', ...V(!!rep.hit && RX.menuLength.test(rep.hit.txt || '') && stateOf(u).includes('AWAITING_CLASSROOM_AUDIO'),
      { reply: short(rep.hit && rep.hit.txt, 200), conversation_state: u.conversation_state, expires: u.conversation_state_expires_at, howtoShownCount: howtoRow && (howtoRow.intro_shown_count || howtoRow.feature_used_at), askRowChoice: ((nudgeRows('coaching_after_lp') || [])[0] || {}).choice }));
  });
  await guard('COA45', async () => {
    if (!askReady) throw new Error('ask block not ready');
    await fresh();
    const rep = await api.upload(FX.eleven, 'Audio', 120000);
    const more = await collect((r) => RX.tooShort.test(r.txt || '') || RX.detected.test(r.txt || ''), 15000);
    const all = [rep, ...more.seen]; const ts = all.find((r) => RX.tooShort.test(r.txt || ''));
    const analysed = all.some((r) => RX.detected.test(r.txt || '') || btnOf(r, RX.yesAnalyze) || /Step 1\/5/.test(r.txt || ''));
    const chatty = all.some((r) => !RX.tooShort.test(r.txt || '') && !RX.detected.test(r.txt || '') && (r.txt || '').length > 200);
    set('COA45', ...V(!!ts && /11 minutes|\u206611\u2069/.test(ts.txt) && !analysed && !chatty, { reply: short(ts && ts.txt, 200), analysedAsClassroom: analysed, answeredAsChat: chatty, others: all.filter((r) => r !== ts).map((r) => short(r.txt, 80)) }));
  });
  await guard('COA52', async () => {
    if (!askReady) throw new Error('ask block not ready');
    const u = dbJson(api, 'user-get');
    if (!stateOf(u).includes('AWAITING_CLASSROOM_AUDIO')) throw new Error('no coaching wait to expire: ' + short(JSON.stringify(u.conversation_state), 120));
    await api.setUser({ conversation_state_expires_at: new Date(Date.now() - 60000).toISOString() });
    await fresh();
    let sw = await SC.sweep('resume', { NUDGE_QUIET_HOURS_PKT: 'off' });
    for (let i = 0; i < 6 && sw && sw.result && sw.result.skippedLocked; i++) { await sleep(20000); await SC.redis(['DEL', 'lock:conversation-resume-sweep']); sw = await SC.sweep('resume', { NUDGE_QUIET_HOURS_PKT: 'off' }); }
    const c = await collect((r) => RX.resumeOffer.test(r.txt || ''), 20000);
    set('COA52', ...V(!!c.hit && /classroom observation/i.test(c.hit.txt || ''), { offer: short(c.hit && c.hit.txt, 200), btns: c.hit && c.hit.btns, sweep: sw.result || sw }));
    if (c.hit) { const no = btnOf(c.hit, /No|Not now|نہیں/i); if (no) await api.tapAndWait(no, 30000); }
    const u2 = dbJson(api, 'user-get'); if (u2.conversation_state) await api.setUser({ conversation_state: null, conversation_state_expires_at: null });
  });
  await guard(['COA48', 'COA55'], async () => {
    if (!askReady) throw new Error('ask block not ready');
    const key = 'lp_feedback_pending:' + uid;
    api.db('purge-nudges'); await fresh();
    await SC.redis(['SET', key, JSON.stringify({ lpFeedbackId: '__orphan__', lessonPlanId: 'qa-ext', promptedAt: Date.now() }), 'EX', '900']);
    const seed = seedAsk();
    const sw1 = await sweepAsk();
    const c1 = await collect((r) => RX.lpAsk.test(r.txt || ''), 10000);
    const row1 = (nudgeRows('coaching_after_lp') || [])[0] || {};
    // the open question closes: clear the window, sweep again
    await SC.redis(['DEL', key]);
    const sw2 = await sweepAsk({ E2E_SWEEP_NOW: new Date(Date.now() + 25 * 60 * 1000).toISOString() });   // the row was handed back until the window closed (+10 min)
    const c2 = await collect((r) => RX.lpAsk.test(r.txt || ''), 25000);
    const row2 = (nudgeRows('coaching_after_lp') || [])[0] || {};
    set('COA48', ...V(!c1.hit && (sw1.result && sw1.result.deferred >= 1) && row1.status === 'pending' && !!(row1.context && row1.context.deferred_for === 'lp_survey') && !!c2.hit && row2.status === 'sent',
      { seed, firstSweep: sw1.result || sw1, askDuringOpenQuestion: !!c1.hit, rowAfterFirstSweep: { status: row1.status, deferred_for: row1.context && row1.context.deferred_for, scheduled_at: row1.scheduled_at },
        secondSweep: sw2.result || sw2, askAfterWindowClosed: short(c2.hit && c2.hit.txt, 120), rowAfterSecond: { status: row2.status, context: row2.context },
        note: 'the survey window is the Redis key lp-feedback sets after "Not really" (open-question.js); the typed-answer half needs a real lp_feedback row and is not driven here' }));
    // kill switch: NUDGE_OPEN_QUESTION_DEFER=off → sent on the first sweep
    api.db('purge-nudges'); await fresh();
    await SC.redis(['SET', key, JSON.stringify({ lpFeedbackId: '__orphan__', lessonPlanId: 'qa-ext', promptedAt: Date.now() }), 'EX', '900']);
    const seedB = seedAsk();
    const sw3 = await sweepAsk({ NUDGE_OPEN_QUESTION_DEFER: 'off' });
    const c3 = await collect((r) => RX.lpAsk.test(r.txt || ''), 25000);
    const row3 = (nudgeRows('coaching_after_lp') || [])[0] || {};
    await SC.redis(['DEL', key]);
    set('COA55', ...V(!!c3.hit && (sw3.result && sw3.result.deferred === 0 && sw3.result.sent >= 1) && row3.status === 'sent' && !(row3.context && row3.context.deferred_for),
      { seed: seedB, sweep: sw3.result || sw3, ask: short(c3.hit && c3.hit.txt, 120), row: { status: row3.status, context: row3.context } }));
    if (c3.hit) { await api.tapId('button', 'lpask_no_' + row3.id, 'Not today'); await collect((r) => !!(r.txt || '').trim(), 15000); }
  });
  await guard('COA49', async () => {
    if (!askReady) throw new Error('ask block not ready');
    const lps = dbJson(api, 'lesson-plans'); let lp = Array.isArray(lps) && lps[0];
    // bd-kbo9h0.31.7: the lane's driver has made no lesson plan, so the survey had nothing to be about. Seed the one
    // lesson plan the Given needs (no voice note: a 👍 is then thanked with a 🙏 reaction) and take it back after.
    let seededLp = null;
    if (!lp) {
      if (LS.refused) throw new Error('the driver has no lesson_plans row to answer a survey on, and ' + LS.refused);
      seededLp = (await LS.insert('lesson_plans', [Seed.lessonPlanRow({ userId: uid })]))[0]; lp = seededLp;
    }
    try {
      api.db('purge-nudges'); await fresh();
      const seed = seedAsk(); const sw = await sweepAsk();
      const c = await collect((r) => RX.lpAsk.test(r.txt || ''), 25000);
      if (!c.hit) throw new Error('no ask on screen: ' + short(JSON.stringify(sw), 160));
      const row = (nudgeRows('coaching_after_lp') || [])[0];
      await fresh();
      await api.tapId('button', 'lpask_yes_' + row.id, 'Record my lesson');
      const a1 = await collect((r) => RX.menuAsks.test(r.txt || ''), 20000);
      const reactsBefore = reactionsTo(driver); const acksBefore = surveyReactionAcks();
      await api.tapId('button', 'lp_feedback_yes_' + lp.id, '👍 Yes, useful');
      // The thanks is a 🙏 reaction on the tap (lp-feedback _thank → reactOrSay; a text only when the reaction cannot go).
      // The mock records a reaction as a signal, not an outbox message, so it is read from the run's own logs.
      const a2 = await collect((r) => /glad it helped|Thanks for the feedback|thank|شکریہ|Did you get to use it|use it in class|استعمال/i.test(r.txt || ''), 10000);
      const reacted = reactionsTo(driver) > reactsBefore;
      const ackLogged = surveyReactionAcks() > acksBefore;
      const rowAfter = (nudgeRows('coaching_after_lp') || [])[0] || {};
      const fb = await api.rows('lp_feedback', { lesson_plan_id: lp.id });
      const fbRow = fb && fb.ok && fb.rows ? fb.rows[0] : null;
      set('COA49', ...V(!!a1.hit && (!!a2.hit || reacted) && rowAfter.choice === 'yes' && !!fbRow && fbRow.useful === true,
        { askReply: short(a1.hit && a1.hit.txt, 120), surveyThanks: a2.hit ? { text: short(a2.hit.txt, 120), btns: a2.hit.btns } : (reacted ? { reaction: 'sent to the driver after the tap (mock.log signal)', botLoggedSurveyReactionAck: ackLogged } : null),
          askChoice: rowAfter.choice, lpFeedback: fbRow ? { useful: fbRow.useful, trigger_mode: fbRow.trigger_mode } : (fb && (fb.notChecked || fb.error)) || null,
          lessonPlanId: lp.id, lessonPlanSeeded: !!seededLp, seed }));
      const u = dbJson(api, 'user-get'); if (u.conversation_state) await api.setUser({ conversation_state: null, conversation_state_expires_at: null });
    } finally {
      if (seededLp) { await LS.del(`lp_feedback?lesson_plan_id=eq.${seededLp.id}`).catch(() => {}); await LS.del(`lesson_plans?id=eq.${seededLp.id}`).catch(() => {}); }
    }
  });
  await guard('COA47', async () => {
    if (!askReady) throw new Error('ask block not ready');
    api.db('purge-nudges'); await fresh();
    // The cohort is built ONCE per PKT day across the shared sandbox DB. If today's is already there (a run earlier
    // in the day built it), the scenario plays out on TOMORROW's school day on the lane's own clock: the ask row,
    // the lesson download and the cohort build all carry that date.
    const pkt = (d) => new Date(d.getTime() + 5 * 3600 * 1000);
    const probe = await SC.sweep('quiz-offer-prepare', { ...ASK_ENV, LP_QUIZ_OFFER_ENABLED: 'true', LP_QUIZ_OFFER_SEND_HOUR_PKT: String(pkt(new Date()).getUTCHours()), LP_QUIZ_OFFER_SEND_MINUTE_PKT: '0', E2E_SWEEP_NOW: NOW10() });
    const todayBuilt = probe && probe.result && probe.result.built === false && !probe.result.reason;
    let day = new Date(); if (todayBuilt) { day = new Date(day.getTime() + 24 * 3600 * 1000); while ([5, 6].includes((pkt(day).getUTCDay() + 6) % 7)) day = new Date(day.getTime() + 24 * 3600 * 1000); }   // next Mon–Fri
    const nudgeDate = pkt(day).toISOString().slice(0, 10);
    const dl = dbJson(api, 'seed-lp-download', todayBuilt ? ['--created-at', new Date(Date.UTC(pkt(day).getUTCFullYear(), pkt(day).getUTCMonth(), pkt(day).getUTCDate(), 4, 0, 0)).toISOString()] : []);   // 09:00 PKT that day
    const seed = seedAsk(todayBuilt ? { nudgeDate } : {}); const sw = await sweepAsk();
    const c = await collect((r) => RX.lpAsk.test(r.txt || ''), 25000);
    if (!c.hit) throw new Error('no ask on screen: ' + short(JSON.stringify(sw), 160));
    const row = (nudgeRows('coaching_after_lp') || [])[0];
    await api.tapId('button', 'lpask_yes_' + row.id, 'Record my lesson');
    await collect((r) => RX.menuAsks.test(r.txt || ''), 20000);
    const clock = todayBuilt ? new Date(Date.UTC(pkt(day).getUTCFullYear(), pkt(day).getUTCMonth(), pkt(day).getUTCDate(), 11, 0, 0)).toISOString() : NOW10();   // 16:00 PKT that day
    const qEnv = { ...ASK_ENV, LP_QUIZ_OFFER_ENABLED: 'true', LP_QUIZ_OFFER_SEND_HOUR_PKT: todayBuilt ? '15' : String(pkt(new Date()).getUTCHours()), LP_QUIZ_OFFER_SEND_MINUTE_PKT: '0', E2E_SWEEP_NOW: clock };
    const prep = await SC.sweep('quiz-offer-prepare', qEnv);
    const sw2 = await SC.sweep('teacher-nudges', qEnv);
    const offer = await collect((r) => RX.quizOffer.test(r.txt || ''), 12000);
    const qrows = nudgeRows('lp_quiz_offer'); const q = Array.isArray(qrows) ? qrows.find((x) => x.nudge_date === nudgeDate) || qrows[0] : null;
    set('COA47', ...(q
      ? V(!offer.hit && q.status === 'skipped' && String((q.context || {}).skip_reason || '').includes('coaching_yes_today'),
          { cohortDay: nudgeDate, playedOn: todayBuilt ? 'the next school day (today\'s cohort already existed on the shared DB)' : 'today', quizOfferRow: { status: q.status, context: q.context, nudge_date: q.nudge_date }, offerArrived: !!offer.hit, prepare: prep.result || prep, sweep: sw2.result || sw2, lpDownloadSeed: dl, seed })
      : B('no lp_quiz_offer row was built for the driver on ' + nudgeDate, { prepare: prep.result || prep, probe: probe.result || probe, sweep: sw2.result || sw2, lpDownloadSeed: dl, offerArrived: !!offer.hit })));
    try { api.db('seed-lp-download', ['--restore']); } catch (_) {}
    const u = dbJson(api, 'user-get'); if (u.conversation_state) await api.setUser({ conversation_state: null, conversation_state_expires_at: null });
  });
  await guard('COA46', async () => {
    if (!askReady) throw new Error('ask block not ready');
    await cleanSlate();
    { const m = await api.sendWait('/menu'); await api.openList(btnOf(m, /See what I do|فہرست دیکھیں/) || 'See what I do'); await api.pickRowAndWait(UR.test(m.txt || '') ? 'کلاس روم کوچنگ' : 'Classroom Coaching'); await fresh(); }
    const rep = await api.upload(FX.classroom, 'Audio', 180000);
    let card = rep; const t0 = t();
    while (!btnOf(card, RX.yesAnalyze) && t() - t0 < 30000) { const b = (await fresh()).find((r) => btnOf(r, RX.yesAnalyze)); if (b) { card = b; break; } await sleep(1000); }
    const extra = await collect(() => false, 4000);
    const warned = [rep, card, ...extra.seen].some((r) => RX.sendAsDoc.test(r.txt || ''));
    set('COA46', ...V(!!btnOf(card, RX.yesAnalyze) && RX.detected.test(card.txt || rep.txt || '') && !warned, { reply: short(card.txt || rep.txt, 160), btns: card.btns, sendAsDocumentWarning: warned, sentAs: 'audio (voice note), 16 min' }));
    if (btnOf(card, RX.yesAnalyze)) await tapRow(card, RX.no, 60000);
  });
  await guard('COA51', async () => {
    if (!askReady) throw new Error('ask block not ready');
    api.db('purge-nudges'); await fresh();
    seedAsk(); await sweepAsk();
    const c = await collect((r) => RX.lpAsk.test(r.txt || ''), 25000);
    if (!c.hit) throw new Error('no ask on screen');
    const row = (nudgeRows('coaching_after_lp') || [])[0];
    await api.tapId('button', 'lpask_yes_' + row.id, 'Record my lesson');
    await collect((r) => RX.menuAsks.test(r.txt || ''), 20000);
    const before = dbJson(api, 'user-get');
    const up = await api.upload(FX.classroom, 'Document', 180000);
    let card = up; const t0 = t();
    while (!btnOf(card, RX.yesAnalyze) && t() - t0 < 30000) { const b = (await fresh()).find((r) => btnOf(r, RX.yesAnalyze)); if (b) { card = b; break; } await sleep(1000); }
    const after = dbJson(api, 'user-get');
    if (btnOf(card, RX.yesAnalyze)) await tapRow(card, RX.no, 60000);
    // "six hours pass": expire whatever wait is left, then the resume sweep — nothing may offer the coaching back
    await api.setUser({ conversation_state_expires_at: new Date(Date.now() - 60000).toISOString() });
    await fresh();
    const sw = await SC.sweep('resume', { NUDGE_QUIET_HOURS_PKT: 'off' });
    const off = await collect((r) => RX.resumeOffer.test(r.txt || ''), 15000);
    set('COA51', ...V(stateOf(before).includes('AWAITING_CLASSROOM_AUDIO') && !after.conversation_state && !off.hit,
      { waitBeforeRecording: before.conversation_state, waitAfterRecording: after.conversation_state, resumeOfferArrived: !!off.hit, offer: short(off.hit && off.hit.txt, 120), sweep: sw.result || sw }));
    const u = dbJson(api, 'user-get'); if (u.conversation_state) await api.setUser({ conversation_state: null, conversation_state_expires_at: null });
  });
  await guard('COA54', async () => {
    if (!askReady) throw new Error('ask block not ready');
    const rb = await SC.restart('bot', { ...ASK_ENV, COACHING_RECORDING_ENDS_WAIT: 'off' }); if (!rb.ok) throw new Error('bot restart failed: ' + rb.err);
    api.db('purge-nudges'); await cleanSlate();
    seedAsk(); await sweepAsk();
    const c = await collect((r) => RX.lpAsk.test(r.txt || ''), 25000);
    if (!c.hit) throw new Error('no ask on screen');
    const row = (nudgeRows('coaching_after_lp') || [])[0];
    await api.tapId('button', 'lpask_yes_' + row.id, 'Record my lesson');
    await collect((r) => RX.menuAsks.test(r.txt || ''), 20000);
    const up = await api.upload(FX.classroom, 'Document', 180000);
    let card = up; const t0 = t();
    while (!btnOf(card, RX.yesAnalyze) && t() - t0 < 30000) { const b = (await fresh()).find((r) => btnOf(r, RX.yesAnalyze)); if (b) { card = b; break; } await sleep(1000); }
    const u = dbJson(api, 'user-get');
    set('COA54', ...V(!!btnOf(card, RX.yesAnalyze) && stateOf(u).includes('AWAITING_CLASSROOM_AUDIO'), { detected: short(card.txt, 120), conversation_state: u.conversation_state, flag: 'COACHING_RECORDING_ENDS_WAIT=off on the bot' }));
    if (btnOf(card, RX.yesAnalyze)) await tapRow(card, RX.no, 60000);
    await api.setUser({ conversation_state: null, conversation_state_expires_at: null });
    await SC.restart('bot', {});
    askReady = false;
  });

  // ══════════════════════════════════════════════════════════════════════════════════════════════
  // I — the quiet-quiz reminder: three quizzes from earlier days, one morning message naming all three
  // ══════════════════════════════════════════════════════════════════════════════════════════════
  await guard('COA53', async () => {
    const CHILD_PREFIX = process.env.E2E_CHILD_PREFIX || '9230099';
    try { api.db('seed-class-quiz', ['--restore', '--child-prefix', CHILD_PREFIX]); } catch (_) {}
    const seeds = [];
    for (const topic of ['Fractions and decimals', 'Multiplication tables', 'Telling the time']) {
      const s = dbJson(api, 'seed-class-quiz', ['--language', 'en', '--topic', topic]); if (!s || !s.quizId) throw new Error('seed failed: ' + JSON.stringify(s).slice(0, 160)); seeds.push(s);
    }
    await fresh();
    const runs = [];
    for (const s of seeds) runs.push(await SC.job('run', 'quiz_nudge_teacher', s.quizId, { quizId: s.quizId }));
    const c = await collect(() => false, 12000);
    const msgs = c.seen.filter((r) => /started|has started|nobody|no one|شروع نہیں|شروع کیا|تقریباً کسی نے/i.test(r.txt || ''));
    const names = msgs.map((r) => ['Fractions and decimals', 'Multiplication tables', 'Telling the time'].filter((n) => (r.txt || '').includes(n)));
    set('COA53', ...V(msgs.length === 1 && names[0] && names[0].length === 3, { messages: msgs.map((r) => short(r.txt, 200)), namesPerMessage: names, jobs: runs.map((r) => r && (r.result || r.err)), note: 'NUDGE_QUIET_HOURS_PKT is off on the stack; the one-a-day rule counts the day the teacher was nudged' }));
    try { api.db('seed-class-quiz', ['--restore', '--child-prefix', CHILD_PREFIX]); } catch (_) {}
  });

  // ══════════════════════════════════════════════════════════════════════════════════════════════
  // J — Meta bill cut NC4/NC5 (bd-kbo9h0.31.9): a seeded prior commitment opens the photo question (COA66);
  //     three seeded stale sessions and two stale sweeps bring one reminder (COA67)
  // ══════════════════════════════════════════════════════════════════════════════════════════════
  await guard('COA66', async () => {
    if (LS.refused) { set('COA66', ...B(LS.refused)); return; }
    await cleanSlate();
    const action = 'Ask two children to explain how they got their answer';
    // her previous session, finished, "Yes, I'll try!" said — the newest session with a prioritized_action
    // 1 s ago, not 2 min: priorActionReminder takes the newest row by created_at, and a session an earlier block of the
    // same run opened (COA75's P4) is younger than 2 min, so its commitment was quoted instead (bd-kbo9h0.31.39)
    const [prior] = await LS.insert('coaching_sessions', [Seed.priorCommitmentRow({ userId: uid, action, createdAt: Date.now() - 1000 })]);
    try {
      await fresh();
      const up = await api.upload(FX.classroom, 'Document', 180000);
      let card = up; const t0 = t();
      while (!btnOf(card, RX.yesAnalyze) && t() - t0 < 30000) { const b = (await fresh()).find((r) => btnOf(r, RX.yesAnalyze)); if (b) { card = b; break; } await sleep(1000); }
      if (!btnOf(card, RX.yesAnalyze)) { set('COA66', ...B('no Yes/Analyze card after the upload', { reply: short(up.txt, 160) })); return; }
      await fresh();
      await tapRow(card, RX.yesAnalyze, 120000);
      const c = await collect((r) => RX.photoPrompt.test(r.txt || '') && (r.btns || []).length > 0, 240000);
      const tail = await collect(() => false, 6000);
      const all = [...c.seen, ...tail.seen];
      const plain = (s) => String(s || '').replace(/[*_]/g, '');
      const withReminder = all.filter((r) => /Quick reminder: Last time, you committed to/.test(plain(r.txt)));
      const photo = c.hit;
      set('COA66', ...(photo
        ? V(withReminder.length === 1 && withReminder[0] === photo && plain(photo.txt).startsWith('💡 Quick reminder: Last time, you committed to:') && plain(photo.txt).includes(action),
            { photoQuestion: { txt: short(photo.txt, 400), btns: photo.btns }, messagesWithTheReminder: withReminder.length,
              messagesUntilThePhotoQuestion: all.slice(0, all.indexOf(photo) + 1).map((r) => short(r.txt, 80)), seededPriorSession: prior.id })
        : B('no photo question arrived within 4 min of "Yes, Analyze"', { seen: all.map((r) => short(r.txt, 80)) })));
    } finally {
      try { api.db('cancel-stuck'); } catch (_) {}
      await LS.del(`coaching_sessions?id=eq.${prior.id}`).catch(() => {});
      await fresh();
    }
  });
  await guard('COA67', async () => {
    if (LS.refused) { set('COA67', ...B(LS.refused)); return; }
    await cleanSlate();
    // the sweep skips a teacher it sees as busy: a conversation turn in the last few minutes (checkUserActivity)
    try { api.resetConversation(); } catch (_) {}
    const mine = `coaching_sessions?lesson_plan_excerpt=eq.${Seed.MARK}&user_id=eq.${uid}`;
    const seeded = await LS.insert('coaching_sessions', Seed.staleSessionRows({ userId: uid, hoursAgo: [5, 4, 3] }));
    const newest = seeded.reduce((a, b) => (Date.parse(b.created_at) > Date.parse(a.created_at) ? b : a));
    try {
      await fresh();
      const reminderOf = (r) => { const bs = (((r.raw || {}).interactive || {}).action || {}).buttons || []; const b = bs.find((x) => /^coaching_continue_/.test((x.reply || {}).id || '')); return b ? b.reply.id.slice('coaching_continue_'.length) : null; };
      const sw1 = await SC.sweep('stale');
      const c1 = await collect(() => false, 15000);
      // "15 minutes later": every clock the sweep reads moves back 15 minutes, then it runs again
      for (const r of await LS.get(`${mine}&select=id,created_at,reminder_sent_at,conversation_state`)) await LS.patch(`coaching_sessions?id=eq.${r.id}`, Seed.agedBy(r, 15 * 60000));
      const sw2 = await SC.sweep('stale');
      const c2 = await collect(() => false, 15000);
      const reminders = [...c1.seen, ...c2.seen].filter((r) => reminderOf(r));
      const after = await LS.get(`${mine}&select=id,created_at,reminder_sent_at`);
      const reminded = after.filter((r) => r.reminder_sent_at).map((r) => r.id);
      set('COA67', ...V(reminders.length === 1 && reminderOf(reminders[0]) === newest.id && reminded.length === 1 && reminded[0] === newest.id,
        { reminders: reminders.map((r) => ({ txt: short(r.txt, 200), btns: r.btns, session: reminderOf(r) })), newestSession: newest.id,
          seeded: seeded.map((r) => ({ id: r.id, created_at: r.created_at })), remindedInDb: reminded,
          firstSweep: (sw1.result && sw1.result.coaching) || sw1, secondSweep: (sw2.result && sw2.result.coaching) || sw2,
          note: 'the reminder is the "Continue Now / Get Report Now" message (stale-session.worker sendSessionReminder); its wording is in the evidence' }));
    } finally {
      await LS.del(mine).catch(() => {});
    }
  });

  // ══════════════════════════════════════════════════════════════════════════════════════════════
  // F — the v10 "thing to try" (COA97–COA101, bd-kbo9h0.31.29): SYNTHETIC Grade 2 English recordings (macOS text-to-speech
  //     of fictional scripts, fixtures/…/media/synthetic-lessons) graded against the sandbox's own Grade 2 English plan;
  //     the driver's school drawn into a v10 group on the run's own database (niete_thing_to_try.cjs); plans requested
  //     through the lesson-plan Flow. Nothing about a verdict is scripted: the grader, the pick and the judge decide.
  // ══════════════════════════════════════════════════════════════════════════════════════════════
  await guard(['COA97', 'COA98', 'COA99', 'COA100', 'COA101'], async () => {
    const IDS = ['COA97', 'COA98', 'COA99', 'COA100', 'COA101'];
    if (LS.refused) { for (const id of IDS) set(id, ...B(LS.refused)); return; }
    const TTT = require(path.join(__dirname, 'niete_thing_to_try.cjs'));
    const SYN = path.join(MEDIA, 'synthetic-lessons');
    const REC = { skip: path.join(SYN, 'SYNTHETIC_g2_english_skip_partner.ogg'), did: path.join(SYN, 'SYNTHETIC_g2_english_did_partner.ogg'), g5: path.join(SYN, 'SYNTHETIC_g5_english.ogg') };
    const G2 = 'grade_2_english_ch1_seg2'; const G5 = 'grade_5_english_ch1_seg1';
    const CTA = 'جماعت چنیں|Pick Class|شروع کریں|Start';
    const isDoc = (x) => !!(x && (x.pdf || x.doc));
    const sessionPa = async (sid) => { if (!sid) return null; const [r] = await LS.get(`coaching_sessions?id=eq.${sid}&select=id,status,prioritized_action,lp_fidelity:analysis_data->lp_fidelity`); return r || null; };
    const fidBrief = (f) => f && { status: f.status, lesson_id: f.lesson_id, fidelity_pct: f.fidelity_pct, moves: (f.moves || []).map((m) => ({ id: m.move_id, phase: m.phase, verdict: m.verdict, bucket: m.bucket, text: short(m.text, 90) })) };
    /** Ask for one lesson through the Pick-Class Flow (each pick a regex on the row's text); the plan document and what came with it. */
    const deliverPlan = async (picks, windowMs = 45000) => {
      // each request is a fresh one: the delivery claim (lpv8_deliver:<uid>:*) and the survey memo of the last one are cleared
      for (const pat of [`lpv8_deliver:${uid}:*`, `lp_feedback_asked:${uid}:*`]) {
        const k = await SC.redis(['KEYS', pat]); const keys = (k && (k.out || k.value || k.result)) || [];
        for (const key of (Array.isArray(keys) ? keys : String(keys).split(/\s+/).filter(Boolean))) await SC.redis(['DEL', key]);
      }
      await api.resetFlow(); await api.sendWait('/lp', 60000);
      let op = await api.openFlow(CTA);
      if (!op.ok) { await api.resetFlow(); await api.sendWait('/lp', 60000); op = await api.openFlow(CTA); }
      if (!op.ok) return { ok: false, err: 'the lesson-plan Flow did not open: ' + op.err };
      await api.freshReset();
      const trail = [];
      for (const rx of picks) {
        const pr = await api.flowProbe();
        // a number is the lesson's position in the chapter (the rows are its lesson names, "○ New words to know", …)
        const lessons = (pr.items || []).filter((i) => i.text && !i.disabled && /^[○✓●◯]/.test(i.text.trim()));
        const item = typeof rx === 'number' ? lessons[rx - 1] : (pr.items || []).find((i) => i.text && !i.disabled && rx.test(i.text.trim()));
        const label = item && item.text.split('\n')[0].trim();
        const c = label ? await api.flowClick(label, { settleMs: 3000 }) : { ok: false, err: 'no row ' + rx + ' on ' + pr.screen + ' (' + (pr.items || []).map((i) => short(i.text, 20)).join(' | ') + ')' };
        trail.push({ screen: pr.screen, picked: label || null, ok: !!c.ok, err: c.ok ? undefined : c.err });
        if (!c.ok) break;
      }
      api.closeFlow();
      const seen = []; const t0 = t();
      while (t() - t0 < windowMs) { seen.push(...(await fresh())); if (seen.some(isDoc)) { await sleep(3000); seen.push(...(await fresh())); break; } await sleep(1500); }
      const doc = seen.find(isDoc);
      return { ok: !!doc, trail, caption: doc ? String(doc.txt || '') : null, seen: seen.map((x) => (isDoc(x) ? 'document' : rowKind(x)) + ':' + short(x.txt, 80)) };
    };
    // Grade 2 English ch 1 lesson 3 (the lesson after the recorded one), Grade 5 English ch 1 lesson 1, Grade 2 Maths ch 1 lesson 1
    const PLAN = { g2: [/^Grade 2\b/, /^English\b/, /^Ch(?:apter)?\s*1\b/, 3], g5: [/^Grade 5\b/, /^English\b/, /^Ch(?:apter)?\s*1\b/, 1], g2m: [/^Grade 2\b/, /^Math/i, /^Ch(?:apter)?\s*1\b/, 1] };
    const linkPlan = (lessonId) => { try { api.db('seed-lp-download', ['--restore']); } catch (_) {} return dbJson(api, 'seed-lp-download', ['--lesson-id', lessonId]); };
    const record = async (label, file, lessonId) => {
      await cleanSlate();
      const lp = linkPlan(lessonId);
      const r = await pipeline({ label, file, photo: 'no', lp: 'recent', reflect: 'answer', budgetMs: 20 * 60 * 1000, stallMs: 6 * 60 * 1000, lpPick: /^(?!Upload new$|No lesson plan$)/ });
      const row = await sessionPa(r.sessionId);
      return { r, lp, row, pa: (row && row.prioritized_action) || null, fid: row && row.lp_fidelity };
    };
    /** The report page (/cr) the report links to: for groups C and D its card carries "★ Try one thing tomorrow" (slim-card). */
    const crText = async (sid) => {
      if (!sid || !SC.runDir()) return null;
      const out = path.join(SC.runDir(), `ttt-cr-${Date.now()}.json`);
      const src = path.join(SC.runDir(), 'src');
      const sc = fs.existsSync(path.join(src, 'bot', 'scripts', 'e2e', 'page-get.js')) ? path.join(src, 'bot', 'scripts', 'e2e', 'page-get.js') : path.join(__dirname, '..', '..', '..', 'bot', 'scripts', 'e2e', 'page-get.js');
      try { await run('node', [sc, 'cr', sid, out], { cwd: src, encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 }); } catch (_) { /* read below */ }
      try { const j = JSON.parse(fs.readFileSync(out, 'utf8')); return j.ok && j.status === 200 ? String(j.html || '').replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&#39;|&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ') : null; } catch (_) { return null; }
    };
    const runBrief = (x) => ({ session: x.r.sessionId, stalled: x.r.stalled || undefined, linked: x.r.lpReply, report: !!x.r.report, fidelity: fidBrief(x.fid), thing_to_try: x.pa && x.pa.thing_to_try });
    const checkedOn = (sid) => (sid ? TTT.logEvents(runLog('worker.log'), 'coaching.thing_to_try.checked').filter((e) => e.sessionId === sid) : []);
    const lane = await TTT.seedLane(LS, { uid, group: 'C' });
    const rs = [await SC.restart('worker', { LP_FIDELITY_ENABLED: 'true' }), await SC.restart('bot', { LP_FIDELITY_ENABLED: 'true' })];
    try {
      if (!rs.every((x) => x && x.ok)) { for (const id of IDS) set(id, ...B('could not restart the bot and worker with LP_FIDELITY_ENABLED', { restart: rs })); return; }
      // ── 1. the Grade 2 English recording that leaves out the We Do partner talk: it gives the thing to try ──
      const r1 = await record('ttt-g2-skip', REC.skip, G2);
      const thing1 = r1.pa && r1.pa.thing_to_try;
      const given = !!(thing1 && thing1.text && /^grade_2_english_/.test(String(thing1.lesson_id || '')));
      // say "Yes" to the commitment, as a teacher does (the "Quick reminder" of COA101 is the reminder of a yes)
      if (r1.r.commit) { const yesBtn = btnOf(r1.r.commit, /Yes|ہاں|کوشش/i); if (yesBtn) await api.tapAndWait(yesBtn, 30000).catch(() => null); }
      if (!given) {
        const why = r1.r.report ? 'the Grade 2 English recording gave no thing to try (no must-happen plan move marked not done or partial with a practice tag)' : (r1.r.stalled || 'no report on the Grade 2 English recording');
        for (const id of IDS) set(id, ...B('the Given is not met: ' + why, { run: runBrief(r1) }));
        return;
      }
      // ── COA97: the next Grade 2 English plan ends with it; a Grade 5 English and a Grade 2 Maths plan do not name it ──
      const p97 = { g2: await deliverPlan(PLAN.g2), g5: await deliverPlan(PLAN.g5), g2m: await deliverPlan(PLAN.g2m) };
      const c97 = { g2EndsWithIt: p97.g2.ok && TTT.endsWithThing(p97.g2.caption, thing1.text), g5Silent: p97.g5.ok && !TTT.namesThing(p97.g5.caption, thing1.text), g2mSilent: p97.g2m.ok && !TTT.namesThing(p97.g2m.caption, thing1.text) };
      set('COA97', ...(p97.g2.ok && p97.g5.ok && p97.g2m.ok ? V(Object.values(c97).every(Boolean), { checks: c97, thing: thing1, plans: p97, group: 'C', recording: 'SYNTHETIC_g2_english_skip_partner.ogg (text-to-speech of a fictional script)' })
        : B('a plan did not arrive through the lesson-plan Flow', { plans: p97, thing: thing1 })));

      // ── COA101: in group A, outside the draw, and with the test off, the Grade 2 English caption and the "Quick reminder" are the same ──
      const reminderOf = async () => {
        // the reminder goes right after transcription (transcription-processor priorActionReminder); the run is stopped there
        await cleanSlate();
        await api.upload(FX.classroom, 'Document', 180000);
        const card = await collect((r) => btnOf(r, RX.yesAnalyze), 30000);
        if (!card.ok) return { err: 'no Yes/Analyze card' };
        await api.tapAndWait(btnOf(card.hit, RX.yesAnalyze), 60000);
        const got = await collect((r) => /Quick reminder|یاد دہانی/i.test(r.txt || ''), 120000);
        try { api.db('cancel-stuck'); } catch (_) {}
        return { text: got.ok ? got.hit.txt : null, seen: got.seen.map((r) => rowKind(r) + ':' + short(r.txt, 60)).slice(0, 12) };
      };
      const variant = async (label, apply) => { await apply(); await sleep(31000); return { label, plan: await deliverPlan(PLAN.g2), reminder: await reminderOf() }; };
      const vs = [];
      vs.push(await variant('group A', () => lane.setGroup('A')));
      vs.push(await variant('outside the draw', () => lane.setGroup(null)));
      vs.push(await variant('test off', () => LS.patch('app_settings?key=eq.ab_v10_enabled', { value: false })));
      await LS.patch('app_settings?key=eq.ab_v10_enabled', { value: true }); await lane.setGroup('C'); await sleep(31000);
      const base = vs[2];
      const c101 = { captionsSame: vs.every((v) => v.plan.ok && v.plan.caption === base.plan.caption), noThingInCaption: vs.every((v) => !TTT.namesThing(v.plan.caption, thing1.text)),
        remindersSame: vs.every((v) => v.reminder.text && v.reminder.text === base.reminder.text) };
      set('COA101', ...(vs.every((v) => v.plan.ok) && base.reminder.text ? V(Object.values(c101).every(Boolean), { checks: c101, variants: vs })
        : B(!base.reminder.text ? 'no "Quick reminder" arrived with the test off (the reminder of a yes to the last commitment)' : 'a plan did not arrive', { variants: vs })));

      // ── COA99: a Grade 5 English recording leaves the Grade 2 English ask alone ──
      const r5 = await record('ttt-g5', REC.g5, G5);
      const ev5 = checkedOn(r5.r.sessionId);
      const p99 = await deliverPlan(PLAN.g2);
      set('COA99', ...(r5.r.report ? V(ev5.length === 0 && !!(r5.fid && /^grade_5_english_/.test(String(r5.fid.lesson_id || ''))) && p99.ok && TTT.endsWithThing(p99.caption, thing1.text),
        { checkedOnG5: ev5, g5Run: runBrief(r5), nextG2Plan: p99, thing: thing1, recording: 'SYNTHETIC_g5_english.ogg (text-to-speech)' })
        : B(r5.r.stalled || 'no report on the Grade 5 English recording', { g5Run: runBrief(r5) })));

      // ── COA98 + COA100: the same grade and subject again, the ask not done → kept, judged on its own words; then done ──
      const r2 = await record('ttt-g2-skip-again', REC.skip, G2);
      const thing2 = r2.pa && r2.pa.thing_to_try;
      const ev2 = checkedOn(r2.r.sessionId);
      // "my report's Try one thing tomorrow is the same thing to try, with its own step": the report page's card
      const cr2 = await crText(r2.r.sessionId);
      const tryAt = cr2 ? cr2.search(/Try one thing tomorrow/i) : -1;
      const reportTry = cr2 && tryAt >= 0 ? short(cr2.slice(tryAt, tryAt + 500), 500) : (cr2 ? 'no "Try one thing tomorrow" on the page: ' + short(cr2, 300) : null);
      const stepName = thing1.step && thing1.step.name;
      const tryLine = cr2 === null ? null : tryAt >= 0 && reportTry.includes(String(thing1.text).slice(0, 40)) && (!stepName || reportTry.includes(stepName));
      const p98 = await deliverPlan(PLAN.g2);
      const r3 = await record('ttt-g2-did', REC.did, G2);
      const thing3 = r3.pa && r3.pa.thing_to_try;
      const ev3 = checkedOn(r3.r.sessionId);
      const c98 = { keptAfterNotDone: !!thing2 && thing2.text === thing1.text && thing2.move_id === thing1.move_id && !!thing2.step,
        reportShowsIt: tryLine === true, nextPlanStillNamesIt: p98.ok && TTT.endsWithThing(p98.caption, thing1.text),
        newOrNoneAfterDone: !!thing3 && (thing3.text === null || thing3.text !== thing1.text), judgedDid: ev3.some((e) => e.outcome === 'did') };
      set('COA98', ...(r2.r.report && r3.r.report ? V(Object.values(c98).every(Boolean), { checks: c98, thing1, thing2, thing3, reportPageReadable: cr2 !== null, reportTry, checked: { notDone: ev2, did: ev3 }, nextPlan: p98,
        notDoneRun: runBrief(r2), didRun: runBrief(r3), recordings: 'SYNTHETIC_g2_english_skip_partner.ogg then SYNTHETIC_g2_english_did_partner.ogg (text-to-speech)' })
        : B((r2.r.stalled || r3.r.stalled) || 'a Grade 2 English follow-up recording got no report', { notDoneRun: runBrief(r2), didRun: runBrief(r3) })));
      const judged = [...ev2, ...ev3];
      const jOk = (j) => j && j.judgedMoveId && typeof j.evidence === 'string' && j.evidence.trim() && typeof j.why === 'string' && j.why.trim() && /^(did|partly|not_done|couldnt_tell|not_graded)$/.test(String(j.outcome));
      set('COA100', ...(judged.length ? V(judged.every(jOk), { checked: judged, ask: thing1, note: 'the second and third recordings are the same grade and subject as the one that set the ask' })
        : B('no coaching.thing_to_try.checked event on the follow-up recordings (worker log)', { notDoneRun: runBrief(r2), didRun: runBrief(r3) })));
    } finally {
      try { api.db('seed-lp-download', ['--restore']); } catch (_) {}
      await lane.restore();
      try { await SC.restart('worker', {}); await SC.restart('bot', {}); } catch (_) {}
      await cleanSlate();
    }
  });

  // The worker is stopped, as every deploy stops it, the moment it starts making the report, and a new one starts. It was
  // started with a 1 ms grace (GRACEFUL_SHUTDOWN_TIMEOUT), so it stops there and then instead of finishing the report first.
  await guard('COA150', async () => {
    await cleanSlate();
    const hasty = await SC.restart('worker', { GRACEFUL_SHUTDOWN_TIMEOUT: '1' });
    if (!hasty.ok) throw new Error('worker restart failed: ' + hasty.err);
    const log = workerLogFromHere();
    let over = false; let read = 0;
    const stopMidReport = (async () => {
      while (!over) {
        const text = log();
        if (pickUps(text.slice(Math.max(0, read - 400)), 'report_generation')) return SC.restart('worker', {});
        read = text.length;
        await sleep(50);
      }
      return null;
    })();
    let r;
    try { r = await pipeline({ label: 'worker-stopped', photo: 'no', lp: 'no', reflect: 'report' }); } finally {
      over = true;
      const next = await stopMidReport;
      if (!next || !next.ok) await SC.restart('worker', {});   // never leave the hasty worker behind
    }
    const text = plain(log());
    const cutOff = /Releasing [1-9]\d* in-flight message\(s\)[\s\S]{0,800}?report_generation/.test(text);
    const reports = r.rows.filter((x) => x.doc || x.img).length;
    const ev = { cutOffWhileMakingTheReport: cutOff, pickedUp: pickUps(text, 'report_generation'), reports, steps: r.steps, stalled: r.stalled || undefined,
      sessionId: r.sessionId, sessionStatus: r.session && r.session.status };
    set('COA150', ...(cutOff ? V(reports === 1, ev) : B(r.stalled || 'the worker had nothing in hand when it stopped, so nothing was cut off', ev)));
  });

  // A child called by name at the start of the lesson: the text we keep with the switch off, then with it on. The run stops
  // once the lesson is written out; what the report then says is other scenarios' business.
  await guard('COA153', async () => {
    if (LS.refused) { set('COA153', ...B('GLOBAL_SWITCH: lesson_text_names_out is one app_settings row for everybody: ' + LS.refused)); return; }
    const KEY = 'lesson_text_names_out';
    const dir = path.resolve(__dirname, '..', 'fixtures', 'cassettes');
    const spoken = fs.readdirSync(dir).filter((f) => f.startsWith('asr-')).map((f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).value; } catch (_) { return null; } })
      .find((v) => v && v.language === 'en' && Array.isArray(v.tokens) && v.tokens.length > 200 && v.tokens[0].speaker);
    if (!spoken) throw new Error('no recorded English ASR answer with speakers to put a name into');
    const first = (text, i) => ({ ...spoken.tokens[0], text, start_ms: i * 20, end_ms: i * 20 + 15 });
    const value = { ...spoken, text: spoken.text.replace(/^(?:\[\d\d:\d\d\] [^:\n]+: )?/, (head) => head + 'Zohaib, please stand up. '),
      tokens: [...['Zohaib', ', please stand up. '].map(first), ...spoken.tokens] };
    const keptText = async () => {
      await cleanSlate();
      SC.faults([{ kind: 'asr', match: '/./', times: 1, value }]);
      await api.upload(FX.classroom, 'Document', 180000);
      const card = await collect((r) => btnOf(r, RX.yesAnalyze), 30000);
      if (!card.ok) throw new Error('no Yes/Analyze card after the upload');
      await api.tapAndWait(btnOf(card.hit, RX.yesAnalyze), 60000);
      const { id } = dbJson(api, 'session-get');
      for (const t0 = t(); t() - t0 < 120000; await sleep(1000)) {
        const [row] = await LS.get(`coaching_sessions?select=transcript_text,diarization_data,tokens_raw&id=eq.${id}`);
        if (row && row.transcript_text) { try { api.db('cancel-stuck'); } catch (_) {} return row; }
      }
      throw new Error('the lesson was not written out within two minutes');
    };
    const off = await keptText();
    const flipped = await api.setAppSetting(KEY, true);
    if (flipped && flipped.ok === false) { set('COA153', ...B('GLOBAL_SWITCH: ' + flipped.err)); return; }
    let on;
    try { on = await keptText(); } finally { await LS.del(`app_settings?key=eq.${KEY}`).catch(() => {}); }
    const names = (row) => ['transcript_text', 'diarization_data', 'tokens_raw'].filter((c) => /zohaib/i.test(JSON.stringify(row[c])));
    const times = (row) => JSON.stringify((row.tokens_raw || []).map((x) => [x.start_ms, x.end_ms, x.speaker]));
    // what is left between the marks is in the other text too, in the same order
    let from = 0;
    const restIsThere = on.transcript_text.split(/\[(?:name \d+|the (?:teacher|coach|school)|number|email|link)\]/).every((piece) => { const i = off.transcript_text.indexOf(piece, from); from = i + piece.length; return i >= 0; });
    const ev = { namedWithTheSwitchOff: names(off), namedWithTheSwitchOn: names(on), opens: short(on.transcript_text, 90), restIsThere, sameTimes: times(off) === times(on), counts: on.diarization_data && on.diarization_data.names_out };
    set('COA153', ...(names(off).length === 3 ? V(!names(on).length && /\[name 1\], please stand up\./.test(on.transcript_text) && restIsThere && ev.sameTimes, ev)
      : B('with the switch off the name was not in the text, so this proves nothing', ev)));
  });

  // final hygiene: nothing in flight, defaults restored
  try { api.db('cancel-stuck'); api.db('purge-nudges'); SC.clearFaults(); await api.setUser({ preferred_language: 'en', name: 'E2E Driver', conversation_state: null, conversation_state_expires_at: null }); } catch (_) {}
  return out;
};
module.exports.photoPromptRecord = photoPromptRecord;
module.exports.photoOfferNeutral = photoOfferNeutral;
module.exports.lpMovesMissing = lpMovesMissing;
module.exports.ALL_IDS = ['COA58', 'COA60', 'COA19', 'COA20', 'COA21', 'COA23', 'COA24', 'COA16', 'COA25', 'COA26', 'COA27', 'COA28', 'COA29', 'COA30', 'COA31',
  'COA32', 'COA33', 'COA35', 'COA36', 'COA39', 'COA40', 'COA41', 'COA42', 'COA43', 'COA44', 'COA45', 'COA46', 'COA47', 'COA48', 'COA49',
  'COA50', 'COA51', 'COA52', 'COA53', 'COA54', 'COA55', 'COA56', 'COA66', 'COA67'];
module.exports.IDS = [...new Set((require('fs').readFileSync(__filename, 'utf8').match(/set\('COA\d+'/g) || []).map((x) => x.slice(5, -1)))];
