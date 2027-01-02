'use strict';
/* niete_coaching_signals.cjs — coaching scenarios judged on what the mock Graph API saw: reactions, typing indicators,
 * button ids, captions, refused sends (bd-kbo9h0.31.22). Driven from coaching.cjs:
 *
 *   COA22               the same recording again, its report made 8 days ago: "heard before" and the old report back
 *   COA63 COA64 COA65   the photo step: a burst of two, the third photo, "Add another" and a held photo get 📸
 *   COA68               the confirmation-gate sweep goes ahead with an unconfirmed recording (Urdu notice, no Step 1/5)
 *   COA69               a session left at the reflective step 12+ hours is auto-completed; the caption says so
 *   COA70               the report job run a second time for one session sends no piece twice (report-job.js)
 *   COA71               the first AI-coaching chip tap sends the intro film with its line as the caption, once
 *   COA72 COA73         the report survey: Accurate → 🙏 (refused 🙏 → text); Not accurate → reason → 🙏
 *   COA74 COA75         a pasted plan: typing at once, Step 2/5 next; after a 👎 reason it is a plan, not a reason
 *   COA76               each commitment-card answer gets its own reaction (refused → its text)
 *   COA154              a week after the report, one night of the clean-up: recording, picture and words gone, scores kept
 *   COA155              a visit asked for, and a dispute, keep the lesson 30 days and no longer, though nobody closed them
 *
 * Every session is a real pipeline on the run's own stack: the lane fixture recording, the product's buttons (their
 * ids read off the raw send), the run's local database read through niete_lane_seed.laneClient (writes only there).
 * The reflection answer is the one coaching-ext sends, so the vendor answers replay from the cassette library.
 * Pure judges are exported for test_niete_coaching_signals.js.
 */
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { promisify } = require('util');
const run = promisify(execFile);
const Seed = require(path.join(__dirname, 'niete_lane_seed.cjs'));

const MEDIA = path.resolve(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'media');
const FX = { classroom: path.join(MEDIA, 'hameeda_16min.m4a'), photo: path.join(MEDIA, 'textbook_page.png'),
  board: path.join(MEDIA, 'board_fractions.png') };
const REFLECT_ANSWER = 'I think the pacing worked well, and next time I would give the quieter students more time to answer.';
const PASTE_PLAN = 'Lesson Plan: Grade 5 Maths — Equivalent Fractions (40 minutes)\nObjectives: students identify equivalent fractions with strips and a number line.\n'
  + 'Warm-up (5 min): recall halves and quarters with paper strips.\nMain activity (25 min): pairs fold strips into 2, 4 and 8 parts and record fractions equal to 1/2.\n'
  + 'Assessment (10 min): exit ticket — write two fractions equal to 3/4.';
