'use strict';
/**
 * training.feature — the teacher's "same child?" join queue on the mock lane (bd-kbo9h0.31.20): T754 T755 T756 T939.
 *
 * They were BLOCKED "the queue is a portal class-tab page … the mock lane runs only the bot". The page is a view; the
 * queue, the taps and "Link this class's quiz codes" are the BOT's routes, which the portal only forwards with the
 * teacher from its own session (web-quiz-internal.routes: GET /teacher/queue, POST /teacher/queue/decide,
 * POST /teacher/queue/link-codes). The lane's bot serves them, so the driver calls them as the portal would, on a
 * roster and chat children it writes into the run's own database. The automatic join is the job's own call
 * (bot/scripts/e2e/sweep.js backward-join, a dry run: the labels it would act on).
 *
 * Every row written here carries import_run_id = RUN_TAG (students) or is deleted by id in the finally.
 */
const OWNED = ['T754', 'T755', 'T756', 'T939'];
const NAMES = {
  T754: 'With web_quiz_identity_canon on, my "same child?" queue pairs a chat child with one child on my class list',
  T755: 'Only my tap joins a child, once, and I can undo it',
  T756: '"Link this class\'s quiz codes" binds only my unbound codes to my own class',
  T939: 'The automatic join never undoes my "Different", and a child I joined still holds back their look-alike',
};

/** A queue row carries first names, the grade and the class only: never a phone, a surname or a device. Pure. */
function rowLeaks(row, { phones = [], surnames = [] } = {}) {
  const s = JSON.stringify(row || {});
  const out = [];
  for (const p of phones) if (p && s.includes(String(p).slice(-7))) out.push('phone');
  for (const n of surnames) if (n && new RegExp(`\\b${n}\\b`).test(s)) out.push('surname:' + n);
  if (/device/i.test(Object.keys(row || {}).join(' '))) out.push('device');
  return out;
}

exports.OWNED = OWNED;
exports.NAMES = NAMES;
exports.rowLeaks = rowLeaks;

