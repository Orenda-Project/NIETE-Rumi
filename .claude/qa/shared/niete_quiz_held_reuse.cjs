'use strict';
/**
 * training.feature — a recording held for its subject (T966 list, T967 Flow) and a child's class quiz taken up again
 * mid-quiz (T998), on the mock lane (bd-kbo9h0.31.20).
 *
 * T966/T967 were BLOCKED "the lane seeds no recorded-lesson transcript, and making one needs the transcription and
 * digest calls". Neither is needed: the held state is ONE quizzes row — status 'skipped', meta.skip_reason
 * 'subject_not_allowed' (transcript-quiz-offer markSkipped, after the digest named Islamiat) — on a completed coaching
 * session with a transcript (seed-coaching-session). The driver writes both, as the offer would have, and drives /quiz.
 *   T966: the list message, the rollback lever (the bot restarted with TRANSCRIPT_QUIZ_FLOW_ID unset); T967: the Flow.
 * T998 was BLOCKED "the minute wait is not clock-movable": the minute is the join lock's TTL
 * (videoquiz:<phone>:joinlock:<code>), so deleting that key IS the minute passing; the class quiz is seed-class-quiz.
 * Its "session_reused" line is read from the run's bot.log.
 */
const fs = require('fs');
const path = require('path');
const { parseBotLog, eventsNamed } = require('./niete_family_phone.cjs');

const OWNED = ['T966', 'T967', 'T998'];
const NAMES = {
  T966: 'A recording held for its subject is listed as under review and tapping it makes no quiz',
  T967: 'In the /quiz Flow a recording held for its subject offers nothing to make',
  T998: 'A child who sends the class quiz code again mid-quiz gets the same quiz back, not a new one',
};
const TRANSCRIPT = path.join(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'quiz', 'transcript-fractions-en.txt');
const HELD_TOPIC = 'QA held — the five pillars of Islam';

/** The quizzes row the offer leaves when the digest names a held subject (transcript-quiz-offer markSkipped). Pure. */
function heldQuizRow({ teacherId, coachingSessionId }) {
  return { teacher_id: teacherId, coaching_session_id: coachingSessionId, quiz_source: 'transcript', status: 'skipped',
    topic: HELD_TOPIC, subject: 'islamiat', language: 'en', meta: { step: 'skipped', skip_reason: 'subject_not_allowed', subject: 'islamiat', qa_seed: 'held' } };
}

/** The question line of a quiz message, and its number: a child's quiz heads it "*Question 2 of 4*", a module check
 *  "Q2/4". Whatever greets or gives feedback above the header is never the question. Pure. */
const NUM_RX = /Question (\d+) of (\d+)|Q(\d+)\/(\d+)/;
function questionOf(txt) {
  const lines = String(txt || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const h = lines.find((l) => NUM_RX.test(l));
  const m = h ? NUM_RX.exec(h) : null;
  const num = m ? [m[1] || m[3], m[2] || m[4]].join('/') : null;
  const after = h ? lines.slice(lines.indexOf(h) + 1) : lines;
  const q = after.find((l) => !/^[A-D][.)]\s/.test(l) && !/^(required|Choose answer)$/i.test(l)) || '';
  return { num, q };
}

exports.OWNED = OWNED;
exports.NAMES = NAMES;
exports.heldQuizRow = heldQuizRow;
exports.questionOf = questionOf;

