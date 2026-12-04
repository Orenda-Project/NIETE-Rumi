'use strict';
/**
 * training — fewer bubbles, same words (bd-w2daa.7, the Meta bill cut) on the mock lane: T94–T99
 * (bd-kbo9h0.31.5).
 *
 * These were recorded BLOCKED with "no driver yet counts a child's bubbles or reads reactions on this lane".
 * Both are now readable off the mock Graph API itself:
 *   - every billed send is an /outbox item (seq-ordered, per recipient), so "one message" is a count of the
 *     items a child received between a tap and the next quiet spell;
 *   - every reaction / typing indicator / read receipt is a /signals item (mock-graph-api.js signalLog) with
 *     the message id it targets, so "a ✅ appears on the child's own tap" is a reaction whose message_id is
 *     the id /inject returned for that tap.
 * Taps are injected here (POST /inject) rather than through api.tapId, because the scenario needs the
 * inbound message id the reaction must land on.
 *
 * Seeds: hand-written class quizzes (seed-class-quiz, 4 questions — "Question n of N" is read, never pinned:
 * docs non-determinism rule 1), with picture cards where a clause needs one (--card-q), a lesson video that goes
 * first (--with-video), or a class report already out (--report-sent); a completed coaching session for the
 * quiz offer (seed-coaching-session + the quiz_offer job run now). Everything is restored in `finally`.
 *
 * Owned ids: T94 T95 T96 T97 T98 T99. training.cjs records a BLOCKED fallback for any id not reached.
 */
const fs = require('fs');
const path = require('path');
// stack-control lives in the shared engine (a gitignored link): required inside run(), so loading this module
// for its helpers (view, OWNED) works in a checkout without the engine — CI's root jest, a guard test.
let SC = null;

const V = (c, ev) => [c ? 'PASS' : 'FAIL', ev];
const short = (x, n = 200) => String(x == null ? '' : x).slice(0, n);
const NAMES = {
  T94: 'A child\'s answer gets a ✅ or ❌ on the tap, and the verdict rides on the next question when that one starts with words',
  T95: 'A double tap does not bring the same question twice',
  T96: 'A class quiz opens in one message when its first question starts with words',
  T97: 'The score card is the picture on the "invite a friend" message',
  T98: 'A child who keeps sending voice notes hears the "please type" line once a day',
  T99: '"Not now" on the quiz offer is answered with a 👌',
};
const OWNED = Object.keys(NAMES);
const CHILD_PREFIX = '9230088';   // not the generation cluster's 9230099: these children's state is this file's
const KEY_TEXT = ['37', '51', '2', '92'];   // seed-class-quiz (en): the right option's TEXT per question
const WRONG_TEXT = ['73', '15', '4', '29'];

