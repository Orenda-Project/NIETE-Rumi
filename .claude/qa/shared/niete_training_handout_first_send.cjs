'use strict';
/**
 * training.feature — the teacher's FIRST quiz hand-out with its switches on and off (T100 T164 T943), on the mock lane
 * (bd-kbo9h0.35.1).
 *
 * They were BLOCKED "needs a quiz handed to the teacher on WhatsApp (sent after a generated quiz)". No generation is
 * needed: a quiz already status 'ready' / meta.step 'ready' skips authoring (transcript-quiz-generate processQuiz) and
 * goes straight to the first hand-out (transcript-quiz-handoff sendHandoff firstSend: mint the code, choose the link
 * and the message, the PDF and its caption, the message to forward last). The driver seeds that quiz
 * (seed-class-quiz --unsent) and puts its quiz_generate job in front of the real worker (stack-control job enqueue).
 *
 * The switches are app_settings rows the bot and the worker cache for 30 s; both are restarted after a flip, which
 * empties the caches, and restarted with WEB_QUIZ_TOKEN_SECRET (the preview link and the one-tap link are signed: the
 * stack sets no secret) and an internal key (the one tap is the bot's /api/internal/th/quiz/teacher/:t/fwd, which the
 * portal forwards). The same secret is set for the OFF hand-out, so "no preview line" is the switch, not a missing key.
 *
 *   T100  the link to forward opens the web quiz page (…/q/<code>), the caption carries the preview, a child's
 *         "Invite a friend" forwards a page link too; off → wa.me links, no preview line
 *   T164  the web message says the child is asked only their name, in the quiz's language (en and ur); off → name and class
 *   T943  the caption ends with the one-tap line, its link answers 302 to WhatsApp's picker with the class message
 *         typed in, the message to forward is still last and unchanged; off → no line
 */
const path = require('path');

const OWNED = ['T100', 'T164', 'T943'];
const NAMES = {
  T100: 'With the web quiz switched on for me, the message I forward opens the quiz page instead of a WhatsApp chat',
  T164: 'The message I forward for the web quiz says the child is asked only their name',
  T943: 'With the one-tap send on, the quiz I am handed carries one tap to my class group',
};
const SETTINGS_ON = [['web_quiz_enabled', true], ['web_quiz_teachers', 'all'], ['quiz_forward_button', true]];
const SETTINGS_OFF = [['web_quiz_enabled', false], ['quiz_forward_button', false]];
// The links are made on the production host, so the caption is as long as a real one: the report promise rides the
// caption only while it fits Meta's 1,024 code points, and on a real hand-out it did not (bd-kbo9h0.35.7). The links
// are never followed here — the one tap is asked of the bot's own port.
const REAL_HOST = 'https://portal.niete.edu.pk';
// who taps: a phone inside WhatsApp's own browser (quiz-forward WA_IAB_RX), and a desktop browser
const UA_PHONE = 'Mozilla/5.0 (Linux; Android 14; SM-A146B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36 WhatsApp/2.24.25.78';
const UA_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

const PAGE_RX = /https?:\/\/\S+\/q\/([A-Z0-9]{6})\b/;
const WA_RX = /https:\/\/wa\.me\/\d*\?text=QUIZ-([A-Z0-9]{6})/;   // the lane's bot number may be empty: wa.me/?text=
const PREVIEW_RX = /Try the quiz page yourself before you forward it|آگے بھیجنے سے پہلے quiz کا صفحہ خود دیکھیں/;
const ONE_TAP_RX = /Send it to your class group in one tap|ایک ٹیپ میں کلاس گروپ کو بھیجیں/;
const FWD_LINK_RX = /\/quiz\/teacher\/([A-Za-z0-9._~-]+)\/fwd/;
const NAME_ONLY = { en: /You will be asked your name first\./, ur: /پہلے آپ کا نام پوچھا جائے گا/ };
const NAME_CLASS = { en: /You will be asked your name and class first\./, ur: /پہلے آپ کا نام اور جماعت پوچھی جائے گی/ };
const short = (x, n = 200) => String(x == null ? '' : x).slice(0, n);

/** What a hand-out looks like from the teacher's side: the PDF (its caption), the message to forward, their order. Pure. */
function readHandout(seen) {
  const isFwd = (x) => PAGE_RX.test(x.txt || '') || WA_RX.test(x.txt || '');
  const doc = seen.find((x) => x.doc || x.pdf) || null;
  const fwd = seen.find((x) => !(x.doc || x.pdf) && isFwd(x)) || null;
  const order = seen.map((x) => ((x.doc || x.pdf) ? 'PDF' : isFwd(x) ? 'FORWARD' : 'text:' + short(x.txt, 40)));
  return { doc, fwd, caption: doc ? String(doc.txt || '') : '', forward: fwd ? String(fwd.txt || '') : '', order };
}

