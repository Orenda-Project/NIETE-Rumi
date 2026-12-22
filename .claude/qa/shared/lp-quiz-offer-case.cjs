'use strict';
/* lp-quiz-offer-case.cjs — the afternoon quiz offer (lesson-plan.feature L100–L128, language.feature LANG34) driven on
 * the mock lane (bd-kbo9h0.31.23).
 *
 * WHAT IS REAL. The offer is the worker's own teacher-nudge sweep (lp-quiz-offer.service prepare + send), run NOW in a
 * child process against the run's stack (bot/scripts/e2e/sweep.js through stack-control), on the clock the scenario
 * names (E2E_SWEEP_NOW): 15:05 PKT on a school day for the send hour, 21:30 PKT for the night. Its messages go through
 * the mock Graph API to the teacher's number; the taps are the bot's own button handler (whatsapp-bot.js lpquiz_*).
 * Switches go on the sweep's command line only (TEACHER_NUDGES_ENABLED, LP_QUIZ_OFFER_ENABLED, the send hour, the
 * films): the bot is never restarted for them.
 *
 * WHAT IS SEEDED, on the run's own database only (niete_lane_seed laneClient refuses any other):
 *   - each scenario's teacher: her own number (92392 + the driver's last five digits + two digits, a prefix no other
 *     driver uses), role teacher, registered, a QA school — so no scenario's lessons fall into another's cohort;
 *   - the lessons she "took": niete_lp_downloads rows (status sent, the served version, created at 09:00 PKT that day)
 *     or niete_lp_opens rows (the teacher app's viewer / a hand-off), exactly what lp-v8-delivery and the app write;
 *   - where the lane's seed holds no slide script for the version she was SERVED (the seed keeps scripts for older
 *     versions only, and none for Urdu), one niete_lp_asset_sources row for that version, a copy of the lesson's
 *     own earlier script (or, for an Urdu story chapter, a maths script), source_url QA_SOURCE — the offer only asks
 *     whether a script exists; every such copy is named in the evidence and deleted after.
 * Every cohort for the scenario's day is cleared first: the build runs once a day (alreadyBuilt), across teachers.
 *
 * Test: node .claude/qa/shared/test_niete_lp_quiz_offer_case.js (the pure helpers + a fake lane).
 */
const path = require('path');

const PKT_MS = 5 * 3600 * 1000;
const QA_SOURCE = 'qa-e2e-lane-seed';
const QA_CID = 'qa-e2e-quiz-offer';
const MATHS = ['grade_4_math_ch5_seg3', 'grade_3_math_ch1_seg1', 'grade_5_math_ch6_seg14', 'grade_1_maths_ch1_seg1'];

// ── pure helpers (tested) ────────────────────────────────────────────────────────────────────────────────────────
/** The PKT calendar date of an instant, YYYY-MM-DD. */
function pktDate(ms) { return new Date(ms + PKT_MS).toISOString().slice(0, 10); }
/** The instant of hh:mm PKT on a PKT date. */
function atPkt(day, h, m = 0) { const [y, mo, d] = day.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, d, h, m) - PKT_MS); }
function isSchoolDay(day) { const [y, mo, d] = day.split('-').map(Number); const w = new Date(Date.UTC(y, mo - 1, d)).getUTCDay(); return w >= 1 && w <= 5; }
function addDays(day, n) { const [y, mo, d] = day.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, d + n)).toISOString().slice(0, 10); }
/** `day` itself when it is Mon–Fri, else the next Mon–Fri. */
function schoolDayFrom(day) { let x = day; while (!isSchoolDay(x)) x = addDays(x, 1); return x; }
function nextSchoolDay(day) { return schoolDayFrom(addDays(day, 1)); }
/** The previous Mon–Fri strictly before `day`. */
function prevSchoolDay(day) { let x = addDays(day, -1); while (!isSchoolDay(x)) x = addDays(x, -1); return x; }
/** A teacher number for scenario k: 92392 + the driver's last five digits + two digits. */
function offerPhone(driver, k) { return '92392' + String(driver).replace(/\D+/g, '').slice(-5) + String(k).padStart(2, '0'); }
/** Urdu-Indic or Persian digits in a text (the offer writes Western digits unless LP_QUIZ_OFFER_NATIVE_DIGITS=on). */
const hasNativeDigits = (s) => /[۰-۹٠-٩]/.test(String(s || ''));
/** The button ids of a mock outbox item (interactive buttons, list rows). */
function buttonIds(m) {
  const it = (m && m.raw && m.raw.interactive) || {};
  const a = it.action || {};
  return [...(a.buttons || []).map((b) => (b.reply || {}).id), ...((a.sections || []).flatMap((s) => (s.rows || []).map((r) => r.id)))].filter(Boolean);
}
function listRows(m) {
  const a = (m && m.raw && m.raw.interactive && m.raw.interactive.action) || {};
  return (a.sections || []).flatMap((s) => s.rows || []).map((r) => ({ id: r.id, title: r.title, description: r.description || null }));
}
const headerOf = (m) => ((m && m.raw && m.raw.interactive && m.raw.interactive.header) || null);
const footerOf = (m) => (((m && m.raw && m.raw.interactive && m.raw.interactive.footer) || {}).text || null);
const isVideoMsg = (m) => !!(m && m.raw && m.raw.type === 'video');

module.exports = { pktDate, atPkt, isSchoolDay, schoolDayFrom, nextSchoolDay, prevSchoolDay, offerPhone, hasNativeDigits, buttonIds, listRows, QA_SOURCE };

// ── the drive ────────────────────────────────────────────────────────────────────────────────────────────────────
const NAMES = {
  L100: 'At the send hour a teacher who planned one lesson is offered a quiz',
  L101: 'A lesson plan read in the teacher app earns the same afternoon quiz offer as one received on WhatsApp',
  L102: 'A plan handed from the teacher app to another app earns the afternoon quiz offer too',
  L104: 'A lesson with no quiz source is not offered',
  L105: 'An Islamiyat lesson plan, or an Urdu Hamd or Naat chapter, is never made into a quiz until its religious review',
  L107: 'A teacher who planned lessons for two classes gets a list to pick from',
  L108: "A teacher's first afternoon offer carries the intro film in their language",
  L109: 'A two-class offer with the intro film is ONE message — the film above three buttons',
  L110: 'An offer for three or more classes sends the intro film first, then the list',
  L111: 'The Urdu afternoon offer writes its numbers in Western digits',
  L112: 'A teacher coached today is not offered the afternoon quiz',
  L113: 'A lesson planned after 14:00 is offered on the next school day',
  L114: 'An assessment day is not offered a quiz',
  L115: 'Make the quiz produces an lp_v8 quiz with a share link',
  L116: 'The afternoon offer never makes a second quiz for a lesson already made into a quiz from /quiz',
  L117: 'Make the quiz on a maths lesson asks which language the quiz is written in',
  L120: 'The quiz offer names the lesson the way its PDF caption does',
  L123: "The afternoon offer's WhatsApp message id is kept on its nudge row",
  L124: 'No thanks is remembered',
  L126: 'The afternoon quiz offer is never sent at night',
  L127: 'The afternoon quiz offer waits while a lesson-plan survey question is open',
  L128: 'With NUDGE_OPEN_QUESTION_DEFER off the afternoon offer no longer waits for a survey question',
  LANG34: 'The afternoon quiz offer, and the list of classes it may show, arrive in my language',
  LANG33: 'A lesson-plan-born quiz that cannot be written says so in the teacher\'s language',
};
module.exports.NAMES = NAMES;
const IDS = Object.keys(NAMES);