// ── the mock Graph API, read directly ─────────────────────────────────────────────────────
const base = () => String(process.env.E2E_MOCK_URL || 'http://127.0.0.1:4010').replace(/\/+$/, '');
const getJ = async (p) => (await fetch(base() + p)).json();
const postJ = async (p, body) => (await fetch(base() + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
const digits = (x) => String(x || '').replace(/\D/g, '');
const outSeq = async () => (await getJ('/outbox?after=999999999')).last;
const sigSeq = async () => (await getJ('/signals?after=999999999')).last;
const outTo = async (phone, after) => ((await getJ('/outbox?after=' + after)).items || []).filter((i) => digits(i.to) === digits(phone));
const signalsSince = async (after) => (await getJ('/signals?after=' + after)).items || [];
const inject = (body) => postJ('/inject', body);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** What a child reads on one outbox item, and how it opens. */
const view = (i) => {
  const it = (i.raw && i.raw.interactive) || null;
  const hdr = it && it.header;
  return {
    seq: i.seq, type: i.type, txt: String(i.txt || ''),
    picture: i.type === 'image' || !!(hdr && hdr.type === 'image'),   // a picture, or a message opening with one
    video: i.type === 'video',
    options: it && it.type === 'list' ? ((it.action && it.action.sections) || []).flatMap((s) => s.rows || []).map((r) => ({ kind: 'list', id: r.id, title: r.title, text: r.description || r.title }))
      : it && it.type === 'button' ? ((it.action && it.action.buttons) || []).map((b) => ({ kind: 'button', id: b.reply.id, title: b.reply.title, text: b.reply.title }))
      : [],
    btns: i.btns || [],
  };
};
/** Wait for messages to `phone` after `after`: at least one (or `until` true), then quiet for quietMs. */
const settle = async (phone, after, { quietMs = 4000, capMs = 60000, until = null } = {}) => {
  const t0 = Date.now(); let items = [], n = -1, quietSince = Date.now();
  while (Date.now() - t0 < capMs) {
    items = await outTo(phone, after);
    if (items.length !== n) { n = items.length; quietSince = Date.now(); }
    const done = until ? until(items.map(view)) : items.length > 0;
    if (done && Date.now() - quietSince >= quietMs) break;
    await sleep(700);
  }
  return items.map(view);
};
const isQuestion = (v) => !!v && (v.options || []).length >= 2 && v.options.every((o) => !/invite|no thanks|yes, start|not now/i.test(o.title));

// A picture card the bot can actually send. It DOWNLOADS a card first (r2.downloadMedia): a bucket URL is read
// from the run's file store (local-r2.js), anything else is fetched off the public web — where a made-up link
// 404s and the bot skips the question ("I couldn't send question 3", run 20261203-2032). So the card is PUT into
// this run's own store (writes never reach the real bucket) and seeded as its bucket URL.
const putCard = async () => {
  const port = process.env.LOCAL_R2_PORT || '54600';
  let bucket = process.env.R2_BUCKET_NAME || '';
  if (!bucket) { try { bucket = (/^R2_BUCKET_NAME=(.+)$/m.exec(fs.readFileSync(path.join(__dirname, '..', 'config', 'local-lane.env'), 'utf8')) || [])[1] || ''; } catch (_) { /* below */ } }
  if (!bucket) return { ok: false, err: 'NO_BUCKET_NAME' };
  const url = 'http://127.0.0.1:' + port + '/' + bucket.trim() + '/qa/e2e/question-card.png';
  const body = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'quiz', 'question-card.png'));
  try { const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body }); return { ok: r.ok, status: r.status, url }; }
  catch (e) { return { ok: false, err: String(e.message).slice(0, 120), url }; }
};

