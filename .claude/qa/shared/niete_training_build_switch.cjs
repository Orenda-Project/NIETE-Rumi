'use strict';
/**
 * training.feature @T1257 — new quiz builds switched off (app_settings quiz_new_builds = "off") and back on, through the
 * /quiz Flow on the mock lane (bd-kbo9h0.35.3).
 *
 * Was BLOCKED "needs a recorded lesson without a quiz on the driver". seed-coaching-session writes one (a completed
 * coaching session with its transcript), and seed-class-quiz the quiz already sent. The switch is read uncached
 * (config/quiz-build-switch), so a flip reaches the next build at once. With it off, picking the recording must end in
 * tqCouldNotStartLater and no quiz; the sent quiz's "Resend link" still sends its message. With it back on, the same
 * pick says tqMaking and the quiz arrives (the worker writes it; the model calls replay from the cassette).
 */
const path = require('path');

const ID = 'T1257';
const NAME = 'With new quizzes switched off, mine is not started and I am told why; my earlier quiz still works, and I can make it once they are back on';
const TRANSCRIPT = path.join(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'quiz', 'transcript-fractions-en.txt');
const LATER_RX = /couldn.t start the quiz for this lesson just now[\s\S]*on my side, not your recording[\s\S]*Try it again from \/quiz a little later/;
const MAKING_RX = /Making it now/;
const FORWARD_RX = /QUIZ-[A-Z0-9]{6}/;
const short = (x, n = 200) => String(x == null ? '' : x).slice(0, n);

exports.ID = ID;
exports.NAME = NAME;

exports.run = async ({ api, rec, want, sleep, t, dbJson, openLesson, chooseAction }) => {
  if (!want(ID)) return;
  const s = t(); const ev = {};
  const collect = async (pred, ms) => {
    const t0 = Date.now(); const seen = [];
    while (Date.now() - t0 < ms) {
      for (const x of await api.fresh()) seen.push(x);
      if (pred && seen.some(pred)) break;
      await sleep(2000);
    }
    return seen;
  };
  const brief = (seen) => seen.map((x) => ((x.doc || x.pdf) ? 'PDF' : short(x.txt, 90)));
  let cs = null; let sent = null;
  try {
    sent = dbJson('seed-class-quiz', ['--language', 'en']);
    cs = dbJson('seed-coaching-session', ['--transcript-file', TRANSCRIPT, '--language', 'en', '--topic', 'Fractions', '--subject', 'maths']);
    if (!sent || !sent.quizId || !cs || !cs.id) throw new Error('SEED:' + short(JSON.stringify({ sent, cs }), 200));
    const isRecording = (i) => String(i.id || '') === cs.id;
    const isSent = (i) => String(i.id || '').includes(sent.quizId) || String(i.text || i.hay || '').includes(sent.topic);
    const quizzesForRecording = () => (dbJson('quizzes-for-lesson', ['--lesson-id', cs.id]) || { quizzes: [] }).quizzes;

    // ── off: the recording is not made into a quiz, and I am told why ─────────────────────────────────────────
    await api.setAppSetting('quiz_new_builds', 'off', { settleMs: 0 });
    const les = await openLesson(isRecording);
    ev.off = { row: les.row, screen: les.screen, actions: (les.actions || []).map((a) => a.text), err: les.err };
    if (!les.ok) throw new Error('RECORDING_ROW:' + short(JSON.stringify(les), 300));
    await api.freshReset();
    const pick = await chooseAction(/make_en|English|Make the quiz/i);
    ev.off.picked = pick.picked || pick.err;
    const offSeen = await collect(null, 40000);
    ev.off.seen = brief(offSeen);
    ev.off.toldWhy = offSeen.some((x) => LATER_RX.test(x.txt || ''));
    // the pick is acknowledged (tqMaking) before the job meets the switch; "no quiz is sent" is no PDF and no message to forward
    ev.off.noQuizSent = !offSeen.some((x) => x.doc || x.pdf || FORWARD_RX.test(x.txt || ''));
    ev.off.quizRows = quizzesForRecording().map((q) => ({ status: q.status, error: q.meta && q.meta.error }));

    // ── the quiz already sent: still listed, and Resend link still sends its message ──────────────────────────
    const old = await openLesson(isSent);
    ev.sent = { listed: !!old.ok, row: old.row, actions: (old.actions || []).map((a) => a.text), err: old.err };
    if (old.ok) {
      await api.freshReset();
      const r = await chooseAction(/Resend link|^link\b|\blink$/i);
      ev.sent.picked = r.picked || r.err;
      const rs = await collect((x) => FORWARD_RX.test(x.txt || ''), 60000);
      ev.sent.resent = rs.some((x) => String(x.txt || '').includes('QUIZ-' + sent.code));
      ev.sent.seen = brief(rs).slice(-4);
    }

    // ── on again: the same recording is made into a quiz ──────────────────────────────────────────────────────
    await api.setAppSetting('quiz_new_builds', 'on', { settleMs: 0 });
    const les2 = await openLesson(isRecording);
    ev.on = { screen: les2.screen, actions: (les2.actions || []).map((a) => a.text), err: les2.err };
    if (les2.ok) {
      await api.freshReset();
      const p2 = await chooseAction(/remake|Make it again|make_en|English|Make the quiz/i);
      ev.on.picked = p2.picked || p2.err;
      const onSeen = await collect((x) => FORWARD_RX.test(x.txt || '') || /went wrong on my side|could not be (finished|started)|couldn.t start/i.test(x.txt || ''), 540000);
      ev.on.seen = brief(onSeen).slice(0, 8);
      ev.on.making = onSeen.some((x) => MAKING_RX.test(x.txt || ''));
      ev.on.pdf = onSeen.some((x) => x.doc || x.pdf);
      ev.on.forward = onSeen.some((x) => FORWARD_RX.test(x.txt || ''));
    }
  } catch (e) {
    ev.threw = short(e && e.message, 300);
  } finally {
    try { await api.restoreAppSettings({ settleMs: 0 }); } catch (_) {}
    try { api.closeFlow(); } catch (_) {}
    try { api.db('seed-coaching-session', ['--restore']); } catch (_) {}
    try { api.db('seed-class-quiz', ['--restore']); } catch (_) {}
  }
  if (ev.threw && !ev.off) return rec(ID, NAME, 'BLOCKED', { reason: 'the seed or the /quiz Flow did not open: ' + ev.threw }, t() - s);
  const off = ev.off || {}; const sentEv = ev.sent || {}; const on = ev.on || {};
  const ok = off.toldWhy && off.noQuizSent && sentEv.listed && sentEv.resent && on.making && on.pdf && on.forward;
  rec(ID, NAME, ok ? 'PASS' : 'FAIL', ev, t() - s);
};
