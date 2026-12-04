/* language.feature — the scenarios that need a persona other than the lane's teacher driver (bd-kbo9h0.31.11).
 *
 *   · a CHILD phone (LANG35 LANG37 LANG38 LANG39 LANG44): seed-class-quiz (niete_training_db.py) writes a SENT class quiz
 *     owned by the driver, with hand-written questions and a QUIZ-<code>; api.as(<child phone>) opens it as a child does,
 *     through the join Flow. A child who then writes is answered by the study helper (student-mode, on in local-lane.env).
 *   · a LEADER (LANG11): the driver as role principal, in Urdu, with api.setRoster's fixture school and two teachers.
 *   · a COACH observing an Urdu teacher (LANG29): the driver as role coach, in English, observing the roster's
 *     Urdu teacher through the whole chain (recording → form → debrief → report).
 *
 * The child join/answer helpers follow training.cjs (T38-T58) and the observe steps follow observe.cjs (OBS03/OBS05,
 * the chain on Bilal); both keep theirs inside their own run(), so they are restated here rather than imported.
 * Every seed is undone in a finally: the class quiz and its children (--restore --child-prefix), the roster assignment
 * (clearRoster) and the visits (resetObserve); the driver's role and language are put back by the caller. */
'use strict';
const path = require('path');

const UR = /[؀-ۿ]/;
const AR_LETTERS = /[؀-ۿ]/g;
const LATIN_LETTERS = /[A-Za-z]/g;
const count = (s, re) => (String(s || '').match(re) || []).length;
// A reply's language by its letters: Urdu script vs Latin. 'mixed' when neither has three quarters of them.
const scriptOf = (s) => {
  const a = count(s, AR_LETTERS); const l = count(s, LATIN_LETTERS);
  if (!a && !l) return 'none';
  if (a >= 3 * l) return 'ur';
  if (l >= 3 * a) return 'en';
  return 'mixed';
};
const V = (c, ev) => [c ? 'PASS' : 'FAIL', ev];
const CHILD_PREFIX = '9230098';   // training uses 9230099: a different range keeps the two features' children apart
const MEDIA = path.resolve(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'media');
const { childMessageLanguage } = require(path.resolve(__dirname, '..', '..', '..', 'bot', 'shared', 'utils', 'child-reply-language.js'));

const NAMES = {
  LANG11: '/observe — the whole visit flow renders bot CONTENT in Urdu, but the Flow chrome stays English',
  LANG29: "A coach reads the observation flow in the COACH's language, not the observed teacher's",
  LANG35: 'A child whose quiz was in English and who writes English is answered in English',
  LANG37: 'A child whose quiz was in English and who writes Roman Urdu is answered in Urdu script',
  LANG38: "A one-letter answer keeps the chat's language",
  LANG39: 'A child whose quiz was in Urdu and who writes English is answered in English',
  LANG44: 'A child answering an Urdu quiz wrong is told so in Urdu',
};