async function run(ctx) {
  const { api, rec, want, dbJson, seenIds } = ctx;
  if (!want(...OWNED)) return;
  SC = SC || require(path.join(__dirname, '..', 'engine', 'bin', 'stack-control.cjs'));
  const t = () => Date.now();
  const R = (id) => (verdict, ev, ms) => rec(id, NAMES[id], verdict, ev, ms);
  const child = (n) => CHILD_PREFIX + String(n).padStart(5, '0');
  const seeds = [];
  const card = await putCard();
  const cardArgs = (q) => (card.ok ? ['--card-q', String(q), '--card-url', card.url] : ['--card-q', String(q)]);
  const seedQuiz = (extra = []) => { const q = dbJson('seed-class-quiz', ['--language', 'en', ...extra]); if (q && q.code) seeds.push(q); return q; };

  // A new child joins from the link: greeting → Start → the WHO Flow (name + class) → question 1.
  const join = async (phone, code, name) => {
    const kid = api.as(phone);
    await kid.resetFlow();
    const s0 = await outSeq();
    await inject({ from: phone, kind: 'text', text: 'QUIZ-' + code });
    let got = await settle(phone, s0, { quietMs: 2500, capMs: 30000 });
    const greet = got.find((v) => v.btns.some((b) => /^Start$/.test(b)));
    if (greet) {
      // openFlow({ from }) needs the card as the outbox holds it: its raw send AND its button (the Flow CTA)
      const op = await kid.openFlow('^Start$', { from: (await outTo(phone, s0)).find((i) => i.seq === greet.seq) });
      if (!op.ok) return { ok: false, err: 'JOIN_FLOW:' + op.err, got };
      await kid.flowType(name, { field: 'student_name' }); await kid.flowType('Grade 3', { field: 'student_class' });
      const pr = await kid.flowProbe(); const f = (pr.items || []).find((i) => i.kind === 'footer');
      const s1 = await outSeq();
      if (f) await kid.flowClick(String(f.text), { settleMs: 3000, exact: true });
      kid.closeFlow();
      got = await settle(phone, s1, { until: (vs) => vs.some(isQuestion), capMs: 60000 });
    }
    const q = got.find(isQuestion);
    return { ok: !!q, q, got: got.map((v) => short(v.txt, 120)) };
  };
  // Tap an option of question v; returns the tap's inbound message id and the outbox/signal cursors before it.
  const tap = async (phone, v, wantText) => {
    const o = v.options.find((x) => x.text === wantText || x.title === wantText) || null;
    if (!o) return { ok: false, err: 'NO_OPTION:' + wantText, offered: v.options.map((x) => x.text) };
    const s0 = await outSeq(), g0 = await sigSeq();
    const r = await inject({ from: phone, kind: o.kind, id: o.id, title: o.title });
    return { ok: !!r.ok, messageId: r.messageId, s0, g0, option: o };
  };
  const reactionsOn = (sigs, messageId) => sigs.filter((g) => g.kind === 'reaction' && g.message_id === messageId).map((g) => g.emoji);
  const qNo = (txt) => { const m = /Question (\d+) of (\d+)/.exec(txt || ''); return m ? { n: Number(m[1]), of: Number(m[2]) } : null; };

  let crashed = null, classCardRestart = false;
  try {
    // ══ T94 + T97 — a quiz whose Q3 opens with a picture: ✅/❌ on the tap, the verdict folded or not ════
    if (want('T94', 'T97')) {
      const s = t(); const ev = {}; const ev97 = {};
      const qa = seedQuiz(cardArgs(3));
      const kid = child(1);
      const j = qa ? await join(kid, qa.code, 'Ali') : { ok: false, err: 'SEED' };
      ev.join = { ok: j.ok, err: j.err, cards: qa && qa.cards, card };
      if (j.ok) {
        // Q1 right → Q2 (text): ONE message, "✅ Correct! The answer is …" → "Question 2 of N" → the question → options
        const t1 = await tap(kid, j.q, KEY_TEXT[0]);
        const a1 = await settle(kid, t1.s0, { until: (vs) => vs.some(isQuestion) });
        const g1 = await signalsSince(t1.g0);
        const m1 = a1[0] || { txt: '' };
        ev.right = { reactions: reactionsOn(g1, t1.messageId), messages: a1.length, first: short(m1.txt, 260), options: m1.options && m1.options.length,
                     order: [m1.txt.indexOf('✅ Correct! The answer is'), m1.txt.indexOf('Question 2 of'), m1.txt.indexOf('Which number has 5 in the tens place?')] };
        ev.rightOk = ev.right.reactions.includes('✅') && a1.length === 1 && m1.txt.startsWith('✅ Correct! The answer is')
          && ev.right.order.every((x, k, arr) => x >= 0 && (k === 0 || x > arr[k - 1])) && isQuestion(m1);
        // Q2 right → Q3 opens with a PICTURE: the verdict is its own message, first; then the card
        const t2 = await tap(kid, m1, KEY_TEXT[1]);
        const a2 = await settle(kid, t2.s0, { until: (vs) => vs.some(isQuestion) });
        ev.beforeCard = a2.map((v) => ({ type: v.type, picture: v.picture, txt: short(v.txt, 120), options: v.options.length }));
        const cardAt = a2.findIndex((v) => v.picture);
        ev.beforeCardOk = a2.length >= 2 && /^✅ Correct! The answer is/.test(a2[0].txt) && a2[0].type === 'text' && !a2[0].options.length
          && cardAt >= 1 && !/Correct!/.test(a2.slice(cardAt).map((v) => v.txt).join(' '));
        // Q3 wrong → Q4 (text): ❌ on the tap; "❌ Not quite — the answer is …" and "Keep going…" above the question
        const q3 = a2.find(isQuestion);
        const t3 = q3 ? await tap(kid, q3, WRONG_TEXT[2]) : { ok: false, err: 'NO_Q3' };
        const a3 = t3.ok ? await settle(kid, t3.s0, { until: (vs) => vs.some(isQuestion) }) : [];
        const g3 = t3.ok ? await signalsSince(t3.g0) : [];
        const m3 = a3[0] || { txt: '' };
        ev.wrong = { reactions: t3.ok ? reactionsOn(g3, t3.messageId) : null, messages: a3.length, first: short(m3.txt, 300), err: t3.err };
        const iNQ = m3.txt.indexOf('❌ Not quite — the answer is'), iKG = m3.txt.indexOf('Keep going, mistakes help you learn!'), iQ = m3.txt.indexOf('Which is the largest number?');
        ev.wrongOk = t3.ok && ev.wrong.reactions.includes('❌') && a3.length === 1 && iNQ === 0 && iKG > iNQ && iQ > iKG && isQuestion(m3);
        // Q4 (the last) → its verdict on its own, before the score card; then T97's one message
        const t4 = isQuestion(m3) ? await tap(kid, m3, KEY_TEXT[3]) : { ok: false, err: 'NO_Q4' };
        const a4 = t4.ok ? await settle(kid, t4.s0, { quietMs: 6000, capMs: 90000, until: (vs) => vs.some((v) => v.picture || /All done/.test(v.txt)) }) : [];
        ev.last = a4.map((v) => ({ type: v.type, picture: v.picture, txt: short(v.txt, 160), btns: v.btns }));
        ev.lastOk = a4.length >= 2 && /^✅ Correct! The answer is/.test(a4[0].txt) && a4[0].type === 'text' && !/All done/.test(a4[0].txt);
        R('T94')(...V(ev.rightOk && ev.beforeCardOk && ev.wrongOk && ev.lastOk, ev), t() - s);

        // T97 — after the verdict: ONE message — the score card as the picture, "All done! You got … right",
        // "Want to send this quiz to a friend?", and "Invite a friend" / "No thanks"
        const s97 = t();
        const after = a4.slice(1);
        const one = after[0] || { txt: '', btns: [] };
        ev97.afterVerdict = after.map((v) => ({ type: v.type, picture: v.picture, txt: short(v.txt, 220), btns: v.btns }));
        ev97.mainOk = after.length === 1 && one.picture && /All done!/.test(one.txt) && /You got \*?\d+ out of \d+\*? right/.test(one.txt)
          && /Want to send this quiz to a friend\?/.test(one.txt) && one.btns.includes('Invite a friend') && one.btns.includes('No thanks');
        // the late finisher: the class report is already out → score card, class card, invite, in that order
        if (want('T97')) {
          const r = await SC.restart('bot', { CLASS_CARD_ENABLED: 'true' }); classCardRestart = true;
          ev97.restart = r.ok ? 'CLASS_CARD_ENABLED=true' : r.err;
          const qe = seedQuiz(['--report-sent']);
          const k2 = child(2);
          const j2 = qe ? await join(k2, qe.code, 'Sara') : { ok: false };
          let q = j2.q, endMsgs = [];
          for (let i = 0; q && i < 4; i++) {
            const tp = await tap(k2, q, KEY_TEXT[i]);
            const got = await settle(k2, tp.s0, { quietMs: i === 3 ? 8000 : 3000, capMs: 90000, until: (vs) => vs.some(isQuestion) || vs.some((v) => v.btns.includes('Invite a friend')) });
            if (i === 3) endMsgs = got; q = got.find(isQuestion);
          }
          const rest = endMsgs.slice(1);
          ev97.late = { joined: j2.ok, afterVerdict: rest.map((v) => ({ type: v.type, picture: v.picture, txt: short(v.txt, 160), btns: v.btns })) };
          const pics = rest.filter((v) => v.picture);
          const inviteAt = rest.findIndex((v) => v.btns.includes('Invite a friend'));
          ev97.lateOk = j2.ok && rest.length === 3 && rest[0].picture && rest[1].picture && inviteAt === 2 && !rest[2].picture
            && /All done!/.test(rest[0].txt) && pics.length === 2;
          ev97.restoreBot = (await SC.restart('bot', {})).ok; classCardRestart = false;
        }
        if (want('T97')) R('T97')(...(ev97.lateOk === undefined ? ['BLOCKED', { reason: 'the late-finisher half did not run', ...ev97 }]
          : V(ev97.mainOk && ev97.lateOk, ev97)), t() - s97);
      } else {
        R('T94')('BLOCKED', { reason: 'the child could not join the seeded quiz', ...ev }, t() - s);
        if (want('T97')) R('T97')('BLOCKED', { reason: 'the child could not join the seeded quiz', ...ev }, 0);
      }
    }

    // ══ T96 — a child the bot knows opens three more quizzes; T95 rides on the first ════════════════
    if (want('T95', 'T96')) {
      const s = t(); const ev = {}; const ev95 = {};
      const kid = child(3);
      const q0 = seedQuiz();
      const j0 = q0 ? await join(kid, q0.code, 'Bilal') : { ok: false };   // now the bot knows Bilal
      ev.firstJoin = { ok: j0.ok, err: j0.err, got: j0.got };
      if (j0.ok) { await inject({ from: kid, kind: 'text', text: 'stop' }); await sleep(3000); }
      // (1) question 1 starts with words: ONE message
      const qb = seedQuiz();
      let s0 = await outSeq();
      await inject({ from: kid, kind: 'text', text: 'QUIZ-' + qb.code });
      const b = await settle(kid, s0, { quietMs: 4000, until: (vs) => vs.some(isQuestion) });
      const b0 = b[0] || { txt: '' };
      const parts = ['has sent you a quiz on', 'Good to see you again', 'Here we go — ', 'Take your time!', 'Question 1 of', 'What is 3 tens and 7 ones?'];
      ev.text = { messages: b.length, body: short(b0.txt, 400), at: parts.map((p) => b0.txt.indexOf(p)), options: b0.options.length };
      ev.textOk = b.length === 1 && isQuestion(b0) && ev.text.at.every((x, k, arr) => x >= 0 && (k === 0 || x > arr[k - 1]))
        && /\*[^*\n]+\* has sent you a quiz on \*[^*\n]+\*/.test(b0.txt) && /Here we go — (\d+) questions\. Take your time!/.test(b0.txt);

      // T95 on this quiz: Q1 answered → Q2 arrives; the old answer tapped again → nothing; long after → Q2 again
      if (want('T95') && isQuestion(b0)) {
        const s95 = t();
        const t1 = await tap(kid, b0, KEY_TEXT[0]);
        const a1 = await settle(kid, t1.s0, { until: (vs) => vs.some(isQuestion) });
        const q2 = a1.find(isQuestion); const q2At = Date.now();
        ev95.q2 = q2 ? short(q2.txt, 160) : null;
        await sleep(4000);
        const r1 = await inject({ from: kid, kind: t1.option.kind, id: t1.option.id, title: t1.option.title });
        const sA = await outSeq();
        await sleep(12000);
        const dup = await outTo(kid, sA);
        ev95.secondsLater = { sent: dup.length, msgs: dup.map((i) => short(i.txt, 100)), tap: !!r1.ok };
        // the resend window is two minutes (video-quiz.service RESEND_WINDOW_MS) — wait past it, then tap again
        const wait = Math.max(0, q2At + 2 * 60 * 1000 + 8000 - Date.now()); await sleep(wait);
        const sB = await outSeq();
        await inject({ from: kid, kind: t1.option.kind, id: t1.option.id, title: t1.option.title });
        const late = await settle(kid, sB, { quietMs: 3000, capMs: 30000 });
        ev95.longAfter = { waitedS: Math.round((Date.now() - q2At) / 1000), msgs: late.map((v) => short(v.txt, 120)) };
        const resent = late.find(isQuestion);
        R('T95')(...(q2 ? V(dup.length === 0 && late.length === 1 && !!resent && (qNo(resent.txt) || {}).n === 2
            && resent.txt.includes('Which number has 5 in the tens place?'), ev95)
          : ['BLOCKED', { reason: 'question 2 never arrived after the first answer', ...ev95 }]), t() - s95);
      }
      await inject({ from: kid, kind: 'text', text: 'stop' }); await sleep(3000);

      // (2) question 1 is a picture card: greeting + "Here we go" in one message, then the card
      const qc = seedQuiz(cardArgs(1));
      s0 = await outSeq();
      await inject({ from: kid, kind: 'text', text: 'QUIZ-' + qc.code });
      const c = await settle(kid, s0, { quietMs: 4000, until: (vs) => vs.some(isQuestion) });
      ev.card = c.map((v) => ({ type: v.type, picture: v.picture, txt: short(v.txt, 200), options: v.options.length }));
      ev.cardOk = c.length >= 2 && c[0].type === 'text' && /has sent you a quiz on/.test(c[0].txt) && /Good to see you again/.test(c[0].txt)
        && /Here we go — \d+ questions\. Take your time!/.test(c[0].txt) && c[1].picture && !/Here we go/.test(c.slice(1).map((v) => v.txt).join(' '));
      await inject({ from: kid, kind: 'text', text: 'stop' }); await sleep(3000);

      // (3) the lesson video goes first: greeting + "First, here is the lesson" in one message, the video, then
      // "Here we go" rides on question 1
      const qv = seedQuiz(['--with-video']);
      s0 = await outSeq();
      await inject({ from: kid, kind: 'text', text: 'QUIZ-' + qv.code });
      const v = await settle(kid, s0, { quietMs: 5000, capMs: 90000, until: (vs) => vs.some(isQuestion) });
      ev.lesson = v.map((x) => ({ type: x.type, txt: short(x.txt, 200), options: x.options.length }));
      const vAt = v.findIndex((x) => x.video), qAt = v.findIndex(isQuestion);
      ev.lessonOk = !!(qv && qv.videoId) && v.length === 3 && v[0].type === 'text' && /has sent you a quiz on/.test(v[0].txt)
        && /First, here is the lesson/.test(v[0].txt) && vAt === 1 && qAt === 2 && /^Here we go — \d+ questions/.test(v[2].txt) && /Question 1 of/.test(v[2].txt);
      await inject({ from: kid, kind: 'text', text: 'stop' }); await sleep(3000);

      // (4) the video library: a child who finished a quiz declines the invite, says yes to more videos, and picks
      // — in the STUDENT_VIDEOS Flow — a video that HAS a quiz (seeded: quiz_source 'video' on that video).
      // One note before it ("First, here is the lesson"), the video, then question 1; no "Sending your video".
      const lib = {};
      const qvq = seedQuiz(['--video-quiz']);
      const vid = qvq && qvq.libraryVideo;
      lib.video = vid ? { grade: vid.grade, subject: vid.subject, title: vid.clean_title } : null;
      const k5 = child(5), kid5 = api.as(k5);
      const qf = seedQuiz();
      const j5 = vid && qf ? await join(k5, qf.code, 'Zara') : { ok: false };
      let q = j5.q, end = [];
      for (let i = 0; q && i < 4; i++) {
        const tp = await tap(k5, q, KEY_TEXT[i]);
        const got = await settle(k5, tp.s0, { quietMs: 3000, capMs: 90000, until: (vs) => vs.some(isQuestion) || vs.some((x) => x.btns.includes('No thanks')) });
        end = got; q = got.find(isQuestion);
      }
      const invite = end.find((x) => x.options.some((o) => o.id === 'vq_invite_no'));
      lib.finished = !!invite;
      if (invite) {
        let tp = await tap(k5, invite, 'No thanks');
        const more = (await settle(k5, tp.s0, { quietMs: 3000, capMs: 30000, until: (vs) => vs.some((x) => x.options.some((o) => o.id === 'vq_more_yes')) })).find((x) => x.options.some((o) => o.id === 'vq_more_yes'));
        lib.moreAsk = more ? short(more.txt, 120) : null;
        if (more) {
          const yes = more.options.find((o) => o.id === 'vq_more_yes');
          const s5 = await outSeq();
          await inject({ from: k5, kind: yes.kind, id: yes.id, title: yes.title });
          const cardMsgs = await settle(k5, s5, { quietMs: 2500, capMs: 30000, until: (vs) => vs.some((x) => x.type === 'interactive.flow') });
          const fc = (await outTo(k5, s5)).find((i) => i.type === 'interactive.flow');
          lib.flowCard = fc ? short(fc.txt, 120) : cardMsgs.map((x) => short(x.txt, 80));
          if (fc) {
            const op = await kid5.openFlow('.+', { from: fc });
            lib.flowOpened = op.ok ? op.screen : op.err;
            const step = async (field, id) => {
              const pr = await kid5.flowProbe();
              const it = (pr.items || []).find((i) => i.kind === 'option' && String(i.id) === String(id));
              if (!it) return { ok: false, err: 'NO_OPTION:' + field + '=' + id, offered: (pr.items || []).filter((i) => i.kind === 'option').map((i) => i.id).slice(0, 12) };
              const pk = await kid5.flowClick(String(it.text), { id: it.id, settleMs: 1500 });
              const f = (pr.items || []).find((i) => i.kind === 'footer');
              const nx = f ? await kid5.flowClick(String(f.text), { settleMs: 3000, exact: true }) : { ok: false, err: 'NO_FOOTER' };
              return { ok: !!(pk.ok && nx.ok), err: pk.err || nx.err };
            };
            if (op.ok) {
              lib.grade = await step('grade', vid.grade);
              lib.subject = lib.grade.ok ? await step('subject', vid.subject) : null;
              const s6 = await outSeq();
              lib.video_pick = lib.subject && lib.subject.ok ? await step('video', vid.id) : null;
              const done = await kid5.flowProbe(); lib.successScreen = done.screen || null;
              kid5.closeFlow();
              const got = lib.video_pick && lib.video_pick.ok ? await settle(k5, s6, { quietMs: 6000, capMs: 90000, until: (vs) => vs.some(isQuestion) }) : [];
              lib.after = got.map((x) => ({ type: x.type, txt: short(x.txt, 160), options: x.options.length }));
              const vAt5 = got.findIndex((x) => x.video), qAt5 = got.findIndex(isQuestion);
              lib.ok = got.length >= 3 && !got.some((x) => /Sending your video/.test(x.txt)) && got[0].type === 'text'
                && /First, here is the lesson/.test(got[0].txt) && vAt5 === 1 && qAt5 === 2;
              lib.ran = true;
            }
          }
        }
      }
      ev.library = lib;
      const driven = ev.textOk && ev.cardOk && ev.lessonOk;
      R('T96')(...(!j0.ok ? ['BLOCKED', { reason: 'the child could not join a first quiz, so the bot does not know them yet', ...ev }]
        : !driven ? V(false, ev)
        : lib.ran ? V(lib.ok, ev)
        : ['BLOCKED', { reason: 'the first three clauses PASS; the video-library clause did not get to the pick (see library)', ...ev }]), t() - s);
    }

    // ══ T98 — a known child's voice notes: the line once, then ✍️ on the note; a sticker: nothing ════════
    if (want('T98')) {
      const s = t(); const ev = {};
      const kid = child(4);
      const qz = seedQuiz();
      const j = qz ? await join(kid, qz.code, 'Hina') : { ok: false };
      if (j.ok) { await inject({ from: kid, kind: 'text', text: 'stop' }); await sleep(4000); }
      ev.known = j.ok;
      const audio = path.join(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'media', 'hameeda_short.m4a');
      let s0 = await outSeq(), g0 = await sigSeq();
      const v1 = await inject({ from: kid, kind: 'audio', path: audio });
      const r1 = await settle(kid, s0, { quietMs: 4000, capMs: 30000 });
      ev.first = { messages: r1.map((v) => short(v.txt, 160)) };
      s0 = await outSeq(); g0 = await sigSeq();
      const v2 = await inject({ from: kid, kind: 'audio', path: audio });
      await sleep(10000);
      const r2 = await outTo(kid, s0), g2 = await signalsSince(g0);
      ev.second = { messages: r2.map((i) => short(i.txt, 120)), reactions: reactionsOn(g2, v2.messageId) };
      const sticker = path.join(process.env.RUN_DIR || require('os').tmpdir(), 'qa-sticker.webp');
      fs.writeFileSync(sticker, Buffer.from('RIFF\x1a\x00\x00\x00WEBPVP8 ', 'binary'));
      s0 = await outSeq(); g0 = await sigSeq();
      const st = await inject({ from: kid, kind: 'sticker', path: sticker });
      await sleep(10000);
      const r3 = await outTo(kid, s0), g3 = await signalsSince(g0);
      ev.sticker = { injected: !!st.ok, messages: r3.map((i) => short(i.txt, 120)), reactions: reactionsOn(g3, st.messageId) };
      // Every inbound message first gets the webhook's receipt reaction (whatsapp-bot.js: SessionService
      // getReactionEmoji — 👍, ❤️ on a first message) before anything routes it; the spec's own T99 note calls that
      // automatic 👍 "would answer nothing". So: the voice note shows ✍️ (the LAST reaction, which is the one
      // WhatsApp shows), and the sticker gets no message and no reaction beyond that receipt.
      const RECEIPT = /^(👍|❤️)$/;
      ev.second.shown = ev.second.reactions[ev.second.reactions.length - 1] || null;
      ev.sticker.beyondReceipt = ev.sticker.reactions.filter((e, k) => !(k === 0 && RECEIPT.test(e)));
      R('T98')(...(j.ok && v1.ok && v2.ok && st.ok
        ? V(r1.length === 1 && /I can only read typed messages/.test(r1[0].txt) && r2.length === 0 && ev.second.shown === '✍️'
            && r3.length === 0 && ev.sticker.beyondReceipt.length === 0, ev)
        : ['BLOCKED', { reason: !j.ok ? 'the child could not join a quiz, so the bot does not know them' : 'a voice note or sticker could not be injected', ...ev }]), t() - s);
    }

    // ══ T99 — "Not now" on the quiz offer after a coaching session: 👌 on the tap, no message, no typing ════
    if (want('T99')) {
      const s = t(); const ev = {};
      const me = dbJson('driver-user', []) || {};
      const TF = path.join(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'quiz', 'transcript-fractions-en.txt');
      const cs = dbJson('seed-coaching-session', ['--transcript-file', TF, '--language', 'en', '--topic', 'Fractions', '--subject', 'maths']);
      ev.session = cs && cs.id;
      let offer = null;
      if (cs && cs.id && me.id) {
        const s0 = await outSeq();
        // quiz_offer has no direct handler in quiz-job.js: enqueue it, and the stack's worker runs it now (delay 0)
        const job = await SC.job('enqueue', 'quiz_offer', cs.id, { coachingSessionId: cs.id, userId: me.id, phone: me.phone_number, language: 'en', force: true }, 0);
        ev.job = job.ok ? (job.result || 'ran') : job.err;
        const got = await settle(me.phone_number, s0, { quietMs: 3000, capMs: 90000, until: (vs) => vs.some((v) => v.options.some((o) => /^tq_no_/.test(o.id))) });
        offer = got.find((v) => v.options.some((o) => /^tq_no_/.test(o.id))) || null;
        ev.offer = offer ? { txt: short(offer.txt, 200), options: offer.options.map((o) => o.title) } : { got: got.map((v) => short(v.txt, 120)) };
      }
      if (offer) {
        // several messages have just reached her: the bot answers two quick commands, then she taps Not now
        await inject({ from: me.phone_number, kind: 'text', text: '/status' });
        await inject({ from: me.phone_number, kind: 'text', text: '/status' });
        await sleep(2500);
        const no = offer.options.find((o) => /^tq_no_/.test(o.id));
        const recent = (await outTo(me.phone_number, 0)).filter((i) => Date.now() - Number(i.at || 0) < 15000).length;
        const s1 = await outSeq(), g1 = await sigSeq();
        const tp = await inject({ from: me.phone_number, kind: 'button', id: no.id, title: no.title });
        await sleep(10000);
        const msgs = await outTo(me.phone_number, s1); const sigs = await signalsSince(g1);
        const onTap = sigs.filter((g) => g.message_id === tp.messageId);
        const okAt = onTap.findIndex((g) => g.kind === 'reaction' && g.emoji === '👌');
        ev.tap = { messagesInLast15s: recent, after: msgs.map((i) => short(i.txt, 120)), signalsOnTap: onTap.map((g) => g.kind + (g.emoji ? ':' + g.emoji : '')) };
        R('T99')(...V(recent >= 2 && okAt >= 0 && msgs.length === 0 && !onTap.slice(0, okAt).some((g) => g.kind === 'typing'), ev), t() - s);
      } else R('T99')('BLOCKED', { reason: 'no quiz offer with a Not now button arrived after the coaching session', ...ev }, t() - s);
    }
  } catch (e) {
    crashed = String((e && e.message) || e).slice(0, 300);
  } finally {
    if (classCardRestart) { try { await SC.restart('bot', {}); } catch (_) {} }
    try { api.db('seed-class-quiz', ['--restore', '--child-prefix', CHILD_PREFIX]); } catch (_) {}
    try { api.db('seed-coaching-session', ['--restore']); } catch (_) {}
  }
  for (const id of OWNED) if (want(id) && !seenIds.has(id)) R(id)('BLOCKED', { reason: crashed ? 'the fewer-bubbles drive threw: ' + crashed : 'the fewer-bubbles drive did not reach it' }, 0);
}

module.exports = { run, OWNED, view };