exports.run = async (ctx) => {
  const { api, rec, want, sleep, t, canFlip, DBT, SC, restart, flipAll, brief, collect, dbJson } = ctx;
  const R = (id) => (verdict, ev, ms) => rec(id, NAMES[id], verdict, ev, ms);
  const mine = OWNED.filter((id) => want(id));
  if (!mine.length) return;
  if (!canFlip() || !SC || !SC.runDir()) { for (const id of mine) R(id)('BLOCKED', { reason: 'needs the run\'s own local database and stack (E2E_LOCAL_DB=1, RUN_DIR)' }, 0); return; }
  const { url, key } = DBT.dbCreds();
  const H = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const rest = async (method, q, body, prefer) => {
    const r = await fetch(`${url}/rest/v1/${q}`, { method, headers: { ...H, ...(prefer ? { Prefer: prefer } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const txt = await r.text(); let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (_) { j = txt; }
    if (!r.ok) throw new Error(`REST ${method} ${q.split('?')[0]} ${r.status}: ${String(txt).slice(0, 160)}`);
    return j;
  };
  const driverPhone = String(process.env.E2E_DRIVER || '').replace(/\D/g, '');
  const me = ((await rest('GET', `users?phone_number=eq.${driverPhone}&select=id`).catch(() => [])) || [])[0] || {};
  const logPath = path.join(SC.runDir(), 'bot.log');
  const logAt = () => { try { return fs.statSync(logPath).size; } catch (_) { return 0; } };
  const logSince = (at) => { try { return parseBotLog(fs.readFileSync(logPath).slice(at).toString('utf8')); } catch (_) { return []; } };
  const txtOf = (seen) => seen.map((x) => String(x.txt || '')).join(' | ');

  // ── T966 / T967 — a recording held for its subject ────────────────────────────────────────────────────────
  if (want('T966') || want('T967')) {
    let cs = null; let held = null; let restarted = null;
    try {
      cs = dbJson('seed-coaching-session', ['--transcript-file', TRANSCRIPT, '--language', 'en', '--topic', HELD_TOPIC, '--subject', 'islamiat']);
      if (!cs || !cs.id || !me.id) throw new Error('seed-coaching-session wrote no session: ' + JSON.stringify(cs).slice(0, 120));
      [held] = await rest('POST', 'quizzes', [heldQuizRow({ teacherId: me.id, coachingSessionId: cs.id })], 'return=representation');
      const quizRows = async () => (await rest('GET', `quizzes?coaching_session_id=eq.${cs.id}&select=id,status,meta`)) || [];
      const unchanged = (rows) => rows.length === 1 && rows[0].id === held.id && rows[0].status === 'skipped' && (rows[0].meta || {}).skip_reason === 'subject_not_allowed';
      await flipAll([['quiz_one_door', false], ['quiz_first_door', false]], 2000);

      if (want('T966')) {
        const s = t(); const ev = {};
        restarted = await restart({ TRANSCRIPT_QUIZ_FLOW_ID: '' });   // the list message: the Flow's rollback lever
        await api.resetFlow(); await api.freshReset();
        await api.sendWait('/quiz', 30000);
        const seen = await collect(api, 4000);
        const list = seen.find((x) => x.list && (x.list.rows || []).length);
        const rows = list ? list.list.rows : [];
        const row = rows.find((r) => /Under review/.test(String(r.description || '')) || /Under review/.test(String(r.title || '')));
        ev.list = { restarted: !!(restarted && restarted.ok), rows: rows.map((r) => `${r.title} · ${String(r.description || '').slice(0, 60)}`).slice(0, 10), heldRow: row ? `${row.title} · ${row.description}` : null };
        let tap = [];
        if (row) { await api.freshReset(); await api.tapId('list', row.id, row.title); tap = await collect(api, 8000); }
        const after = await quizRows();
        ev.tap = { replies: brief(tap), heldLine: /still being reviewed, so I can.t make one from this recording yet/.test(txtOf(tap)), toOtherLessons: /Send \/quiz to see your other lessons/.test(txtOf(tap)) };
        ev.noQuiz = { rows: after.map((q) => ({ status: q.status, skip: (q.meta || {}).skip_reason })), unchanged: unchanged(after) };
        const ok = !!row && !/no quiz yet|Make/i.test(String(row.description || '')) && tap.length === 1 && ev.tap.heldLine && ev.tap.toOtherLessons && ev.noQuiz.unchanged;
        R('T966')(!(restarted && restarted.ok) ? 'BLOCKED' : ok ? 'PASS' : 'FAIL', !(restarted && restarted.ok) ? { reason: 'could not restart the bot without TRANSCRIPT_QUIZ_FLOW_ID (the list message)', ...ev } : ev, t() - s);
        if (restarted && restarted.ok) { await restart({}); restarted = null; }
      }

      if (want('T967')) {
        const s = t(); const ev = {};
        await api.resetFlow(); await api.freshReset();
        await api.sendWait('/quiz', 30000);
        const op = await api.openFlow('.+');
        const pr = op.ok ? await api.flowProbe() : { items: [] };
        const rows = (pr.items || []).filter((i) => i.kind !== 'footer');
        const row = rows.find((i) => /Under review/.test(String(i.hay || '') + ' ' + String(i.text || '')));
        ev.list = { opened: op.ok, err: op.err, screen: pr.screen, rows: rows.map((i) => String(i.hay || i.text || '').slice(0, 70)).slice(0, 8), heldRow: row ? String(row.hay || row.text).slice(0, 120) : null };
        let lesson = null;
        if (row) {
          const k = await api.flowClick(String(row.text), { settleMs: 3000, exact: true, id: row.id });
          lesson = await api.flowProbe();
          ev.open = { clicked: k.ok, err: k.err, screen: lesson.screen, text: String(lesson.text || '').slice(0, 300),
            makeButtons: (lesson.items || []).filter((i) => i.kind === 'option').map((i) => String(i.text || '').slice(0, 40)) };
        }
        const after = await quizRows();
        ev.noQuiz = { unchanged: unchanged(after) };
        const txt = String((lesson && lesson.text) || '');
        const ok = op.ok && !!row && lesson && ev.open.makeButtons.length === 0
          && /Under review/.test(txt) && /still being reviewed/.test(txt) && /other lessons are ready to quiz/.test(txt) && ev.noQuiz.unchanged;
        R('T967')(ok ? 'PASS' : 'FAIL', ev, t() - s);
        api.closeFlow(); await api.resetFlow();
      }
    } catch (e) {
      for (const id of ['T966', 'T967']) if (want(id)) R(id)('BLOCKED', { reason: 'the held-recording block threw: ' + String((e && e.message) || e).slice(0, 200) }, 0);
    } finally {
      if (restarted && restarted.ok) await restart({});
      try { if (held) await rest('DELETE', `quizzes?id=eq.${held.id}`, null, 'return=minimal'); } catch (_) {}
      try { api.db('seed-coaching-session', ['--restore']); } catch (_) {}
      await api.restoreAppSettings({ settleMs: 0 });
    }
  }

  // ── T998 — the class quiz code sent again mid-quiz gives the same quiz back ──────────────────────────────
  if (want('T998')) {
    const s = t(); const ev = {};
    const PREFIX = '9230098';
    try {
      const q = dbJson('seed-class-quiz', ['--language', 'en']);
      if (!q || !q.code) throw new Error('seed-class-quiz wrote no share code: ' + JSON.stringify(q).slice(0, 120));
      const phone = PREFIX + String(Math.floor(1e4 + Math.random() * 8.9e4));
      const kid = api.as(phone);
      const isQ = (x) => !!((x.list && (x.list.rows || []).length) || (x.btns || []).some((b) => /^[A-D]$|Choose answer/.test(b)));
      const waitQ = async (ms) => { const t0 = Date.now(); const seen = []; while (Date.now() - t0 < ms) { for (const x of await kid.fresh()) { seen.push(x); if (isQ(x)) return { q: x, seen }; } await sleep(1000); } return { q: null, seen }; };
      // join: greeting → Start (the WHO Flow) → question 1
      await kid.resetFlow(); await kid.freshReset();
      const g = await kid.sendWait('QUIZ-' + q.code, 20000);
      if ((g.btns || []).some((b) => /^Start$/.test(b))) {
        const op = await kid.openFlow('^Start$');
        if (op.ok) {
          await kid.flowType('Saad', { field: 'student_name' }); await kid.flowType('Grade 3', { field: 'student_class' });
          const pr = await kid.flowProbe(); const f = (pr.items || []).find((i) => i.kind === 'footer');
          if (f) await kid.flowClick(String(f.text), { settleMs: 3000, exact: true });
          kid.closeFlow();
        }
      } else if (/name/i.test(g.txt || '')) { await kid.sendWait('Saad', 20000); await kid.sendWait('Grade 3', 20000); }
      const w1 = await waitQ(60000);
      if (!w1.q) throw new Error('the child never reached question 1: ' + String(g.txt || '').slice(0, 100));
      ev.q1 = questionOf(w1.q.txt);
      // answer question 1 (the first row / button), then question 2 arrives
      await kid.freshReset();
      if (w1.q.list && w1.q.list.rows.length) await kid.tapId('list', w1.q.list.rows[0].id, w1.q.list.rows[0].title);
      else await kid.tapAndWait((w1.q.btns || [])[0], 30000);
      const w2 = await waitQ(60000);
      if (!w2.q) throw new Error('question 2 never came after answering question 1');
      ev.q2 = questionOf(w2.q.txt);
      const sessions = async () => (await rest('GET', `quiz_sessions?quiz_id=eq.${q.quizId}&select=id,status,student_id`)) || [];
      ev.sessionsBefore = (await sessions()).length;
      // "more than a minute later": the one-minute join lock is a Redis key with that TTL — gone, as after the minute
      const lockKey = `videoquiz:${phone}:joinlock:${q.code}`;
      ev.lock = await SC.redis(['DEL', lockKey]);
      const at = logAt();
      await kid.freshReset();
      await kid.sendWait('QUIZ-' + q.code, 20000);
      const w3 = await waitQ(15000);
      ev.again = { replies: brief(w3.seen), q: w3.q ? questionOf(w3.q.txt) : null };
      ev.sessionsAfter = (await sessions()).length;
      const reused = eventsNamed(logSince(at), 'video_quiz.session_reused').map((e) => e.fields);
      ev.reusedLog = reused;
      const ok = ev.again.q && ev.again.q.q === ev.q2.q && ev.again.q.num === ev.q2.num && ev.sessionsBefore === 1 && ev.sessionsAfter === 1
        && reused.length === 1 && reused[0].sessionId && Number(reused[0].atIndex) === 1;
      R('T998')(ok ? 'PASS' : 'FAIL', ev, t() - s);
    } catch (e) {
      R('T998')('BLOCKED', { reason: 'the mid-quiz rejoin leg threw: ' + String((e && e.message) || e).slice(0, 200), ...ev }, t() - s);
    } finally {
      try { api.db('seed-class-quiz', ['--restore', '--child-prefix', PREFIX]); } catch (_) {}
    }
  }
};