function makeChild({ api, sleep }) {
  const NOT_A_QUESTION = /Invite a friend|دوست کو بھیجیں|کلاس کو بھیجیں|Share with class|Yes, start|جی، شروع کریں|Not now|ابھی نہیں|^Start$|شروع کریں|Resend|^Open$|^Done$/;
  const isQ = (x) => !!((x.list && (x.list.rows || []).length) || (x.btns || []).some((b) => /^[A-D]$|^Choose answer$|^جواب چنیں$/.test(b))
    || ((x.btns || []).length >= 2 && !(x.btns || []).some((b) => NOT_A_QUESTION.test(b))));
  const isEnd = (x) => /All done|مکمل|out of|میں سے|QUIZ COMPLETE|کوئز مکمل/.test(x.txt || '') || (x.btns || []).some((b) => /Invite a friend|دوست کو بھیجیں/.test(b));
  const waitOn = async (actor, pred, timeoutMs, stepMs = 1500) => {
    const t0 = Date.now(); const seen = [];
    while (Date.now() - t0 < timeoutMs) {
      for (const r of await actor.fresh()) seen.push(r);
      const hit = seen.find(pred); if (hit) return { ok: true, hit, seen };
      await sleep(stepMs);
    }
    return { ok: false, seen };
  };
  const footer = async (actor) => {
    const pr = await actor.flowProbe(); const f = (pr.items || []).find((i) => i.kind === 'footer');
    return f ? actor.flowClick(String(f.text), { settleMs: 3000, exact: true }) : { ok: false, err: 'NO_FOOTER' };
  };
  // Open the class quiz from its link: greeting → Start opens the join Flow (name + class) → question 1.
  const join = async (kid, code, name, cls) => {
    await kid.resetFlow(); await kid.freshReset();
    const g = await kid.sendWait('QUIZ-' + code);
    const ev = { greeting: (g.txt || '').slice(0, 200), buttons: g.btns };
    if ((g.btns || []).some((b) => /^Start$|شروع کریں/.test(b))) {
      const op = await kid.openFlow('^Start$|شروع کریں');
      if (!op.ok) return { ok: false, err: 'JOIN_FLOW:' + op.err, ...ev };
      await kid.flowType(name, { field: 'student_name' }); await kid.flowType(cls, { field: 'student_class' });
      await kid.freshReset();
      const s = await footer(kid); kid.closeFlow(); ev.submit = s.ok;
    } else if (/name|نام/i.test(g.txt || '')) {
      await kid.sendWait(name); await kid.freshReset(); await kid.sendWait(cls);
    }
    const q1 = await waitOn(kid, isQ, 60000);
    return { ok: q1.ok, ...ev, q: q1.hit || null, seen: q1.seen };
  };
  const optionText = (row) => String(row.description || row.title || '');
  // Answer the question on screen with an option TEXT, or 'wrong' (an option that is not `right`).
  const answer = async (kid, q, want, right) => {
    await kid.freshReset();
    if (q.list && (q.list.rows || []).length) {
      const rows = q.list.rows;
      const row = want === 'wrong' ? (rows.find((r) => !optionText(r).includes(String(right))) || rows[rows.length - 1])
        : (rows.find((r) => optionText(r) === String(want)) || rows.find((r) => optionText(r).includes(String(want))) || rows[0]);
      await kid.tapId('list', row.id, row.title);
    } else {
      const btns = q.btns || [];
      const b = want === 'wrong' ? (btns.find((x) => x !== String(right)) || btns[btns.length - 1]) : (btns.find((x) => x === String(want)) || btns[0]);
      await kid.tapAndWait(b, 30000);
    }
    const w = await waitOn(kid, (x) => isQ(x) || isEnd(x), 60000);
    return { ok: w.ok, next: w.hit || null, ended: !!(w.hit && isEnd(w.hit)), seen: w.seen };
  };
  // The seeded quiz's right answers, in order (niete_training_db.py cmd_seed_class_quiz: same numbers in en and ur).
  const KEY = ['37', '51', '2', '92'];
  const finish = async (kid, q) => {
    let cur = q; let ended = false;
    for (let i = 0; i < 6 && cur && !ended; i++) { const a = await answer(kid, cur, KEY[i] || 'wrong', KEY[i]); ended = a.ended; cur = a.next; }
    await sleep(3000); await kid.fresh();   // the score and invite messages that follow the end
    return ended;
  };
  // What the bot says to ONE message: the reply and anything it sends right after (a split answer).
  const say = async (kid, text) => {
    await kid.freshReset();
    const r = await kid.sendWait(text, 120000);
    await sleep(2500);
    const more = (await kid.fresh()).map((m) => m.txt || '').filter(Boolean);
    const all = [r.txt || '', ...more].filter(Boolean);
    const txt = [...new Set(all)].join('\n');
    return { ok: !!r.ok, txt, script: scriptOf(txt) };
  };
  return { join, answer, finish, say, KEY, isEnd };
}