const REASON = 'The scores felt too low for how the lesson went.';
// The spec's own words (coaching.feature): the fallback text when the reaction cannot be sent.
const SPEC = {
  surveyYesText: 'Thank you.',  // coachingSurveyThanks.en (bd-v0toag.79)
  card: { yes: ['✅', 'Noted — we will look for it in your next lesson. Good luck!'],
          later: ['👌', 'No problem — it will be here whenever you are ready.'],
          no: ['🙏', 'Thanks for telling us — we will suggest something different next time.'] },
  filmCaption: 'تین منٹ میں دیکھیں NIETE ڈیجیٹل کوچ کیا کرتا ہے',
  chip: 'AI coaching · اے آئی کوچنگ',
};
const V = (c, ev) => [c ? 'PASS' : 'FAIL', ev];
const B = (reason, extra = {}) => ['BLOCKED', { reason, ...extra }];
const short = (s, n = 200) => String(s == null ? '' : s).replace(/\s+/g, ' ').slice(0, n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── pure judges (exported, unit-tested) ──────────────────────────────────────────────────────────────────────────
/** The reply buttons on an outbox item, as sent: [{id, title}]. */
function buttonsOf(it) {
  const ia = it && it.raw && it.raw.interactive;
  return ia && ia.type === 'button' ? ((ia.action && ia.action.buttons) || []).map((b) => ({ id: b.reply && b.reply.id, title: b.reply && b.reply.title })) : [];
}
/** The newest item carrying a button whose id matches `rx`. */
function findButton(items, rx) {
  for (const it of [...items].reverse()) { const b = buttonsOf(it).find((x) => rx.test(String(x.id || ''))); if (b) return { item: it, id: b.id, title: b.title }; }
  return null;
}
/** A message the bot sends on its own clock, not as an answer to a tap: the transcript quiz offer (an answered survey
 *  brings it forward, transcript-quiz-offer triggerEarly) and the video clip card. */
const isUnprompted = (it) => /quiz for your (class|students)|make a quiz|کوئز/i.test(String((it && it.txt) || ''));
/** A tap's acknowledgement: `emoji` reacted ON the tap, no typing on the tap before it, no reply message. */
function judgeAck({ sigs, messageId, emoji, replies }) {
  const on = (sigs || []).filter((s) => s.message_id === messageId);
  // Every inbound message first gets the webhook's receipt 👍 (whatsapp-bot.js); an acknowledgement REPLACES it, and
  // WhatsApp shows the last reaction on a message — so the last one is the one judged.
  const all = on.filter((s) => s.kind === 'reaction');
  const reaction = all.length ? all[all.length - 1] : null;
  const typing = on.filter((s) => s.kind === 'typing' && (!reaction || s.n < reaction.n));
  const msgs = (replies || []).filter((r) => !isUnprompted(r));
  return { ok: !!reaction && reaction.emoji === emoji && typing.length === 0 && msgs.length === 0,
    reaction: reaction ? reaction.emoji : null, reactions: all.map((x) => x.emoji), typingFirst: typing.length > 0, replies: msgs.map((r) => short(r.txt, 120)),
    unprompted: (replies || []).filter(isUnprompted).map((r) => short(r.txt, 80)) };
}
/** The reflective question: the first voice note, or text question, after "Step 3/5". */
function reflectiveOf(items) {
  const i3 = items.findIndex((r) => /Step 3\/5|مرحلہ\s*⁦?3\/5/.test(String(r.txt || '')));
  if (i3 < 0) return null;
  return items.slice(i3 + 1).find((r) => r.type === 'audio' || (/\?/.test(String(r.txt || '')) && !/Step \d\/5/.test(String(r.txt || '')))) || null;
}
/** The auto-complete lines on a report caption (reportCaption_autoCompleted*, en/ur). */
const autoCompleteLines = (caption) => String(caption || '').split('\n')
  .filter((l) => /wasn't finished, so this report is based on your classroom audio|مکمل نہیں ہو(ئی|ا تھا)، اس لیے یہ رپورٹ آپ کی کلاس کی آڈیو/.test(l));

// ── the driver ───────────────────────────────────────────────────────────────────────────────────────────────────
async function runSignals({ api, sleep: _sleep, want }) {
  const out = new Map();
  const ALL = ['COA22', 'COA63', 'COA64', 'COA65', 'COA68', 'COA69', 'COA70', 'COA71', 'COA72', 'COA73', 'COA74', 'COA75', 'COA76', 'COA154', 'COA155'];
  if (!ALL.some((id) => want(id))) return out;
  const SC = require(path.join(__dirname, '..', 'engine', 'bin', 'stack-control.cjs'));
  const set = (id, verdict, ev, t0) => out.set(id, [verdict, ev, { t1: Date.now(), ms: t0 ? Date.now() - t0 : 0 }]);
  const LS = Seed.laneClient();
  if (LS.refused || !SC.runDir()) { for (const id of ALL) set(id, ...B(LS.refused || 'no RUN_DIR: these scenarios read the run\'s own stack')); return out; }
  const driver = String(api.driver || process.env.E2E_DRIVER || '');
  const base = String(process.env.E2E_MOCK_URL || 'http://127.0.0.1:4010').replace(/\/+$/, '');
  const getJ = async (p) => (await fetch(base + p)).json();
  const postJ = async (p, body) => (await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const digits = (x) => String(x || '').replace(/\D/g, '');
  const outSeq = async () => (await getJ('/outbox?after=999999999')).last;
  const sigSeq = async () => (await getJ('/signals?after=999999999')).last;
  const outAfter = async (after) => ((await getJ('/outbox?after=' + after)).items || []).filter((i) => digits(i.to) === digits(driver));
  const sigsAfter = async (after) => (await getJ('/signals?after=' + after)).items || [];
  const inj = async (body) => { const j = await postJ('/inject', { from: driver, ...body }); if (!j.ok) throw new Error('inject failed: ' + short(JSON.stringify(j), 160)); return j; };
  const waitFor = async (after, pred, capMs = 90000) => {
    const t0 = Date.now(); let items = [];
    while (Date.now() - t0 < capMs) { items = await outAfter(after); const hit = items.find(pred); if (hit) return { hit, items }; await sleep(700); }
    return { hit: null, items };
  };
  const settle = async (after, quietMs = 5000, capMs = 30000) => {
    const t0 = Date.now(); let n = -1; let quietSince = Date.now(); let items = [];
    while (Date.now() - t0 < capMs) { items = await outAfter(after); if (items.length !== n) { n = items.length; quietSince = Date.now(); } if (Date.now() - quietSince >= quietMs) break; await sleep(600); }
    return items;
  };
  /** Tap the button whose id matches `rx` on the newest card that carries it; cursors taken just before. */
  const tapBtn = async (items, rx) => {
    const b = findButton(items, rx); if (!b) return { ok: false, err: 'no button ' + rx };
    const s0 = await outSeq(); const g0 = await sigSeq();
    const j = await inj({ kind: 'button', id: b.id, title: b.title });
    return { ok: true, messageId: j.messageId, s0, g0, id: b.id, title: b.title };
  };
  const ack = async (t, emoji, quietMs = 5000) => {
    const replies = await settle(t.s0, quietMs, 25000);
    return judgeAck({ sigs: await sigsAfter(t.g0), messageId: t.messageId, emoji, replies });
  };
  const refuseReaction = (emoji) => postJ('/refuse', { kind: 'reaction', to: driver, emoji, times: 1 });
  const clearRefusals = () => postJ('/refuse', { clear: true }).catch(() => null);

  const me = ((await LS.get(`users?phone_number=eq.${driver}&select=id,name,preferred_language`)) || [])[0];
  if (!me) { for (const id of ALL) set(id, ...B('the driver has no users row on the run\'s database')); return out; }
  const uid = me.id;
  const sess = async (id) => ((await LS.get(`coaching_sessions?id=eq.${id}&select=id,status,has_lesson_plan,lesson_plan_link_method,prioritized_action,conversation_state,classroom_photos,created_at`)) || [])[0] || null;
  const latestSession = async () => ((await LS.get(`coaching_sessions?user_id=eq.${uid}&observation_type=is.null&order=created_at.desc&limit=1&select=id,status`)) || [])[0] || null;
  // A clean driver for one pipeline: her finished sessions out of every prompt and both audio-hash lookups, anything
  // in flight cancelled, no open wait, an idle conversation (the stale sweep skips a teacher it sees as busy).
  const isolate = async () => {
    await LS.patch(`coaching_sessions?user_id=eq.${uid}&observation_type=is.null&status=eq.completed`, { status: 'archived' });
    await LS.patch(`coaching_sessions?user_id=eq.${uid}&observation_type=is.null&status=not.in.(archived,cancelled,abandoned,failed)`, { status: 'cancelled' });
    await LS.patch(`coaching_sessions?user_id=eq.${uid}&observation_type=is.null`, { audio_hash: null, prioritized_action: null });
    await clearRefusals();
    await api.resetFlow();
    try { api.resetConversation(); } catch (_) { /* the run goes on; a busy teacher shows up as a skipped sweep */ }
  };
  const cancel = async (id) => { if (id) await LS.patch(`coaching_sessions?id=eq.${id}`, { status: 'cancelled' }).catch(() => null); };

  /** Upload the fixture recording and stop at the "Yes, Analyze" card. */
  const upload = async () => {
    const s0 = await outSeq();
    await inj({ kind: 'document', path: FX.classroom, mime: 'audio/mp4' });
    const w = await waitFor(s0, (it) => !!findButton([it], /^(confirm_classroom_audio|classroom_audio_yes|coaching_confirm|.*analy[sz]e)/i) || /Yes,? Analyze|تجزیہ کریں/i.test(buttonsOf(it).map((b) => b.title).join('|')), 60000);
    return { s0, card: w.hit, items: w.items };
  };
  const tapTitle = async (items, rx) => {
    const it = [...items].reverse().find((x) => buttonsOf(x).some((b) => rx.test(b.title)));
    if (!it) return { ok: false, err: 'no button titled ' + rx };
    const b = buttonsOf(it).find((x) => rx.test(x.title));
    const s0 = await outSeq(); const g0 = await sigSeq();
    const j = await inj({ kind: 'button', id: b.id, title: b.title });
    return { ok: true, messageId: j.messageId, s0, g0, id: b.id, title: b.title };
  };
  /** One whole pipeline to the commitment card: photo step "No", the plan step "No" (or a pasted plan), the reflective
   *  question answered with the cassette's reflection. Stops early at the reflective question when reflect:false. */
  async function pipeline({ lp = 'no', reflect = true, language = 'en' } = {}) {
    const ev = { lp };
    const up = await upload();
    if (!up.card) return { ok: false, err: 'no "Yes, Analyze" card after the upload', seen: up.items.map((i) => short(i.txt, 80)) };
    const yes = await tapTitle([up.card], /Yes,? Analyze|تجزیہ کریں/i);
    ev.sessionId = (await latestSession() || {}).id;
    const ph = await waitFor(yes.s0, (it) => buttonsOf(it).some((b) => /^photo_no_/.test(b.id)), 60000);
    if (!ph.hit) return { ok: false, err: 'no photo question', ...ev, seen: ph.items.map((i) => short(i.txt, 80)) };
    const no = await tapBtn([ph.hit], /^photo_no_/);
    const lpq = await waitFor(no.s0, (it) => /lesson plan for this class|link a recent lesson plan|سبق کا منصوبہ/i.test(String(it.txt || '')), 60000);
    if (!lpq.hit) return { ok: false, err: 'no lesson-plan question', ...ev, seen: lpq.items.map((i) => short(i.txt, 80)) };
    let after;
    if (lp === 'no') { const t = await tapTitle([lpq.hit], /^(No|نہیں)$/); after = t.s0; }
    else {
      const t = await tapTitle([lpq.hit], /^(Yes|ہاں|جی ہاں)$/);
      const ask = await waitFor(t.s0, (it) => /paste it here|Send your lesson plan|منصوبہ .*بھیجیں|لکھ کر/i.test(String(it.txt || '')), 30000);
      ev.lpAsk = ask.hit ? short(ask.hit.txt, 120) : null;
      const s0 = await outSeq(); const g0 = await sigSeq();
      const j = await inj({ kind: 'text', text: PASTE_PLAN });
      ev.paste = { messageId: j.messageId, s0, g0 };
      after = s0;
    }
    const q = await (async () => { const t0 = Date.now(); let items = []; while (Date.now() - t0 < 120000) { items = await outAfter(up.s0); const r = reflectiveOf(items); if (r) return { r, items }; await sleep(800); } return { r: null, items }; })();
    ev.reflective = q.r ? { seq: q.r.seq, type: q.r.type, txt: short(q.r.txt, 120) } : null;
    if (!q.r) return { ok: false, err: 'no reflective question after Step 3/5', ...ev, seen: q.items.map((i) => short(i.txt, 60)) };
    if (!reflect) return { ok: true, ...ev, s0: up.s0, items: q.items };
    const s1 = await outSeq();
    await inj({ kind: 'text', text: REFLECT_ANSWER });
    const c = await waitFor(s1, (it) => !!findButton([it], /^card_(yes|later|no)_/), 150000);
    const items = await settle(up.s0, 3000, 15000);
    return { ok: !!c.hit, err: c.hit ? null : 'no commitment card after the reflection', ...ev, s0: up.s0, items,
      survey: findButton(items, /^coaching_fb_yes_/), card: c.hit };
  }
  const guard = async (ids, fn) => {
    if (!ids.some((id) => want(id))) return;
    const t0 = Date.now();
    try { await fn(t0); }
    catch (e) { for (const id of ids) if (!out.has(id)) set(id, ...B('threw: ' + short(e && e.message, 240), { stack: short(e && e.stack, 300) }), t0); }
    finally { await clearRefusals(); }
  };
  const metrics = async (sid) => ((await LS.get(`coaching_quality_metrics?coaching_session_id=eq.${sid}&select=user_satisfaction_rating,user_feedback`)) || [])[0] || null;
  // The product's own /language picker: the bot reads her language through its cache, so a bare DB write is not seen
  // until the cache expires (8 Dec: the first-use film went out in English to an account set to Urdu in the DB).
  const setLang = async (lang) => {
    try {
      const r = await api.sendWait('/language', 60000);
      const opener = (r.btns || []).find((b) => /Languages|زبانیں/.test(b)) || 'Languages';
      const list = await api.openList(opener);
      const row = ((list && list.rows) || []).find((x) => (lang === 'ur' ? /اردو|Urdu/ : /English|انگریزی/).test(x));
      if (row) await api.pickRowAndWait(row, 60000);
    } catch (_) { /* the DB write below still lands; the evidence shows the language used */ }
    await api.setUser({ preferred_language: lang, language_locked: false });
    await api.resetFlow();
  };

  // ══ COA63 / COA64 / COA65 — the photo step ══════════════════════════════════════════════════════════════════════
  await guard(['COA63', 'COA64', 'COA65'], async (t0) => {
    const ev63 = {}; const ev64 = {}; const ev65 = {};
    // A — two photos at once, "Add another", the third photo
    await isolate();
    let up = await upload();
    if (!up.card) throw new Error('no "Yes, Analyze" card after the upload');
    let y = await tapTitle([up.card], /Yes,? Analyze|تجزیہ کریں/i);
    let sidA = (await latestSession() || {}).id;
    let ph = await waitFor(y.s0, (it) => buttonsOf(it).some((b) => /^photo_yes_/.test(b.id)), 60000);
    if (!ph.hit) throw new Error('no photo question in session A');
    const py = await tapBtn([ph.hit], /^photo_yes_/);
    await settle(py.s0, 2500, 8000);
    const sB = await outSeq();
    await Promise.all([inj({ kind: 'image', path: FX.photo, mime: 'image/png' }), inj({ kind: 'image', path: FX.board, mime: 'image/png' })]);
    const burst = await settle(sB, 9000, 40000);
    const prompts = burst.filter((i) => /photos? received|تصاویر موصول|تصویر .*موصول/.test(String(i.txt || '')));
    ev63.burst = prompts.map((i) => ({ txt: short(i.txt, 140), btns: buttonsOf(i).map((b) => b.title) }));
    const two = prompts.length === 1 && String(prompts[0].txt).trim() === '📸 2 of 3 photos received. Would you like to add another photo?'
      && buttonsOf(prompts[0]).map((b) => b.title).join('|') === 'Add another|Done';
    // COA65 (1) — "Add another" → 📸 on the tap, no "Send the next classroom photo" text, no typing before the 📸
    const aa = prompts.length ? await tapBtn(prompts, /^photo_(add|another|more)/) : { ok: false };
    if (!aa.ok) {
      const b = prompts.length ? buttonsOf(prompts[prompts.length - 1]).find((x) => /Add another/.test(x.title)) : null;
      if (b) { const s0 = await outSeq(); const g0 = await sigSeq(); const j = await inj({ kind: 'button', id: b.id, title: b.title }); Object.assign(aa, { ok: true, messageId: j.messageId, s0, g0, id: b.id }); }
    }
    if (aa.ok) { const a = await ack(aa, '📸'); ev65.addAnother = { tap: aa.id, ...a, nextPhotoText: a.replies.some((x) => /Send the next classroom photo/.test(x)) }; }
    else ev65.addAnother = { err: 'no "Add another" button on the burst prompt' };
    // COA64 — the third photo: ONE message, the lesson-plan question opening with "📸 Photo 3 received. Maximum reached."
    const s3 = await outSeq();
    await inj({ kind: 'image', path: FX.photo, mime: 'image/png' });
    const third = await settle(s3, 7000, 40000);
    const lpQ = third.filter((i) => /lesson plan/i.test(String(i.txt || '')));
    const maxAlone = third.filter((i) => /Maximum reached/.test(String(i.txt || '')) && !/lesson plan/i.test(String(i.txt || '')));
    Object.assign(ev64, { messages: third.map((i) => short(i.txt, 160)), lessonPlanQuestions: lpQ.length, separateMaximumTexts: maxAlone.length });
    const s64 = await sess(sidA);
    ev64.photosKept = ((s64 && (s64.classroom_photos || (s64.conversation_state || {}).classroom_photos)) || []).length;
    set('COA64', ...V(third.length === 1 && lpQ.length === 1 && String(lpQ[0].txt).startsWith('📸 Photo 3 received. Maximum reached.') && maxAlone.length === 0, ev64), t0);
    await cancel(sidA);
    // B — one photo on its own: "📸 Photo 1 of 3 received. Would you like to add another photo?"
    await isolate();
    up = await upload();
    if (!up.card) throw new Error('no "Yes, Analyze" card after the upload (session B)');
    y = await tapTitle([up.card], /Yes,? Analyze|تجزیہ کریں/i);
    const sidB = (await latestSession() || {}).id;
    ph = await waitFor(y.s0, (it) => buttonsOf(it).some((b) => /^photo_yes_/.test(b.id)), 60000);
    if (ph.hit) {
      const p2 = await tapBtn([ph.hit], /^photo_yes_/); await settle(p2.s0, 2500, 8000);
      const s1 = await outSeq(); await inj({ kind: 'image', path: FX.photo, mime: 'image/png' });
      const one = (await settle(s1, 9000, 40000)).filter((i) => /received/.test(String(i.txt || '')));
      ev63.single = one.map((i) => short(i.txt, 140));
      set('COA63', ...V(two && one.length === 1 && String(one[0].txt).trim() === '📸 Photo 1 of 3 received. Would you like to add another photo?', ev63), t0);
    } else set('COA63', ...B('no photo question in session B (the single-photo half)', ev63), t0);
    await cancel(sidB);
    // C — a photo sent while the recording is still being processed (before the photo step): held, 📸 on the photo
    await isolate();
    up = await upload();
    if (!up.card) throw new Error('no "Yes, Analyze" card after the upload (session C)');
    const sidC = (await latestSession() || {}).id;
    const yc = await tapTitle([up.card], /Yes,? Analyze|تجزیہ کریں/i);
    const statusAtPhoto = (await sess(sidC) || {}).status;
    const g0 = await sigSeq(); const sp = await outSeq();
    const pj = await inj({ kind: 'image', path: FX.board, mime: 'image/png' });
    const held = await settle(sp, 6000, 25000);
    const hs = await sigsAfter(g0);
    const botLog = (() => { try { return fs.readFileSync(path.join(SC.runDir(), 'bot.log'), 'utf8'); } catch (_) { return ''; } })();
    const modeHold = /Classroom photo attached[\s\S]{0,400}?"mode":"hold"|Classroom photo held during processing/.test(botLog.slice(-400000));
    const hj = judgeAck({ sigs: hs, messageId: pj.messageId, emoji: '📸', replies: held.filter((i) => /Got your classroom photo|تصویر موصول ہو گئی/.test(String(i.txt || ''))) });
    ev65.heldPhoto = { statusWhenSent: statusAtPhoto, held: modeHold, reaction: hj.reaction, typingFirst: hj.typingFirst, gotYourPhotoText: hj.replies, after: held.map((i) => short(i.txt, 80)) };
    void yc;
    if (!modeHold) set('COA65', ...B('the photo was not taken on the hold path (it reached the photo step instead), so "a photo sent while my recording is still being transcribed" did not happen on this run', ev65), t0);
    else set('COA65', ...V(!!(ev65.addAnother && ev65.addAnother.ok && !ev65.addAnother.nextPhotoText) && hj.ok, ev65), t0);
    await cancel(sidC);
  });

  // ══ COA71 — the first AI-coaching chip tap: the film, captioned, once ═══════════════════════════════════════════
  await guard(['COA71'], async (t0) => {
    await isolate();
    await setLang('ur');
    try {
      await LS.del(`user_feature_first_use?user_id=eq.${uid}&feature=eq.ai_coaching`);
      const s0 = await outSeq();
      await inj({ kind: 'text', text: SPEC.chip });
      const first = await settle(s0, 5000, 40000);
      const iv = first.findIndex((i) => i.type === 'video');
      const before = iv > 0 ? first.slice(0, iv) : [];
      await api.resetFlow();
      const s1 = await outSeq();
      await inj({ kind: 'text', text: SPEC.chip });
      const second = await settle(s1, 5000, 40000);
      const row = ((await LS.get(`user_feature_first_use?user_id=eq.${uid}&feature=eq.ai_coaching&select=feature`)) || []);
      const cap = iv >= 0 ? String(first[iv].txt || '') : '';
      set('COA71', ...V(iv === 0 && cap.startsWith(SPEC.filmCaption) && before.length === 0 && !second.some((i) => i.type === 'video') && row.length === 1,
        { first: first.map((i) => ({ type: i.type, txt: short(i.txt, 120) })), filmCaption: short(cap, 160), textsBeforeFilm: before.length,
          second: second.map((i) => ({ type: i.type, txt: short(i.txt, 80) })), firstUseRow: row.length }), t0);
    } finally { await setLang('en'); await api.resetFlow(); }
  });

  // ══ COA68 — the confirmation-gate sweep goes ahead: ONE Urdu notice, no Step 1/5 ═════════════════════════════════
  await guard(['COA68'], async (t0) => {
    await isolate();
    await setLang('ur');
    let sid = null;
    try {
      const up = await upload();
      if (!up.card) throw new Error('no confirmation card after the upload');
      sid = (await latestSession() || {}).id;
      const at = new Date(Date.now() - 31 * 60000).toISOString();
      await LS.patch(`coaching_sessions?id=eq.${sid}`, { created_at: at, updated_at: at });
      try { api.resetConversation(); } catch (_) {}
      const s0 = await outSeq();
      const sw = await SC.sweep('stale');
      const got = await settle(s0, 8000, 60000);
      const notices = got.filter((i) => /تجزیہ شروع کر دیا گیا ہے/.test(String(i.txt || '')));
      const step1 = got.filter((i) => /Step 1\/5|مرحلہ\s*⁦?1\/5/.test(String(i.txt || '')));
      const s = await sess(sid);
      set('COA68', ...V(notices.length === 1 && /15 منٹ/.test(notices[0].txt) && step1.length === 0 && !/[A-Za-z]{4,}/.test(String(notices[0].txt).replace(/E2E|Driver/g, '')),
        { notice: notices.map((i) => short(i.txt, 220)), step1Texts: step1.length, after: got.map((i) => short(i.txt, 80)), status: s && s.status,
          sweep: (sw && sw.result) || sw }), t0);
    } finally { await cancel(sid); await setLang('en'); await api.resetFlow(); }
  });

  // ══ COA72 / COA76 (+ COA70) — session P1: Accurate → 🙏; "Yes, I'll try!" → ✅; the report job run again ═══════════
  const cardRes = {};
  const tapCard = async (p, which, refused) => {
    if (refused) await refuseReaction(SPEC.card[which][0]);
    const t = await tapBtn([p.card], new RegExp('^card_' + which + '_'));
    if (!t.ok) return { err: t.err };
    const replies = await settle(t.s0, 5000, 25000);
    const sigs = await sigsAfter(t.g0);
    const s = await sess(p.sessionId);
    const answered = s && s.prioritized_action && s.prioritized_action.teacher_response;
    const [emoji, text] = SPEC.card[which];
    if (!refused) { const a = judgeAck({ sigs, messageId: t.messageId, emoji, replies }); return { ok: a.ok && answered === which, recorded: answered, ...a }; }
    const msgs = replies.filter((r) => !isUnprompted(r)).map((r) => String(r.txt || '').trim());
    return { ok: msgs.length === 1 && msgs[0] === text && answered === which && !sigs.some((g) => g.kind === 'reaction' && g.message_id === t.messageId && g.emoji === emoji),
      refusedReaction: true, recorded: answered, sent: msgs, expected: text };
  };
  const tapSurvey = async (p, which, refused) => {
    if (refused) await refuseReaction('🙏');
    const t = await tapBtn(p.items, new RegExp('^coaching_fb_' + which + '_'));
    if (!t.ok) return { err: t.err };
    const replies = await settle(t.s0, 5000, 25000);
    const sigs = await sigsAfter(t.g0);
    return { t, replies, sigs };
  };
  let p1 = null;
  await guard(['COA72', 'COA76', 'COA70'], async (t0) => {
    await isolate();
    p1 = await pipeline();
    if (!p1.ok) { for (const id of ['COA72', 'COA76', 'COA70']) set(id, ...B('session P1 did not reach the commitment card: ' + p1.err, { p1 }), t0); p1 = null; return; }
    if (!p1.survey) { set('COA72', ...B('no "What do you think of this report?" survey on session P1 (v10 groups C/D answer on the report page)', { rows: p1.items.map((i) => short(i.txt, 60)) }), t0); }
    else {
      const s = await tapSurvey(p1, 'yes', false);
      const a = judgeAck({ sigs: s.sigs, messageId: s.t.messageId, emoji: '🙏', replies: s.replies });
      const m = await metrics(p1.sessionId);
      cardRes.surveyYes = { ...a, recorded: m && m.user_satisfaction_rating, survey: short(p1.survey.item.txt, 80), buttons: buttonsOf(p1.survey.item).map((b) => b.title) };
    }
    cardRes.yes = await tapCard(p1, 'yes', false);
    // COA70 — the same report job a second time for P1: no piece goes again
    const reflectiveAsked = p1.items.filter((i, k) => reflectiveOf(p1.items.slice(0, k + 1)) === i).length;
    const s0 = await outSeq();
    const src = path.join(SC.runDir(), 'src');
    const rj = await run('node', [path.join(src, 'bot', 'scripts', 'e2e', 'report-job.js'), p1.sessionId], { cwd: src, encoding: 'utf8', timeout: 600000, maxBuffer: 64 * 1024 * 1024 })
      .then((r) => ({ ok: /"reportJob":true,"ok":true/.test(r.stdout) })).catch((e) => ({ ok: false, err: short((e.stderr || '') + e.message, 200) }));
    const again = await settle(s0, 6000, 30000);
    const pieces = { image: again.filter((i) => i.type === 'image' || i.type === 'document').length, voice: again.filter((i) => i.type === 'audio').length,
      commitment: again.filter((i) => !!findButton([i], /^card_/)).length, survey: again.filter((i) => !!findButton([i], /^coaching_fb_/)).length };
    const firstRun = { image: p1.items.filter((i) => i.type === 'image' || i.type === 'document').length, voiceAfterReport: null,
      commitment: p1.items.filter((i) => !!findButton([i], /^card_/)).length, reflectiveQuestions: reflectiveAsked };
    set('COA70', ...(rj.ok ? V(pieces.image === 0 && pieces.voice === 0 && pieces.commitment === 0 && pieces.survey === 0 && firstRun.image === 1 && firstRun.commitment === 1 && reflectiveAsked === 1,
      { secondJob: rj, secondRunSent: pieces, secondRunMessages: again.map((i) => ({ type: i.type, txt: short(i.txt, 80) })), firstRun, sessionId: p1.sessionId })
      : B('report-job.js did not complete for the session: ' + (rj.err || 'no ok line'), { sessionId: p1.sessionId })), t0);
  });

  // ══ session P2: both acknowledgements refused → their texts ══════════════════════════════════════════════════════
  await guard(['COA72', 'COA76'], async () => {
    await isolate();
    const p2 = await pipeline();
    if (!p2.ok) { cardRes.p2err = p2.err; return; }
    if (p2.survey) {
      const s = await tapSurvey(p2, 'yes', true);
      const msgs = s.replies.filter((r) => !isUnprompted(r)).map((r) => String(r.txt || '').trim());
      cardRes.surveyYesRefused = { sent: msgs, expected: SPEC.surveyYesText, reactionOnTap: s.sigs.some((g) => g.kind === 'reaction' && g.message_id === s.t.messageId && g.emoji === '🙏') };
    }
    cardRes.yesRefused = await tapCard(p2, 'yes', true);
  });
  if (want('COA72') && !out.has('COA72')) {
    const a = cardRes.surveyYes; const r = cardRes.surveyYesRefused;
    if (!a) set('COA72', ...B('no survey was answered', { cardRes }));
    else if (!r) set('COA72', ...B('the refused-reaction half did not run: ' + (cardRes.p2err || 'no survey on session P2'), { reacted: a }));
    else set('COA72', ...V(a.ok && a.recorded === 1 && r.sent.length === 1 && r.sent[0] === SPEC.surveyYesText && !r.reactionOnTap,
      { reacted: a, refused: r, note: r.sent[0] !== SPEC.surveyYesText ? 'the fallback text differs from the spec\'s: since bd-v0toag.79 (16 Oct) the survey asks "What do you think of this report?" (Accurate / Not accurate) and thanks with coachingSurveyThanks' : undefined }));
  }

  // ══ COA73 / COA74 / COA75 (+ COA76 later) — P3: Not accurate → reason → 🙏; then P4 within 10 minutes: a pasted plan ══
  await guard(['COA73', 'COA74', 'COA75', 'COA76'], async (t0) => {
    await isolate();
    const p3 = await pipeline();
    if (!p3.ok) { for (const id of ['COA73', 'COA74', 'COA75']) set(id, ...B('session P3 did not reach the commitment card: ' + p3.err, { p3 }), t0); return; }
    let reasonAt = null;
    if (!p3.survey) set('COA73', ...B('no report survey on session P3'), t0);
    else {
      const s = await tapSurvey(p3, 'no', false);
      const ask = s.replies.find((r) => /What wasn.t accurate|could have been better|کیا درست نہیں تھا/.test(String(r.txt || '')));
      const s0 = await outSeq(); const g0 = await sigSeq();
      const j = await inj({ kind: 'text', text: REASON }); reasonAt = Date.now();
      const reasonReplies = await settle(s0, 5000, 25000);   // first: the 🙏 lands after the write, so read the signals after
      const a = judgeAck({ sigs: await sigsAfter(g0), messageId: j.messageId, emoji: '🙏', replies: reasonReplies });
      const m = await metrics(p3.sessionId);
      set('COA73', ...V(!!ask && a.ok && m && m.user_satisfaction_rating === 0 && m.user_feedback === REASON,
        { asked: ask ? short(ask.txt, 140) : null, tapReplies: s.replies.map((r) => short(r.txt, 100)), reasonAck: a, recorded: m }), t0);
    }
    cardRes.later = await tapCard(p3, 'later', false);
    // P4 — a new session; the plan pasted within 10 minutes of the reason
    await isolate();
    const p4 = await pipeline({ lp: 'paste' });
    const minutesAfterReason = reasonAt ? Math.round((Date.now() - reasonAt) / 6000) / 10 : null;
    if (!p4.paste) { for (const id of ['COA74', 'COA75']) set(id, ...B('session P4 did not reach the pasted plan: ' + p4.err, { p4 }), t0); }
    else {
      const sigs = await sigsAfter(p4.paste.g0);
      const afterPaste = (await outAfter(p4.paste.s0));
      const firstMsg = afterPaste[0];
      const typing = sigs.filter((g) => g.kind === 'typing' && g.message_id === p4.paste.messageId);
      const typingAtOnce = typing.some((g) => g.afterSeq <= p4.paste.s0);
      const received = afterPaste.filter((i) => /lesson plan received|Lesson plan linked|منصوبہ موصول/i.test(String(i.txt || '')));
      const s = await sess(p4.sessionId);
      set('COA74', ...V(typingAtOnce && !!firstMsg && /^🔄 Step 2\/5: Analyzing your teaching using research-based pedagogical frameworks/.test(String(firstMsg.txt || '')) && received.length === 0,
        { typingOnPaste: typing.map((g) => ({ n: g.n, afterSeq: g.afterSeq })), pastedAtSeq: p4.paste.s0, firstMessage: firstMsg ? short(firstMsg.txt, 140) : null, receivedTexts: received.length,
          note: 'typing is the WhatsApp typing indicator call on the pasted message (mock signal log); "at once" = sent before any reply to the paste' }), t0);
      const reactions = sigs.filter((g) => g.kind === 'reaction' && g.message_id === p4.paste.messageId).map((g) => g.emoji);
      const step2 = afterPaste.some((i) => /Step 2\/5/.test(String(i.txt || '')));
      set('COA75', ...(reasonAt ? V(minutesAfterReason <= 10 && s && s.has_lesson_plan === true && s.lesson_plan_link_method === 'pasted' && step2 && !reactions.includes('🙏'),
        { minutesAfterReason, has_lesson_plan: s && s.has_lesson_plan, link_method: s && s.lesson_plan_link_method, step2, reactionsOnPlan: reactions })
        : B('the 👎 reason was not given on session P3, so the Given is not met')), t0);
      if (p4.ok) cardRes.laterRefused = await tapCard(p4, 'later', true);
    }
  });

  // ══ COA76 "Not for me" — P5 (🙏) and P6 (refused → text) ══════════════════════════════════════════════════════════
  await guard(['COA76'], async () => {
    await isolate();
    const p5 = await pipeline(); if (p5.ok) cardRes.no = await tapCard(p5, 'no', false); else cardRes.p5err = p5.err;
    await isolate();
    const p6 = await pipeline(); if (p6.ok) cardRes.noRefused = await tapCard(p6, 'no', true); else cardRes.p6err = p6.err;
  });
  if (want('COA76')) {
    const rows = ['yes', 'yesRefused', 'later', 'laterRefused', 'no', 'noRefused'];
    const missing = rows.filter((k) => !cardRes[k] || cardRes[k].err);
    if (missing.length) set('COA76', ...B('not every example row was reached: ' + missing.join(', '), { cardRes }));
    else set('COA76', ...V(rows.every((k) => cardRes[k].ok), Object.fromEntries(rows.map((k) => [k, cardRes[k]]))));
  }

  // ══ COA22 — the same recording again, its report made more than 7 days ago: "heard before" + the old report ═══════
  await guard(['COA22'], async (t0) => {
    await isolate();
    const p = await pipeline();
    if (!p.ok) { set('COA22', ...B('the first report did not complete: ' + p.err), t0); return; }
    await tapBtn([p.card], /^card_later_/);
    await settle(await outSeq(), 2500, 8000);
    const s = await sess(p.sessionId);
    const back = (v) => new Date(Date.parse(v || new Date().toISOString()) - 8 * 86400000).toISOString();
    await LS.patch(`coaching_sessions?id=eq.${p.sessionId}`, { created_at: back(s.created_at), completed_at: back(null), updated_at: back(null) });
    const aged = await sess(p.sessionId);
    await api.resetFlow();
    const up = await upload();
    if (!up.card) { set('COA22', ...B('no "Yes, Analyze" card for the re-sent recording'), t0); return; }
    const y = await tapTitle([up.card], /Yes,? Analyze|تجزیہ کریں/i);
    const got = await settle(y.s0, 6000, 60000);
    const said = got.find((i) => /heard this recording before|پہلے بھی سنی/.test(String(i.txt || '')));
    const resent = got.find((i) => i.type === 'image' || i.type === 'document');
    const step2 = got.some((i) => /Step 2\/5|مرحلہ\s*\u2066?2\/5/.test(String(i.txt || '')));
    const dup = await latestSession();
    const dupRow = dup ? ((await LS.get(`coaching_sessions?id=eq.${dup.id}&select=id,status,duplicate_of_session_id`)) || [])[0] : null;
    set('COA22', ...V(!!said && !!resent && !step2 && dupRow && dupRow.duplicate_of_session_id === p.sessionId,
      { firstReportCreatedAt: aged && aged.created_at, said: said ? short(said.txt, 140) : null, resent: resent ? resent.type : null, step2Started: step2,
        duplicate_of: dupRow && dupRow.duplicate_of_session_id, originalSession: p.sessionId, after: got.map((i) => short(i.txt, 70)) }), t0);
  });

  // ══ COA69 — left at the reflective step for 12+ hours: the report caption says so ══════════════════════════════════
  await guard(['COA69'], async (t0) => {
    await isolate();
    const p = await pipeline({ reflect: false });
    if (!p.ok) { set('COA69', ...B('the session did not reach the reflective step: ' + p.err), t0); return; }
    const s = await sess(p.sessionId);
    const back = (v) => (v ? new Date(Date.parse(v) - 13 * 3600 * 1000).toISOString() : v);
    const cs = { ...(s.conversation_state || {}), last_interaction: back((s.conversation_state || {}).last_interaction || new Date().toISOString()) };
    await LS.patch(`coaching_sessions?id=eq.${p.sessionId}`, { created_at: back(s.created_at), conversation_state: cs });
    try { api.resetConversation(); } catch (_) {}
    const s0 = await outSeq();
    const sw = await SC.sweep('stale');
    const got = await (async () => { const t1 = Date.now(); let items = []; while (Date.now() - t1 < 180000) { items = await outAfter(s0); if (items.some((i) => i.type === 'image' || i.type === 'document')) break; await sleep(1000); } await sleep(4000); return outAfter(s0); })();
    const report = got.find((i) => i.type === 'image' || i.type === 'document');
    const noticed = got.filter((i) => /I noticed you didn.t get back/i.test(String(i.txt || '')));
    const lines = autoCompleteLines(report && report.txt);
    const separate = got.filter((i) => i !== report && autoCompleteLines(i.txt).length);
    set('COA69', ...(report ? V(noticed.length === 0 && lines.length === 1 && separate.length === 0,
      { caption: short(report.txt, 400), autoCompleteLines: lines, separateNotices: separate.length, noticedTexts: noticed.length, sweep: (sw && sw.result) || sw })
      : B('no report arrived after the stale sweep auto-completed the session', { after: got.map((i) => short(i.txt, 80)), sweep: (sw && sw.result) || sw })), t0);
  });

  // ══ COA154 — eight days after her report the clean-up has run: the recording, the picture and the words are gone, the
  // scores are there, and the same recording again is known but promises no report. The real nightly job, on this run's own
  // database and file store. Last: it empties what this account said in the whole run.
  const DAY = 86400000;
  const lessonRow = async (id) => ((await LS.get(`coaching_sessions?id=eq.${id}&select=id,status,audio_url,report_pdf_url,voice_debrief_url,transcript_text,tokens_raw,analysis_data,conversation_state,diarization_data,duplicate_of_session_id,updated_at`)) || [])[0];
  const there = async (link) => (await fetch(link, { method: 'HEAD' })).status === 200;
  const flat = (v, keep, k = '') => (v && typeof v === 'object' ? Object.entries(v).flatMap(([n, x]) => flat(x, keep, Array.isArray(v) ? k : n)) : keep(v, k) ? [v] : []);
  const numbers = (v) => JSON.stringify(flat(v, (x) => typeof x === 'number'));
  const filesOf = (r) => [r.audio_url, r.report_pdf_url, r.voice_debrief_url].filter(Boolean);
  /** One night of the clean-up, `days` from now. Its setting is there for that night only. { said } or { err }. */
  const night = async (days) => {
    const key = 'seven_day_cleanup';
    const set1 = await api.setAppSetting(key, { mode: 'on', from: new Date(Date.now() - DAY).toISOString().slice(0, 10) });
    if (set1 && set1.ok === false) return { err: 'GLOBAL_SWITCH: ' + set1.err };
    try {
      const sw = await SC.sweep('seven-day-cleanup', { E2E_SWEEP_NOW: new Date(Date.now() + days * DAY).toISOString() });
      return { said: sw && (sw.result || sw.err || sw.out) };
    } finally { await LS.del(`app_settings?key=eq.${key}`).catch(() => null); }
  };
  await guard(['COA154'], async (t0) => {
    await isolate();
    const p = await pipeline();
    if (!p.ok) { set('COA154', ...B('the first report did not complete: ' + p.err), t0); return; }
    await settle(await outSeq(), 2500, 8000);
    const chats = async () => ((await LS.get(`conversations?user_id=eq.${uid}&content=neq.&select=id`)) || []).length;
    const quotes = (v) => flat(v, (x, k) => typeof x === 'string' && x && /^(quote|evidence|transcript|answer)$/i.test(k)).length;
    const was = await lessonRow(p.sessionId); const files = filesOf(was);
    const before = { files: await Promise.all(files.map(there)), quotes: quotes([was.analysis_data, was.conversation_state]), chats: await chats() };
    const ran = await night(8);
    if (ran.err) { set('COA154', ...B(ran.err), t0); return; }
    const now = await lessonRow(p.sessionId);
    const after = { files: await Promise.all(files.map(there)), quotes: quotes([now.analysis_data, now.conversation_state]), chats: await chats(), text: !!(now.transcript_text || now.tokens_raw),
      sameScores: numbers(now.analysis_data) === numbers(was.analysis_data), sameDate: now.updated_at === was.updated_at, night: ran.said };
    const cleaned = before.files.length >= 2 && before.files.every(Boolean) && before.quotes > 0 && !after.files.some(Boolean) && !after.quotes && !after.text && !after.chats && after.sameScores && after.sameDate
      && !!(now.diarization_data && now.diarization_data.removed_at);
    await api.resetFlow();
    const up = await upload();
    if (!up.card) { set('COA154', ...B('no "Yes, Analyze" card for the re-sent recording', { before, after }), t0); return; }
    const y = await tapTitle([up.card], /Yes,? Analyze|تجزیہ کریں/i);
    const got = await settle(y.s0, 6000, 60000);
    const said = got.find((i) => /heard this recording before|پہلے بھی سنی/.test(String(i.txt || '')));
    const resent = got.find((i) => i.type === 'image' || i.type === 'document');
    const step2 = got.some((i) => /Step 2\/5|مرحلہ\s*\u2066?2\/5/.test(String(i.txt || '')));
    const dup = await latestSession(); const again = dup && await lessonRow(dup.id);
    set('COA154', ...V(cleaned && !!said && /isn't kept any more/.test(said.txt) && !/here is the report/.test(said.txt) && !resent && !step2
      && !!again && again.duplicate_of_session_id === p.sessionId && numbers(again.analysis_data) === numbers(was.analysis_data),
      { before, after, said: said ? short(said.txt, 200) : null, resent: resent ? resent.type : null, step2Started: step2, sameScoresAgain: !!again && numbers(again.analysis_data) === numbers(was.analysis_data) }), t0);
  });

  // ══ COA155 — a visit she asked for keeps her lesson past the eighth night, a dispute past the ninth, and on the 31st it
  // goes although nobody answered, the dispute's voice note with it. Both requests are written as the report page saves
  // them (dashboard/services/coach-visit-request.js, report-dispute.js): that page is not on this lane.
  await guard(['COA155'], async (t0) => {
    await isolate();
    const p = await pipeline();
    if (!p.ok) { set('COA155', ...B('the report did not complete: ' + p.err), t0); return; }
    await settle(await outSeq(), 2500, 8000);
    const was = await lessonRow(p.sessionId); const store = (/^https?:\/\/[^/]+\/[^/]+\//.exec(was.audio_url || '') || [])[0];
    if (!store) { set('COA155', ...B('the recording has no link to this run\'s file store'), t0); return; }
    const key = `report-dispute-notes/${p.sessionId}.m4a`; const words = 'I did ask the children why, at minute twelve.';
    let visit; let dispute;
    const look = async () => { const r = await lessonRow(p.sessionId); return { text: !!r.transcript_text, files: await Promise.all(filesOf(was).map(there)), note: await there(store + key), scores: numbers(r.analysis_data) === numbers(was.analysis_data) }; };
    const kept = (x) => x.text && x.files.length >= 2 && x.files.every(Boolean) && x.scores;
    try {
      [visit] = await LS.insert('coach_visit_requests', { coaching_session_id: p.sessionId, teacher_user_id: uid, ab_group: 'C', status: 'sent' });
      const n8 = await night(8); const day8 = await look();
      await LS.patch(`coach_visit_requests?id=eq.${visit.id}`, { status: 'visited' });
      await fetch(store + key, { method: 'PUT', headers: { 'content-type': 'audio/mp4' }, body: 'a voice note' });
      [dispute] = await LS.insert('report_disputes', { coaching_session_id: p.sessionId, teacher_user_id: uid, scope: 'report', items: [], reason_text: words, voice_note_key: key, language: 'en' });
      const n9 = await night(9); const day9 = await look();
      await LS.patch(`coach_visit_requests?id=eq.${visit.id}`, { status: 'sent' });
      const n31 = await night(31); const day31 = await look();
      const after = ((await LS.get(`report_disputes?id=eq.${dispute.id}&select=reason_text,voice_note_key,deleted_at`)) || [])[0];
      const ev = { day8: { ...day8, night: n8.said || n8.err }, day9: { ...day9, night: n9.said || n9.err }, day31: { ...day31, night: n31.said || n31.err }, dispute: after };
      if (n8.err || n9.err || n31.err) { set('COA155', ...B(n8.err || n9.err || n31.err, ev), t0); return; }
      set('COA155', ...V(kept(day8) && kept(day9) && day9.note && !day31.text && !day31.files.some(Boolean) && !day31.note && day31.scores
        && !!after && after.reason_text === words && after.voice_note_key === null, ev), t0);
    } finally {
      if (dispute) await LS.del(`report_disputes?id=eq.${dispute.id}`).catch(() => null);
      if (visit) await LS.del(`coach_visit_requests?id=eq.${visit.id}`).catch(() => null);
    }
  });

  await isolate().catch(() => null);
  return out;
}

module.exports = { run: runSignals, buttonsOf, findButton, judgeAck, isUnprompted, reflectiveOf, autoCompleteLines,
  IDS: ['COA22', 'COA63', 'COA64', 'COA65', 'COA68', 'COA69', 'COA70', 'COA71', 'COA72', 'COA73', 'COA74', 'COA75', 'COA76', 'COA154', 'COA155'], SPEC };
