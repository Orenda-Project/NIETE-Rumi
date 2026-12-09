'use strict';
/**
 * niete_class_lists — the teacher's class lists on the web quiz, driven on the mock lane (bd-kbo9h0.31.28).
 *
 *   identity v2 (app_settings web_quiz_identity = 'v2'): T410 T411 T412 T497 T498 T413 T414 T415
 *   the child identity store on top of it (web_quiz_hub + web_quiz_identity_canon): T699
 *   the roll-number class list (app_settings web_quiz_roster_id): T165 T212 T210 T213
 *   the teacher's Undo of a saved place on that list (the Jugnu tab, POST /api/internal/tr/unbind/:token): T937
 *
 * Every Then step of these is what the bot's /api/internal/wq routes answer (web-quiz-internal.routes.js): the one
 * card, the tiebreaker asked, which class, "Who played?", "This is <name>", "Add to 4-A", which class the code was for.
 * The lane's bot serves those routes, so they are driven over HTTP, as training-webquiz-api.cjs drives the rest of the
 * web quiz. What they lacked was the class list: the lane's seed has no classes / class_enrollments / student_lists
 * for any teacher. plan() is the class list each scenario's Given names; run() writes it into the run's OWN database
 * (refused anywhere else: DBT.canFlipGlobal), with teachers of its own — synthetic users rows that no message ever
 * reaches, so the driver teacher's account and every other scenario are untouched — and removes every row it wrote.
 *
 * The page's drawing of each answer (the screens of wq.js on the portal) is not driven here; the lines that are only
 * the page's drawing are named in each scenario's evidence (`page`).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const ENGINE = path.join(__dirname, '..', 'engine', 'bin');
const short = (x, n = 200) => String(x == null ? '' : x).slice(0, n);
const V = (c, ev) => [c ? 'PASS' : 'FAIL', ev];

const V2 = ['T410', 'T411', 'T412', 'T497', 'T498', 'T413', 'T414', 'T415', 'T699'];
const ROLL = ['T165', 'T212', 'T210', 'T213'];
const JUGNU = ['T937'];
const OWNED = [...V2, ...ROLL, ...JUGNU];

// ── the class lists the Givens name (pure: the guard test reads it) ─────────────────────────────────────────────
const FIRSTS30 = ['Aamir', 'Bushra', 'Daniyal', 'Erum', 'Fahad', 'Ghazala', 'Haris', 'Iqra', 'Junaid', 'Khadija', 'Laiba',
  'Danish', 'Mahnoor', 'Nabeel', 'Owais', 'Parveen', 'Qasim', 'Rida', 'Shoaib', 'Tayyaba', 'Umair', 'Warda', 'Yasir',
  'Zunaira', 'Adeel', 'Bilqees', 'Faisal', 'Hamna', 'Imran', 'Javeria'];
function plan() {
  const kid = (name, roll, father = null, extra = {}) => ({ name, roll, father, ...extra });
  return {
    pastedTwice: 'Zoya Khan',
    otherClassChild: 'Bilal',      // a 4-B child: never a match on a 4-A code (T410)
    nearOf: 'Omar',                // "Omer" typed → the teacher is offered Omar (T412)
    onlyIn5A: { roll: 41, first: 'Zoya' },
    twinFirst: 'Zain',
    classes: [
      { key: '4A', teacher: 'T', grade: 'grade_4', section: 'A', kids: [
        kid('Danish Kamal', 1, 'Kamal Khan'), kid('Ali Raza', 2, 'Raza Hussain'), kid('Ali Naveed', 3, 'Naveed Akhtar'),
        kid('Sana Bibi', 4, 'Iqbal Ahmed'), kid('Sana Bibi', 5, 'Tariq Mehmood'), kid('Hina Bibi', 6), kid('Hina Bibi', 7),
        kid('Omar Farooq', 8, 'Farooq Azam'), kid('Zoya Khan', 9, 'Khan Sahib'), kid('Zoya Khan', 10, 'Khan Sahib'),
        kid('Maryam Ali', null, 'Ali Asghar', { merged: true }),
      ] },
      { key: '4B', teacher: 'T', grade: 'grade_4', section: 'B', kids: [kid('Bilal Shah', 1, 'Shah Nawaz'), kid('Sara Ahmed', 2, 'Ahmed Ali')] },
      { key: '3B', teacher: 'T', grade: 'grade_3', section: 'B', kids: [kid('Kiran Butt', 1, 'Butt Sahib')] },
      { key: '5A', teacher: 'T3', grade: 'grade_5', section: 'A', kids: [kid('Fatima Noor', 1, 'Noor Din')] },
    ],
    // the roll-number lists (student_lists + students.list_id) of teacher T2: class_name is the grade, so the label is "3-B"
    lists: [
      { label: '3-B', className: '3', section: 'B', kids: [kid('Zain Ahmed', 1), kid('Zain Malik', 2), kid('Kamran Butt', 3)] },
      { label: '5-A', className: '5', section: 'A', kids: [kid('Usman Ghani', 1), kid('Zoya Testwala', 41)] },
      { label: '4-A', className: '4', section: 'A', kids: FIRSTS30.map((f, i) => kid(f + ' Testwala', i + 1)) },
    ],
  };
}

// ── pure judges ─────────────────────────────────────────────────────────────────────────────────────────────────
/** A card: exactly {chip, first, animal} (+ cls when `cls` is expected), a first name only, no digits. */
function cardOnly(c, { cls = null } = {}) {
  if (!c || typeof c !== 'object') return false;
  const want = ['animal', 'chip', 'first', ...(cls ? ['cls'] : [])].sort().join(',');
  return Object.keys(c).sort().join(',') === want && typeof c.first === 'string' && !!c.first && !/\s|\d/.test(c.first)
    && (!cls || c.cls === cls);
}
/** The words that appear anywhere in a body's JSON. */
function leaks(body, words) { const s = body == null ? '' : JSON.stringify(body); return (words || []).filter((w) => s.includes(w)); }
/** The pino-pretty entries of one event in a log slice (a "[time] LEVEL: name" line and its indented field lines). */
function eventEntries(text, name) {
  const entries = [];
  for (const l of String(text || '').replace(/\x1b\[[0-9;]*m/g, '').split('\n')) {
    if (/^\[\d{4}-\d\d-\d\d /.test(l) || !entries.length) entries.push(l); else entries[entries.length - 1] += '\n' + l;
  }
  return entries.filter((e) => new RegExp(': ' + name.replace(/\./g, '\\.') + '\\s*($|\\n)').test(e.split('\n')[0] + '\n'));
}
/** One field of a pino-pretty entry ("    key: value"), JSON-parsed when it can be; undefined when absent. */
function fieldOf(entry, key) {
  const m = new RegExp('^\\s+' + key + ': (.*)$', 'm').exec(String(entry || ''));
  if (!m) return undefined;
  try { return JSON.parse(m[1]); } catch (_) { return m[1]; }
}
/** GET lines of one table in a query-log slice whose query carries `needle`. */
function readsIn(text, table, needle) {
  return String(text || '').split('\n').filter((l) => l.startsWith('GET ' + table + '?') && (!needle || l.includes(needle))).length;
}

exports.plan = plan;
exports.judges = { cardOnly, leaks, readsIn, eventEntries, fieldOf };
exports.OWNED = OWNED;

// ── the run ─────────────────────────────────────────────────────────────────────────────────────────────────────
exports.run = async ({ rec, want, sleep, seenIds }) => {
  const NAMES = { ...require('./training-webquiz-api.cjs').NAMES,
    T699: 'With web_quiz_identity_canon on, a new name typed again on the same phone for the same teacher is the same child',
    T937: 'With web_quiz_events_v2 on, my Undo of a child\'s saved place is counted like the family\'s own undo' };
  const mine = OWNED.filter((id) => want(id));
  if (!mine.length) return;
  const R = (id, verdict, ev, ms = 0) => { if (want(id) && !seenIds.has(id)) rec(id, NAMES[id], verdict, ev, ms); };
  const blockAll = (why, ids = mine) => ids.forEach((id) => R(id, 'BLOCKED', { reason: why }));

  const DBT = require(path.join(ENGINE, 'db-target.cjs'));
  const SC = require(path.join(ENGINE, 'stack-control.cjs'));
  const RunSql = require('./niete_run_sql.cjs');
  if (!DBT.canFlipGlobal()) return blockAll('GLOBAL_SWITCH: this block writes classes, children and app_settings — only on the run\'s own local database (E2E_LOCAL_DB=1)');
  if (!SC.runDir() || !SC.ports()) return blockAll('no RUN_DIR: the bot is restarted with a web quiz key by stack-control, which needs the mock stack');

  const { url: dbUrl, key: dbKey } = DBT.dbCreds();
  const DH = { apikey: dbKey, Authorization: `Bearer ${dbKey}`, 'Content-Type': 'application/json' };
  const rest = async (method, p, body, prefer) => {
    const r = await fetch(`${dbUrl}/rest/v1/${p}`, { method, headers: { ...DH, ...(prefer ? { Prefer: prefer } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const txt = await r.text(); let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (_) { j = txt; }
    return { ok: r.ok, status: r.status, rows: j };
  };
  const get = async (p) => { const r = await rest('GET', p); return r.ok && Array.isArray(r.rows) ? r.rows : []; };
  const ins = async (table, rows) => {
    const r = await rest('POST', table, rows, 'return=representation');
    if (!r.ok) throw new Error(`${table} insert ${r.status}: ${short(JSON.stringify(r.rows), 200)}`);
    return r.rows;
  };
  const patch = (p, body) => rest('PATCH', p, body, 'return=minimal');
  const del = (p) => rest('DELETE', p, undefined, 'return=minimal');
  const setting = {
    read: async (k) => { const rows = await get(`app_settings?select=value&key=eq.${k}`); return rows[0] ? { value: rows[0].value } : null; },
    put: (k, v) => rest('POST', 'app_settings?on_conflict=key', { key: k, value: v, updated_at: new Date().toISOString() }, 'resolution=merge-duplicates,return=minimal'),
    drop: (k) => del(`app_settings?key=eq.${k}`),
  };
  const touched = new Map();
  const flip = async (k, v) => { if (!touched.has(k)) touched.set(k, await setting.read(k)); return v === undefined ? setting.drop(k) : setting.put(k, v); };

  const KEY = 'mock-lane-cl-' + crypto.randomBytes(6).toString('hex');
  const SECRET = 'mock-lane-cl-secret-' + crypto.randomBytes(6).toString('hex');
  const Tok = require(path.join(ROOT, 'bot', 'shared', 'services', 'quiz', 'web-quiz-token.js'));
  const signed = (fn) => { const was = process.env.WEB_QUIZ_TOKEN_SECRET; process.env.WEB_QUIZ_TOKEN_SECRET = SECRET; try { return fn(Tok); } finally { if (was === undefined) delete process.env.WEB_QUIZ_TOKEN_SECRET; else process.env.WEB_QUIZ_TOKEN_SECRET = was; } };
  const chipOf = (scId, studentId) => signed((T) => T.chipId(scId, studentId));
  const previewOf = (sc, teacherId) => signed((T) => T.signPreview({ shareCodeId: sc.id, teacherUserId: teacherId }));
  const device = () => crypto.randomBytes(16).toString('base64url');
  const botLog = path.join(SC.runDir(), 'bot.log');
  const logSize = () => { try { return fs.statSync(botLog).size; } catch (_) { return 0; } };
  const logHas = (from, re) => { try { return re.test(fs.readFileSync(botLog).slice(from).toString('utf8').replace(/\x1b\[[0-9;]*m/g, '')); } catch (_) { return false; } };

  let port = SC.ports().bot;
  const wq = async (method, p, body) => {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/internal/wq${p}`, { method, headers: { 'Content-Type': 'application/json', 'x-api-key': KEY }, body: body === undefined ? undefined : JSON.stringify(body) });
      const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (_) { j = txt ? short(txt, 160) : null; }
      return { status: r.status, body: j };
    } catch (e) { return { status: 0, body: { err: short(e.message, 120) } }; }
  };
  const restartBot = async () => { const r = await SC.restart('bot', { INTERNAL_API_KEY: KEY, WEB_QUIZ_TOKEN_SECRET: SECRET }); port = SC.ports().bot; return r; };
  const getQuiz = (code, q = '') => wq('GET', `/quiz/${code}${q}`);
  const start = (code, who, dev = device()) => wq('POST', '/session', { code, device_ref: dev, ...who });
  const stSid = (st) => { try { return JSON.parse(Buffer.from(String(st).split('.')[0], 'base64url').toString('utf8')).sid; } catch (_) { return null; } };
  const sessionRow = async (id) => (id ? (await get(`quiz_sessions?id=eq.${id}&select=*`))[0] || null : null);
  const studentRow = async (id) => (id ? (await get(`students?id=eq.${id}&select=id,student_name,status,merged_into,is_active,roll_number,list_id`))[0] || null : null);
  // questions of every seeded quiz are the same four (seedQuiz), so one key answers all
  const QS = [['What is 3 tens and 7 ones?', '37', '73', '10', '307', 'A'], ['Which number has 5 in the tens place?', '15', '51', '5', '105', 'B'],
    ['How many ones are in 42?', '4', '42', '2', '24', 'C'], ['Which is the largest number?', '29', '92', '19', '91', 'B']];
  let quizQs = null;   // the first code's questions: every seeded quiz has the same four (their ids differ per quiz)
  const qsByCode = new Map();   // code → [{qid, correct_slot, options}] of THAT code's quiz (a qid of another quiz is not an answer)
  const questionsOf = async (code) => {
    if (!qsByCode.has(code)) { const r = await getQuiz(code); qsByCode.set(code, (r.body && r.body.quiz && r.body.quiz.questions) || []); }
    return qsByCode.get(code);
  };
  const answers = (qs, pattern) => qs.map((q, i) => ({ qid: q.qid, slot: pattern[i] ? q.correct_slot : ((q.options || []).map((o) => o.slot).find((s) => s !== q.correct_slot) || 'A'), ms: 1500 }));
  const rightN = (n) => [0, 1, 2, 3].map((i) => i < n);
  /** start (who) → answers (pattern) → finish; → { ok, st, sid, row, finish } */
  const play = async (code, who, pattern, dev = device()) => {
    const qs = await questionsOf(code);
    const s = await start(code, who, dev);
    if (s.status !== 200 || !s.body || !s.body.st) return { ok: false, start: { status: s.status, body: s.body }, dev };
    const a = await wq('POST', '/answers', { st: s.body.st, a: answers(qs, pattern) });
    const f = await wq('POST', '/finish', { st: s.body.st });
    const sid = stSid(s.body.st);
    return { ok: f.status === 200, st: s.body.st, sid, row: await sessionRow(sid), finish: f, answers: { status: a.status }, questions: qs.length, dev };
  };
  const fail = (x) => (x && !x.ok ? { start: x.start || null, answers: x.answers || null, finish: x.finish ? { status: x.finish.status, body: x.finish.body } : null, questions: x.questions } : undefined);

  const P = plan();
  const made = { users: [], schools: [], classes: [], lists: [], students: [], quizzes: [], codes: [] };
  const ids = {};       // name → student id (first row of that name) per class key: ids['4A:Danish Kamal']
  const rows = {};      // class key → [{id, name, roll}]
  const cls = {};       // class key → class id
  const listOf = {};    // list label → { id, kids:[{id,name,roll}] }
  const codes = {};     // label → { id, code, quizId, teacher, p }
  let restarted = null;
  let colHidden = false;
  try {
    // ── seed: a school, three teachers of our own, their classes, children, enrolments, lists ───────────────────
    let school = (await get('schools?select=id&limit=1'))[0];
    if (!school) { [school] = await ins('schools', [{ name: 'QA class lists ' + Date.now(), region: 'qa', is_probable_test: true }]); made.schools.push(school.id); }
    const stamp = String(Date.now()).slice(-6);
    const teacher = async (tag, name) => { const [u] = await ins('users', [{ phone_number: '1000007' + stamp + tag, name, role: 'teacher', region: 'ICT', is_test_user: true, registration_completed: true, preferred_language: 'en' }]); made.users.push(u.id); return u; };
    const T = await teacher('1', 'Kamran Saeed'); const T2 = await teacher('2', 'Saima Rauf'); const T3 = await teacher('3', 'Nadia Rauf');
    const who = { T, T2, T3 };
    for (const c of P.classes) {
      const [row] = await ins('classes', [{ school_id: school.id, grade_code: c.grade, section: c.section, session_code: '2026-2027', is_active: true, created_by_user_id: who[c.teacher].id }]);
      made.classes.push(row.id); cls[c.key] = row.id;
      await ins('class_teachers', [{ class_id: row.id, teacher_user_id: who[c.teacher].id, is_class_teacher: true, is_active: true }]);
      const studs = await ins('students', c.kids.map((k) => ({ school_id: school.id, student_name: k.name, father_name: k.father, roll_number: k.roll, status: 'active', is_active: true, enrolled_by_user_id: who[c.teacher].id })));
      made.students.push(...studs.map((s) => s.id));
      rows[c.key] = studs.map((s, i) => ({ id: s.id, name: c.kids[i].name, roll: c.kids[i].roll, merged: !!c.kids[i].merged }));
      rows[c.key].forEach((k) => { if (!ids[c.key + ':' + k.name]) ids[c.key + ':' + k.name] = k.id; });
      await ins('class_enrollments', rows[c.key].map((k) => ({ class_id: row.id, student_id: k.id, roll_number: k.roll, enrolled_on: new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10), is_active: true })));
    }
    const danish = ids['4A:Danish Kamal'];
    const merged = rows['4A'].find((k) => k.merged);
    await patch(`students?id=eq.${merged.id}`, { status: 'merged', merged_into: danish, is_active: false });
    // 4-B's mirror list (student_lists.class_id): a quiz bound to that list is a quiz "for 4-B" (T415's fallback by quiz)
    const [mirror4B] = await ins('student_lists', [{ user_id: T.id, class_name: 'Grade 4 - B', section: 'B', academic_year: '2026-27', class_id: cls['4B'], is_active: true }]);
    made.lists.push(mirror4B.id);
    for (const l of P.lists) {
      const [row] = await ins('student_lists', [{ user_id: T2.id, class_name: l.className, section: l.section, academic_year: '2026-27', is_active: true }]);
      made.lists.push(row.id);
      const studs = await ins('students', l.kids.map((k) => ({ school_id: school.id, student_name: k.name, roll_number: k.roll, list_id: row.id, status: 'active', is_active: true })));
      made.students.push(...studs.map((s) => s.id));
      listOf[l.label] = { id: row.id, kids: studs.map((s, i) => ({ id: s.id, name: l.kids[i].name, roll: l.kids[i].roll })) };
    }
    // ── quizzes and their hand-out codes (four hand-written questions each, no model call) ─────────────────────
    const seedQuiz = async (label, { teacherRow, grade = '4', classKey = null, listId = null }) => {
      const [q] = await ins('quizzes', [{ teacher_id: teacherRow.id, quiz_source: 'lp_v8', topic: 'QA class list quiz ' + label, grade, subject: 'Science', language: 'en', status: 'sent', list_id: listId,
        total_students_sent: 0, total_students_completed: 0, meta: { step: 'done', source: 'lp_offer', qa_seed: 'class-lists' } }]);
      made.quizzes.push(q.id);
      await ins('quiz_questions', QS.map(([qt, a, b, c, d, corr], i) => ({ quiz_id: q.id, sort_order: i + 1, external_id: `qa:cl:${q.id}:${i + 1}`, question_text: qt, option_a: a, option_b: b, option_c: c, option_d: d, correct_option: corr, explanation: 'QA seed', difficulty_level: 1 })));
      const code = 'Q' + crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 5);
      const [sc] = await ins('quiz_share_codes', [{ code, quiz_id: q.id, teacher_user_id: teacherRow.id, teacher_name: teacherRow.name, topic: 'QA class list quiz ' + label, language: 'en', active: true,
        expires_at: new Date(Date.now() + 30 * 86400000).toISOString(), ...(classKey ? { class_id: cls[classKey] } : {}) }]);
      made.codes.push(sc.id);
      codes[label] = { id: sc.id, code, quizId: q.id, teacher: teacherRow.id, p: previewOf(sc, teacherRow.id) };
      return codes[label];
    };
    await seedQuiz('A1', { teacherRow: T, classKey: '4A' });   // T410 T411 T413 T415
    await seedQuiz('A2', { teacherRow: T, classKey: '4A' });   // T412 T497 T498
    await seedQuiz('A3', { teacherRow: T, classKey: '4A' });   // the next quiz (T412, T497)
    await seedQuiz('AW', { teacherRow: T, classKey: '4A' });   // a WhatsApp code: its sessions carry no device (T413)
    await seedQuiz('U', { teacherRow: T });                    // sent without a class, grade 4: 4-A or 4-B (T414)
    await seedQuiz('U2', { teacherRow: T });                   // the same, never bound: its class stays unknown (T413)
    await seedQuiz('L', { teacherRow: T, listId: mirror4B.id }); // a quiz bound to 4-B's list (T415)
    await seedQuiz('G3', { teacherRow: T, grade: '3' });       // grade 3: T's only grade-3 class is 3-B (T415)
    await seedQuiz('S', { teacherRow: T3, grade: '5' });       // T3's only class (T415)
    await seedQuiz('R1', { teacherRow: T2 });                  // the roll-number list quizzes: grade 4 (T165)
    await seedQuiz('R2', { teacherRow: T2 });                  // T210
    await seedQuiz('R3', { teacherRow: T2 });                  // T213
    await seedQuiz('RG3', { teacherRow: T2, grade: '3' });     // T212
    await seedQuiz('RG2', { teacherRow: T2, grade: '2' });     // T212: no list of grade 2

    // ── switches: identity v2 on, the roll-number list off; the bot restarted with this run's key and secret ───
    await flip('web_quiz_identity', 'v2');
    await flip('web_quiz_roster_id', undefined);
    restarted = await restartBot();
    if (!(restarted && restarted.ok)) return blockAll('could not restart the bot with a web quiz key: ' + short(JSON.stringify(restarted), 160));
    const q0 = await getQuiz(codes.A1.code);
    quizQs = (q0.body && q0.body.quiz && q0.body.quiz.questions) || [];
    qsByCode.set(codes.A1.code, quizQs);
    if (q0.status !== 200 || quizQs.length !== 4) return blockAll('GET /quiz on the seeded 4-A code answered ' + q0.status + ': ' + short(JSON.stringify(q0.body), 200));
    const card1 = (r) => (r.body && r.body.candidates) || [];
    const at = (r) => ({ status: r.status, body: r.body });

    // ══ T410 — a child of my class finds themselves by name, never another child ═══════════════════════════════
    let s = Date.now();
    const r410 = {};
    if (want('T410') || want('T413') || want('T415')) {
      r410.ask = await start(codes.A1.code, { new: { name: 'Danish' } });
      const c = card1(r410.ask)[0];
      r410.dev = device();
      r410.play = c ? await play(codes.A1.code, { chip: c.chip, via: 'name' }, rightN(4), r410.dev) : { ok: false };
      r410.other = await start(codes.A1.code, { new: { name: P.otherClassChild } });
      r410.merged = await start(codes.A1.code, { new: { name: 'Maryam' } });
      const checks = {
        oneCard: r410.ask.status === 409 && r410.ask.body.error === 'is_this_you' && card1(r410.ask).length === 1 && cardOnly(c) && c.first === 'Danish',
        noSurnameFatherNumber: leaks(r410.ask.body, ['Kamal', 'Khan', 'roll', 'number', 'father']).length === 0,
        playsAsListChild: r410.play.ok && !!r410.play.row && r410.play.row.student_id === danish,
        sessionCarries4A: !!r410.play.row && r410.play.row.student_class === '4-A',
        otherClassNever: r410.other.status === 409 && r410.other.body.error === 'not_found',
        mergedNever: r410.merged.status === 409 && r410.merged.body.error === 'not_found',
      };
      R('T410', ...V(Object.values(checks).every(Boolean), { checks, ask: at(r410.ask), session: r410.play.row && { student_is_danish: r410.play.row.student_id === danish, student_class: r410.play.row.student_class },
        otherClass: at(r410.other), mergedAway: at(r410.merged), page: 'the "Are you Danish?" screen and its "Yes, it\'s me" button are wq.js drawing this one card' }), Date.now() - s);
    }

    // ══ T411 — two children share a name: the child is asked about themselves ═════════════════════════════════
    if (want('T411')) {
      s = Date.now();
      const A1 = codes.A1;
      const ali = await start(A1.code, { new: { name: 'Ali' } });
      const aliFull = await start(A1.code, { new: { name: 'Ali', full_name: 'Ali Raza' } });
      const sana = await start(A1.code, { new: { name: 'Sana' } });
      const sanaNoFather = await start(A1.code, { new: { name: 'Sana', father: null } });
      const sanaFive = await start(A1.code, { new: { name: 'Sana', father: null, number: 5 } });
      const hina = await start(A1.code, { new: { name: 'Hina' } });
      const hinaNoNumber = await start(A1.code, { new: { name: 'Hina', number: null } });
      const hinaPlays = await start(A1.code, { new: { name: 'Hina', number: null, force: true } });
      const hinaRow = await sessionRow(hinaPlays.body && hinaPlays.body.st ? stSid(hinaPlays.body.st) : null);
      const zoya = await start(A1.code, { new: { name: 'Zoya' } });
      const hinas = rows['4A'].filter((k) => /^Hina /.test(k.name)).map((k) => k.id);
      const sanaTariq = rows['4A'].find((k) => k.name === 'Sana Bibi' && k.roll === 5).id;
      const zoyas = rows['4A'].filter((k) => k.name === P.pastedTwice).map((k) => k.id);
      const checks = {
        aliAsksFullName: ali.status === 409 && ali.body.error === 'ask_more' && ali.body.need === 'full_name' && ali.body.first === 'Ali' && leaks(ali.body, ['Raza', 'Naveed']).length === 0,
        fullNameOneCard: aliFull.status === 409 && aliFull.body.error === 'is_this_you' && card1(aliFull).length === 1 && cardOnly(card1(aliFull)[0]) && card1(aliFull)[0].chip === chipOf(A1.id, ids['4A:Ali Raza']),
        sanaAsksFather: sana.status === 409 && sana.body.error === 'ask_more' && sana.body.need === 'father' && leaks(sana.body, ['Iqbal', 'Tariq']).length === 0,
        thenTheListNumber: sanaNoFather.status === 409 && sanaNoFather.body.error === 'ask_more' && sanaNoFather.body.need === 'number',
        numberOneCard: sanaFive.status === 409 && sanaFive.body.error === 'is_this_you' && card1(sanaFive).length === 1 && card1(sanaFive)[0].chip === chipOf(A1.id, sanaTariq),
        hinaAsksNumber: hina.status === 409 && hina.body.error === 'ask_more' && hina.body.need === 'number',
        hinaIsThatHowItIsWritten: hinaNoNumber.status === 409 && hinaNoNumber.body.error === 'not_found' && hinaNoNumber.body.same === 2 && hinaNoNumber.body.typed === 'Hina',
        hinaStillPlays: hinaPlays.status === 200 && !!hinaRow && !!hinaRow.student_id && !hinas.includes(hinaRow.student_id),
        pastedTwiceOneCard: zoya.status === 409 && zoya.body.error === 'is_this_you' && card1(zoya).length === 1 && zoyas.map((id) => chipOf(A1.id, id)).includes(card1(zoya)[0].chip),
      };
      R('T411', ...V(Object.values(checks).every(Boolean), { checks, ali: at(ali), aliFull: at(aliFull), sana: at(sana), sanaNoFather: at(sanaNoFather), sanaFive: at(sanaFive), hina: at(hina), hinaNoNumber: at(hinaNoNumber),
        hinaPlays: { status: hinaPlays.status, newChild: !!hinaRow && !hinas.includes(hinaRow.student_id) }, zoya: at(zoya), page: 'the question screens and "Is that how your name is written?" are wq.js drawing these answers' }), Date.now() - s);
    }

    // ══ T414 — a code sent without a class: the child is asked the class until I say which ═════════════════════
    if (want('T414')) {
      s = Date.now();
      const U = codes.U;
      const b0 = await getQuiz(U.code);
      const idn0 = b0.body && b0.body.cls && b0.body.cls.identity;
      const which = await start(U.code, { new: { name: 'Sara' } });
      const offered = (which.body && which.body.classes) || [];
      const k4B = (offered.find((c) => c.label === '4-B') || {}).key;
      const none = await start(U.code, { new: { name: 'Zubair' }, list: 'none' });
      const sara = await start(U.code, { new: { name: 'Sara' }, list: k4B });
      const danishIn4B = await start(U.code, { new: { name: 'Danish' }, list: k4B });
      const bind = await wq('POST', '/who/class', { code: U.code, p: U.p, key: k4B });
      const boundRow = (await get(`quiz_share_codes?id=eq.${U.id}&select=class_id`))[0] || {};
      const next = await start(U.code, { new: { name: 'Sara' } });
      const b1 = await getQuiz(U.code);
      const idn1 = b1.body && b1.body.cls && b1.body.cls.identity;
      const checks = {
        pageAsksClass: !!idn0 && idn0.class.state === 'ambiguous' && (idn0.class.ask || []).map((c) => c.label).sort().join(',') === '4-A,4-B',
        whichClass: which.status === 409 && which.body.error === 'which_class' && offered.map((c) => c.label).sort().join(',') === '4-A,4-B' && !!k4B,
        myClassIsNotHere: none.status === 200 && !!none.body.st,
        matchedInside4B: sara.status === 409 && sara.body.error === 'is_this_you' && card1(sara).length === 1 && cardOnly(card1(sara)[0], { cls: '4-B' }) && card1(sara)[0].chip === chipOf(U.id, ids['4B:Sara Ahmed']),
        only4B: danishIn4B.status === 409 && danishIn4B.body.error === 'not_found',
        boundToClass: bind.status === 200 && bind.body.ok === true && bind.body.class && bind.body.class.label === '4-B' && boundRow.class_id === cls['4B'],
        nextNotAsked: next.status === 409 && next.body.error === 'is_this_you' && !!idn1 && idn1.class.state === 'known' && idn1.class.label === '4-B',
      };
      R('T414', ...V(Object.values(checks).every(Boolean), { checks, boot: idn0, which: at(which), notHere: { status: none.status }, sara: at(sara), danishIn4B: at(danishIn4B), bind: at(bind), next: at(next), bootAfter: idn1,
        page: '"Which class are you in?" with its buttons and "My class is not here" are wq.js drawing cls.identity.class.ask / the which_class answer' }), Date.now() - s);
    }

    // ══ T415 — identity v2 off, an invited friend, a database without the new column ══════════════════════════
    if (want('T415')) {
      s = Date.now();
      const A1 = codes.A1; const ev = {};
      // (a) identity v2 off: the code is joined as before — chips on the page, a new name plays, no v2 question
      await flip('web_quiz_identity', undefined);
      await restartBot();
      const offQ = await getQuiz(A1.code);
      const offNew = await start(A1.code, { new: { name: 'Yasir', cls: '4' } });
      const offDanish = await start(A1.code, { new: { name: 'Danish' } });
      ev.off = { identity: offQ.body && offQ.body.cls && offQ.body.cls.identity, chips: offQ.body && offQ.body.cls && Array.isArray(offQ.body.cls.chips) ? offQ.body.cls.chips.length : null, newName: offNew.status, danish: at(offDanish) };
      const offOk = offQ.status === 200 && !ev.off.identity && ev.off.chips != null && offNew.status === 200
        && offDanish.status === 409 && offDanish.body.error === 'maybe_you';   // today's path: the remembered player's chip, never a v2 question
      // (b) v2 on, an invited friend: a name only, a new child, never the class list
      await flip('web_quiz_identity', 'v2');
      await restartBot();
      const cc = r410.play && r410.play.finish && r410.play.finish.body && r410.play.finish.body.challenge_code;
      const fq = cc ? await getQuiz(cc) : null;
      const fIdn = fq && fq.body && fq.body.cls && fq.body.cls.identity;
      const friend = cc ? await start(cc, { new: { name: 'Danish' } }) : null;
      const fRow = friend && friend.body && friend.body.st ? await sessionRow(stSid(friend.body.st)) : null;
      ev.friend = { challenge: cc || null, boot: fIdn, start: friend && { status: friend.status }, session: fRow && { invited_by_danish: fRow.invited_by_student_id === danish, is_danish: fRow.student_id === danish, share_code_is_class_code: fRow.share_code_id === A1.id } };
      const friendOk = !!fIdn && fIdn.invited === true && fIdn.class.state === 'none' && !!friend && friend.status === 200
        && !!fRow && fRow.invited_by_student_id === danish && fRow.student_id !== danish && fRow.share_code_id === A1.id;
      // (c) the code's class column not on the database: the class comes from the quiz, the only class, or the grade
      const hide = RunSql.sql('alter table public.quiz_share_codes rename column class_id to class_id_qa_hidden; notify pgrst, \'reload schema\';');
      let colOk = false;
      if (!hide.ok) ev.noColumn = { blocked: 'could not take the column away on the run database: ' + hide.err };
      else {
        colHidden = true;
        await sleep(1500);
        const from = logSize();
        await restartBot();
        const read = async (label) => { const r = await getQuiz(codes[label].code); const i = r.body && r.body.cls && r.body.cls.identity; return { status: r.status, state: i && i.class.state, label: i && i.class.label, ask: i && (i.class.ask || []).map((c) => c.label) }; };
        const byQuiz = await read('L'); const byGrade = await read('G3'); const only = await read('S'); const bound = await read('A1');
        const kiran = await start(codes.G3.code, { new: { name: 'Kiran' } });
        await sleep(800);
        ev.noColumn = { byQuiz, byGrade, onlyClass: only, wasBoundTo4A: bound, kiran: at(kiran), warned: logHas(from, /quiz_share_codes\.class_id is not on this database yet/) };
        colOk = byQuiz.status === 200 && byQuiz.state === 'known' && byQuiz.label === '4-B'
          && byGrade.status === 200 && byGrade.state === 'known' && byGrade.label === '3-B'
          && only.status === 200 && only.state === 'known' && only.label === '5-A'
          && bound.status === 200 && bound.state === 'ambiguous' && (bound.ask || []).sort().join(',') === '4-A,4-B'
          && kiran.status === 409 && kiran.body.error === 'is_this_you' && ev.noColumn.warned;
        const back = RunSql.sql('alter table public.quiz_share_codes rename column class_id_qa_hidden to class_id; notify pgrst, \'reload schema\';');
        colHidden = !back.ok;
        ev.columnBack = back.ok ? true : back.err;
        await sleep(1500);
        await restartBot();
      }
      const checks = { offAsBefore: offOk, invitedFriendNameOnly: friendOk, noColumnFallsBack: colOk };
      if (!hide.ok && offOk && friendOk) R('T415', 'BLOCKED', { reason: 'the v2-off and invited-friend halves are checked and right; "a database without the new column" needs the column taken away on the run database: ' + hide.err, checks, ...ev }, Date.now() - s);
      else R('T415', ...V(Object.values(checks).every(Boolean), { checks, ...ev }), Date.now() - s);
    }

    // ══ T413 — the report knows who has not played (first read after a restart: nothing cached) ═══════════════
    if (want('T413')) {
      s = Date.now();
      const A1 = codes.A1; const AW = codes.AW;
      // Danish finished (T410). Ali Raza: a first finish of 2, then a replay of 4 on another phone; the teacher's preview
      // run; a friend Danish invited
      const aliChip = chipOf(A1.id, ids['4A:Ali Raza']);
      const ali1 = await play(A1.code, { chip: aliChip, via: 'name' }, rightN(2));
      const ali2 = await play(A1.code, { chip: aliChip, via: 'name' }, rightN(4));
      const prev = await play(A1.code, { p: A1.p }, rightN(4));
      const cc = r410.play && r410.play.finish && r410.play.finish.body && r410.play.finish.body.challenge_code;
      const friend = cc ? await play(cc, { new: { name: 'Faris', force: true } }, rightN(4)) : { ok: false };
      // a WhatsApp code (no device on its sessions): the latest finish counts — Omar 1 then 3
      const t0 = Date.now() - 3600000;
      for (const [i, right] of [[0, 1], [1, 3]]) {
        const atIso = new Date(t0 + i * 600000).toISOString();
        await ins('quiz_sessions', [{ quiz_id: AW.quizId, student_id: ids['4A:Omar Farooq'], student_name: 'Omar Farooq', student_class: '4-A', share_code_id: AW.id, source: 'share_link', parent_phone: '92300999' + (7100 + i),
          status: 'completed', total_questions_answered: 4, correct_answers: right, mastery_percentage: right * 25, completed_at: atIso, created_at: atIso, expires_at: new Date(Date.now() + 86400000).toISOString() }]);
      }
      // cold: restart, so the roster and the class are read by this request, not by an earlier one
      await restartBot();
      const qlog = RunSql.queryLog();
      const before = qlog ? fs.statSync(qlog).size : 0;
      const who = await wq('POST', '/who', { code: A1.code, p: A1.p });
      await sleep(300);
      const slice = qlog ? fs.readFileSync(qlog).slice(before).toString('utf8') : '';
      const whoW = await wq('POST', '/who', { code: AW.code, p: AW.p });
      const b = who.body || {};
      const expectWaiting = rows['4A'].filter((k) => !k.merged && !['Danish Kamal', 'Ali Raza'].includes(k.name) && k.roll !== 10).map((k) => k.name.split(' ')[0] + ':' + k.roll).sort();
      const waiting = (b.not_played || []).map((k) => k.first + ':' + k.roll).sort();
      const reads = qlog ? {
        classes: readsIn(slice, 'classes', cls['4A']), sessions: readsIn(slice, 'quiz_sessions', A1.id),
        enrolments: readsIn(slice, 'class_enrollments', cls['4A']), students: readsIn(slice, 'students', ''),
      } : null;
      const omarW = ((whoW.body && whoW.body.rows) || []).filter((r) => r.first === 'Omar');
      // the code's class not known (sent without one, two grade-4 classes): every finish off-list, my classes offered
      const u2 = await play(codes.U2.code, { new: { name: 'Danish' }, list: 'none' }, rightN(3));
      const whoU = await wq('POST', '/who', { code: codes.U2.code, p: codes.U2.p });
      const bu = whoU.body || {};
      const checks = {
        classKnown: who.status === 200 && b.class && b.class.state === 'known' && b.class.label === '4-A',
        notPlayedByFirstAndNumber: waiting.join('|') === expectWaiting.join('|') && (b.not_played || []).every((k) => !/\s/.test(k.first) && Number.isInteger(k.roll)),
        howManyTheClassHas: !!b.summary && b.summary.of === 9,
        eachChildOnce: (b.rows || []).length === 2 && (b.rows || []).some((r) => r.first === 'Ali' && r.roll === 2 && r.correct === 2) && (b.rows || []).some((r) => r.first === 'Danish' && r.roll === 1 && r.correct === 4),
        latestOnWhatsAppCode: whoW.status === 200 && omarW.length === 1 && omarW[0].correct === 3,
        previewAndFriendLeftOut: prev.ok && friend.ok && !(b.rows || []).some((r) => /Faris|Kamran/.test(r.first)),
        unknownClassOffList: u2.ok && whoU.status === 200 && bu.class && bu.class.state === 'ambiguous' && (bu.class.classes || []).map((c) => c.label).sort().join(',') === '4-A,4-B'
          && (bu.rows || []).length === 1 && bu.rows.every((r) => r.on_list === false) && bu.not_played === null,
        readsOnceEach: !!reads && reads.classes === 1 && reads.sessions === 1 && reads.enrolments === 1 && reads.students === 1,
      };
      ev413: {
        const ev = { checks, who: { status: who.status, class: b.class, summary: b.summary, rows: b.rows, not_played: b.not_played }, whatsappCode: { status: whoW.status, omar: omarW }, unknownClass: { play: fail(u2), status: whoU.status, class: bu.class, rows: bu.rows, not_played: bu.not_played }, reads,
          plays: { ali1: ali1.ok, ali2: ali2.ok, preview: prev.ok, friend: friend.ok } };
        if (!qlog && Object.entries(checks).every(([k, v]) => v || k === 'readsOnceEach')) { R('T413', 'BLOCKED', { reason: 'every other Then step is checked and right; "reads the class, the sessions and the children once each" needs the run database\'s query log (<RUN_DIR>/db/queries.log), which this run does not have', ...ev }, Date.now() - s); break ev413; }
        R('T413', ...V(Object.values(checks).every(Boolean), ev), Date.now() - s);
      }
    }

    // ══ T497 — a typed child I add gets the next number on my list ════════════════════════════════════════════
    const A2 = codes.A2;
    if (want('T497')) {
      s = Date.now();
      const maxRoll = async () => Math.max(0, ...(await get(`class_enrollments?class_id=eq.${cls['4A']}&is_active=eq.true&select=roll_number`)).map((r) => Number(r.roll_number) || 0));
      const max0 = await maxRoll();
      const hina = await play(A2.code, { new: { name: 'Hina Bibi', force: true } }, rightN(3));
      const add = hina.ok ? await wq('POST', '/who/fix', { code: A2.code, p: A2.p, ref: hina.sid, add: true }) : null;
      const hinaId = hina.row && hina.row.student_id;
      const enr = hinaId ? (await get(`class_enrollments?class_id=eq.${cls['4A']}&student_id=eq.${hinaId}&select=roll_number,is_active`))[0] : null;
      const st = await studentRow(hinaId);
      const next = await start(codes.A3.code, { new: { name: 'Hina', number: 11 } });
      // two typed children added at the same moment: never the same number, never none
      const rabia = await play(A2.code, { new: { name: 'Rabia Noor', force: true } }, rightN(2));
      const saima = await play(A2.code, { new: { name: 'Saima Butt', force: true } }, rightN(2));
      const both = await Promise.all([rabia, saima].map((x) => wq('POST', '/who/fix', { code: A2.code, p: A2.p, ref: x.sid, add: true })));
      const rolls = both.map((x) => x.body && x.body.row && x.body.row.roll);
      const dbRolls = [];
      for (const x of [rabia, saima]) { const e = (await get(`class_enrollments?class_id=eq.${cls['4A']}&student_id=eq.${x.row && x.row.student_id}&select=roll_number`))[0]; dbRolls.push(e ? e.roll_number : null); }
      const checks = {
        tenNumbered: max0 === 10,
        joinsAs11: !!add && add.status === 200 && add.body.ok === true && add.body.row && add.body.row.roll === 11 && add.body.row.on_list === true,
        onTheClassList: !!enr && enr.roll_number === 11 && enr.is_active === true,
        onTheChildsRecord: !!st && st.roll_number === 11,
        nextQuiz11FindsThem: next.status === 409 && next.body.error === 'is_this_you' && card1(next).length === 1 && card1(next)[0].chip === chipOf(codes.A3.id, hinaId),
        neverSameNeverNone: both.every((x) => x.status === 200) && rolls.every((r) => Number.isInteger(r) && r > 11) && rolls[0] !== rolls[1] && dbRolls.join(',') === rolls.join(','),
      };
      R('T497', ...V(Object.values(checks).every(Boolean), { checks, plays: { hina: fail(hina), rabia: fail(rabia), saima: fail(saima) }, before: max0, add: add && at(add), enrolment: enr, student: st && { roll_number: st.roll_number, list_id: st.list_id }, next: at(next), together: { rolls, dbRolls } }), Date.now() - s);
    }

    // ══ T412 — a child my list does not have plays as new; "Who played?", "This is <name>", "Add to 4-A" ═══════
    let omer = null;
    if (want('T412') || want('T498')) {
      s = Date.now();
      const typed = await start(A2.code, { new: { name: 'Faizan Qureshi' } });
      const faizan = await play(A2.code, { new: { name: 'Faizan Qureshi', force: true } }, rightN(3));
      omer = await play(A2.code, { new: { name: 'Omer', force: true } }, rightN(2));
      const fEnr0 = faizan.row ? (await get(`class_enrollments?student_id=eq.${faizan.row.student_id}&select=id`)) : [];
      const who = await wq('POST', '/who', { code: A2.code, p: A2.p });
      const prov = (who.body && who.body.provisional) || [];
      const pF = prov.find((x) => x.ref === faizan.sid); const pO = prov.find((x) => x.ref === omer.sid);
      const rowsF = ((who.body && who.body.rows) || []).find((x) => x.ref === faizan.sid);
      const omarId = ids['4A:Omar Farooq'];
      const thisIs = await wq('POST', '/who/fix', { code: A2.code, p: A2.p, ref: omer.sid, studentId: omarId });
      const omerAfter = await sessionRow(omer.sid);
      const add = await wq('POST', '/who/fix', { code: A2.code, p: A2.p, ref: faizan.sid, add: true });
      const fEnr = faizan.row ? (await get(`class_enrollments?class_id=eq.${cls['4A']}&student_id=eq.${faizan.row.student_id}&select=roll_number,is_active`))[0] : null;
      const nextTime = await start(codes.A3.code, { new: { name: 'Faizan' } });
      const checks = {
        notOnList: typed.status === 409 && typed.body.error === 'not_found',
        playsAtOnceLabelled4A: faizan.ok && !!faizan.row && faizan.row.student_class === '4-A' && fEnr0.length === 0,
        listedNotOnList: who.status === 200 && !!pF && !!rowsF && rowsF.on_list === false && Array.isArray(who.body.not_played) && who.body.not_played.some((k) => k.first === 'Omar'),
        nearOneSuggested: !!pO && pO.suggest && pO.suggest.first === 'Omar' && pO.suggest.studentId === omarId && !(pF && pF.suggest),
        thisIsMovesFinish: thisIs.status === 200 && thisIs.body.ok === true && thisIs.body.row.on_list === true && thisIs.body.row.first === 'Omar' && !!omerAfter && omerAfter.student_id === omarId,
        addJoins4A: add.status === 200 && add.body.ok === true && add.body.row.on_list === true && Number.isInteger(add.body.row.roll) && !!fEnr && fEnr.is_active === true && fEnr.roll_number === add.body.row.roll,
        nextTimeFoundByName: nextTime.status === 409 && nextTime.body.error === 'is_this_you' && card1(nextTime).length === 1 && card1(nextTime)[0].chip === chipOf(codes.A3.id, faizan.row && faizan.row.student_id),
      };
      if (want('T412')) R('T412', ...V(Object.values(checks).every(Boolean), { checks, typed: at(typed), faizan: faizan.row && { student_class: faizan.row.student_class }, who: { status: who.status, provisional: prov, not_played: who.body && who.body.not_played && who.body.not_played.length },
        plays: { faizan: fail(faizan), omer: fail(omer) }, thisIs: at(thisIs), add: at(add), enrolment: fEnr, nextTime: at(nextTime), page: '"Who played?" with its "This is …" and "Add to 4-A" buttons is wq.js drawing /who' }), Date.now() - s);
    }

    // ══ T498 — "This is <name>" closes the typed record; a list child or an enrolled child is never merged ════
    if (want('T498')) {
      s = Date.now();
      const omerKid = omer && omer.row ? await studentRow(omer.row.student_id) : null;   // T412 moved Omer's finish onto Omar
      const tahir = await play(A2.code, { new: { name: 'Tahir Mehmood', force: true } }, rightN(3));
      const fixT = tahir.ok ? await wq('POST', '/who/fix', { code: A2.code, p: A2.p, ref: tahir.sid, studentId: danish }) : null;
      const tahirKid = await studentRow(tahir.row && tahir.row.student_id);
      const tahirSess = await sessionRow(tahir.sid);
      // a child of my list: Sana (roll 4) plays, her finish is moved onto Hina (roll 6) — Sana stays a child
      const sanaIqbal = rows['4A'].find((k) => k.name === 'Sana Bibi' && k.roll === 4).id;
      const hina6 = rows['4A'].find((k) => k.name === 'Hina Bibi' && k.roll === 6).id;
      const sana = await play(A2.code, { chip: chipOf(A2.id, sanaIqbal), via: 'name' }, rightN(2));
      const fixS = sana.ok ? await wq('POST', '/who/fix', { code: A2.code, p: A2.p, ref: sana.sid, studentId: hina6 }) : null;
      const sanaKid = await studentRow(sanaIqbal);
      // a child enrolled in another class (4-B) who typed a name on this 4-A code — never merged
      const pervez = await play(A2.code, { new: { name: 'Pervez Akhtar', force: true } }, rightN(2));
      if (pervez.row && pervez.row.student_id) await ins('class_enrollments', [{ class_id: cls['4B'], student_id: pervez.row.student_id, roll_number: 3, enrolled_on: new Date().toISOString().slice(0, 10), is_active: true }]);
      const fixP = pervez.ok ? await wq('POST', '/who/fix', { code: A2.code, p: A2.p, ref: pervez.sid, studentId: danish }) : null;
      const pervezKid = await studentRow(pervez.row && pervez.row.student_id);
      const closed = (k, into) => !!k && k.status === 'merged' && k.merged_into === into && k.is_active === false;
      const open = (k) => !!k && k.status === 'active' && k.is_active === true && !k.merged_into;
      const checks = {
        finishMoves: !!fixT && fixT.status === 200 && fixT.body.ok === true && !!tahirSess && tahirSess.student_id === danish,
        typedClosed: closed(tahirKid, danish),
        typedClosedViaT412Too: closed(omerKid, ids['4A:Omar Farooq']),
        listChildNeverMerged: !!fixS && fixS.status === 200 && open(sanaKid),
        enrolledChildNeverMerged: !!fixP && fixP.status === 200 && open(pervezKid),
      };
      R('T498', ...V(Object.values(checks).every(Boolean), { checks, plays: { tahir: fail(tahir), sana: fail(sana), pervez: fail(pervez) }, fix: fixT && at(fixT), typed: tahirKid && { status: tahirKid.status, into_danish: tahirKid.merged_into === danish, is_active: tahirKid.is_active },
        omer: omerKid && { status: omerKid.status, is_active: omerKid.is_active }, listChild: sanaKid && { status: sanaKid.status, is_active: sanaKid.is_active, fix: fixS && fixS.status }, enrolledElsewhere: pervezKid && { status: pervezKid.status, is_active: pervezKid.is_active, fix: fixP && fixP.status } }), Date.now() - s);
    }

    // ══ T699 — the child identity store: the same phone typing the same new name on another of my codes is one child ══
    if (want('T699')) {
      s = Date.now();
      await flip('web_quiz_hub', true); await flip('web_quiz_identity_canon', true);
      await restartBot();
      const NAME = 'Gulnaz Bano'; const D = device();
      const named = async () => (await get(`students?student_name=eq.${encodeURIComponent(NAME)}&select=id`)).map((x) => x.id);
      const g1 = await play(codes.A1.code, { new: { name: NAME, force: true } }, rightN(2), D);
      const g2 = await play(codes.A3.code, { new: { name: NAME, force: true } }, rightN(3), D);
      const afterSame = await named();
      const otherPhone = await play(codes.A3.code, { new: { name: NAME, force: true } }, rightN(1));
      const otherTeacher = await play(codes.S.code, { new: { name: NAME, force: true } }, rightN(1), D);
      // two matching records on this phone for this teacher (a second loose Gulnaz with a session of hers on another of my codes)
      const [twin] = await ins('students', [{ student_name: NAME, status: 'active', is_active: true, enrolled_by_user_id: T.id }]);
      await ins('quiz_sessions', [{ quiz_id: codes.AW.quizId, student_id: twin.id, student_name: NAME, share_code_id: codes.AW.id, source: 'share_link', device_ref: D, status: 'completed',
        total_questions_answered: 4, correct_answers: 2, completed_at: new Date().toISOString(), expires_at: new Date(Date.now() + 86400000).toISOString() }]);
      const two = await play(codes.A2.code, { new: { name: NAME, force: true } }, rightN(1), D);
      const id1 = g1.row && g1.row.student_id;
      const checks = {
        sameChild: g1.ok && g2.ok && !!id1 && g2.row.student_id === id1,
        noSecondRecord: afterSame.length === 1 && afterSame[0] === id1,
        anotherPhoneNew: otherPhone.ok && !!otherPhone.row && otherPhone.row.student_id !== id1,
        anotherTeachersCodeNew: otherTeacher.ok && !!otherTeacher.row && otherTeacher.row.student_id !== id1,
        twoMatchingNew: two.ok && !!two.row && ![id1, twin.id].includes(two.row.student_id),
      };
      R('T699', ...V(Object.values(checks).every(Boolean), { checks, records: { afterSamePhone: afterSame.length }, plays: [g1.ok, g2.ok, otherPhone.ok, otherTeacher.ok, two.ok] }), Date.now() - s);
      await flip('web_quiz_hub', touched.get('web_quiz_hub') ? touched.get('web_quiz_hub').value : undefined);
      await flip('web_quiz_identity_canon', touched.get('web_quiz_identity_canon') ? touched.get('web_quiz_identity_canon').value : undefined);
      await restartBot();
    }

    // ══ the roll-number class list: identity v2 off, web_quiz_roster_id on (T2 keeps lists 3-B, 5-A and 4-A of 30) ══
    if (ROLL.some((id) => want(id))) {
      await flip('web_quiz_identity', undefined);
      await flip('web_quiz_roster_id', true);
      await restartBot();
      const k4 = (label) => listOf['4-A'].kids.find((k) => k.name.startsWith(label));
      const rollChip = async (code, roll, extra = {}) => { const r = await start(code, { roll, ...extra }); return { r, c: card1(r)[0] }; };

      // ── T212 — a child of one class is never offered as a child of the other ──
      if (want('T212')) {
        s = Date.now();
        const G3 = codes.RG3; const G2 = codes.RG2;
        const roll41 = await start(G3.code, { roll: P.onlyIn5A.roll });
        const zoya = await start(G3.code, { new: { name: P.onlyIn5A.first } });
        const zRow = zoya.body && zoya.body.st ? await sessionRow(stSid(zoya.body.st)) : null;
        const zoya5A = listOf['5-A'].kids.find((k) => k.name.startsWith(P.onlyIn5A.first)).id;
        const twins = await start(G3.code, { new: { name: P.twinFirst } });
        const g2 = await start(G2.code, { roll: 3 });
        const asked = (g2.body && g2.body.classes) || [];
        const k5A = (asked.find((c) => /5-A$/.test(c.label)) || {}).key;
        const only5A = await start(G2.code, { roll: 3, list: k5A });        // roll 3 is Kamran of 3-B: unknown in 5-A
        const in5A = await start(G2.code, { roll: P.onlyIn5A.roll, list: k5A });
        const notHere = await start(G2.code, { new: { name: 'Faraz' }, list: 'none' });
        const tw = card1(twins);
        const checks = {
          rollUnknown: roll41.status === 404 && roll41.body.error === 'roll_unknown',
          nameIsNewChild: zoya.status === 200 && !!zRow && zRow.student_id !== zoya5A,
          grade2AsksClass: g2.status === 409 && g2.body.error === 'which_class' && asked.map((c) => c.label).sort().join(',') === '3-B,4-A,5-A' && !!k5A,
          onlyThatClassSearched: only5A.status === 404 && only5A.body.error === 'roll_unknown' && in5A.status === 409 && in5A.body.error === 'is_this_you' && card1(in5A).length === 1 && card1(in5A)[0].first === 'Zoya',
          myClassIsNotHere: notHere.status === 200,
          oneChildAtATime: card1(in5A).length === 1,
          twinsShowRoll: twins.status === 409 && twins.body.error === 'maybe_you' && tw.length === 2 && tw.every((c) => Number.isInteger(c.roll)) && tw[0].roll !== tw[1].roll,
        };
        R('T212', ...V(Object.values(checks).every(Boolean), { checks, roll41: at(roll41), zoya: { status: zoya.status, new_child: !!zRow && zRow.student_id !== zoya5A }, twins: at(twins), grade2: at(g2), only5A: at(only5A), in5A: at(in5A), notHere: notHere.status,
          page: '"Is this you?" one card at a time with "Yes, it\'s me" / "No, I\'m someone else" is wq.js walking the candidates the API hands it' }), Date.now() - s);
      }

      // ── T210 — "Who played?" on my preview link: fix a child who typed a name not on my list ──
      if (want('T210')) {
        s = Date.now();
        const R2 = codes.R2; const dan = k4('Danish');
        const d1 = await rollChip(R2.code, 12);
        const dPlay = d1.c ? await play(R2.code, { chip: d1.c.chip }, rightN(2)) : { ok: false };
        const dansh = await play(R2.code, { new: { name: 'Dansh', force: true } }, rightN(4));
        const who = await wq('POST', '/who', { code: R2.code, p: R2.p });
        const wr = (who.body && who.body.rows) || [];
        const ask = await wq('POST', '/who/fix', { code: R2.code, p: R2.p, ref: dansh.sid, roll: 12 });
        const cand = card1(ask)[0];
        const fix = cand ? await wq('POST', '/who/fix', { code: R2.code, p: R2.p, ref: dansh.sid, chip: cand.chip }) : null;
        const moved = await sessionRow(dansh.sid);
        const after = await wq('POST', '/who', { code: R2.code, p: R2.p });
        const ar = ((after.body && after.body.rows) || []).filter((r) => r.first === 'Danish');
        const noP = await wq('POST', '/who', { code: R2.code });
        const otherP = await wq('POST', '/who', { code: R2.code, p: previewOf({ id: R2.id }, T.id) });
        const fixNoP = await wq('POST', '/who/fix', { code: R2.code, ref: dansh.sid, roll: 12 });
        const checks = {
          firstNameAndRollOnly: who.status === 200 && wr.length === 2 && wr.every((r) => Object.keys(r).sort().join(',') === 'correct,first,on_list,ref,roll,total' && !/\s/.test(r.first)),
          danshFirstNotOnList: !!wr[0] && wr[0].first === 'Dansh' && wr[0].on_list === false && wr[0].roll === null,
          isThisDanish: ask.status === 409 && ask.body.error === 'is_this_you' && !!cand && cand.first === 'Danish',
          playBecomesDanish: !!fix && fix.status === 200 && fix.body.ok === true && !!moved && moved.student_id === dan.id && moved.student_name === dan.name && moved.student_class === '4-A',
          keepsDanishFirstFinish: after.status === 200 && ar.length === 1 && ar[0].correct === 2 && ar[0].roll === 12,
          nobodyElse: noP.status === 401 && otherP.status === 401 && fixNoP.status === 401,
        };
        R('T210', ...V(Object.values(checks).every(Boolean), { checks, danish: dPlay.ok, plays: { danish: fail(dPlay), dansh: fail(dansh) }, who: wr, ask: at(ask), fix: fix && at(fix), moved: moved && { is_danish: moved.student_id === dan.id, student_name: moved.student_name, student_class: moved.student_class }, after: ar,
          refused: [noP.status, otherP.status, fixNoP.status], page: '"Set roll no." and "Is this Danish?" are wq.js drawing /who/fix' }), Date.now() - s);
      }

      // ── T213 — "Who played?" opens with how the class did and who has not played ──
      if (want('T213')) {
        s = Date.now();
        const R3 = codes.R3;
        const kids = listOf['4-A'].kids.slice(0, 12);
        // question 2 is missed by nine of the twelve: the question most children missed
        const pat = (i) => [true, i >= 9, i % 2 === 0, true];
        const plays = [];
        for (let i = 0; i < kids.length; i++) {
          const { c } = await rollChip(R3.code, kids[i].roll);
          plays.push(c ? await play(R3.code, { chip: c.chip }, pat(i)) : { ok: false });
        }
        const who = await wq('POST', '/who', { code: R3.code, p: R3.p });
        const b = who.body || {};
        const right = kids.map((_, i) => pat(i).filter(Boolean).length);
        const avg = Math.round((right.reduce((x, y) => x + y, 0) / right.length) * 10) / 10;
        const waiting = (b.not_played || []);
        const tq = await getQuiz(R3.code, '?p=' + encodeURIComponent(R3.p));
        const cq = await getQuiz(R3.code);
        let sub = null;
        try { const Brand = require(path.join(ROOT, 'bot', 'shared', 'config', 'web-quiz-brand.js')); const key = tq.body && tq.body.brand; const all = Brand.BRANDS || Brand.brands || {}; sub = ((all[key] || {}).subTeacher || {}).en || null; } catch (_) { sub = null; }
        const checks = {
          twelveOf30: who.status === 200 && b.summary && b.summary.played === 12 && b.summary.of === 30 && b.summary.on_list === 12,
          classAverage: !!b.summary && b.summary.avg === avg,
          mostMissed: !!b.summary && b.summary.hardest && b.summary.hardest.n === 2 && b.summary.hardest.missed === 9,
          notPlayedFirstAndRoll: waiting.length === 18 && waiting.every((k) => Object.keys(k).sort().join(',') === 'first,roll' && !/\s/.test(k.first) && Number.isInteger(k.roll)),
          forTeachers: tq.status === 200 && tq.body.preview === true && cq.status === 200 && cq.body.preview === false && sub === 'FOR TEACHERS',
        };
        R('T213', ...V(Object.values(checks).every(Boolean), { checks, plays: plays.filter((x) => x.ok).length, firstFailed: fail(plays.find((x) => !x.ok)), summary: b.summary, notPlayed: waiting.length, sample: waiting.slice(0, 3),
          brand: { key: tq.body && tq.body.brand, subTeacher: sub, previewFlag: tq.body && tq.body.preview }, page: '"12 of 30 played" and the "FOR TEACHERS" line are wq.js drawing /who\'s summary and the preview flag with the brand\'s teacher line' }), Date.now() - s);
      }

      // ── T165 — with my class list, my quiz children are the children on my list (switch-off leg last) ──
      if (want('T165')) {
        s = Date.now();
        const R1 = codes.R1; const dan = k4('Danish');
        const q = await getQuiz(R1.code);
        const qc = (q.body && q.body.cls) || {};
        const roll = await start(R1.code, { roll: 12 });
        const c = card1(roll)[0];
        const first = c ? await play(R1.code, { chip: c.chip }, rightN(3)) : { ok: false };
        const again = c ? await play(R1.code, { chip: c.chip }, rightN(4)) : { ok: false };
        const who = await wq('POST', '/who', { code: R1.code, p: R1.p });
        const dr = ((who.body && who.body.rows) || []).filter((r) => r.first === 'Danish');
        // without a class list (T3 keeps none): names as before
        const noList = await getQuiz(codes.S.code);
        const noListNew = await start(codes.S.code, { new: { name: 'Asma' } });
        // the switch off: no roll pad; a name is picked or typed as before
        await flip('web_quiz_roster_id', undefined);
        await restartBot();
        const off = await getQuiz(R1.code);
        const offRoll = await start(R1.code, { roll: 12 });
        const offPick = await start(R1.code, { new: { name: 'Danish' } });
        const offNew = await start(R1.code, { new: { name: 'Nida' } });
        const checks = {
          neverReceivesList: q.status === 200 && !!qc.roster && Array.isArray(qc.chips) && qc.chips.length === 0 && leaks(q.body, ['Testwala']).length === 0,
          rollAnswersFirstNames: roll.status === 409 && roll.body.error === 'is_this_you' && card1(roll).length >= 1 && card1(roll).length <= 3 && card1(roll).every((x) => cardOnly(x)) && c.first === 'Danish',
          playsAsListChild: first.ok && !!first.row && first.row.student_id === dan.id && first.row.student_name === dan.name && first.row.student_class === '4-A',
          reportFirstFinish: who.status === 200 && dr.length === 1 && dr[0].on_list === true && dr[0].roll === 12 && dr[0].correct === 3 && again.ok,
          noListAsBefore: noList.status === 200 && !(noList.body.cls || {}).roster && Array.isArray((noList.body.cls || {}).chips) && noListNew.status === 200,
          switchOffAsBefore: off.status === 200 && !(off.body.cls || {}).roster && (off.body.cls || {}).chips.length >= 1 && offRoll.status === 400 && offPick.status === 409 && offPick.body.error === 'maybe_you' && offNew.status === 200,
        };
        R('T165', ...V(Object.values(checks).every(Boolean), { checks, boot: { roster: qc.roster, chips: (qc.chips || []).length }, roll: at(roll), session: first.row && { is_list_child: first.row.student_id === dan.id, student_name: first.row.student_name, student_class: first.row.student_class },
          plays: { first: fail(first), again: fail(again) }, report: dr, noList: { roster: (noList.body && noList.body.cls || {}).roster || null, newName: noListNew.status }, off: { roster: (off.body && off.body.cls || {}).roster || null, roll: at(offRoll), pick: at(offPick), newName: offNew.status },
          page: 'the number pad and the "Are you Danish?" card are wq.js drawing cls.roster and the is_this_you candidates' }), Date.now() - s);
      }
    }

    // ══ T937 — the teacher's Undo of a child's saved place, on the Jugnu tab of T2's 4-A list ═══════════════════
    if (want('T937')) {
      s = Date.now();
      const KID_KEY = crypto.randomBytes(24).toString('hex'); const KID_V = '2026';
      const listId = listOf['4-A'].id; const aamir = listOf['4-A'].kids[0]; const bushra = listOf['4-A'].kids[1];
      const tr = signed(() => require(path.join(ROOT, 'bot', 'shared', 'services', 'quiz', 'teacher-report-token.js')).signTeacherReport({ teacherId: T2.id }));
      const PHONES = ['92300' + String(Date.now()).slice(-7), '92301' + String(Date.now()).slice(-7)];
      const bind = async (kid, phone) => (await ins('child_phone_bindings', [{ canonical_id: kid.id, phone_norm: phone, phone_tomb: 'qa-tomb-' + crypto.randomBytes(6).toString('hex'), via: 'save',
        confirmed_at: new Date().toISOString(), expires_at: new Date(Date.now() + 30 * 86400000).toISOString() }]))[0];
      const undo = async (b) => {
        try {
          const r = await fetch(`http://127.0.0.1:${port}/api/internal/tr/unbind/${encodeURIComponent(tr)}`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', 'x-api-key': KEY }, body: JSON.stringify({ binding: b.id, class: listId }) });
          return { status: r.status, location: r.headers.get('location') || '' };
        } catch (e) { return { status: 0, err: short(e.message, 120) }; }
      };
      const kidOf = (id) => { const was = [process.env.WEB_QUIZ_KID_KEY, process.env.WEB_QUIZ_KID_KEY_V]; process.env.WEB_QUIZ_KID_KEY = KID_KEY; process.env.WEB_QUIZ_KID_KEY_V = KID_V;
        try { return require(path.join(ROOT, 'bot', 'shared', 'services', 'quiz', 'web-quiz-kid.js')).kid(id); } finally { if (was[0] === undefined) delete process.env.WEB_QUIZ_KID_KEY; else process.env.WEB_QUIZ_KID_KEY = was[0]; if (was[1] === undefined) delete process.env.WEB_QUIZ_KID_KEY_V; else process.env.WEB_QUIZ_KID_KEY_V = was[1]; } };
      const leg = async (v2, kid, phone) => {
        for (const k of ['web_quiz_teacher_jugnu', 'web_quiz_challenge_v2', 'web_quiz_challenge', 'web_quiz_hub']) await flip(k, true);
        await flip('web_quiz_events_v2', v2 ? true : undefined);
        const r0 = await SC.restart('bot', { INTERNAL_API_KEY: KEY, WEB_QUIZ_TOKEN_SECRET: SECRET, WEB_QUIZ_KID_KEY: KID_KEY, WEB_QUIZ_KID_KEY_V: KID_V }); port = SC.ports().bot;
        const b = await bind(kid, phone);
        const from = logSize();
        const tap = await undo(b);
        await sleep(1200);
        const text = (() => { try { return fs.readFileSync(botLog).slice(from).toString('utf8'); } catch (_) { return ''; } })();
        const evs = eventEntries(text, 'web_quiz.bind_undo');
        const row = (await get(`child_phone_bindings?id=eq.${b.id}&select=phone_norm,revoked_at,revoked_by`))[0] || null;
        return { restarted: !!(r0 && r0.ok), tap, row, events: evs.map((e) => ({ via: fieldOf(e, 'via'), n: fieldOf(e, 'n'), audio_n: fieldOf(e, 'audio_n'), ev_v: fieldOf(e, 'ev_v'), kid_v: fieldOf(e, 'kid_v'), kid: fieldOf(e, 'kid'), w: fieldOf(e, 'w'), phoneOnLine: e.includes(phone) || /\n\s+phone/i.test(e) })) };
      };
      const on = await leg(true, aamir, PHONES[0]);
      const off = await leg(false, bushra, PHONES[1]);
      const erased = (x) => !!x.row && !!x.row.revoked_at && x.row.revoked_by === 'teacher' && x.row.phone_norm === null && x.tap.status === 303 && !/[?&]e=1/.test(x.tap.location);
      const e1 = on.events; const e0 = off.events;
      const checks = {
        undoErasesThePlace: erased(on),
        onePerChildViaTeacher: e1.length === 1 && e1[0].via === 'teacher' && e1[0].n === 1,
        eventVersionKeyLabelKeyedKey: e1.length === 1 && e1[0].ev_v === 2 && e1[0].kid_v === KID_V && e1[0].kid === kidOf(aamir.id),
        neverAPhone: e1.every((e) => !e.phoneOnLine) && e0.every((e) => !e.phoneOnLine),
        offIsTodaysEvent: erased(off) && e0.length === 1 && e0[0].via === 'teacher' && e0[0].n === 1 && e0[0].w === 's' && e0[0].audio_n === 0 && e0[0].ev_v === undefined && e0[0].kid_v === undefined,
        // (today's line, teacher-jugnu-internal.routes afterErase: {via, n, audio_n, w, kid} with no v2 envelope — no ev_v, no kid_v)
      };
      R('T937', ...V(Object.values(checks).every(Boolean), { checks, on, off: off, page: '"Undo" beside "Saved on WhatsApp ✓" is the Jugnu tab\'s form posting /unbind/:token' }), Date.now() - s);
      for (const k of ['web_quiz_teacher_jugnu', 'web_quiz_challenge_v2', 'web_quiz_challenge', 'web_quiz_hub', 'web_quiz_events_v2']) { const was = touched.get(k); await flip(k, was ? was.value : undefined); }
      await del(`child_phone_bindings?canonical_id=in.(${aamir.id},${bushra.id})`);
    }
  } catch (e) {
    blockAll('the class-list block threw: ' + short(e && e.stack || e, 300), mine.filter((id) => !seenIds.has(id)));
  } finally {
    if (colHidden) RunSql.sql('alter table public.quiz_share_codes rename column class_id_qa_hidden to class_id; notify pgrst, \'reload schema\';');
    for (const [k, v] of touched) { try { if (v) await setting.put(k, v.value); else await setting.drop(k); } catch (_) {} }
    try {
      const codeIds = made.codes;
      if (codeIds.length) {
        const kids = await get(`quiz_share_codes?or=(parent_share_code_id.in.(${codeIds.join(',')}),id.in.(${codeIds.join(',')}))&select=id`);
        const allCodes = [...new Set([...codeIds, ...kids.map((k) => k.id)])];
        const sess = await get(`quiz_sessions?share_code_id=in.(${allCodes.join(',')})&select=id,student_id`);
        const typed = [...new Set(sess.map((x) => x.student_id).filter((id) => id && !made.students.includes(id)))];
        if (sess.length) { await del(`quiz_answers?session_id=in.(${sess.map((x) => x.id).join(',')})`); await del(`quiz_sessions?id=in.(${sess.map((x) => x.id).join(',')})`); }
        await del(`quiz_share_codes?parent_share_code_id=in.(${codeIds.join(',')})`);
        await del(`quiz_share_codes?id=in.(${codeIds.join(',')})`);
        if (typed.length) { await del(`class_enrollments?student_id=in.(${typed.join(',')})`); await patch(`students?id=in.(${typed.join(',')})`, { status: 'active', merged_into: null }); await del(`students?id=in.(${typed.join(',')})`); }
      }
      if (made.quizzes.length) { await del(`quiz_questions?quiz_id=in.(${made.quizzes.join(',')})`); await del(`quizzes?id=in.(${made.quizzes.join(',')})`); }
      if (made.classes.length) { await del(`class_enrollments?class_id=in.(${made.classes.join(',')})`); await del(`class_teachers?class_id=in.(${made.classes.join(',')})`); }
      if (made.students.length) { await patch(`students?id=in.(${made.students.join(',')})`, { status: 'active', merged_into: null }); await del(`students?id=in.(${made.students.join(',')})`); }
      if (made.lists.length) await del(`student_lists?id=in.(${made.lists.join(',')})`);
      if (made.classes.length) await del(`classes?id=in.(${made.classes.join(',')})`);
      if (made.users.length) await del(`users?id=in.(${made.users.join(',')})`);
      if (made.schools.length) await del(`schools?id=in.(${made.schools.join(',')})`);
    } catch (_) { /* the run's database is dropped with the run */ }
    if (restarted) { try { await SC.restart('bot', {}); } catch (_) {} }
    for (const id of mine) R(id, 'BLOCKED', { reason: 'the class-list block ended before this scenario was recorded' });
  }
};