async function run({ api, rec, sleep, want: wantAny, ids = IDS }) {
  const want = (...x) => x.some((i) => ids.includes(i) && wantAny(i));   // only the ids this caller owns
  const mine = ids.filter((id) => want(id));
  if (!mine.length) return;
  const V = (c, ev) => [c ? 'PASS' : 'FAIL', ev];
  const R = (id, ...v) => rec(id, NAMES[id], ...v);
  const Seed = require(path.join(__dirname, 'niete_lane_seed.cjs'));
  const SC = require(path.join(__dirname, '..', 'engine', 'bin', 'stack-control.cjs'));
  const { UX_STRINGS: UX } = require(path.resolve(__dirname, '..', '..', '..', 'bot/shared/config/ux-strings.js'));
  const LS = Seed.laneClient();
  if (LS.refused) { mine.forEach((id) => R(id, 'BLOCKED', { reason: LS.refused }, 0)); return; }
  if (!SC.runDir()) { mine.forEach((id) => R(id, 'BLOCKED', { reason: 'no RUN_DIR: the sweeps run against the mock stack (stack-control sweep)' }, 0)); return; }
  const ux = (k, lang = 'en', params = {}) => Object.entries(params).reduce((s, [p, v]) => s.split('{' + p + '}').join(String(v)), UX[k][lang]);
  const drv = process.env.E2E_DRIVER || (api.tenant && api.tenant.driver) || '0';
  const DAY = schoolDayFrom(pktDate(Date.now()));
  const BASE_ENV = { TEACHER_NUDGES_ENABLED: 'true', LP_QUIZ_OFFER_ENABLED: 'true', LP_QUIZ_OFFER_SEND_HOUR_PKT: '15', LP_QUIZ_OFFER_SEND_MINUTE_PKT: '0', LP_COACHING_ASK_ENABLED: 'false' };
  // "LP_QUIZ_OFFER_INTRO_VIDEO_UR and _EN name films in the bucket": the films are PUT into this run's own file store
  // (local-r2.js; writes never reach the real bucket) and named by their bucket URL — a film the bot cannot download
  // is skipped (whatsapp.service sendVideoFromUrl), as a missing asset is in production.
  const FILM = {};
  if (want('L108', 'L109', 'L110')) {
    const fs = require('fs');
    const port = process.env.LOCAL_R2_PORT || '54600';
    let bucket = process.env.R2_BUCKET_NAME || '';
    if (!bucket) { try { bucket = ((/^R2_BUCKET_NAME=(.+)$/m.exec(fs.readFileSync(path.join(__dirname, '..', 'config', 'local-lane.env'), 'utf8')) || [])[1] || '').trim(); } catch (_) { /* none */ } }
    for (const lang of ['en', 'ur']) {
      const url = 'http://127.0.0.1:' + port + '/' + bucket + '/qa/e2e/lp_quiz_offer_' + lang + '.mp4';
      try { const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: Buffer.from('qa e2e film ' + lang) }); if (r.ok) FILM['LP_QUIZ_OFFER_INTRO_VIDEO_' + lang.toUpperCase()] = url; } catch (_) { /* below */ }
    }
  }
  let k = 0;
  const cleanups = [];
  const [school] = await LS.insert('schools', [{ name: 'E2E Quiz Offer School', region: 'Islamabad', source_system: 'qa_e2e_quiz_offer', is_active: true }]);
  cleanups.push(() => LS.del(`schools?id=eq.${school.id}`));

  /** One teacher, never seen, wrote to the bot an hour before the send (her 24-hour window is open). */
  const teacher = async ({ language = 'en', day = DAY, wrote = false } = {}) => {
    let phone;
    for (;;) { phone = offerPhone(drv, ++k); if (!(await LS.get(`users?select=id&phone_number=eq.${phone}`)).length) break; }
    const [u] = await LS.insert('users', [{ phone_number: phone, name: 'E2E Offer Teacher ' + k, role: 'teacher', school_id: school.id, registration_completed: true,
      registration_state: 'completed', preferred_language: language, language_locked: true, last_message_at: atPkt(day, 14, 0).toISOString() }]);
    cleanups.push(async () => { await LS.del(`niete_lp_downloads?user_id=eq.${u.id}`); await LS.del(`niete_lp_opens?user_id=eq.${u.id}`); await LS.del(`teacher_nudges?user_id=eq.${u.id}`); await LS.del(`coaching_sessions?user_id=eq.${u.id}`); });
    const t = { id: u.id, phone, api: api.as(phone) };
    // `wrote`: she messaged the bot this morning (a real chat session), so the quiz itself may be sent free-form —
    // the document window reads chat_sessions (quiz-delivery _hasOpenMessageWindow), which a tap alone never opens.
    if (wrote) { await t.api.sendWait('/menu'); await t.api.resetFlow(); }
    return t;
  };
  /** The served version a teacher took: the newest version with a slide script, or `version` = 'current' (the
   *  lesson asset served today, seeded a copy of the lesson's earlier script when it has none). */
  const seededSources = [];
  const sourceFor = async (lessonId, { current = false, scriptFrom = null } = {}) => {
    if (!current) {
      const [s] = await LS.get(`niete_lp_asset_sources?lesson_id=eq.${lessonId}&select=asset_id,version_stamp,content_hash&order=ingested_at.desc&limit=1`);
      if (s) return { ...s, seeded: false };
    }
    const [a] = await LS.get(`niete_lp_assets?lesson_id=eq.${lessonId}&asset_kind=eq.lesson&is_current=eq.true&select=id,version_stamp,content_hash`);
    if (!a) throw new Error('no current lesson asset for ' + lessonId);
    const have = await LS.get(`niete_lp_asset_sources?asset_id=eq.${a.id}&select=asset_id`);
    if (!have.length) {
      const [donor] = await LS.get(`niete_lp_asset_sources?lesson_id=eq.${scriptFrom || lessonId}&select=slide_script&order=ingested_at.desc&limit=1`);
      if (!donor) throw new Error('no slide script to copy for ' + lessonId);
      await LS.insert('niete_lp_asset_sources', [{ asset_id: a.id, lesson_id: lessonId, version_stamp: a.version_stamp, content_hash: a.content_hash, slide_script: donor.slide_script, source_url: QA_SOURCE, verified: 'qa' }]);
      seededSources.push(a.id);
      cleanups.push(() => LS.del(`niete_lp_asset_sources?asset_id=eq.${a.id}&source_url=eq.${QA_SOURCE}`));
    }
    return { asset_id: a.id, version_stamp: a.version_stamp, content_hash: a.content_hash, seeded: !have.length, copiedFrom: scriptFrom || lessonId };
  };
  /** An asset of a lesson whose served version has NO slide script (the current one; the seed keeps none for it). */
  const unsourced = async (lessonId) => {
    const [a] = await LS.get(`niete_lp_assets?lesson_id=eq.${lessonId}&asset_kind=eq.lesson&is_current=eq.true&select=id,version_stamp,content_hash`);
    const has = a ? await LS.get(`niete_lp_asset_sources?asset_id=eq.${a.id}&select=asset_id`) : [];
    if (!a || has.length) throw new Error('no unsourced served version for ' + lessonId);
    return { asset_id: a.id, version_stamp: a.version_stamp, content_hash: a.content_hash };
  };
  const parse = (lessonId) => { const m = /^grade_(\d+)_([a-z_]+?)_ch(\d+)_seg(\d+)[a-z]?$/.exec(lessonId) || []; return { grade: m[1] || null, subject: m[2] || null, chapter_number: m[3] ? Number(m[3]) : null, segment_index: m[4] ? Number(m[4]) : null }; };
  const took = async (t, lessonId, { at, src } = {}) => {
    const v = src || await sourceFor(lessonId);
    const [row] = await LS.insert('niete_lp_downloads', [{ user_id: t.id, lesson_id: lessonId, asset_id: v.asset_id, version_stamp: v.version_stamp, content_hash: v.content_hash,
      phone: t.phone, status: 'sent', ...parse(lessonId), correlation_id: QA_CID, created_at: (at || atPkt(DAY, 9, 0)).toISOString() }]);
    return { id: row.id, lesson_id: lessonId, version_stamp: v.version_stamp, seededScript: !!v.seeded };
  };
  const opened = async (t, lessonId, source, at) => {
    const src = await sourceFor(lessonId, { current: true });
    const [row] = await LS.insert('niete_lp_opens', [{ user_id: t.id, plan_kind: 'k5', plan_ref: lessonId, lang: 'en', source, opened_at: (at || atPkt(DAY, 9, 0)).toISOString() }]);
    return { id: row.id, lesson_id: lessonId, source, servedVersion: src.version_stamp, seededScript: src.seeded };
  };
  const clearDay = async (day) => LS.del(`teacher_nudges?kind=eq.lp_quiz_offer&nudge_date=eq.${day}`);
  /** prepare, then the sweep, at hh:mm PKT on `day`; then what reached `t` within `settleMs`. */
  const sweepAt = async (t, { day = DAY, h = 15, m = 5, env = {}, settleMs = 6000, clear = true } = {}) => {
    if (clear) await clearDay(day);
    const ENV = { ...BASE_ENV, ...env, E2E_SWEEP_NOW: atPkt(day, h, m).toISOString() };
    await t.api.freshReset();
    const prep = await SC.sweep('quiz-offer-prepare', ENV);
    const sw = await SC.sweep('teacher-nudges', ENV);
    await sleep(settleMs);
    const got = await t.api.fresh();
    const [row] = await LS.get(`teacher_nudges?user_id=eq.${t.id}&kind=eq.lp_quiz_offer&nudge_date=eq.${day}&select=id,status,choice,quiz_id,context,scheduled_at,sent_at`);
    return { got, row: row || null, prepare: (prep && prep.result) || prep, sweep: (sw && sw.result) || sw };
  };
  const tap = async (t, kind, id, title, settleMs = 6000) => { await t.api.freshReset(); await t.api.tapId(kind, id, title); await sleep(settleMs); return t.api.fresh(); };
  /** The quiz itself arriving: a message carrying a link (the class's quiz link / the message to forward) or its PDF. */
  const waitQuiz = async (t, ms = 180000, already = []) => { const seen = [...already]; if (seen.some((m) => /https?:\/\/\S+/.test(m.txt || '') && !buttonIds(m).length)) return seen; const t0 = Date.now(); while (Date.now() - t0 < ms) { for (const m of await t.api.fresh()) seen.push(m); if (seen.some((m) => /https?:\/\/\S+/.test(m.txt || '') && !buttonIds(m).length)) { await sleep(4000); seen.push(...(await t.api.fresh())); break; } await sleep(3000); } return seen; };
  const brief = (all) => (all || []).map((m) => ({ type: m.type, txt: String(m.txt || '').slice(0, 160), btns: m.btns, header: headerOf(m) ? headerOf(m).type : undefined, footer: footerOf(m) || undefined, video: isVideoMsg(m) || undefined }));
  const rowBrief = (r) => r && { status: r.status, choice: r.choice, quiz_id: r.quiz_id, skip_reason: (r.context || {}).skip_reason, deferred_for: (r.context || {}).deferred_for, message_ids: (r.context || {}).message_ids, classes: Array.isArray((r.context || {}).classes) ? r.context.classes.map((c) => c.key) : (r.context || {}).classes };
  const isOffer = (m) => buttonIds(m).some((id) => /^lpquiz_/.test(id));
  const offerOf = (got) => (Array.isArray(got) ? got : []).find(isOffer);
  // The lesson's name as the build resolved it (lessonOf → catalogTopic), read back from the row's own classes.
  const topicOf = (lessonId, row) => { for (const c of ((row && row.context && Array.isArray(row.context.classes)) ? row.context.classes : [])) for (const l of c.lessons || []) if (l.lesson_id === lessonId) return l.topic || null; return null; };
  const step = async (id, fn) => {
    if (!want(id)) return;
    const s = Date.now();
    try { R(id, ...(await fn()), Date.now() - s); } catch (e) { R(id, 'FAIL', { err: String(e.message || e).slice(0, 240) }, Date.now() - s); }
  };
  const PLANNED_ONLY = (txt) => /planned|پلان/.test(txt) && !/\btaught\b|\brecorded\b|پڑھایا|ریکارڈ/.test(txt);

  try {
    // L100 / L123 / L124 — one lesson, the send hour: the "one" offer with Make the quiz / No thanks; its message id kept;
    // No thanks remembered. One teacher, one sweep.
    if (want('L100', 'L123', 'L124')) try {
      const s0 = Date.now();
      const t = await teacher();
      const lesson = MATHS[0];
      const dl = await took(t, lesson);
      const o = await sweepAt(t);
      const offer = offerOf(o.got);
      const topic = topicOf(lesson, o.row);
      const ids = buttonIds(offer);
      const okOffer = !!offer && (offer.txt || '').includes(ux('lpQuizOfferOne', 'en', { topic, q: 8 }).split('\n')[0])
        && (offer.btns || []).includes('Make the quiz') && (offer.btns || []).includes('No thanks') && PLANNED_ONLY(offer.txt || '');
      const ev = { day: DAY, lesson, topic, download: dl, offer: brief(offer ? [offer] : o.got), row: rowBrief(o.row), prepare: o.prepare, sweep: o.sweep };
      if (want('L100')) R('L100', ...V(okOffer && o.got.filter(isOffer).length === 1, ev), Date.now() - s0);
      if (want('L123')) {
        const mids = (o.row && o.row.context && o.row.context.message_ids) || [];
        R('L123', ...V(!!offer && o.row && o.row.status === 'sent' && Array.isArray(mids) && mids.length > 0 && mids.every((x) => typeof x === 'string' && x.length > 0),
          { row: rowBrief(o.row), offerArrived: !!offer }), 0);
      }
      if (want('L124')) {
        const s1 = Date.now();
        const noId = ids.find((x) => /^lpquiz_no_/.test(x));
        if (!noId) R('L124', 'FAIL', { reason: 'no offer with a No thanks button arrived', ...ev }, 0);
        else {
          const rep = await tap(t, 'button', noId, 'No thanks');
          const [row] = await LS.get(`teacher_nudges?id=eq.${o.row.id}&select=status,choice,quiz_id`);
          const quizzes = await LS.get(`quizzes?teacher_id=eq.${t.id}&select=id`);
          R('L124', ...V(rep.some((m) => (m.txt || '') === ux('lpQuizDeclined')) && row && row.choice === 'no' && !row.quiz_id && quizzes.length === 0,
            { reply: brief(rep), row, quizzesMade: quizzes.length }), Date.now() - s1);
        }
      }
    } catch (e) { for (const id of ['L100', 'L123', 'L124']) if (want(id)) R(id, 'FAIL', { err: String(e.message || e).slice(0, 240) }, 0); }

    // L101 / L102 — a plan read in the teacher app (viewer) / handed to another app (external): the same offer.
    for (const [id, source] of [['L101', 'viewer'], ['L102', 'external']]) {
      await step(id, async () => {
        const t = await teacher();
        const lesson = MATHS[1];
        const op = await opened(t, lesson, source);
        const o = await sweepAt(t);
        const offer = offerOf(o.got);
        const topic = topicOf(lesson, o.row);
        const downloads = await LS.get(`niete_lp_downloads?user_id=eq.${t.id}&select=id`);
        return V(!!offer && (offer.txt || '').includes(ux('lpQuizOfferOne', 'en', { topic, q: 8 }).split('\n')[0]) && (offer.btns || []).includes('Make the quiz')
          && (offer.btns || []).includes('No thanks') && o.got.filter(isOffer).length === 1 && downloads.length === 0,
          { open: op, whatsappDeliveries: downloads.length, offer: brief(o.got), row: rowBrief(o.row), prepare: o.prepare,
            note: op.seededScript ? 'the version the app served today (' + op.servedVersion + ') has no slide script in the lane seed; one was copied from the lesson\'s earlier version (' + QA_SOURCE + ')' : undefined });
      });
    }

    // L104 — the served version has no slide script: no offer, skipped no_quiz_source, counted so by the build.
    await step('L104', async () => {
      const t = await teacher();
      const lesson = 'grade_4_math_ch5_seg1';
      const dl = await took(t, lesson, { src: await unsourced(lesson) });
      const o = await sweepAt(t);
      const skipped = (o.prepare && o.prepare.skipped) || {};
      return V(!offerOf(o.got) && o.row && o.row.status === 'skipped' && (o.row.context || {}).skip_reason === 'no_quiz_source' && (skipped.no_quiz_source || 0) >= 1,
        { download: dl, row: rowBrief(o.row), cohortSkipped: skipped, messages: brief(o.got) });
    });

    // L105 — Islamiyat and Urdu chapters 1–3 are held; Maths and an Urdu story chapter are offered; /quiz lists Maths only.
    await step('L105', async () => {
      const [isl] = await LS.get('niete_lp_assets?lesson_id=like.grade_5_islamiat_ch*&asset_kind=eq.lesson&is_current=eq.true&select=lesson_id,id,version_stamp,content_hash&order=lesson_id&limit=1');
      const [naat] = await LS.get('niete_lp_assets?lesson_id=like.grade_5_urdu_ch2_seg*&asset_kind=eq.lesson&is_current=eq.true&select=lesson_id,id,version_stamp,content_hash&order=lesson_id&limit=1');
      const [story] = await LS.get('niete_lp_assets?lesson_id=like.grade_5_urdu_ch5_seg*&asset_kind=eq.lesson&is_current=eq.true&select=lesson_id&order=lesson_id&limit=1');
      if (!isl || !naat || !story) return ['BLOCKED', { reason: 'the lane seed lacks a current Grade 5 Islamiyat, Urdu chapter 2 or Urdu chapter 5 lesson asset', isl, naat, story }];
      const both = await teacher();
      await took(both, isl.lesson_id, { src: { asset_id: isl.id, version_stamp: isl.version_stamp, content_hash: isl.content_hash } });
      await took(both, MATHS[2]);
      const only = await teacher();
      await took(only, isl.lesson_id, { src: { asset_id: isl.id, version_stamp: isl.version_stamp, content_hash: isl.content_hash } });
      const urdu = await teacher();
      await took(urdu, naat.lesson_id, { src: { asset_id: naat.id, version_stamp: naat.version_stamp, content_hash: naat.content_hash } });
      const storySrc = await sourceFor(story.lesson_id, { current: true, scriptFrom: MATHS[1] });
      await took(urdu, story.lesson_id, { src: storySrc });
      const o = await sweepAt(both);
      await sleep(1000);
      const gotOnly = await only.api.fresh();
      const gotUrdu = await urdu.api.fresh();
      const [rowOnly] = await LS.get(`teacher_nudges?user_id=eq.${only.id}&kind=eq.lp_quiz_offer&nudge_date=eq.${DAY}&select=status,context`);
      const [rowUrdu] = await LS.get(`teacher_nudges?user_id=eq.${urdu.id}&kind=eq.lp_quiz_offer&nudge_date=eq.${DAY}&select=status,context`);
      const offer = offerOf(o.got);
      const mathsTopic = topicOf(MATHS[2], o.row); const storyTopic = topicOf(story.lesson_id, rowUrdu);
      const offeredBoth = ((o.row && o.row.context && Array.isArray(o.row.context.classes)) ? o.row.context.classes : []).flatMap((c) => (c.lessons || []).map((l) => l.lesson_id));
      const ISL = /Islamiyat|Islamiat|اسلامیات/i;
      const offerUrdu = offerOf(gotUrdu);
      const classesUrdu = ((rowUrdu && rowUrdu.context && rowUrdu.context.classes) || []).flatMap((c) => (c.lessons || []).map((l) => l.lesson_id));
      // /quiz for the first teacher: the rows of her quiz Flow (or list), each with its hay (title + description)
      await both.api.resetFlow(); await both.api.freshReset();
      const q = await both.api.sendWait('/quiz');
      let listed = String(q.txt || '');
      const op = await both.api.openFlow('.+');
      if (op.ok) { const pr = await both.api.flowProbe(); listed += '\n' + (pr.items || []).map((i) => [i.id, i.text, i.hay].filter(Boolean).join(' ')).join('\n'); both.api.closeFlow(); }
      else if (q.list && q.list.rows) listed += '\n' + q.list.rows.map((r) => [r.id, r.title, r.description].join(' ')).join('\n');
      const legs = {
        mathsOffered: !!offer && !!mathsTopic && (offer.txt || '').includes(mathsTopic) && !ISL.test(offer.txt || '') && offeredBoth.includes(MATHS[2]) && !offeredBoth.includes(isl.lesson_id),
        islamiyatOnlySkipped: !offerOf(gotOnly) && rowOnly && rowOnly.status === 'skipped' && (rowOnly.context || {}).skip_reason === 'religious_review_pending',
        naatHeldStoryOffered: !!offerUrdu && classesUrdu.includes(story.lesson_id) && !classesUrdu.includes(naat.lesson_id),
        quizListsMathsNotIslamiyat: !!mathsTopic && listed.includes(mathsTopic) && !ISL.test(listed),
      };
      return V(Object.values(legs).every(Boolean), { legs, lessons: { maths: [MATHS[2], mathsTopic], islamiyat: isl.lesson_id, naat: naat.lesson_id, story: [story.lesson_id, storyTopic] }, offeredToFirstTeacher: offeredBoth,
        offer: brief(o.got), islamiyatOnlyRow: rowOnly && { status: rowOnly.status, skip_reason: (rowOnly.context || {}).skip_reason }, urduOffer: brief(gotUrdu), urduOfferedLessons: classesUrdu,
        quizMenu: String(listed).slice(0, 400), storyScript: storySrc.seeded ? 'the Urdu story chapter has no slide script in the lane seed; a maths script was copied onto its served version (' + QA_SOURCE + ') — the offer only asks whether one exists' : 'in the seed' });
    });

    // L107 / L111 / LANG34 — two classes: the list ("Choose a class"), one row per class with its topics, "Not today" last.
    const twoClass = async (language) => {
      const t = await teacher({ language });
      await took(t, MATHS[0]); await took(t, MATHS[2]);
      const o = await sweepAt(t);
      const list = (o.got || []).find((m) => listRows(m).some((r) => /^lpquiz_pick_/.test(r.id)));
      return { t, o, list, rows: list ? listRows(list) : [] };
    };
    await step('L107', async () => {
      const { o, list, rows } = await twoClass('en');
      const classRows = rows.filter((r) => /^lpquiz_pick_/.test(r.id));
      const titled = classRows.every((r) => /^Grade \d · \S/.test(r.title)) && classRows.some((r) => r.title === 'Grade 4 · Mathematics');
      const topics = classRows.every((r) => !!r.description);
      const last = rows[rows.length - 1] || {};
      return V(!!list && (list.btns || []).includes('Choose a class') && classRows.length === 2 && titled && topics && last.title === 'Not today' && /^lpquiz_none_/.test(last.id),
        { list: brief(list ? [list] : o.got), rows, row: rowBrief(o.row), note: 'two maths classes (Grade 4, Grade 5): the lane seed holds slide scripts for maths lessons only, so Grade 5 Maths stands in for the spec\'s Grade 5 Urdu — the rule driven is "two classes → a list"' });
    });
    await step('L111', async () => {
      const { o, list, rows } = await twoClass('ur');
      const body = (list && list.txt) || '';
      const classRows = rows.filter((r) => /^lpquiz_pick_/.test(r.id));
      const all = [body, ...rows.map((r) => r.title + ' ' + (r.description || ''))].join('\n');
      return V(!!list && body.includes('8 سوالوں') && classRows.some((r) => r.title === 'جماعت 4 · ریاضی') && !hasNativeDigits(all),
        { body: body.slice(0, 200), rows, nativeDigits: hasNativeDigits(all), row: rowBrief(o.row) });
    });
    await step('LANG34', async () => {
      const legs = {};
      for (const lang of ['ur', 'en']) {
        const { t, o, list, rows } = await twoClass(lang);
        const classRows = rows.filter((r) => /^lpquiz_pick_/.test(r.id));
        const inLang = (s) => lang === 'ur' ? /[؀-ۿ]/.test(s) : !/[؀-ۿ]/.test(s);
        const pick = classRows.find((r) => /Grade 4|جماعت 4/.test(r.title)) || classRows[0];
        const rep1 = pick ? await tap(t, 'list', pick.id, pick.title) : [];
        const ask = rep1.find((m) => buttonIds(m).some((x) => /^tq_lang_/.test(x)));
        // the quiz is written in English on both legs (the lane's cassette holds that quiz); the confirmation is in
        // the TEACHER's language either way (lpQuizMaking, resolved on her account)
        const langBtn = ask && buttonIds(ask).find((x) => /^tq_lang_en_/.test(x));
        const rep2 = langBtn ? await tap(t, 'button', langBtn, 'English', 4000) : [];
        const making = rep2.find((m) => (m.txt || '').startsWith(ux('lpQuizMaking', lang).slice(0, 25)));
        legs[lang] = { ok: !!list && inLang(list.txt || '') && inLang((list.btns || [])[0] || '') && classRows.length === 2 && classRows.every((r) => inLang(r.title))
            && classRows.every((r) => lang === 'ur' ? /^جماعت \d · ریاضی$/.test(r.title) : /^Grade \d · Mathematics$/.test(r.title)) && !!ask && inLang(ask.txt || '') && !!making,
          list: brief(list ? [list] : o.got), rows, languageAsk: brief(ask ? [ask] : rep1), confirmation: brief(rep2) };
      }
      return V(legs.ur.ok && legs.en.ok, { ...legs, note: 'maths classes: the pick first asks the quiz language (needsLanguageAsk); the "being made" confirmation follows the answer' });
    });

    // LANG33 — the lesson's slide script is gone for the exact version she holds when the quiz is written: the
    // offer is built while a script exists (a copy seeded on the served version), the copy is removed, she says yes
    // and picks the language; the worker's digest step cannot resolve the source and tells her so (tqFailedLpSource).
    await step('LANG33', async () => {
      const legs = {};
      for (const lang of ['ur', 'en']) {
        const t = await teacher({ language: lang });
        const lesson = MATHS[3];
        const src = await sourceFor(lesson, { current: true });
        await took(t, lesson, { src });
        const o = await sweepAt(t);
        const yes = buttonIds(offerOf(o.got)).find((x) => /^lpquiz_yes_/.test(x));
        await LS.del(`niete_lp_asset_sources?asset_id=eq.${src.asset_id}&source_url=eq.${QA_SOURCE}`);
        const rep = yes ? await tap(t, 'button', yes, UX.lpQuizYes[lang]) : [];
        const ask = rep.find((m) => buttonIds(m).some((x) => /^tq_lang_/.test(x)));
        const pick = ask && buttonIds(ask).find((x) => new RegExp('^tq_lang_' + lang + '_').test(x));
        if (pick) { await t.api.freshReset(); await t.api.tapId('button', pick, lang === 'ur' ? 'اردو' : 'English'); }
        const seen = []; const t0 = Date.now(); let fail = null;
        while (pick && !fail && Date.now() - t0 < 90000) { for (const m of await t.api.fresh()) { seen.push(m); if ((m.txt || '').includes(UX.tqFailedLpSource[lang].slice(0, 30))) fail = m; } if (!fail) await sleep(2000); }
        const [q] = await LS.get(`quizzes?teacher_id=eq.${t.id}&select=status,quiz_source,meta->failure_reason,meta->step`);
        legs[lang] = { ok: !!fail && (fail.txt || '') === UX.tqFailedLpSource[lang] && !/recording|transcript|ریکارڈنگ|ٹرانسکرپٹ/i.test(fail.txt || ''),
          offered: !!yes, languageAsked: !!ask, failure: fail && fail.txt, messages: brief(seen), quiz: q, scriptCopiedThenRemoved: src.seeded };
      }
      return V(legs.ur.ok && legs.en.ok, legs);
    });

    // L108 — the film on the first offer, in the teacher's language; none on her next one.
    const noFilm = () => ['BLOCKED', { reason: 'could not PUT the films into the run\'s file store (local-r2, LOCAL_R2_PORT)' }];
    await step('L108', async () => {
      if (!FILM.LP_QUIZ_OFFER_INTRO_VIDEO_EN) return noFilm();
      const t = await teacher();
      await took(t, MATHS[0]);
      const o1 = await sweepAt(t, { env: FILM });
      const first = offerOf(o1.got);
      const hdr = headerOf(first);
      const day2 = nextSchoolDay(DAY);
      await LS.patch(`users?id=eq.${t.id}`, { last_message_at: atPkt(day2, 14, 0).toISOString() });
      await took(t, MATHS[1], { at: atPkt(day2, 9, 0) });
      const o2 = await sweepAt(t, { day: day2, env: FILM });
      const second = offerOf(o2.got);
      const hdr2 = headerOf(second);
      return V(!!first && !!hdr && hdr.type === 'video' && /lp_quiz_offer_en\.mp4/.test((hdr.video || {}).link || '') && (first.btns || []).includes('Make the quiz') && (first.btns || []).includes('No thanks')
          && !!second && !(hdr2 && hdr2.type === 'video') && !o2.got.some(isVideoMsg),
        { first: brief(o1.got), firstHeader: hdr, next: { day: day2, messages: brief(o2.got) } });
    });

    // L109 — two classes with the film: ONE message (video header, the list text + one line per class, caption footer,
    // three buttons); a class button makes that class's quiz as the row did (the language ask on that class's quiz row).
    await step('L109', async () => {
      if (!FILM.LP_QUIZ_OFFER_INTRO_VIDEO_EN) return noFilm();
      const t = await teacher();
      await took(t, MATHS[0]); await took(t, MATHS[2]);
      const o = await sweepAt(t, { env: FILM });
      const offers = o.got.filter((x) => buttonIds(x).some((id) => /^lpquiz_/.test(id)));
      const m = offers[0];
      const ids = buttonIds(m);
      const hdr = headerOf(m);
      const lines = String((m && m.txt) || '').split('\n').filter((l) => /^• Grade \d/.test(l));
      const pick = ids.find((x) => /^lpquiz_pick_/.test(x));
      const rep = pick ? await tap(t, 'button', pick, (m.btns || [])[0]) : [];
      const ask = rep.find((x) => buttonIds(x).some((y) => /^tq_lang_/.test(y)));
      const quizzes = await LS.get(`quizzes?teacher_id=eq.${t.id}&select=id,status,quiz_source,grade,subject,meta->step`);
      const cls = pick && pick.replace(/^lpquiz_pick_[^_]+_/, '');
      return V(offers.length === 1 && o.got.length === 1 && !!hdr && hdr.type === 'video' && ids.length === 3 && ids.filter((x) => /^lpquiz_pick_/.test(x)).length === 2 && /^lpquiz_none_/.test(ids[2])
          && footerOf(m) === ux('lpQuizOfferFilmCaption') && lines.length === 2 && !!ask && quizzes.length === 1 && quizzes[0].status === 'offered',
        { messages: brief(o.got), buttons: m && m.btns, footer: footerOf(m), classLines: lines, tapped: cls, afterTap: brief(rep), quizRow: quizzes });
    });

    // L110 — three classes with the film: the film first, as its own video with a caption, then the list.
    await step('L110', async () => {
      if (!FILM.LP_QUIZ_OFFER_INTRO_VIDEO_EN) return noFilm();
      const t = await teacher();
      await took(t, MATHS[0]); await took(t, MATHS[1]); await took(t, MATHS[2]);
      const o = await sweepAt(t, { env: FILM });
      const iVid = o.got.findIndex(isVideoMsg);
      const iList = o.got.findIndex((m) => listRows(m).length > 0);
      const vid = o.got[iVid];
      return V(iVid >= 0 && iList > iVid && !!vid && (vid.txt || '').trim() === ux('lpQuizOfferFilmCaption') && listRows(o.got[iList]).filter((r) => /^lpquiz_pick_/.test(r.id)).length === 3,
        { messages: brief(o.got), filmAt: iVid, listAt: iList });
    });

    // L112 — coached today: skipped coached_today, no offer.
    await step('L112', async () => {
      const t = await teacher();
      await took(t, MATHS[0]);
      await LS.insert('coaching_sessions', [{ user_id: t.id, status: 'completed', created_at: atPkt(DAY, 11, 0).toISOString(), completed_at: atPkt(DAY, 11, 30).toISOString(), lesson_plan_excerpt: Seed.MARK }]);
      const o = await sweepAt(t);
      return V(!offerOf(o.got) && o.row && o.row.status === 'skipped' && (o.row.context || {}).skip_reason === 'coached_today', { row: rowBrief(o.row), messages: brief(o.got) });
    });

    // L113 — taken at 16:00 PKT: nothing at today's send hour; the next school day's offer names it.
    await step('L113', async () => {
      const t = await teacher();
      const lesson = MATHS[0];
      await took(t, lesson, { at: atPkt(DAY, 16, 0) });
      const today = await sweepAt(t, { h: 16, m: 30 });
      const day2 = nextSchoolDay(DAY);
      await LS.patch(`users?id=eq.${t.id}`, { last_message_at: atPkt(day2, 14, 0).toISOString() });
      const next = await sweepAt(t, { day: day2 });
      const offer = offerOf(next.got);
      const topic = topicOf(lesson, next.row);
      return V(!offerOf(today.got) && !today.row && !!offer && !!topic && (offer.txt || '').includes(topic),
        { takenAt: atPkt(DAY, 16, 0).toISOString(), todayRow: rowBrief(today.row), todayMessages: brief(today.got), nextDay: day2, nextOffer: brief(next.got), nextRow: rowBrief(next.row) });
    });

    // L114 — the only lesson is an assessment segment (_seg995): skipped no_lesson.
    await step('L114', async () => {
      const t = await teacher();
      const [a] = await LS.get('niete_lp_assets?lesson_id=eq.grade_3_math_ch1_seg995&asset_kind=eq.lesson&is_current=eq.true&select=id,version_stamp,content_hash');
      if (!a) return ['BLOCKED', { reason: 'the lane seed has no grade_3_math_ch1_seg995 lesson asset' }];
      await took(t, 'grade_3_math_ch1_seg995', { src: { asset_id: a.id, version_stamp: a.version_stamp, content_hash: a.content_hash } });
      const o = await sweepAt(t);
      return V(!offerOf(o.got) && o.row && o.row.status === 'skipped' && (o.row.context || {}).skip_reason === 'no_lesson', { row: rowBrief(o.row), messages: brief(o.got) });
    });

    // L116 — the lesson already has its quiz from /quiz: no offer names it; a tap on an offer that went before says so.
    await step('L116', async () => {
      const t = await teacher();
      const lesson = MATHS[0];
      const dl = await took(t, lesson);
      // first the offer goes (the quiz is not made yet) …
      const o = await sweepAt(t);
      const offer = offerOf(o.got);
      const yes = buttonIds(offer).find((x) => /^lpquiz_yes_/.test(x));
      // … then she makes the lesson's quiz from /quiz: an lp_v8 quiz whose meta.lessons carries it (lp-lesson-claim)
      const [quiz] = await LS.insert('quizzes', [{ teacher_id: t.id, quiz_source: 'lp_v8', topic: topicOf(lesson, o.row) || 'Lesson', grade: '1', subject: 'maths', status: 'sent', language: 'en',
        meta: { source: 'quiz_menu', lessons: [{ lesson_id: lesson, version_stamp: dl.version_stamp }] }, created_at: atPkt(DAY, 12, 0).toISOString() }]);
      const rep = yes ? await tap(t, 'button', yes, 'Make the quiz') : [];
      const after = await LS.get(`quizzes?teacher_id=eq.${t.id}&select=id`);
      // and the next day's cohort, built after the quiz exists, never names it
      const day2 = nextSchoolDay(DAY);
      await LS.patch(`users?id=eq.${t.id}`, { last_message_at: atPkt(day2, 14, 0).toISOString() });
      await took(t, lesson, { at: atPkt(day2, 9, 0) });
      const o2 = await sweepAt(t, { day: day2 });
      return V(!!yes && rep.some((m) => (m.txt || '') === ux('lpQuizAlreadyHave')) && after.length === 1 && !offerOf(o2.got),
        { firstOffer: brief(offer ? [offer] : o.got), quizFromQuizMenu: quiz.id, tapReply: brief(rep), quizzesAfterTap: after.length,
          nextDayCohort: { row: rowBrief(o2.row), messages: brief(o2.got) }, note: 'a Grade 1 Maths lesson stands in for the spec\'s Grade 4 Urdu: the lane seed has no Urdu slide script' });
    });

    // L117 — Make the quiz on a maths lesson: the language question first (اردو / English), the row offered + awaiting
    // the language; "English" → being made; "English" again → already on its way, no second quiz.
    await step('L117', async () => {
      const t = await teacher({ wrote: true });
      await took(t, 'grade_4_math_ch5_seg3');
      const o = await sweepAt(t);
      const yes = buttonIds(offerOf(o.got)).find((x) => /^lpquiz_yes_/.test(x));
      if (!yes) return ['FAIL', { reason: 'no offer arrived', messages: brief(o.got), row: rowBrief(o.row) }];
      const rep = await tap(t, 'button', yes, 'Make the quiz');
      const ask = rep.find((m) => buttonIds(m).some((x) => /^tq_lang_/.test(x)));
      const making0 = rep.some((m) => (m.txt || '').startsWith(ux('lpQuizMaking').slice(0, 25)));
      const [q0] = await LS.get(`quizzes?teacher_id=eq.${t.id}&select=id,status,quiz_source,meta`);
      const en = ask && buttonIds(ask).find((x) => /^tq_lang_en_/.test(x));
      const rep2 = en ? await tap(t, 'button', en, 'English', 4000) : [];
      const quiz = en ? await waitQuiz(t, 180000, rep2) : [];
      const link = quiz.find((m) => /https?:\/\/\S+/.test(m.txt || ''));
      await t.api.freshReset();
      const rep3 = en ? await tap(t, 'button', en, 'English', 4000) : [];
      const all = await LS.get(`quizzes?teacher_id=eq.${t.id}&select=id,status,language`);
      return V(!!ask && (ask.btns || []).includes('اردو') && (ask.btns || []).includes('English') && !making0 && !!q0 && q0.status === 'offered' && q0.quiz_source === 'lp_v8'
          && !!(q0.meta && q0.meta.awaiting_language) && rep2.some((m) => (m.txt || '').startsWith(ux('lpQuizMaking').slice(0, 25))) && !!link && !/[\u0600-\u06FF]/.test(link.txt || '')
          && rep3.some((m) => /Already on it|already/i.test(m.txt || '')) && all.length === 1 && all[0].language === 'en',
        { languageAsk: brief(ask ? [ask] : rep), quizRowAtAsk: q0 && { status: q0.status, quiz_source: q0.quiz_source, step: q0.meta && q0.meta.step, awaiting_language: q0.meta && q0.meta.awaiting_language },
          afterEnglish: brief(rep2), quizArrived: brief(quiz), afterEnglishAgain: brief(rep3), quizzes: all });
    });

    // L115 — Make the quiz → (English) → being made → the quiz arrives with its link; the row is lp_v8, no coaching
    // session, meta.lessons the served version; Make the quiz again → already on its way, no second quiz.
    await step('L115', async () => {
      const t = await teacher({ wrote: true });
      const dl = await took(t, 'grade_4_math_ch5_seg3');
      const o = await sweepAt(t);
      const yes = buttonIds(offerOf(o.got)).find((x) => /^lpquiz_yes_/.test(x));
      if (!yes) return ['FAIL', { reason: 'no offer arrived', messages: brief(o.got), row: rowBrief(o.row) }];
      const rep = await tap(t, 'button', yes, 'Make the quiz');
      const ask = rep.find((m) => buttonIds(m).some((x) => /^tq_lang_/.test(x)));
      const en = ask && buttonIds(ask).find((x) => /^tq_lang_en_/.test(x));
      const rep2 = en ? await tap(t, 'button', en, 'English', 4000) : [];
      const making = [...rep, ...rep2].some((m) => (m.txt || '').startsWith(ux('lpQuizMaking').slice(0, 25)));
      const quiz = await waitQuiz(t, 180000, rep2);
      const link = quiz.find((m) => /https?:\/\/\S+/.test(m.txt || ''));
      const [q] = await LS.get(`quizzes?teacher_id=eq.${t.id}&select=id,status,quiz_source,coaching_session_id,meta`);
      const lessons = (q && q.meta && q.meta.lessons) || [];
      const again = await tap(t, 'button', yes, 'Make the quiz', 4000);
      const all = await LS.get(`quizzes?teacher_id=eq.${t.id}&select=id`);
      return V(making && !!link && !!q && q.quiz_source === 'lp_v8' && !q.coaching_session_id && lessons.some((l) => l.lesson_id === 'grade_4_math_ch5_seg3' && l.version_stamp === dl.version_stamp)
          && again.some((m) => /Already on it|already/i.test(m.txt || '')) && all.length === 1,
        { asked: brief(ask ? [ask] : rep), beingMade: making, quizArrived: brief(quiz), quizRow: q && { status: q.status, quiz_source: q.quiz_source, coaching_session_id: q.coaching_session_id, lessons },
          servedVersion: dl.version_stamp, makeTheQuizAgain: brief(again), quizzes: all.length });
    });

    // L120 — the offer names Grade 4 Maths ch 5 lesson 3 as its PDF caption does: "Comparing & ordering unlike fractions".
    await step('L120', async () => {
      const t = await teacher();
      await took(t, 'grade_4_math_ch5_seg3');
      const o = await sweepAt(t);
      const offer = offerOf(o.got);
      const txt = (offer && offer.txt) || '';
      return V(txt.includes('“Comparing & ordering unlike fractions”') && !/Discovery|Skill Sharpener|…/.test(txt), { offer: brief(o.got) });
    });

    // L126 — the sweep first runs at 21:30 PKT: the row is built and skipped quiet_hours; nothing is sent.
    await step('L126', async () => {
      const t = await teacher();
      await took(t, MATHS[0]);
      const o = await sweepAt(t, { h: 21, m: 30 });
      return V(!offerOf(o.got) && o.row && o.row.status === 'skipped' && (o.row.context || {}).skip_reason === 'quiet_hours', { row: rowBrief(o.row), messages: brief(o.got), sweepAt: '21:30 PKT ' + DAY });
    });

    // L127 / L128 — a survey question opened at 14:58 PKT (the lp-feedback "Not really" window, lp_feedback_pending:<id>):
    // the offer waits while it is open and goes once it closes; with NUDGE_OPEN_QUESTION_DEFER=off it goes at once.
    const survey = (t) => SC.redis(['SET', 'lp_feedback_pending:' + t.id, JSON.stringify({ lpFeedbackId: '__orphan__', lessonPlanId: 'qa-offer', promptedAt: atPkt(DAY, 14, 58).getTime() }), 'EX', '900']);
    await step('L127', async () => {
      const t = await teacher();
      await took(t, MATHS[0]);
      await survey(t);
      const o1 = await sweepAt(t, { h: 15, m: 1 });
      await SC.redis(['DEL', 'lp_feedback_pending:' + t.id]);   // the question's ten minutes are over
      const o2 = await sweepAt(t, { h: 15, m: 12, clear: false });
      return V(!offerOf(o1.got) && o1.row && o1.row.status === 'pending' && (o1.row.context || {}).deferred_for === 'lp_survey' && !!offerOf(o2.got) && o2.row && o2.row.status === 'sent',
        { whileOpen: { row: rowBrief(o1.row), messages: brief(o1.got), sweep: o1.sweep }, afterClose: { row: rowBrief(o2.row), messages: brief(o2.got), sweep: o2.sweep } });
    });
    await step('L128', async () => {
      const t = await teacher();
      await took(t, MATHS[0]);
      await survey(t);
      const o = await sweepAt(t, { h: 15, m: 1, env: { NUDGE_OPEN_QUESTION_DEFER: 'off' } });
      await SC.redis(['DEL', 'lp_feedback_pending:' + t.id]);
      return V(!!offerOf(o.got) && o.row && o.row.status === 'sent' && !(o.row.context || {}).deferred_for, { row: rowBrief(o.row), messages: brief(o.got), sweep: o.sweep });
    });
  } finally {
    await clearDay(DAY).catch(() => {});
    for (const f of cleanups.reverse()) { try { await f(); } catch (_) {} }
  }
}
module.exports.run = run;