exports.readHandout = readHandout;
exports.OWNED = OWNED;
exports.NAMES = NAMES;

exports.run = async (ctx) => {
  const { api, rec, want, sleep, t, dbJson, child, childJoin, childAnswer, waitOn, isEnd, KEY_TEXT } = ctx;
  const SC = (() => { try { return require(path.join(__dirname, '..', 'engine', 'bin', 'stack-control.cjs')); } catch (_) { return null; } })();
  const mine = OWNED.filter((id) => want(id));
  if (!mine.length) return;
  const blockAll = (reason) => { for (const id of mine) rec(id, NAMES[id], 'BLOCKED', { reason }, 0); };
  if (!SC || !SC.runDir()) return blockAll('no RUN_DIR: the worker job and the restarts are stack-control levers, which need the mock stack');
  const DRIVER = String(process.env.E2E_DRIVER || '');
  if (!DRIVER) return blockAll('E2E_DRIVER unset: the hand-out job needs the teacher phone it sends to');
  const ports = SC.ports();
  const SECRET = 'mock-lane-wq-token-' + Math.random().toString(36).slice(2, 12);
  const INTERNAL = 'mock-lane-handout-' + Math.random().toString(36).slice(2, 10);
  const s0 = t();

  const flip = async (pairs) => {
    for (const [k, v] of pairs) await api.setAppSetting(k, v, { settleMs: 0 });
    const b = await SC.restart('bot', { WEB_QUIZ_TOKEN_SECRET: SECRET, INTERNAL_API_KEY: INTERNAL, PORTAL_URL: REAL_HOST, WEB_QUIZ_BASE_URL: REAL_HOST });
    const w = await SC.restart('worker', { WEB_QUIZ_TOKEN_SECRET: SECRET, PORTAL_URL: REAL_HOST, WEB_QUIZ_BASE_URL: REAL_HOST });
    if (!b.ok || !w.ok) throw new Error('RESTART:' + JSON.stringify({ bot: b.err, worker: w.err }));
  };
  /** One ready quiz, its job in front of the worker, and everything the teacher is sent for it. */
  const handOut = async (language) => {
    const q = dbJson('seed-class-quiz', ['--language', language, '--unsent']);
    if (!q || !q.quizId) throw new Error('SEED:' + JSON.stringify(q));
    // the hand-out goes only inside the 24 h window (document-window-guard): the teacher writes first
    await api.resetFlow(); await api.freshReset();
    await api.sendWait('/quiz', 30000).catch(() => null);
    await api.resetFlow(); await api.freshReset();
    const job = await SC.job('enqueue', 'quiz_generate', q.quizId, { quizId: q.quizId, phone: DRIVER, language });
    if (!job || job.ok === false) throw new Error('JOB:' + JSON.stringify(job).slice(0, 200));
    const t0 = Date.now(); const seen = [];
    while (Date.now() - t0 < 180000) {
      for (const x of await api.fresh()) seen.push(x);
      const h = readHandout(seen);
      if (h.doc && h.fwd) { await sleep(8000); for (const x of await api.fresh()) seen.push(x); break; }   // a promise that did not fit the caption follows
      await sleep(2000);
    }
    const rows = dbJson('quiz-rows', ['--quiz', String(q.quizId)]) || {};
    const meta = (rows.quiz && rows.quiz.meta) || {};
    return { q, ...readHandout(seen), stored: { link: meta.link || null, message: meta.student_message || null, code: meta.share_code || null }, waitedMs: Date.now() - t0 };
  };
  /** A child plays the quiz in WhatsApp to the end, where "Invite a friend" is offered. With the web quiz on the child's
   *  "Start quiz" opens the page, so the chat quiz is played while it is off; the tap can come after the switch flips. */
  const isInvite = (x) => (x.btns || []).some((b) => /Invite a friend|دوست کو بھیجیں/.test(b));
  const playToEnd = async (n, code) => {
    const kid = child(n);
    const j = await childJoin(kid, code, 'Sana', '4');
    if (!j.ok) return { ok: false, err: 'JOIN', last: short(j.last || j.err) };
    let q = j.q; let end = null;
    for (let i = 0; q && i < 6; i++) { const a = await childAnswer(kid, q, KEY_TEXT[i]); if (a.ended) { end = a.seen; break; } q = a.next; }
    const pre = (end || []).find(isInvite);
    const btn = pre ? { ok: true, hit: pre } : await waitOn(kid, isInvite, 30000);
    return btn.ok ? { ok: true, kid, btn } : { ok: false, err: 'NO_INVITE' };
  };
  /** Tap "Invite a friend": the link the child is given to forward. */
  const tapInvite = async (played) => {
    if (!played || !played.ok) return played || { ok: false, err: 'NOT_PLAYED' };
    const { kid, btn } = played;
    await kid.freshReset();
    await kid.tapAndWait((btn.hit.btns || []).find((b) => /Invite a friend|دوست کو بھیجیں/.test(b)), 30000);
    const got = await waitOn(kid, (x) => PAGE_RX.test(x.txt || '') || /QUIZ-[A-Z0-9]{6}/.test(x.txt || ''), 30000);
    const txt = got.ok ? String(got.hit.txt || '') : '';
    return { ok: got.ok, page: PAGE_RX.test(txt), wa: /QUIZ-[A-Z0-9]{6}/.test(txt) && !PAGE_RX.test(txt), text: short(txt, 240) };
  };
  /** The one tap, as the portal forwards it: the bot answers 302 to wa.me/?text=<the class message>. */
  const tapOneTap = async (token, ua = UA_DESKTOP) => {
    const r = await fetch(`http://127.0.0.1:${ports.bot}/api/internal/th/quiz/teacher/${token}/fwd`, { redirect: 'manual', headers: { 'x-api-key': INTERNAL, 'user-agent': ua } });
    const loc = r.headers.get('location') || '';
    const body = r.status >= 400 ? short((await r.text().catch(() => '')).replace(/\s+/g, ' '), 240) : null;
    // wa.me/?text= anywhere; whatsapp://send?text= inside WhatsApp's own browser (quiz-forward targetFor)
    const m = /^(?:https:\/\/wa\.me\/\?|whatsapp:\/\/send\?)text=(.*)$/.exec(loc);
    const via = /^whatsapp:/.test(loc) ? 'whatsapp_scheme' : /^https:\/\/wa\.me/.test(loc) ? 'wa_me' : null;
    return { status: r.status, via, to: short(loc, 80), text: m ? decodeURIComponent(m[1]) : null, tokenLen: token.length, body };
  };

  const ev = {};
  try {
    // ── OFF: the hand-out as it is today ────────────────────────────────────────────────────────────────────
    await flip(SETTINGS_OFF);
    const off = await handOut('en');
    ev.off = { order: off.order, waitedMs: off.waitedMs, caption: short(off.caption, 400), forward: short(off.forward, 400),
      waLink: WA_RX.test(off.forward), pageLink: PAGE_RX.test(off.forward), preview: PREVIEW_RX.test(off.caption), oneTap: ONE_TAP_RX.test(off.caption),
      nameAndClass: NAME_CLASS.en.test(off.forward) };
    if (want('T100') && off.stored.code) {
      ev.off.invite = await tapInvite(await playToEnd(701, off.stored.code));
      ev.heldPlay = await playToEnd(702, off.stored.code);   // tapped once the web quiz is on
    }

    // ── ON: web quiz on for every teacher, the one tap on ───────────────────────────────────────────────────
    await flip(SETTINGS_ON);
    const on = await handOut('en');
    const fwdTok = (FWD_LINK_RX.exec(on.caption) || [])[1] || null;
    ev.on = { order: on.order, waitedMs: on.waitedMs, caption: short(on.caption, 600), forward: short(on.forward, 400),
      pageLink: PAGE_RX.test(on.forward), waLink: WA_RX.test(on.forward), sameCode: (PAGE_RX.exec(on.forward) || [])[1] === on.stored.code,
      preview: PREVIEW_RX.test(on.caption), oneTap: ONE_TAP_RX.test(on.caption), nameOnly: NAME_ONLY.en.test(on.forward), nameAndClass: NAME_CLASS.en.test(on.forward),
      forwardLast: on.order.length > 0 && on.order[on.order.length - 1] === 'FORWARD', forwardAsStored: !!on.forward && on.forward === on.stored.message };
    // the message to forward is today's, link and closing line aside (T164 owns the closing line)
    const body = (m) => String(m || '').replace(PAGE_RX, '<link>').replace(WA_RX, '<link>').replace(/\n\nIt takes about 5 minutes\.[\s\S]*$/, '');
    ev.on.restAsToday = !!off.forward && body(on.forward) === body(off.forward);
    if (fwdTok) ev.on.tap = await tapOneTap(fwdTok);
    // the one tap is a route of the teacher home's router, which answers 404 {off:true} while quiz_teacher_home is off:
    // the same tap again with the home on says whether that switch is the only thing in its way (evidence, not the verdict)
    if (fwdTok && ev.on.tap && ev.on.tap.status === 404 && /"off":true/.test(ev.on.tap.body || '')) {
      await flip([...SETTINGS_ON, ['quiz_teacher_home', true]]);
      ev.on.tapWithHomeOn = await tapOneTap(fwdTok);
      await api.setAppSetting('quiz_teacher_home', false, { settleMs: 0 });
    }
    // the bot's half of "on my phone the Send to list opens": a phone inside WhatsApp and a desktop browser each get a
    // redirect carrying exactly the class message. Whether the app then shows its list is the phone's half (by hand).
    if (fwdTok) {
      const homeOff = ev.on.tap && ev.on.tap.status === 404;
      if (homeOff) await flip([...SETTINGS_ON, ['quiz_teacher_home', true]]);
      ev.on.tapPhone = await tapOneTap(fwdTok, UA_PHONE);
      ev.on.tapDesktop = await tapOneTap(fwdTok, UA_DESKTOP);
      if (homeOff) await api.setAppSetting('quiz_teacher_home', false, { settleMs: 0 });
    }
    // where the report promise went: inside the caption, or a message of its own (after the class message when it did not fit)
    const PROMISE_RX = /report on how (the|your) class did/;
    ev.on.captionLen = [...String(on.caption || '')].length;
    ev.on.promiseInCaption = PROMISE_RX.test(on.caption || '');
    if (want('T100') && ev.heldPlay) { ev.on.invite = await tapInvite(ev.heldPlay); delete ev.heldPlay; }
    if (want('T164')) {
      const onUr = await handOut('ur');
      ev.onUr = { forward: short(onUr.forward, 400), pageLink: PAGE_RX.test(onUr.forward), nameOnly: NAME_ONLY.ur.test(onUr.forward), nameAndClass: NAME_CLASS.ur.test(onUr.forward) };
    }
  } catch (e) {
    ev.threw = short(e && e.message, 300);
  } finally {
    try { await api.restoreAppSettings({ settleMs: 0 }); } catch (_) {}
    try { await SC.restart('bot', {}); await SC.restart('worker', {}); } catch (_) {}
    try { api.db('seed-class-quiz', ['--restore', '--child-prefix', '9230099']); } catch (_) {}
  }
  const ms = t() - s0;
  if (ev.threw && !ev.on) return blockAll('the hand-out did not run: ' + ev.threw);
  const off = ev.off || {}; const on = ev.on || {};
  if (want('T100')) {
    const ok = on.pageLink && !on.waLink && on.sameCode && on.restAsToday && on.preview
      && !!(on.invite && on.invite.page) && off.waLink && !off.pageLink && !off.preview && !!(off.invite && off.invite.wa);
    rec('T100', NAMES.T100, ok ? 'PASS' : 'FAIL', { on: { pageLink: on.pageLink, sameCode: on.sameCode, restAsToday: on.restAsToday, preview: on.preview, invite: on.invite, forward: on.forward, caption: on.caption },
      off: { waLink: off.waLink, preview: off.preview, invite: off.invite, forward: off.forward }, threw: ev.threw }, ms);
  }
  if (want('T164')) {
    const ur = ev.onUr || {};
    const ok = on.pageLink && on.nameOnly && !on.nameAndClass && ur.pageLink && ur.nameOnly && !ur.nameAndClass && off.waLink && off.nameAndClass;
    rec('T164', NAMES.T164, ok ? 'PASS' : 'FAIL', { en: { nameOnly: on.nameOnly, forward: on.forward }, ur, off: { waLink: off.waLink, nameAndClass: off.nameAndClass, forward: off.forward }, threw: ev.threw }, ms);
  }
  if (want('T943')) {
    const tap = on.tap || {};
    const carries = (x) => !!x && x.status === 302 && !!x.text && x.text === on.forward;
    // the Given names quiz_forward_button alone: the tap must answer as it is (no quiz_teacher_home turned on for it)
    const tapAsIs = carries(tap);
    const ok = on.oneTap && tapAsIs && carries(on.tapPhone) && carries(on.tapDesktop) && on.forwardLast && on.forwardAsStored && !off.oneTap;
    rec('T943', NAMES.T943, ok ? 'PASS' : 'FAIL', {
      on: { oneTap: on.oneTap, tapAsIs: { status: tap.status, body: tap.body }, tapWithHomeOn: on.tapWithHomeOn, phone: on.tapPhone, desktop: on.tapDesktop,
        forwardLast: on.forwardLast, forwardAsStored: on.forwardAsStored, order: on.order, captionLen: on.captionLen, promiseInCaption: on.promiseInCaption },
      off: { oneTap: off.oneTap }, host: REAL_HOST,
      phoneHalf: 'whether WhatsApp then shows its Send to list is checked by hand on a phone (bd-kbo9h0.35.7)',
      surface: 'the PDF hand-out (the library share line and the six-hour nudge use the same lineFor; unit: bot/tests/qfix-forward/forward-messages.test.js)', threw: ev.threw }, ms);
  }

};