/** LANG35 LANG37 LANG38 LANG39 LANG44 — a child phone with a seeded class quiz. */
async function runChild({ api, rec, sleep, want }) {
  const ids = ['LANG35', 'LANG37', 'LANG38', 'LANG39', 'LANG44'];
  if (!want(...ids)) return;
  const R = (id, ...v) => { if (want(id)) rec(id, NAMES[id], ...v); };
  if (typeof api.as !== 'function' || typeof api.db !== 'function') {
    for (const id of ids) R(id, 'BLOCKED', { reason: 'this lane has no second phone (api.as) or no seed reach (api.db)' }, 0);
    return;
  }
  const C = makeChild({ api, sleep });
  const dbJson = (action, args) => { try { const r = api.db(action, args) || {}; const last = String(r.out || '').split('\n').map((l) => l.trim()).filter(Boolean).pop() || 'null'; return JSON.parse(last); } catch (_) { return null; } };
  // --media-language: the rows carry media.language as a generated quiz's do; the child's verdict lines are chosen by it
  const seed = (lang) => dbJson('seed-class-quiz', ['--language', lang, '--media-language']);
  const restore = () => { try { api.db('seed-class-quiz', ['--restore', '--child-prefix', CHILD_PREFIX]); } catch (_) {} };
  const kidOf = (n) => api.as(CHILD_PREFIX + String(n).padStart(5, '0'));
  // A child who has finished the quiz and is now in the study-helper chat. Each scenario gets its own child, so the
  // chat history every reply is decided from is the scenario's own.
  const childAfterQuiz = async (n, quiz, name) => {
    const kid = kidOf(n);
    const j = await C.join(kid, quiz.code, name, quiz.language === 'ur' ? '3' : 'Grade 3');
    if (!j.ok) return { kid, err: 'the child could not join the quiz: ' + JSON.stringify({ err: j.err, greeting: j.greeting, buttons: j.buttons }).slice(0, 200) };
    const ended = await C.finish(kid, j.q);
    return ended ? { kid } : { kid, err: 'the quiz did not end after its four questions' };
  };
  let en = null; let ur = null;
  try {
    restore();
    if (want('LANG35', 'LANG37', 'LANG38')) en = seed('en');
    if (want('LANG39', 'LANG44')) ur = seed('ur');
    const noSeed = (q) => !q || !q.code;

    // ── LANG35 · English quiz; the chat has drifted into Urdu; an English question is answered in English ──
    if (want('LANG35')) {
      const s = Date.now();
      if (noSeed(en)) R('LANG35', 'BLOCKED', { reason: 'seed-class-quiz --language en wrote no quiz: ' + JSON.stringify(en) }, 0);
      else {
        const c = await childAfterQuiz(1, en, 'Ali');
        if (c.err) R('LANG35', 'BLOCKED', { reason: c.err }, Date.now() - s);
        else {
          const drift = await C.say(c.kid, 'دہائیاں اور اکائیاں کیا ہوتی ہیں؟');
          const r = await C.say(c.kid, 'Can you explain what tens and ones mean?');
          const ev = { quizLanguage: 'en', drift: { reply: drift.txt.slice(0, 160), script: drift.script }, english: { reply: r.txt.slice(0, 200), script: r.script } };
          if (drift.script !== 'ur') R('LANG35', 'BLOCKED', { reason: 'the Given did not hold: the Urdu message did not drift the chat into Urdu', ...ev }, Date.now() - s);
          else R('LANG35', ...V(r.ok && r.script === 'en', ev), Date.now() - s);
        }
      }
    }

    // ── LANG37 · English quiz; Roman Urdu is answered in Urdu script ──
    if (want('LANG37')) {
      const s = Date.now();
      if (noSeed(en)) R('LANG37', 'BLOCKED', { reason: 'seed-class-quiz --language en wrote no quiz: ' + JSON.stringify(en) }, 0);
      else {
        const c = await childAfterQuiz(2, en, 'Sara');
        if (c.err) R('LANG37', 'BLOCKED', { reason: c.err }, Date.now() - s);
        else {
          const r = await C.say(c.kid, 'mujhe tens aur ones samajh nahi aaye, aap samjhao na');
          // Urdu script, where English subject terms may stay in English letters: more Urdu letters than Latin, and the
          // Latin words are not Roman Urdu (child-reply-language's own test of a message, applied to the reply's Latin part).
          const latinPart = r.txt.replace(/[^A-Za-z' ]+/g, ' ');
          const romanUrdu = childMessageLanguage(latinPart) === 'ur';
          const urduScript = count(r.txt, AR_LETTERS) > count(r.txt, LATIN_LETTERS) && !romanUrdu;
          R('LANG37', ...V(r.ok && urduScript, { quizLanguage: 'en', reply: r.txt.slice(0, 200), script: r.script, romanUrdu,
            letters: { urdu: count(r.txt, AR_LETTERS), latin: count(r.txt, LATIN_LETTERS) } }), Date.now() - s);
        }
      }
    }

    // ── LANG38 · the last reply was Urdu; a one-letter answer keeps Urdu although the quiz was English ──
    if (want('LANG38')) {
      const s = Date.now();
      if (noSeed(en)) R('LANG38', 'BLOCKED', { reason: 'seed-class-quiz --language en wrote no quiz: ' + JSON.stringify(en) }, 0);
      else {
        const c = await childAfterQuiz(3, en, 'Bilal');
        if (c.err) R('LANG38', 'BLOCKED', { reason: c.err }, Date.now() - s);
        else {
          const ask = await C.say(c.kid, 'مجھے دہائیوں اور اکائیوں پر ایک مشق کا سوال دیں جس کے جواب a، b اور c ہوں');
          const r = await C.say(c.kid, 'b');
          const ev = { quizLanguage: 'en', practice: { reply: ask.txt.slice(0, 200), script: ask.script }, afterB: { reply: r.txt.slice(0, 200), script: r.script } };
          if (ask.script !== 'ur') R('LANG38', 'BLOCKED', { reason: 'the Given did not hold: the helper\'s practice question was not in Urdu', ...ev }, Date.now() - s);
          else R('LANG38', ...V(r.ok && r.script === 'ur', ev), Date.now() - s);
        }
      }
    }

    // ── LANG39 · Urdu quiz; an English question is answered in English ──
    if (want('LANG39')) {
      const s = Date.now();
      if (noSeed(ur)) R('LANG39', 'BLOCKED', { reason: 'seed-class-quiz --language ur wrote no quiz: ' + JSON.stringify(ur) }, 0);
      else {
        const c = await childAfterQuiz(4, ur, 'علی');
        if (c.err) R('LANG39', 'BLOCKED', { reason: c.err }, Date.now() - s);
        else {
          const r = await C.say(c.kid, 'Can you explain what tens and ones mean?');
          R('LANG39', ...V(r.ok && r.script === 'en', { quizLanguage: 'ur', reply: r.txt.slice(0, 200), script: r.script }), Date.now() - s);
        }
      }
    }

    // ── LANG44 · Urdu quiz; a wrong answer is told so in Urdu ──
    if (want('LANG44')) {
      const s = Date.now();
      if (noSeed(ur)) R('LANG44', 'BLOCKED', { reason: 'seed-class-quiz --language ur wrote no quiz: ' + JSON.stringify(ur) }, 0);
      else {
        const kid = kidOf(5);
        const j = await C.join(kid, ur.code, 'فاطمہ', '3');
        if (!j.ok) R('LANG44', 'BLOCKED', { reason: 'the child could not join the Urdu quiz', greeting: j.greeting, err: j.err }, Date.now() - s);
        else {
          const a = await C.answer(kid, j.q, 'wrong', C.KEY[0]);
          // the verdict rides on the next question's message ("❌ … \n\n<question 2>"), so it is read from everything the tap drew
          const fb = a.seen.map((m) => m.txt || '').filter(Boolean).join('\n');
          const everything = [j.q && j.q.txt, ...j.seen.map((m) => m.txt), ...a.seen.map((m) => m.txt)].filter(Boolean).join('\n');
          const ENGLISH_LINES = /Not quite|Keep going|keep going|The answer is|the answer is|Listen, then choose|Your options|tap the picture/;
          const listenPictureShown = /سنیں، پھر اپنا جواب چنیں|آپ کے اختیارات|اس تصویر پر ٹیپ کریں/.test(everything);
          R('LANG44', ...V(a.ok && UR.test(fb) && (fb.includes(C.KEY[0]) || fb.includes('۳۷')) && !ENGLISH_LINES.test(everything),
            { feedback: fb.slice(0, 300), rightAnswer: C.KEY[0], englishLines: (everything.match(ENGLISH_LINES) || [])[0] || null,
              listenPictureShown,
              note: 'the seeded quiz is single-answer text: the video quiz\'s listen/picture lines appear only on a picture or listen question, so they are judged by their absence in English, not seen in Urdu' }), Date.now() - s);
        }
      }
    }
  } catch (e) {
    for (const id of ids) R(id, 'FAIL', { err: String(e && e.message || e).slice(0, 200) }, 0);
  } finally { restore(); }
}

/** The observe visit Flow, as observe.cjs walks it (OBS03 / OBS05). */
function makeObserve({ api, sleep }) {
  const isFlow = (m) => !!(m && m.raw && m.raw.interactive && m.raw.interactive.type === 'flow');
  const ctaOf = (m) => { const p = m && m.raw && m.raw.interactive && m.raw.interactive.action && m.raw.interactive.action.parameters; return (p && p.flow_cta) || (m && m.cta && m.cta.text) || ''; };
  const collect = async (ms, stop, answerGates = false) => {
    const seen = []; const t0 = Date.now(); let hit = null;
    while (Date.now() - t0 < ms) {
      for (const m of await api.fresh()) {
        seen.push(m);
        if (stop && !hit && stop(m)) hit = m;
        if (answerGates && (m.btns || []).includes('No') && /photo|lesson plan/i.test(m.txt || '')) { await api.tapAndWait('No', 60000); }
        if (answerGates && m.list && (m.list.rows || []).some((r) => r.title === 'Grade 1-5')) {
          const row = m.list.rows.find((r) => r.title === 'Grade 1-5'); await api.tapId('list', row.id, row.title);
        }
      }
      if (hit) return { hit, seen };
      await sleep(2500);
    }
    return { hit, seen };
  };
  const visitMenu = async () => {
    api.closeFlow(); await api.resetFlow(); await api.freshReset();
    const r = await api.sendWait('/observe', 120000);
    const more = await collect(4000, null);
    const msgs = [r, ...more.seen].filter(Boolean);
    const card = msgs.slice().reverse().find(isFlow) || null;
    const op = await api.openFlow('.', card ? { from: card } : undefined);
    return { msgs, card, op, p: op && op.ok ? await api.flowProbe() : { text: '', items: [] } };
  };
  const toBrief = async (schoolName, teacher) => {
    const steps = [];
    steps.push(await api.flowClick('Schedule new observation', { settleMs: 2500 }));
    const pSchool = await api.flowProbe();
    steps.push(await api.flowPick(schoolName)); steps.push(await api.flowClick('Continue', { settleMs: 2500 }));
    const pTeacher = await api.flowProbe();
    steps.push(await api.flowPick(teacher)); steps.push(await api.flowClick('Continue', { settleMs: 3000 }));
    const pBrief = await api.flowProbe();
    return { pSchool, pTeacher, pBrief, errs: steps.filter((x) => x && x.ok === false).map((x) => x.err) };
  };
  return { isFlow, ctaOf, collect, visitMenu, toBrief };
}

/** LANG11 — a leader in Urdu schedules a visit through /observe. */
async function runLeader({ api, rec, sleep, want }) {
  if (!want('LANG11')) return;
  const s = Date.now();
  const R = (...v) => rec('LANG11', NAMES.LANG11, ...v);
  if (typeof api.setRoster !== 'function' || typeof api.setRole !== 'function') return R('BLOCKED', { reason: 'this lane cannot seed a roster (api.setRoster) or set a role (api.setRole)' }, 0);
  const O = makeObserve({ api, sleep });
  let seed = null;
  try {
    await api.setRole('principal');
    seed = await api.setRoster({ langs: ['ur', 'en'] });
    const reset = seed && seed.ok ? await api.resetObserve() : null;
    if (!seed || !seed.ok || !reset || !reset.ok) return R('BLOCKED', { reason: 'the fixture roster could not be seeded', seed, reset }, Date.now() - s);
    const teacher = seed.teachers[0].name;   // Ayesha Khan (E2E), an Urdu teacher
    const m = await O.visitMenu();
    const entryTxt = m.msgs.map((x) => x.txt || '').filter(Boolean).join('\n');
    const cta = O.ctaOf(m.card);
    const entry = { text: entryTxt.slice(0, 240), cta, urdu: UR.test(entryTxt) && UR.test(cta) };
    if (!m.op || !m.op.ok) return R('FAIL', { entry, err: 'the visit Flow did not open: ' + (m.op && m.op.err) }, Date.now() - s);
    const b = await O.toBrief(seed.schoolName, teacher.replace(/ \(E2E\)$/, ''));
    // Chrome: the headings and buttons the Flow JSON carries. Content: what the brief screen says about the teacher.
    const CHROME_EN = /Pick a school|Pick a teacher|Continue|Support brief|Schedule new observation/;
    const chrome = { menu: (m.p.text || '').slice(0, 200), school: (b.pSchool.text || '').slice(0, 200), teacher: (b.pTeacher.text || '').slice(0, 200),
      english: CHROME_EN.test(m.p.text || '') && CHROME_EN.test((b.pSchool.text || '') + (b.pTeacher.text || '')) };
    const briefTxt = b.pBrief.text || '';
    const content = { screen: b.pBrief.screen, text: briefTxt.slice(0, 500), urdu: UR.test(briefTxt) };
    if (b.errs.length || b.pBrief.screen !== 'BRIEF_SCHEDULE') return R('FAIL', { entry, chrome, content, err: 'the walk to the Support brief stopped: ' + b.errs.join(', ') }, Date.now() - s);
    const d = new Date(Date.now() + 86400000); while ([0, 6].includes(d.getDay())) d.setDate(d.getDate() + 1);
    const ymd = d.toISOString().slice(0, 10);
    await api.flowClick('Pick date & time', { settleMs: 2500 });
    await api.flowType(ymd, { field: 'Observation date' });
    await api.flowPick('08:30', { exact: true });
    await api.flowClick('Save schedule', { settleMs: 3000 });
    const conf = await api.flowProbe();
    api.closeFlow();
    const rows = await api.rows('observation_schedules', { school_ext_id: seed.schoolExtId, status: 'upcoming' });
    const visit = rows && rows.ok ? (rows.rows || []).find((x) => String(x.scheduled_for || '').startsWith(ymd) && /Ayesha/.test(x.teacher_name || '')) || null : null;
    const confTxt = conf.text || '';
    const saved = { confirm: confTxt.slice(0, 300), namesTeacherAndSchool: confTxt.includes(teacher.replace(/ \(E2E\)$/, '')) && confTxt.includes(seed.schoolName),
      row: visit ? { status: visit.status, teacher_name: visit.teacher_name, school_name: visit.school_name, scheduled_for: visit.scheduled_for } : (rows && (rows.notChecked || rows.error)) || 'no upcoming row for ' + ymd };
    R(...V(entry.urdu && chrome.english && content.urdu && !!visit && saved.namesTeacherAndSchool, { entry, chrome, content, saved, date: ymd }), Date.now() - s);
  } catch (e) {
    R('FAIL', { err: String(e && e.message || e).slice(0, 200) }, Date.now() - s);
  } finally {
    api.closeFlow();
    try { await api.resetObserve(); } catch (_) {}
    try { await api.clearRoster(); } catch (_) {}
  }
}

/** LANG29 — an English coach observes an Urdu teacher: recording → form → debrief → report. */
async function runCoach({ api, rec, sleep, want }) {
  if (!want('LANG29')) return;
  const s = Date.now();
  const R = (...v) => rec('LANG29', NAMES.LANG29, ...v);
  if (typeof api.setRoster !== 'function' || typeof api.upload !== 'function' || !(api.caps && api.caps.upload)) return R('BLOCKED', { reason: 'this lane cannot seed a roster or upload a recording' }, 0);
  const O = makeObserve({ api, sleep });
  const isForm = (m) => O.isFlow(m) && /FICO/i.test(m.txt || '');
  const brief = (m) => ({ txt: (m.txt || '').slice(0, 200), btns: m.btns, img: m.img || undefined, flow: O.isFlow(m) || undefined, template: m.template ? m.template.name : undefined });
  const coach = [];   // every message addressed to the coach, from the recording to the report
  const keep = (xs) => { for (const x of xs || []) if (x) coach.push(x); return xs; };
  let seed = null;
  try {
    await api.setRole('coach');
    seed = await api.setRoster({ langs: ['ur', 'en'] });
    const reset = seed && seed.ok ? await api.resetObserve() : null;
    if (!seed || !seed.ok || !reset || !reset.ok) return R('BLOCKED', { reason: 'the fixture roster could not be seeded', seed, reset }, Date.now() - s);
    const T = seed.teachers[0];   // Ayesha Khan (E2E): her account language is Urdu
    const tName = T.name.replace(/ \(E2E\)$/, '');
    const tApi = api.as(T.phone); await tApi.fresh();   // her earlier notices are not this run's
    const m = await O.visitMenu();
    if (!m.op || !m.op.ok) return R('BLOCKED', { reason: 'the visit Flow did not open: ' + (m.op && m.op.err) }, Date.now() - s);
    const b = await O.toBrief(seed.schoolName, tName);
    if (b.errs.length) return R('BLOCKED', { reason: 'the walk to the brief failed: ' + b.errs.join(', ') }, Date.now() - s);
    await api.flowClick('Record the lesson now', { settleMs: 2500 });
    await api.freshReset();
    await api.flowClick('Start observation', { settleMs: 3000 });
    keep([await api.flowComplete(60000)]);
    await api.freshReset();
    const up = await api.upload(path.join(MEDIA, 'hameeda_11min.m4a'), 'Audio', 180000);
    keep([{ txt: up.txt || '', btns: up.btns || [] }]);
    const got = await O.collect(600000, isForm, true); keep(got.seen);
    if (!got.hit) return R('BLOCKED', { reason: 'no FICO form arrived after the recording', seen: coach.map(brief).slice(-6) }, Date.now() - s);
    // the form: submitted as pre-filled
    const fo = await api.openFlow('.', { from: got.hit });
    if (!fo.ok) return R('BLOCKED', { reason: 'the form did not open: ' + fo.err }, Date.now() - s);
    let p = await api.flowProbe();
    for (let i = 0; i < 10 && p.screen && p.screen !== 'SUCCESS'; i++) {
      const f = (p.items || []).find((x) => x.kind === 'footer'); if (!f) break;
      await api.flowClick(f.text, { settleMs: 3000 }); p = await api.flowProbe();
    }
    await api.freshReset();
    if (p.screen === 'SUCCESS') await api.flowClick('Done', { settleMs: 2000 });
    api.closeFlow();
    const ack = await O.collect(90000, (x) => (x.btns || []).includes('Debrief now')); keep(ack.seen);
    if (!ack.hit) return R('BLOCKED', { reason: 'the form submit drew no Debrief now message', seen: coach.map(brief).slice(-6) }, Date.now() - s);
    await api.freshReset();
    keep([await api.tapAndWait('Debrief now', 120000)]); keep((await O.collect(8000, null)).seen);
    await api.freshReset();
    const dr = await api.upload(path.join(MEDIA, 'debrief', 'debrief_respectful.ogg'), 'Audio', 180000);
    keep([{ txt: dr.txt || '', btns: dr.btns || [] }]);
    const card = await O.collect(480000, (x) => !!x.img); keep(card.seen);
    keep((await O.collect(15000, null)).seen);
    const sendBtn = coach.map((x) => (x.btns || []).find((bt) => /send/i.test(bt))).filter(Boolean).pop();
    if (!sendBtn) return R('BLOCKED', { reason: 'no Send report button after the debrief feedback', seen: coach.map(brief).slice(-6) }, Date.now() - s);
    await api.freshReset();
    keep([await api.tapAndWait(sendBtn, 120000)]);
    const isSendNow = (x) => (x.btns || []).some((bt) => /send now/i.test(bt));
    let pv = await O.collect(180000, (x) => isSendNow(x) || !!(x.list && x.list.rows.length)); keep(pv.seen);
    if (pv.hit && pv.hit.list && !isSendNow(pv.hit)) {
      const row = pv.hit.list.rows.find((r) => r.title.includes(tName.split(' ')[0]));
      if (row) { await api.freshReset(); await api.pickRowAndWait(row.title, 120000); pv = await O.collect(180000, isSendNow); keep(pv.seen); }
    }
    if (!pv.hit || !isSendNow(pv.hit)) return R('BLOCKED', { reason: 'no report preview with Send now', seen: coach.map(brief).slice(-6) }, Date.now() - s);
    await api.freshReset();
    keep([await api.tapAndWait(pv.hit.btns.find((bt) => /send now/i.test(bt)), 180000)]);
    keep((await O.collect(60000, (x) => /sent|deliver/i.test(x.txt || ''))).seen);
    await sleep(5000);
    const teacherGot = await tApi.fresh();
    // The preview: the bot shows the coach "the exact report they will receive" (an image + its caption) and then the
    // "📨 To: … Above is the exact report …" confirm. That image is the TEACHER's report, so it is judged as hers, in
    // Urdu; everything else in the chat is addressed to the coach and must be English (names and numbers aside).
    // the LAST confirm: tapAndWait hands back the confirm it saw first, so the chat log can hold it twice
    let iConfirm = -1; coach.forEach((x, i) => { if (/Above is the exact report/.test(x.txt || '')) iConfirm = i; });
    let iReport = -1; for (let i = iConfirm - 1; i >= 0; i--) if (coach[i].img) { iReport = i; break; }
    const report = iReport >= 0 ? coach[iReport] : null;
    const strip = (t) => String(t || '').replace(/[⁦-⁩‎‏]/g, '').replace(new RegExp(tName, 'g'), '');
    const toCoach = coach.filter((x, i) => i !== iReport && x.txt !== (report && report.txt));
    const urduToCoach = toCoach.filter((x) => UR.test(strip(x.txt))).map((x) => strip(x.txt).slice(0, 120));
    const invite = teacherGot.find((x) => x.template) || null;
    const reportUrdu = !!report && scriptOf(report.txt) === 'ur';
    R(...V(iConfirm >= 0 && urduToCoach.length === 0 && reportUrdu && !!invite && toCoach.some((x) => x.img),
      { coachMessages: toCoach.length, urduToCoach, coachCard: toCoach.some((x) => x.img), coach: toCoach.map(brief).slice(0, 30),
        teacherReport: report ? { caption: String(report.txt || '').slice(0, 300), script: scriptOf(report.txt) } : null,
        teacherGot: teacherGot.map(brief), teacherInvite: invite ? { name: invite.template.name, language: invite.template.language } : null,
        note: 'Ayesha\'s 24h window is closed, so she is sent the deployment\'s invite template (OBSERVE_REPORT_TEMPLATE / _LANG, one per deployment — en on this lane), and her report follows her tap on it. The mock Graph API cannot send a template quick-reply tap, so the report she receives is judged on the preview the bot labels "the exact report they will receive".' }),
      Date.now() - s);
  } catch (e) {
    R('FAIL', { err: String(e && e.message || e).slice(0, 200), seen: coach.map(brief).slice(-6) }, Date.now() - s);
  } finally {
    api.closeFlow();
    try { await api.resetObserve(); } catch (_) {}
    try { await api.clearRoster(); } catch (_) {}
  }
}

module.exports = { runChild, runLeader, runCoach, scriptOf, CHILD_PREFIX, NAMES };