// ── the coaching ask after a lesson plan (lp-coaching-ask.service): L99 on a real delivery, LANG32 per language ──────
// L99: the bot is restarted with TEACHER_NUDGES_ENABLED + LP_COACHING_ASK_ENABLED (lp-v8-delivery books the ask when a
// plan is delivered); a new teacher takes a Grade 1 plan from the LP Flow, the sweep runs at the booked minute, then she
// takes a second plan and the sweep runs again. LANG32: the booking is the coaching tool's own seed-nudge (as coaching
// COA39 does), one teacher per language; the ask, its buttons and the reply to "Record my lesson" are read.
const ASK_NAMES = {
  L99: 'The first lesson plan of the day is followed by one coaching ask, and only the first',
  LANG32: 'The coaching ask after a lesson plan, and its recording instructions, arrive in my language',
};
module.exports.ASK_NAMES = ASK_NAMES;
// A second-person verb that picks the teacher's gender (feminine -ی / masculine -ے forms of the common verbs).
const GENDERED = /(سکتی|سکتے|چاہتی|چاہتے|کرتی|کرتے|چاہیں گی|چاہیں گے|کریں گی|کریں گے|رہی ہیں|رہے ہیں) (ہیں|ہو|ہوں)?/;
module.exports.GENDERED = GENDERED;