exports.run = async (ctx) => {
  const { api, rec, want, t, canFlip, DBT, SC, restart, flipAll, GATE_SETTLE } = ctx;
  const R = (id) => (verdict, ev, ms) => rec(id, NAMES[id], verdict, ev, ms);
  const mine = OWNED.filter((id) => want(id));
  if (!mine.length) return;
  const blockAll = (why) => { for (const id of mine) R(id)('BLOCKED', { reason: why }, 0); };
  if (!canFlip() || !SC || !SC.runDir()) return blockAll('needs the run\'s own local database and stack (E2E_LOCAL_DB=1, RUN_DIR)');
  const { url, key } = DBT.dbCreds();
  const H = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const rest = async (method, q, body, prefer) => {
    const r = await fetch(`${url}/rest/v1/${q}`, { method, headers: { ...H, ...(prefer ? { Prefer: prefer } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const txt = await r.text(); let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (_) { j = txt; }
    if (!r.ok) throw new Error(`REST ${method} ${q.split('?')[0]} ${r.status}: ${String(txt).slice(0, 160)}`);
    return j;
  };
  const one = async (method, q, body) => ((await rest(method, q, body, 'return=representation')) || [])[0];
  const RUN_TAG = 'qa-jq-' + Date.now().toString(36);
  const INTERNAL = 'mock-lane-jq-' + Math.random().toString(36).slice(2, 10);
  const ports = SC.ports();
  const wq = async (method, p, body) => {
    const r = await fetch(`http://127.0.0.1:${ports.bot}/api/internal/wq${p}`, { method, headers: { 'Content-Type': 'application/json', 'x-api-key': INTERNAL }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) { j = null; }
    return { status: r.status, body: j };
  };
  const driverPhone = String(process.env.E2E_DRIVER || '').replace(/\D/g, '');
  const cleanup = { lists: [], quizzes: [], codes: [], classes: [], schools: [] };
  let restarted = null;
  try {
    const me = (await rest('GET', `users?phone_number=eq.${driverPhone}&select=id`))[0];
    if (!me) return blockAll('the driver teacher has no users row on the run\'s database');
    restarted = await restart({ INTERNAL_API_KEY: INTERNAL, WEB_QUIZ_KID_KEY: 'mock-lane-kid-key' });
    const sw = await flipAll([['web_quiz_hub', true], ['web_quiz_identity_canon', true], ['quiz_student_join', false]], GATE_SETTLE);
    if (!(restarted && restarted.ok) || !sw.ok) return blockAll('could not restart the bot with an internal key, or set web_quiz_identity_canon: ' + JSON.stringify({ restarted, sw }).slice(0, 160));

    // ── the seed: my class (a classes row of a school the seed holds), its list, and children ────────────────
    // a school to hang the classes on: the seed's first, else one of ours (the lane's seed release holds none)
    let school = (await rest('GET', 'schools?select=id&limit=1'))[0];
    if (!school) { school = await one('POST', 'schools', [{ name: 'QA join-queue school ' + RUN_TAG, region: 'qa', is_probable_test: true }]); cleanup.schools.push(school.id); }
    const mkClass = async (grade) => { const c = await one('POST', 'classes', [{ school_id: school.id, grade_code: grade, section: 'A', session_code: '2026-2027', created_by_user_id: me.id }]); cleanup.classes.push(c.id); return c; };
    const myClass = await mkClass('grade_4'); const otherClass = await mkClass('grade_5');   // grade_levels / sections / academic_sessions codes
    const list = await one('POST', 'student_lists', [{ user_id: me.id, class_name: 'Class 4', academic_year: '2026-27', class_id: myClass.id, is_active: true }]);
    cleanup.lists.push(list.id);
    const kid = (name, extra) => one('POST', 'students', [{ student_name: name, status: 'active', is_active: true, import_run_id: RUN_TAG, ...extra }]);
    const P = () => '92347' + String(Math.floor(1e6 + Math.random() * 8.9e6));
    // the roster: Ayesha Khan (two look-alikes on two family phones), Sara Ali (one look-alike: the strict join), Bilal Ahmed
    const rAyesha = await kid('Ayesha Khan', { list_id: list.id });
    const rSara = await kid('Sara Ali', { list_id: list.id });
    const rBilal = await kid('Bilal Ahmed', { list_id: list.id });
    const pA1 = P(); const pA2 = P(); const pS = P(); const pB = P();
    const lA1 = await kid('Ayesha Khan', { enrolled_by_user_id: me.id, phone: pA1, self_reported_class: 'Grade 4' });
    const lA2 = await kid('Ayesha Khan', { enrolled_by_user_id: me.id, phone: pA2, self_reported_class: 'Grade 4' });
    const lS = await kid('Sara Ali', { enrolled_by_user_id: me.id, phone: pS, self_reported_class: 'Grade 4' });
    const lB = await kid('Bilal', { enrolled_by_user_id: me.id, phone: pB, self_reported_class: 'Grade 4' });   // every typed word in one roster name: 'probable'
    // another teacher's class-list child (T755's refusal)
    // another teacher: any other user row the seed holds (never messaged; it only owns a class list and a code here)
    const other = (await rest('GET', `users?id=neq.${me.id}&select=id&order=created_at.asc&limit=1`).catch(() => []))[0] || null;
    const otherList = other ? await one('POST', 'student_lists', [{ user_id: other.id, class_name: 'Class 4', academic_year: '2026-27', is_active: true }]) : null;
    if (otherList) cleanup.lists.push(otherList.id);
    const rOther = otherList ? await kid('Ayesha Khan', { list_id: otherList.id }) : null;

    const queue = async () => { const r = await wq('GET', `/teacher/queue?teacher=${me.id}`); return { status: r.status, rows: (r.body && r.body.rows) || [], tiers: (r.body && r.body.tiers_served) || [] }; };
    const decide = (loose, cand, decision, teacher = me.id) => wq('POST', '/teacher/queue/decide', { teacher, loose_id: loose.id, candidate_id: cand.id, decision });
    const stu = async (s) => (await rest('GET', `students?id=eq.${s.id}&select=id,status,merged_into,is_active`))[0];
    const logOf = async (loose) => (await rest('GET', `merge_log?loose_id=eq.${loose.id}&select=decision,source,tier,teacher_id&order=decided_at.asc`)) || [];
    const pairOf = (rows, loose, cand) => rows.find((x) => x.loose_id === loose.id && x.candidate_id === cand.id) || null;
    // my kept queue (web-quiz-join-queue queueKey): dropped where a step must be worked out afresh, not read from the cache
    const keptKey = 'wq:jq:t:' + require('crypto').createHash('sha256').update(String(me.id)).digest('hex').slice(0, 16);
    const fresh = async () => { await SC.redis(['DEL', keptKey]); return queue(); };

    // ── T754 — the queue pairs a chat child with one class-list child ───────────────────────────────────────
    if (want('T754')) {
      const s = t(); const ev = {};
      const q = await queue();
      const a1 = pairOf(q.rows, lA1, rAyesha); const a2 = pairOf(q.rows, lA2, rAyesha);
      ev.on = { status: q.status, tiers: q.tiers, rows: q.rows.map((x) => ({ first: x.first, candidate_first: x.candidate_first, grade: x.grade, class: x.class_id === myClass.id ? 'mine' : x.class_id, tier: x.evidence && x.evidence.tier })) };
      ev.leaks = q.rows.flatMap((x) => rowLeaks(x, { phones: [pA1, pA2, pS, pB], surnames: ['Khan', 'Ali', 'Ahmed'] }));
      ev.sameNameOtherPhone = { bothInQueue: !!(a1 && a2), notJoined: (await stu(lA1)).merged_into === null && (await stu(lA2)).merged_into === null };
      ev.strictNotQueued = !pairOf(q.rows, lS, rSara);                 // a lone same-name child is the job's, not the queue's
      ev.probableNotShown = !pairOf(q.rows, lB, rBilal) && !q.tiers.includes('probable');
      await flipAll([['web_quiz_identity_canon', false]], GATE_SETTLE);
      const off = await queue();
      ev.off = { rows: off.rows.length, tiers: off.tiers };
      await flipAll([['web_quiz_identity_canon', true]], GATE_SETTLE);
      const ok = q.status === 200 && a1 && a2 && a1.first === 'Ayesha' && a1.candidate_first === 'Ayesha' && a1.grade === 4 && a1.class_id === myClass.id
        && !ev.leaks.length && ev.sameNameOtherPhone.notJoined && ev.strictNotQueued && ev.probableNotShown && off.rows.length === 0 && off.tiers.length === 0;
      R('T754')(ok ? 'PASS' : 'FAIL', ev, t() - s);
    }

    // ── T755 — only my tap joins, once; Undo separates; another teacher's list child is refused ─────────────
    if (want('T755') || want('T939')) {
      const s = t(); const ev = {};
      const same1 = await decide(lA1, rAyesha, 'same');
      const after1 = await stu(lA1); const log1 = await logOf(lA1);
      const same2 = await decide(lA1, rAyesha, 'same');
      const log2 = await logOf(lA1);
      ev.same = { first: same1.body, merged: after1.merged_into === rAyesha.id && after1.status === 'merged', logged: log1.map((x) => `${x.decision}/${x.source}/${x.tier}`),
        again: same2.body, logAfterAgain: log2.length };
      // T939 reads the queue and the job while lA1 is joined
      const qJoined = await fresh();
      const jobJoined = await SC.sweep('backward-join', {});
      ctx._t939 = { joined: { lA2InQueue: !!pairOf(qJoined.rows, lA2, rAyesha), lA2Label: jobJoined && jobJoined.result && jobJoined.result.labels ? jobJoined.result.labels[lA2.id] : null } };
      const undo = await decide(lA1, rAyesha, 'undo');
      const afterU = await stu(lA1); const logU = await logOf(lA1);
      ev.undo = { body: undo.body, separated: afterU.merged_into === null && afterU.status === 'active', logged: logU.map((x) => x.decision) };
      const theirs = rOther ? await decide(lA2, rOther, 'same') : { body: null };
      const lA2now = await stu(lA2);
      ev.otherTeachersChild = { body: theirs.body, untouched: lA2now.merged_into === null, logRows: (await logOf(lA2)).length };
      const ok = same1.body && same1.body.ok === true && ev.same.merged && log1.length === 1 && log1[0].decision === 'same' && log1[0].teacher_id === me.id
        && same2.body && same2.body.already === true && log2.length === 1
        && undo.body && undo.body.ok === true && ev.undo.separated && logU.map((x) => x.decision).join(',') === 'same,undo'
        && rOther && theirs.body && theirs.body.ok === false && ev.otherTeachersChild.untouched && ev.otherTeachersChild.logRows === 0;
      if (want('T755')) R('T755')(ok ? 'PASS' : 'FAIL', ev, t() - s);
    }

    // ── T939 — the automatic join never undoes my "Different"; a joined child still holds back its look-alike ───
    if (want('T939')) {
      const s = t(); const ev = { ...(ctx._t939 || {}) };
      const before = await SC.sweep('backward-join', {});
      ev.strictBefore = before && before.result && before.result.labels ? before.result.labels[lS.id] : null;   // the rule alone would join Sara
      const no = await decide(lS, rSara, 'no');
      const after = await SC.sweep('backward-join', {});
      const labels = (after && after.result && after.result.labels) || {};
      ev.different = { body: no.body, label: labels[lS.id], refusedCount: after && after.result && after.result.counts ? after.result.counts.refused_by_teacher : null, saraStill: (await stu(lS)).merged_into === null };
      // after T755's Undo: Ayesha's two look-alikes are both back, neither joined by the job
      ev.afterUndo = { lA1: labels[lA1.id], lA2: labels[lA2.id], bothInQueue: (await fresh()).rows.filter((x) => x.candidate_id === rAyesha.id).length };
      const ok = ev.joined && ev.joined.lA2InQueue && ev.joined.lA2Label === 'blocked'
        && ev.strictBefore === 'strict' && no.body && no.body.ok === true && ev.different.label === 'refused_by_teacher' && Number(ev.different.refusedCount) >= 1 && ev.different.saraStill
        && ev.afterUndo.lA1 === 'blocked' && ev.afterUndo.lA2 === 'blocked' && ev.afterUndo.bothInQueue === 2;
      R('T939')(ok ? 'PASS' : 'FAIL', ev, t() - s);
    }

    // ── T756 — "Link this class's quiz codes" binds only my unbound codes to my own class ───────────────────
    if (want('T756')) {
      const s = t(); const ev = {};
      const quiz = await one('POST', 'quizzes', [{ teacher_id: me.id, quiz_source: 'lp_v8', topic: 'QA link codes', status: 'sent', language: 'en', meta: { qa_seed: RUN_TAG } }]);
      cleanup.quizzes.push(quiz.id);
      const code = async (q, teacherId, classId) => { const c = await one('POST', 'quiz_share_codes', [{ code: 'QJ' + Math.random().toString(36).slice(2, 8).toUpperCase(), quiz_id: q.id, teacher_user_id: teacherId, topic: 'QA', language: 'en', active: true, class_id: classId || null }]); cleanup.codes.push(c.id); return c; };
      const free1 = await code(quiz, me.id); const free2 = await code(quiz, me.id);
      const bound = await code(quiz, me.id, otherClass.id);
      let theirs = null;
      if (other) { const oq = await one('POST', 'quizzes', [{ teacher_id: other.id, quiz_source: 'lp_v8', topic: 'QA other', status: 'sent', language: 'en', meta: { qa_seed: RUN_TAG } }]); cleanup.quizzes.push(oq.id); theirs = await code(oq, other.id); }
      const classOf = async (c) => (await rest('GET', `quiz_share_codes?id=eq.${c.id}&select=class_id`))[0].class_id;
      const notMine = await wq('POST', '/teacher/queue/link-codes', { teacher: me.id, class_id: otherClass.id });
      const first = await wq('POST', '/teacher/queue/link-codes', { teacher: me.id, class_id: myClass.id });
      const second = await wq('POST', '/teacher/queue/link-codes', { teacher: me.id, class_id: myClass.id });
      ev.notMyClass = notMine.body; ev.first = first.body; ev.second = second.body;
      ev.after = { free1: await classOf(free1) === myClass.id, free2: await classOf(free2) === myClass.id, bound: await classOf(bound) === otherClass.id, theirs: theirs ? (await classOf(theirs)) === null : null };
      const ok = notMine.body && notMine.body.linked === 0 && notMine.body.reason === 'not_your_class'
        && first.body && first.body.linked >= 2 && second.body && second.body.linked === 0
        && ev.after.free1 && ev.after.free2 && ev.after.bound && ev.after.theirs === true;
      R('T756')(ok ? 'PASS' : 'FAIL', ev, t() - s);
    }
  } catch (e) {
    for (const id of mine) R(id)('BLOCKED', { reason: 'the join-queue block threw: ' + String((e && e.message) || e).slice(0, 220) }, 0);
  } finally {
    const del = (q) => rest('DELETE', q, null, 'return=minimal').catch(() => {});
    await del(`merge_log?teacher_id=not.is.null&loose_id=in.(${(await rest('GET', `students?import_run_id=eq.${RUN_TAG}&select=id`).catch(() => [])).map((x) => x.id).join(',') || '00000000-0000-0000-0000-000000000000'})`);
    if (cleanup.codes.length) await del(`quiz_share_codes?id=in.(${cleanup.codes.join(',')})`);
    if (cleanup.quizzes.length) await del(`quizzes?id=in.(${cleanup.quizzes.join(',')})`);
    await del(`students?import_run_id=eq.${RUN_TAG}&merged_into=not.is.null`);
    await del(`students?import_run_id=eq.${RUN_TAG}`);
    if (cleanup.lists.length) await del(`student_lists?id=in.(${cleanup.lists.join(',')})`);
    if (cleanup.classes.length) await del(`classes?id=in.(${cleanup.classes.join(',')})`);
    if (cleanup.schools.length) await del(`schools?id=in.(${cleanup.schools.join(',')})`);
    await api.restoreAppSettings({ settleMs: 0 });
    if (restarted && restarted.ok) await restart({});
  }
};
