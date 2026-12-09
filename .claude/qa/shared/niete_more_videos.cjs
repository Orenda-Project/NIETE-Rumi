'use strict';
/**
 * niete_more_videos — training T194 on the mock lane: a lesson picked from "Watch another video" (bd-kbo9h0.31.28).
 *
 * After a class quiz the child's page offers more lesson videos (GET /api/internal/wq/videos/:code) and starts one
 * (POST /videos/start), which mints ONE code per class code and video quiz, carrying the class teacher's name; the child
 * plays it as themself (POST /session with from_st). Every Then step of T194 is what those routes and the database
 * answer. What the lane lacked was the lesson bank's video quizzes: its seed keeps student_videos but no quizzes (a
 * per-teacher table, never seeded), so the list was empty. The web lane's fixture (web-quiz-bank.json: real sandbox
 * rows, read-only) is seeded here too — its ready grade 4 Science video quizzes, through PostgREST, on the run's OWN
 * database only — under a class code of a teacher of our own (a synthetic users row no message reaches). Every row this
 * block wrote is removed after it.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const ENGINE = path.join(__dirname, '..', 'engine', 'bin');
const short = (x, n = 200) => String(x == null ? '' : x).slice(0, n);
const V = (c, ev) => [c ? 'PASS' : 'FAIL', ev];
const Bank = require('./web-quiz-bank-fixture.cjs');

/** The fixture's ready video quizzes of one grade and subject and their questions, as PostgREST rows (pure). */
function bankRows(fx, { grade, subject }) {
  const quizzes = (fx.quizzes || []).filter((z) => z.quiz_source === 'video' && z.status === 'ready' && z.video_id
    && String(z.grade) === String(grade) && String(z.subject).toLowerCase() === String(subject).toLowerCase())
    .map((z) => Object.fromEntries(Bank.QUIZ_COLS.filter((c) => c in z).map((c) => [c, z[c]])));
  const ids = new Set(quizzes.map((z) => z.id));
  const questions = (fx.questions || []).filter((q) => ids.has(q.quiz_id))
    .map((q) => Object.fromEntries(Bank.Q_COLS.filter((c) => c in q).map((c) => [c, q[c]])));
  return { quizzes, questions };
}
/** Did the bot log video_quiz.report_scheduled for this share code id (pino-pretty entries, ANSI stripped)? */
function reportScheduled(text, shareCodeId) {
  const entries = [];
  for (const l of String(text || '').replace(/\x1b\[[0-9;]*m/g, '').split('\n')) {
    if (/^\[\d{4}-\d\d-\d\d /.test(l) || !entries.length) entries.push(l); else entries[entries.length - 1] += '\n' + l;
  }
  return entries.some((e) => /video_quiz\.report_scheduled\b/.test(e) && e.includes(shareCodeId));
}
exports.bankRows = bankRows;
exports.reportScheduled = reportScheduled;

const NAME = 'A lesson picked from "Watch another video" keeps the teacher\'s name and sends the teacher no extra report';

exports.run = async ({ rec, want, sleep, seenIds }) => {
  if (!want('T194') || seenIds.has('T194')) return;
  const R = (verdict, ev, ms = 0) => { if (!seenIds.has('T194')) rec('T194', NAME, verdict, ev, ms); };
  const DBT = require(path.join(ENGINE, 'db-target.cjs'));
  const SC = require(path.join(ENGINE, 'stack-control.cjs'));
  if (!DBT.canFlipGlobal()) return R('BLOCKED', { reason: 'GLOBAL_SWITCH: this block writes quizzes and children — only on the run\'s own local database (E2E_LOCAL_DB=1)' });
  if (!SC.runDir() || !SC.ports()) return R('BLOCKED', { reason: 'no RUN_DIR: the bot is restarted with a web quiz key by stack-control, which needs the mock stack' });

  const { url: dbUrl, key: dbKey } = DBT.dbCreds();
  const DH = { apikey: dbKey, Authorization: `Bearer ${dbKey}`, 'Content-Type': 'application/json' };
  const rest = async (method, p, body, prefer) => {
    const r = await fetch(`${dbUrl}/rest/v1/${p}`, { method, headers: { ...DH, ...(prefer ? { Prefer: prefer } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const txt = await r.text(); let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (_) { j = txt; }
    return { ok: r.ok, status: r.status, rows: j };
  };
  const get = async (p) => { const r = await rest('GET', p); return r.ok && Array.isArray(r.rows) ? r.rows : []; };
  const ins = async (table, rows, prefer = 'return=representation') => {
    const r = await rest('POST', table, rows, prefer);
    if (!r.ok) throw new Error(`${table} insert ${r.status}: ${short(JSON.stringify(r.rows), 200)}`);
    return r.rows;
  };
  const del = (p) => rest('DELETE', p, undefined, 'return=minimal');

  const KEY = 'mock-lane-mv-' + crypto.randomBytes(6).toString('hex');
  const SECRET = 'mock-lane-mv-secret-' + crypto.randomBytes(6).toString('hex');
  let port = SC.ports().bot;
  const wq = async (method, p, body) => {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/internal/wq${p}`, { method, headers: { 'Content-Type': 'application/json', 'x-api-key': KEY }, body: body === undefined ? undefined : JSON.stringify(body) });
      const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (_) { j = txt ? short(txt, 160) : null; }
      return { status: r.status, body: j };
    } catch (e) { return { status: 0, body: { err: short(e.message, 120) } }; }
  };
  const device = () => crypto.randomBytes(16).toString('base64url');
  const stSid = (st) => { try { return JSON.parse(Buffer.from(String(st).split('.')[0], 'base64url').toString('utf8')).sid; } catch (_) { return null; } };
  const sessionRow = async (id) => (id ? (await get(`quiz_sessions?id=eq.${id}&select=*`))[0] || null : null);
  const botLog = path.join(SC.runDir(), 'bot.log');
  const logSize = () => { try { return fs.statSync(botLog).size; } catch (_) { return 0; } };
  const logSince = (from) => { try { return fs.readFileSync(botLog).slice(from).toString('utf8'); } catch (_) { return ''; } };
  const playOn = async (code, who, dev = device()) => {
    const q = await wq('GET', `/quiz/${code}`);
    const qs = (q.body && q.body.quiz && q.body.quiz.questions) || [];
    const s = await wq('POST', '/session', { code, device_ref: dev, ...who });
    if (s.status !== 200 || !s.body || !s.body.st) return { ok: false, start: { status: s.status, body: s.body }, questions: qs.length };
    await wq('POST', '/answers', { st: s.body.st, a: qs.map((x) => ({ qid: x.qid, slot: x.correct_slot, ms: 1500 })) });
    const f = await wq('POST', '/finish', { st: s.body.st });
    const sid = stSid(s.body.st);
    return { ok: f.status === 200, st: s.body.st, sid, row: await sessionRow(sid), finish: f, questions: qs.length };
  };

  const s0 = Date.now();
  const made = { users: [], quizzes: [], bankQuizzes: [], codes: [] };
  let restarted = null;
  try {
    // ── seed: the fixture's grade 4 Science video quizzes whose video the run's seed holds, and a class code ──
    const rows = bankRows(Bank.load(), { grade: '4', subject: 'Science' });
    const have = new Set((await get(`student_videos?id=in.(${rows.quizzes.map((z) => z.video_id).join(',')})&migration_status=eq.done&superseded_by=is.null&select=id`)).map((v) => v.id));
    const live = rows.quizzes.filter((z) => have.has(z.video_id));
    if (live.length < 1) return R('BLOCKED', { reason: 'none of the fixture\'s grade 4 Science lesson videos is in this run\'s seed (student_videos), so no video quiz can be hung on one', fixture: rows.quizzes.length });
    const already = new Set((await get(`quizzes?id=in.(${live.map((z) => z.id).join(',')})&select=id`)).map((z) => z.id));
    const fresh = live.filter((z) => !already.has(z.id));
    if (fresh.length) { await ins('quizzes', fresh, 'return=minimal'); made.bankQuizzes.push(...fresh.map((z) => z.id)); }
    const qs = rows.questions.filter((q) => fresh.some((z) => z.id === q.quiz_id));
    if (qs.length) await ins('quiz_questions', qs, 'return=minimal');
    const [T] = await ins('users', [{ phone_number: '1000008' + String(Date.now()).slice(-6), name: 'Rehana Testwala', role: 'teacher', region: 'ICT', is_test_user: true, registration_completed: true, preferred_language: 'en' }]);
    made.users.push(T.id);
    const [q] = await ins('quizzes', [{ teacher_id: T.id, quiz_source: 'lp_v8', topic: 'QA more videos class quiz', grade: '4', subject: 'Science', language: 'en', status: 'sent',
      total_students_sent: 0, total_students_completed: 0, meta: { step: 'done', source: 'lp_offer', qa_seed: 'more-videos' } }]);
    made.quizzes.push(q.id);
    await ins('quiz_questions', [['What do plants need to make food?', 'Sunlight', 'Sand', 'Plastic', 'Stones', 'A'], ['Which is a magnet attracted to?', 'Wood', 'Iron', 'Paper', 'Glass', 'B']]
      .map(([qt, a, b, c, d, corr], i) => ({ quiz_id: q.id, sort_order: i + 1, external_id: `qa:mv:${q.id}:${i + 1}`, question_text: qt, option_a: a, option_b: b, option_c: c, option_d: d, correct_option: corr, explanation: 'QA seed', difficulty_level: 1 })), 'return=minimal');
    const code = 'M' + crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 5);
    const [C] = await ins('quiz_share_codes', [{ code, quiz_id: q.id, teacher_user_id: T.id, teacher_name: T.name, topic: 'QA more videos class quiz', language: 'en', active: true, expires_at: new Date(Date.now() + 30 * 86400000).toISOString() }]);
    made.codes.push(C.id);

    restarted = await SC.restart('bot', { INTERNAL_API_KEY: KEY, WEB_QUIZ_TOKEN_SECRET: SECRET });
    port = SC.ports().bot;
    if (!(restarted && restarted.ok)) return R('BLOCKED', { reason: 'could not restart the bot with a web quiz key: ' + short(JSON.stringify(restarted), 160) });
    const log0 = logSize();

    // ── two children of my class finish my quiz; a third finishes it and picks no lesson ──
    const amna = await playOn(code, { new: { name: 'Amna Testwala', force: true } });
    const bilal = await playOn(code, { new: { name: 'Bilal Testwala', force: true } });
    const chand = await playOn(code, { new: { name: 'Chand Testwala', force: true } });
    if (!(amna.ok && bilal.ok && chand.ok)) return R('BLOCKED', { reason: 'the class quiz could not be finished on the lane: ' + short(JSON.stringify({ amna: amna.start || amna.finish, bilal: bilal.start, chand: chand.start }), 240) });
    const list = await wq('GET', `/videos/${code}?st=${encodeURIComponent(amna.st)}`);
    const vids = (list.body && list.body.videos) || [];
    const vid = (vids.find((v) => live.some((z) => z.video_id === v.vid)) || {}).vid;
    if (!vid) return R('BLOCKED', { reason: '"Watch another video" listed no seeded lesson', list: { status: list.status, body: list.body } });
    // ── the lesson picked: ONE code for my class and that video, made the first time, carrying my name ──
    const first = await wq('POST', '/videos/start', { code, st: amna.st, vid });
    const later = await wq('POST', '/videos/start', { code, st: bilal.st, vid });
    const vcode = first.body && first.body.code;
    const vrow = vcode ? (await get(`quiz_share_codes?code=eq.${vcode}&select=id,code,quiz_id,teacher_user_id,teacher_name,parent_share_code_id,invited_by_student_id,video_id`))[0] : null;
    const minted = vrow ? await get(`quiz_share_codes?parent_share_code_id=eq.${C.id}&invited_by_student_id=is.null&select=id`) : [];
    // ── each child plays it as themself (from_st), under its own league table ──
    const amnaV = vcode ? await playOn(vcode, { from_st: amna.st }) : { ok: false };
    const bilalV = vcode ? await playOn(vcode, { from_st: bilal.st }) : { ok: false };
    const boardV = vcode ? await wq('GET', `/board/${vcode}?st=${encodeURIComponent(amnaV.st || '')}`) : null;
    const boardC = await wq('GET', `/board/${code}?st=${encodeURIComponent(amna.st)}`);
    // ── a friend's challenge code from my class quiz still counts toward my class code ──
    const cc = amna.finish && amna.finish.body && amna.finish.body.challenge_code;
    const friend = cc ? await playOn(cc, { new: { name: 'Faris Testwala', force: true } }) : { ok: false };
    await sleep(1500);
    const logText = logSince(log0);
    const claimV = vrow ? await SC.redis(['GET', 'vq:report:scheduled:' + vrow.id]) : { ok: false };
    const claimC = await SC.redis(['GET', 'vq:report:scheduled:' + C.id]);
    const rowsOf = (b) => ((b && b.body && (b.body.rows || b.body.table || b.body.board)) || []);
    const checks = {
      oneCodeForClassAndVideo: first.status === 200 && !!vrow && vrow.parent_share_code_id === C.id && vrow.video_id === vid && !vrow.invited_by_student_id && minted.length === 1,
      carriesMyName: !!vrow && vrow.teacher_user_id === T.id && vrow.teacher_name === T.name,
      laterChildSameCode: later.status === 200 && later.body && later.body.code === vcode,
      playsAsThemself: amnaV.ok && bilalV.ok && !!amnaV.row && amnaV.row.student_id === amna.row.student_id && amnaV.row.share_code_id === vrow.id && !!bilalV.row && bilalV.row.student_id === bilal.row.student_id,
      ownLeagueTable: !!boardV && boardV.status === 200 && rowsOf(boardV).length === 2 && boardC.status === 200 && rowsOf(boardC).length === 3,
      noReportForThatCode: !reportScheduled(logText, vrow ? vrow.id : '-') && claimV.ok && !claimV.out,
      myOwnCodeStillReported: claimC.ok && !!claimC.out,
      friendCountsTowardClass: friend.ok && !!friend.row && friend.row.share_code_id === C.id && friend.row.invited_by_student_id === amna.row.student_id,
    };
    R(...V(Object.values(checks).every(Boolean), { checks, listed: vids.length, picked: vid, first: { status: first.status, code: vcode }, later: { status: later.status, code: later.body && later.body.code },
      code: vrow && { parent_is_class_code: vrow.parent_share_code_id === C.id, teacher_name: vrow.teacher_name, minted: minted.length },
      boards: { lesson: boardV && { status: boardV.status, n: rowsOf(boardV).length }, class: { status: boardC.status, n: rowsOf(boardC).length } },
      report: { lessonCodeScheduledLine: reportScheduled(logText, vrow ? vrow.id : '-'), lessonCodeClaim: claimV.ok ? short(claimV.out, 40) : claimV.err, classCodeClaim: claimC.ok ? short(claimC.out, 40) : claimC.err },
      friend: friend.row && { share_code_is_class_code: friend.row.share_code_id === C.id, invited_by_amna: friend.row.invited_by_student_id === amna.row.student_id },
      seeded: { bankQuizzes: live.length, inserted: fresh.length } }), Date.now() - s0);
  } catch (e) {
    R('BLOCKED', { reason: 'the more-videos block threw: ' + short(e && e.stack || e, 300) }, Date.now() - s0);
  } finally {
    try {
      if (made.codes.length) {
        const all = await get(`quiz_share_codes?or=(parent_share_code_id.in.(${made.codes.join(',')}),id.in.(${made.codes.join(',')}))&select=id`);
        const allIds = [...new Set([...made.codes, ...all.map((x) => x.id)])];
        const sess = await get(`quiz_sessions?share_code_id=in.(${allIds.join(',')})&select=id,student_id`);
        const kids = [...new Set(sess.map((x) => x.student_id).filter(Boolean))];
        if (sess.length) { await del(`quiz_answers?session_id=in.(${sess.map((x) => x.id).join(',')})`); await del(`quiz_sessions?id=in.(${sess.map((x) => x.id).join(',')})`); }
        await del(`quiz_share_codes?parent_share_code_id=in.(${made.codes.join(',')})`);
        await del(`quiz_share_codes?id=in.(${made.codes.join(',')})`);
        if (kids.length) { await del(`quiz_share_codes?invited_by_student_id=in.(${kids.join(',')})`); await del(`students?id=in.(${kids.join(',')})`); }
      }
      for (const ids of [made.quizzes, made.bankQuizzes]) if (ids.length) { await del(`quiz_questions?quiz_id=in.(${ids.join(',')})`); await del(`quizzes?id=in.(${ids.join(',')})`); }
      if (made.users.length) await del(`users?id=in.(${made.users.join(',')})`);
    } catch (_) { /* the run's database is dropped with the run */ }
    if (restarted) { try { await SC.restart('bot', {}); } catch (_) {} }
    R('BLOCKED', { reason: 'the more-videos block ended before T194 was recorded' });
  }
};