async function runAsk({ api, rec, sleep, want }) {
  const ids = Object.keys(ASK_NAMES).filter((id) => want(id));
  if (!ids.length) return;
  const V = (c, ev) => [c ? 'PASS' : 'FAIL', ev];
  const R = (id, ...v) => rec(id, ASK_NAMES[id], ...v);
  const Seed = require(path.join(__dirname, 'niete_lane_seed.cjs'));
  const SC = require(path.join(__dirname, '..', 'engine', 'bin', 'stack-control.cjs'));
  const { UX_STRINGS: UX } = require(path.resolve(__dirname, '..', '..', '..', 'bot/shared/config/ux-strings.js'));
  const LS = Seed.laneClient();
  if (LS.refused) { ids.forEach((id) => R(id, 'BLOCKED', { reason: LS.refused }, 0)); return; }
  if (!SC.runDir()) { ids.forEach((id) => R(id, 'BLOCKED', { reason: 'no RUN_DIR: the sweeps and the bot restart need the mock stack' }, 0)); return; }
  const ASK_ENV = { TEACHER_NUDGES_ENABLED: 'true', LP_COACHING_ASK_ENABLED: 'true', LP_COACHING_ASK_WEEKLY_CAP: '99' };
  const drv = process.env.E2E_DRIVER || (api.tenant && api.tenant.driver) || '0';
  const [school] = await LS.insert('schools', [{ name: 'E2E Coaching Ask School', region: 'Islamabad', source_system: 'qa_e2e_quiz_offer', is_active: true }]);
  let k = 60;
  const teacher = async (language) => {
    let phone;
    for (;;) { phone = offerPhone(drv, ++k); if (!(await LS.get(`users?select=id&phone_number=eq.${phone}`)).length) break; }
    const [u] = await LS.insert('users', [{ phone_number: phone, name: 'E2E Ask Teacher ' + k, role: 'teacher', school_id: school.id, registration_completed: true,
      registration_state: 'completed', preferred_language: language, language_locked: true, last_message_at: new Date().toISOString() }]);
    return { id: u.id, phone, api: api.as(phone) };
  };
  const askRows = (t) => LS.get(`teacher_nudges?user_id=eq.${t.id}&kind=eq.coaching_after_lp&select=id,status,nudge_date,scheduled_at,sent_at,choice,context&order=created_at`);
  const isAsk = (m) => ((m.raw && m.raw.interactive && m.raw.interactive.action && m.raw.interactive.action.buttons) || []).some((b) => /^lpask_yes_/.test((b.reply || {}).id || ''));
  const brief = (all) => (all || []).map((m) => ({ type: m.type, txt: String(m.txt || '').slice(0, 200), btns: m.btns }));
  const sweepAt = async (t, at, settleMs = 6000) => { await t.api.freshReset(); const sw = await SC.sweep('teacher-nudges', { ...ASK_ENV, E2E_SWEEP_NOW: new Date(at).toISOString() }); await sleep(settleMs); return { got: await t.api.fresh(), sweep: (sw && sw.result) || sw }; };
  const tapYes = async (t, row) => { await t.api.freshReset(); await t.api.tapId('button', 'lpask_yes_' + row.id, 'Record my lesson'); await sleep(6000); return t.api.fresh(); };
  const teachers = [];
  try {
    if (want('L99')) {
      const s0 = Date.now();
      const hour = new Date(Date.now() + PKT_MS).getUTCHours();
      if (hour >= 14) R('L99', 'BLOCKED', { reason: 'run at ' + hour + ':xx PKT: the Given is a plan taken before 14:00 PKT, and the delivery time is the bot\'s real clock (a plan taken later books the ask for the next morning)' }, 0);
      else {
        const rb = await SC.restart('bot', ASK_ENV);
        if (!(rb && rb.ok)) R('L99', 'BLOCKED', { reason: 'could not restart the bot with the coaching-ask switches: ' + JSON.stringify(rb).slice(0, 160) }, 0);
        else {
          try {
            const t = await teacher('en'); teachers.push(t);
            const take = async (day) => {
              await t.api.resetFlow(); await t.api.freshReset();
              await t.api.sendWait('/lp');
              const op = await t.api.openFlow('جماعت چنیں|Pick Class|شروع کریں|Start');
              const picks = [];
              if (op.ok) for (const p of ['Grade 1', 'English', 'Ch 1', day]) { const c = await t.api.flowClick(p, { settleMs: 3000 }); picks.push([p, !!c.ok]); if (!c.ok) break; }
              t.api.closeFlow();
              const t0 = Date.now(); let pdf = null; const seen = [];
              while (!pdf && Date.now() - t0 < 120000) { for (const m of await t.api.fresh()) { seen.push(m); if (m.pdf || m.doc) pdf = m; } if (!pdf) await sleep(1500); }
              await sleep(3000); seen.push(...(await t.api.fresh()));
              return { opened: op.ok, picks, pdf: !!pdf, file: pdf && pdf.media && pdf.media.filename, askInline: seen.some(isAsk) };
            };
            const first = await take('Day 1');
            const rows1 = await askRows(t);
            const at1 = rows1[0] ? new Date(Date.parse(rows1[0].scheduled_at) + 60000) : new Date(Date.now() + 11 * 60000);
            const s1 = await sweepAt(t, at1);
            const ask = s1.got.find(isAsk);
            const second = await take('Day 2');
            const rows2 = await askRows(t);
            const s2 = await sweepAt(t, new Date(Date.now() + 30 * 60000));
            R('L99', ...V(first.pdf && !first.askInline && rows1.length === 1 && !!ask && (ask.btns || []).includes('Record my lesson') && (ask.btns || []).includes('Not today')
                && second.pdf && rows2.length === 1 && !s2.got.some(isAsk),
              { firstPlan: first, booked: rows1.map((r) => ({ status: r.status, scheduled_at: r.scheduled_at })), ask: brief(ask ? [ask] : s1.got), sweep: s1.sweep,
                secondPlan: second, rowsAfterSecond: rows2.length, secondSweep: { messages: brief(s2.got), sweep: s2.sweep } }), Date.now() - s0);
          } finally { await SC.restart('bot', {}); }
        }
      }
    }
    if (want('LANG32')) {
      const s0 = Date.now();
      const legs = {};
      for (const lang of ['ur', 'en']) {
        const t = await teacher(lang); teachers.push(t);
        const seed = t.api.db('seed-nudge');
        const s = await sweepAt(t, Date.now() + 15 * 60000);
        const ask = s.got.find(isAsk);
        const [row] = await askRows(t);
        const rep = ask && row ? await tapYes(t, row) : [];
        const instr = rep.find((m) => /20/.test(m.txt || '') && /45/.test(m.txt || ''));
        const bodies = ['lpAskBody', 'lpAskBodyFirstTime'].map((k2) => UX[k2][lang]);
        const okAsk = !!ask && bodies.some((b) => (ask.txt || '').includes(b)) && (ask.btns || []).includes(UX.lpAskYes[lang]) && (ask.btns || []).includes(UX.lpAskNo[lang]);
        const okInstr = !!instr && (instr.txt || '').includes(UX.lpAskYesReply[lang]);
        const gendered = lang === 'ur' ? [ask, instr].filter(Boolean).map((m) => (String(m.txt || '').match(GENDERED) || [null])[0]).filter(Boolean) : [];
        legs[lang] = { ok: okAsk && okInstr && !gendered.length, ask: brief(ask ? [ask] : s.got), instructions: brief(instr ? [instr] : rep), genderedForms: gendered, seeded: (seed && seed.ok) ? 'seed-nudge' : seed, sweep: s.sweep };
        try { await t.api.setUser({ conversation_state: null, conversation_state_expires_at: null }); } catch (_) {}
      }
      R('LANG32', ...V(legs.ur.ok && legs.en.ok, legs), Date.now() - s0);
    }
  } finally {
    for (const t of teachers) { try { await LS.del(`teacher_nudges?user_id=eq.${t.id}`); await LS.del(`niete_lp_downloads?user_id=eq.${t.id}`); } catch (_) {} }
    await LS.del(`schools?id=eq.${school.id}`).catch(() => {});
  }
}
module.exports.runAsk = runAsk;
