// web-quiz-child-page/evening — the class link's "Whose turn?" badges, its preview and its opens, and the class evening
// round (WQ263–WQ284): app_settings web_quiz_class_link (+ its parents web_quiz_challenge_v2, web_quiz_challenge) and
// web_quiz_evening_round, each set by the scenario for its own run and put back in its finally.
//
// THE DATA. The demo seed has no class link and no round, so each scenario builds what its Given names on this run's own
// database: a school, a teacher, a class with its roster (Zara Test, Ali Test …), a live class_links row, and tonight's
// round. The round's content is a REAL evening round copied read-only from the sandbox
// (.claude/qa/fixtures/web/evening-round-g3-english.json: 6 lesson items, 1 item the key review dropped, 3 recall items);
// only the ids are this run's: the round's quiz row (meta.source evening_round, class_id, round_day, the two codes), its
// share code (class_id set), its rows' round_key / round_ref, and the recall items' kids / chips, computed with the bot's
// own rules (web-quiz-evening-round-recall kidKey, web-quiz-token chipId). "Earlier today" is the teacher's afternoon
// quiz: a copy of the round's lesson items whose meta.cache_donor names the round (the lineage
// web-quiz-evening-round-seen reads), with the child's answers on it. A phone is a device ref in page storage plus the
// quiz_sessions rows it played; the bot remembers it in the class by those rows (web-quiz-class-link rememberedInClass).
//
// The bot reads each switch with a 30 s cache: a scenario that changes one waits the cache out once.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync, execFile } = require('child_process');
const L = require('./lib.cjs');
const { expect, WAIT, q, sleep } = L;

const modes = {}, runs = {};
const on = (id, mode, fn) => { modes[id] = mode; runs[id] = fn; };

const REPO = path.resolve(__dirname, '..', '..', '..', '..', '..');
const FIX = JSON.parse(fs.readFileSync(path.join(REPO, '.claude', 'qa', 'fixtures', 'web', 'evening-round-g3-english.json'), 'utf8'));
const DECK = JSON.parse(fs.readFileSync(path.join(REPO, 'bot', 'shared', 'config', 'copy.v2.json'), 'utf8'));
const READY = DECK['qfix_class_link.quiz_ready'], DONE = DECK['qfix_class_link.done_tonight'], NOT_LISTED = DECK['jg.who.not_listed'];
const cps = (s) => [...String(s)].length;

// ── switches ─────────────────────────────────────────────────────────────────────────────────────────────────────
const LINK = { web_quiz_challenge: 'true', web_quiz_challenge_v2: 'true', web_quiz_class_link: 'true' };
const ROUND = { ...LINK, web_quiz_evening_round: 'true' };
// The child's Home with its Next tile (wq-home.js): the v3 home and the next-thing slot.
const HOME = { ...ROUND, web_quiz_home_v3: 'true', web_quiz_next_offer: 'true' };
const norm = (v) => (v == null ? null : JSON.stringify(JSON.parse(v)));
async function current(ctx, key) { const v = await L.one(ctx, 'select value::text from app_settings where key = ' + q(key)); return v || null; }
async function put(ctx, key, json) {
  if (json == null) await ctx.sql('delete from app_settings where key = ' + q(key));
  else await L.base.setSetting(ctx, key, json);
}
// Set `want` (key → JSON text, null = no row), wait the bot's 30 s cache out once when anything changed, run fn, put
// every key back as it was.
async function withSwitches(ctx, want, fn) {
  const before = {};
  let changed = false;
  for (const [k, v] of Object.entries(want)) {
    before[k] = await current(ctx, k);
    if (norm(before[k]) !== norm(v)) { changed = true; await put(ctx, k, v); }
  }
  if (changed) await sleep(31000);
  try { return await fn(); } finally { for (const [k, v] of Object.entries(before)) await put(ctx, k, v); }
}
async function flip(ctx, want) {   // inside a withSwitches: change some keys again and wait the cache out
  for (const [k, v] of Object.entries(want)) await put(ctx, k, v);
  await sleep(31000);
}

// ── time ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const pktDay = (t = Date.now()) => new Date(t + 5 * 3600e3).toISOString().slice(0, 10);
const termOf = (now = Date.now()) => { const d = new Date(now + 5 * 3600e3); const m = d.getUTCMonth() + 1; const y = m >= 4 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; return y + '-' + String((y + 1) % 100).padStart(2, '0') + (m >= 4 && m <= 9 ? 'a' : 'b'); };
// The bot's own calendar (nudges/pkt-time isSchoolDay): the previous school day, as web-quiz-evening-round does it.
function pktTime(ctx) { return require(path.join(ctx.runDir, 'src', 'bot', 'shared', 'services', 'nudges', 'pkt-time.js')); }
function previousSchoolDay(ctx, day) {
  const P = pktTime(ctx);
  let t = Date.parse(day + 'T00:00:00Z');
  for (let i = 0; i < 7; i++) { t -= 86400000; const iso = new Date(t).toISOString().slice(0, 10); if (P.isSchoolDay(iso)) return iso; }
  return null;
}

// ── ids and codes ────────────────────────────────────────────────────────────────────────────────────────────────
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';                 // class_links_code_check: no I, O, 0, 1
const code = (n) => [...crypto.randomBytes(n)].map((b) => ABC[b % ABC.length]).join('');
const uuid = () => crypto.randomUUID();
const deviceRef = () => crypto.randomBytes(17).toString('base64url').slice(0, 22);
const kidKey = (roundKey, sid) => crypto.createHash('sha256').update('er|' + roundKey + '|' + sid).digest('hex').slice(0, 16);
const json = (o) => q(JSON.stringify(o)) + '::jsonb';
// rows of a table from objects, through jsonb_populate_recordset: every column by name, the rest their defaults
async function insert(ctx, table, list) {
  const cols = [...new Set(list.flatMap((o) => Object.keys(o)))];
  await ctx.sql('insert into ' + table + ' (' + cols.join(', ') + ') select ' + cols.join(', ')
    + ' from jsonb_populate_recordset(null::' + table + ', ' + json(list) + ')');
}

// ── a class: its own school, a teacher, the roster, a live class link ────────────────────────────────────────────
// grade: a number (3) or a grade_levels code ('early_years'); section: 'A' or null; lang: the teacher's language,
// which is the class link's (web-quiz-class-link langOf).
async function makeClass(ctx, { grade = 3, section = 'A', kids = ['Zara Test', 'Ali Test'], lang = 'en', link = true } = {}) {
  const [base] = await L.rows(ctx, "select c.school_id, c.session_code, ct.teacher_user_id from classes c join class_teachers ct on ct.class_id = c.id and ct.is_active "
    + "where c.grade_code = 'grade_3' and c.is_active order by c.created_at limit 1");
  expect(base, 'the demo seed has no grade 3 class with a teacher to model the class on');
  const [schoolFrom, session, teacherFrom] = base;
  const schoolId = uuid(), teacherId = uuid(), classId = uuid();
  const scols = (await ctx.sql("select string_agg(column_name, ',') from information_schema.columns where table_schema = 'public' and table_name = 'schools' "
    + "and column_name not in ('id', 'name', 'principal_user_id', 'emis', 'created_at', 'updated_at') and is_generated = 'NEVER'")).trim();
  await ctx.sql('insert into schools (id, name, ' + scols + ') select ' + q(schoolId) + ', ' + q('Evening Round School ' + code(6)) + ', ' + scols + ' from schools where id = ' + q(schoolFrom));
  const ucols = (await ctx.sql("select string_agg(column_name, ',') from information_schema.columns where table_schema = 'public' and table_name = 'users' "
    + "and column_name not in ('id', 'phone_number', 'teacher_uuid', 'portal_invite_token', 'preferred_language', 'school_id', 'created_at', 'updated_at') and is_generated = 'NEVER'")).trim();
  const phone = '9230' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  await ctx.sql('insert into users (id, phone_number, preferred_language, school_id, ' + ucols + ') select ' + [q(teacherId), q(phone), q(lang), q(schoolId)].join(', ') + ', ' + ucols
    + ' from users where id = ' + q(teacherFrom));
  const gradeCode = typeof grade === 'number' ? 'grade_' + grade : grade;
  await insert(ctx, 'classes', [{ id: classId, school_id: schoolId, grade_code: gradeCode, section, session_code: session, shift_code: 'morning', is_active: true }]);
  await insert(ctx, 'class_teachers', [{ class_id: classId, teacher_user_id: teacherId, is_class_teacher: true, is_active: true }]);
  const students = kids.map((name) => ({ id: uuid(), student_name: name, school_id: schoolId, is_active: true, status: 'active' }));
  if (students.length) {
    await insert(ctx, 'students', students);
    await insert(ctx, 'class_enrollments', students.map((s, i) => ({ class_id: classId, student_id: s.id, roll_number: i + 1, is_active: true })));
  }
  const teacherName = await L.one(ctx, 'select name from users where id = ' + q(teacherId));
  const cls = { classId, schoolId, teacherId, teacherName, grade, lang, kid: Object.fromEntries(students.map((s) => [s.student_name.split(' ')[0], s.id])) };
  if (link) cls.link = await classLink(ctx, cls);
  return cls;
}
async function classLink(ctx, cls) {
  const c = code(10);
  await ctx.sql('insert into class_links (code, class_id, teacher_id, term_code, minted_at, expires_at) values ('
    + [q(c), q(cls.classId), q(cls.teacherId), q(termOf()), 'now()', "now() + interval '60 days'"].join(', ') + ')');
  return c;
}

// ── tonight's round (or another day's), from the sandbox round ──────────────────────────────────────────────────
// recall: keep the round's recall items; missed: { rank: [student ids] } who missed each recall item's original;
// lessonOnly: how many lesson items to keep (all six by default); topic: the round's title (the lesson's heading).
async function makeRound(ctx, cls, { day = pktDay(), recall = true, missed = {}, topic = null, status = 'ready' } = {}) {
  const T = L.tokens(ctx);
  const quizId = uuid(), scId = uuid(), rc = code(6);
  const roundKey = cls.classId + '|' + day;
  const ref = { cl: cls.link, rc };
  const rows = FIX.questions.filter((r) => recall || r.media.round !== 'recall').map((r) => {
    const media = JSON.parse(JSON.stringify(r.media));
    media.round_key = roundKey;
    if (media.round !== 'held') media.round_ref = ref;
    if (media.recall) {
      const who = missed[media.recall.rank] || [];
      media.recall.of = uuid();
      media.recall.kids = who.map((sid) => kidKey(roundKey, sid));
      media.recall.chips = who.map((sid) => T.chipId(scId, sid)).filter(Boolean);
    }
    const { external_tail: tail, ...cols } = r;
    return { ...cols, id: uuid(), quiz_id: quizId, external_id: 'tq:' + quizId + ':' + tail, media };
  });
  const lesson = rows.filter((r) => r.media.round === 'lesson').length;
  const nRecall = rows.filter((r) => r.media.round === 'recall').length;
  const title = topic || FIX.quiz.topic;
  const meta = {
    step: 'ready', source: 'evening_round', class_id: cls.classId, round_day: day, class_link_code: cls.link,
    share_code_id: scId, round_code: rc, round_ready_at: new Date().toISOString(), n_items: Math.min(5, lesson) + Math.min(2, nRecall),
    n_lesson: lesson, n_recall: nRecall, n_reading: 0, n_dropped: 1, recall_done: true, class: { grade: cls.grade, subject: FIX.quiz.subject }, lesson_date: day,
  };
  await insert(ctx, 'quizzes', [{ id: quizId, teacher_id: cls.teacherId, quiz_source: FIX.quiz.quiz_source, topic: title, grade: String(cls.grade), subject: FIX.quiz.subject,
    status, language: cls.lang, meta }]);
  await insert(ctx, 'quiz_share_codes', [{ id: scId, code: rc, quiz_id: quizId, teacher_user_id: cls.teacherId, teacher_name: cls.teacherName, topic: title,
    language: cls.lang, active: true, class_id: cls.classId }]);
  await insert(ctx, 'quiz_questions', rows);
  return { quizId, scId, code: rc, day, rows, roundKey, lesson: rows.filter((r) => r.media.round === 'lesson').sort((a, b) => a.sort_order - b.sort_order),
    recall: rows.filter((r) => r.media.round === 'recall'), held: rows.filter((r) => r.media.round === 'held') };
}

// The teacher's afternoon quiz of the same lesson: a copy of the round's lesson items (meta.cache_donor names the
// round, so web-quiz-evening-round-seen reads them as the same lineage), with its own share code and no class.
async function afternoonQuiz(ctx, cls, round, { lineage = true } = {}) {
  const quizId = uuid(), scId = uuid(), c = code(6);
  const rows = round.lesson.map((r) => ({ ...r, id: uuid(), quiz_id: quizId, external_id: 'tq:' + quizId + ':' + r.external_id.split(':').slice(2).join(':'),
    media: { language: cls.lang } }));
  await insert(ctx, 'quizzes', [{ id: quizId, teacher_id: cls.teacherId, quiz_source: 'lp_v8', topic: FIX.quiz.topic, grade: String(cls.grade), subject: FIX.quiz.subject,
    status: 'sent', language: cls.lang, meta: lineage ? { cache_donor: { quiz_id: round.quizId } } : {} }]);
  await insert(ctx, 'quiz_share_codes', [{ id: scId, code: c, quiz_id: quizId, teacher_user_id: cls.teacherId, teacher_name: cls.teacherName, topic: FIX.quiz.topic, language: cls.lang, active: true }]);
  if (rows.length) await insert(ctx, 'quiz_questions', rows);
  return { quizId, scId, code: c, rows, byTail: Object.fromEntries(rows.map((r) => [r.external_id.split(':').slice(-2).join(':'), r])) };
}

// One sitting of a child on a phone: on `quiz` ({quizId, scId}); `done` = finished (score c/t); `answers` = [{row, ok}]
// recorded on it; `ago` = minutes before now it began (the answers 1 minute after it).
async function sitting(ctx, kidId, quiz, dev, { done = false, c = 0, t = 0, answers = [], ago = 30 } = {}) {
  const id = uuid();
  const at = "now() - interval '" + ago + " minutes'";
  await ctx.sql('insert into quiz_sessions (id, quiz_id, student_id, status, expires_at, completed_at, created_at, share_code_id, source, device_ref, correct_answers, total_questions_answered) values ('
    + [q(id), q(quiz.quizId), q(kidId), q(done ? 'completed' : 'in_progress'), "now() + interval '7 days'", done ? 'now()' : 'null', at, q(quiz.scId), q('share_link'),
      dev ? q(dev) : 'null', String(c), String(t)].join(', ') + ')');
  for (const a of answers) {
    const slot = a.ok ? String(a.row.correct_option) : ['A', 'B', 'C'].find((s) => s !== String(a.row.correct_option));
    await ctx.sql('insert into quiz_answers (session_id, question_id, selected_option, is_correct, created_at, answered_at) values ('
      + [q(id), q(a.row.id), q(slot), a.ok ? 'true' : 'false', "now() - interval '" + Math.max(ago - 1, 1) + " minutes'", 'now()'].join(', ') + ')');
  }
  return id;
}

// ── the page and the bot's answers ───────────────────────────────────────────────────────────────────────────────
async function api(page, ctx, method, p, body) {
  const r = method === 'GET' ? await page.request.get(ctx.baseUrl + p) : await page.request.post(ctx.baseUrl + p, { data: body || {} });
  let j = null; try { j = await r.json(); } catch (_) { /* not JSON */ }
  return { status: r.status(), json: j };
}
// A phone: its device ref in page storage before the page loads.
async function phone(page, ctx, dev) {
  await page.goto(ctx.baseUrl + '/wq/probe.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate((d) => { localStorage.clear(); localStorage.setItem('wq_d', JSON.stringify(d)); }, dev);
}
const WHO = '[data-chip], [data-tk], [data-l], .wq-closed';
async function openLink(page, ctx, linkCode, dev, query) {
  if (dev) await phone(page, ctx, dev);
  const w = L.watch(page); w.errors.length = 0; w.fivexx.length = 0;
  await page.goto(ctx.baseUrl + '/j/' + linkCode + (query || ''), { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(WHO, { state: 'visible', timeout: WAIT });
  return w;
}
// "Whose turn?" as drawn: each chip's first name, its badge, whether the badge sits inside the chip button, its box.
const chips = (page) => page.$$eval('button[data-chip]', (els) => els.map((b) => {
  const badge = b.querySelector('.wq-cl-ready');
  const r = b.getBoundingClientRect(), br = badge && badge.getBoundingClientRect();
  return {
    first: (b.querySelector('bdi') || b).innerText.trim(), badge: badge ? badge.textContent : null, h: Math.round(r.height),
    inside: badge ? (br.left >= r.left - 0.5 && br.right <= r.right + 0.5 && br.top >= r.top - 0.5 && br.bottom <= r.bottom + 0.5) : null,
    fw: badge ? getComputedStyle(badge).fontWeight : null, tag: b.tagName,
  };
}));
const byFirst = (list) => Object.fromEntries(list.map((c) => [c.first, c]));
// Redis of this run (the round summaries the bot caches per class per day): read, write, delete.
function redis(ctx, ...args) {
  const port = String(fs.readFileSync(path.join(ctx.runDir, 'ports'), 'utf8')).trim().split(/\s+/)[2];
  return execFileSync('redis-cli', ['-p', port, ...args], { encoding: 'utf8' }).trim();
}
const roundKeyCache = (day, classId) => 'wq:er:r:' + day + ':' + classId;
// The bot log's events since a mark (flattened, one record per line).
const logMark = (ctx) => L.botLog(ctx).split('\n').length;
const eventsSince = (ctx, mark, name) => L.botLog(ctx).split('\n').slice(mark).filter((l) => l.includes('"event":"' + name + '"') || l.includes('event: "' + name + '"') || l.includes(name + '"'));

// A round sitting as the page starts it: the round's code with the child's chip, on a phone.
async function startRound(page, ctx, round, kidId, dev, extra) {
  const T = L.tokens(ctx);
  return api(page, ctx, 'POST', '/api/wq/session', { code: round.code, chip: T.chipId(round.scId, kidId), device_ref: dev, ...(extra || {}) });
}

module.exports = { runs, modes, makeClass, makeRound, afternoonQuiz, sitting, withSwitches, botRun, ROUND, LINK, HOME, pktDay };

// ═════════════════════════════════════════════ "Whose turn?" badges ═════════════════════════════════════════════

on('WQ263', 'off', async (page, ctx) => withSwitches(ctx, ROUND, async () => {
  const cls = await makeClass(ctx);
  const round = await makeRound(ctx, cls);
  const noon = await afternoonQuiz(ctx, cls, round);
  const dev = deviceRef();
  await sitting(ctx, cls.kid.Zara, noon, dev, { done: true, c: 3, t: 6 });
  await sitting(ctx, cls.kid.Ali, noon, dev, { done: true, c: 4, t: 6 });
  await sitting(ctx, cls.kid.Ali, round, dev, { done: true, c: 6, t: 7, ago: 5 });
  await openLink(page, ctx, cls.link, dev);
  const one = byFirst(await chips(page));
  expect(Object.keys(one).sort().join(',') === 'Ali,Zara', '"Whose turn?" shows ' + JSON.stringify(Object.keys(one)) + ', not one chip each for Zara and Ali');
  expect(one.Zara.badge === READY.en, 'Zara\'s chip carries ' + JSON.stringify(one.Zara.badge) + ', not "Quiz ready"');
  expect(one.Ali.badge === DONE.en, 'Ali\'s chip carries ' + JSON.stringify(one.Ali.badge) + ', not "Done for tonight!"');
  expect(one.Zara.inside && one.Ali.inside && one.Zara.tag === 'BUTTON', 'a badge sits outside its chip button: ' + JSON.stringify(one));
  // neither has played the round: both carry the badge
  await ctx.sql('delete from quiz_sessions where share_code_id = ' + q(round.scId));
  await openLink(page, ctx, cls.link, dev);
  const two = byFirst(await chips(page));
  expect(two.Zara.badge === READY.en && two.Ali.badge === READY.en, 'with neither played, the chips read ' + JSON.stringify(two));
  // a marked chip keeps its own height: the tap target is the chip, as tall as an unmarked one would be (>= 56 px)
  expect(two.Zara.h >= 56 && two.Ali.h >= 56, 'a marked chip is shorter than a tap target: ' + JSON.stringify(two));
  return { first: { Zara: one.Zara.badge, Ali: one.Ali.badge }, neither: { Zara: two.Zara.badge, Ali: two.Ali.badge }, heights: [two.Zara.h, two.Ali.h] };
}));

// The class link's own path to a child's hub: "Whose turn?" on this phone, tap the child's chip, the hub opens (which
// trusts this phone with the child: web-quiz-hub-device). Returns the hub's address.
async function pickOnLink(page, ctx, linkCode, dev, first) {
  await openLink(page, ctx, linkCode, dev);
  const chip = page.locator('button[data-chip]', { hasText: first });
  expect(await chip.count() === 1, '"Whose turn?" has no chip for ' + first + ': ' + JSON.stringify(await chips(page)));
  await Promise.all([page.waitForURL(/\/h\//, { timeout: WAIT }), chip.click()]);
  await page.waitForLoadState('domcontentloaded');
  await sleep(1500);
  return page.url();
}
// A fresh phone's path through the class link: the teacher, the first letter, the child's name (a roster pick, which the
// bot remembers on this phone: web-quiz-class-link pick → rememberKids), then the hub opens.
async function pickByLetter(page, ctx, linkCode, dev, first) {
  await openLink(page, ctx, linkCode, dev);
  // a phone that already holds a child of the class: "My name isn't here" takes the same steps a fresh phone gets
  if (await page.$('#wq-cl-other')) await page.click('#wq-cl-other');
  await page.waitForSelector('button[data-tk]', { state: 'visible', timeout: WAIT });
  await page.click('button[data-tk]');
  await page.waitForSelector('button[data-l]', { state: 'visible', timeout: WAIT });
  await page.click('button[data-l="' + first[0].toUpperCase() + '"]');
  await page.waitForSelector('button[data-chip]', { state: 'visible', timeout: WAIT });
  await Promise.all([page.waitForURL(/\/h\//, { timeout: WAIT }), page.locator('button[data-chip]', { hasText: first }).first().click()]);
  await sleep(1000);
  return page.url();
}
// The hub writes the phone's trust (its device record) as it opens: a start right after the pick retries for a few seconds.
async function hubStart(page, ctx, round, kidId, dev, extra) {
  let r;
  for (let i = 0; i < 6; i++) {
    r = await startRound(page, ctx, round, kidId, dev, { via: 'hub', ...(extra || {}) });
    if (!(r.status === 404 && r.json && r.json.error === 'chip_unknown')) return r;
    await sleep(1500);
  }
  return r;
}
const tailOf = (row) => row.external_id.split(':').slice(-2).join(':');
const ok200 = (r, what) => { expect(r.status === 200, what + ' answered ' + r.status + ' ' + JSON.stringify(r.json).slice(0, 200)); return r.json; };

// ═════════════════════════════════════════════ the round: a child's own set ═════════════════════════════════════

// The page as the child plays the round: the bot's start as the hub's tile starts it (the round's code, the child's
// chip, via hub, on this phone), the page's stored sitting written as the page writes it, then the page opened on the
// round's address: Play continues that sitting. Returns the start's answer and the page's counter line.
async function playOnPage(page, ctx, round, kidId, first, dev) {
  const T = L.tokens(ctx);
  const chip = T.chipId(round.scId, kidId);
  const s = await hubStart(page, ctx, round, kidId, dev);
  if (s.status !== 200 || !s.json || s.json.round_done_for_tonight) return { start: s };
  await page.evaluate(([c, b, ch, f]) => {
    localStorage.setItem('wq_s_' + c, JSON.stringify({ st: b.st, child: b.child || { first: f, chip: ch }, answers: {}, queue: [], seq: 0, wrong: [], result: null, vt: 0, vdone: 1, counted: true, reason: null, fixed: 0, order: b.order || null }));
  }, [round.code, s.json, chip, first]);
  await page.goto(ctx.baseUrl + '/q/' + round.code + '?k=' + chip, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#wq-play, #wq-play-as, #wq-cont, ' + L.onScreen('M6') + ' .wq-item', { state: 'visible', timeout: WAIT });
  const b = (await page.$('#wq-cont')) || (await page.$('#wq-play-as')) || (await page.$('#wq-play'));
  if (b) await b.click();
  await page.waitForSelector(L.onScreen('M6') + ' .wq-item, ' + L.onScreen('M4'), { state: 'visible', timeout: WAIT });
  // "Whose turn is it?" lists this phone's child of the class: her own card continues her sitting
  if (await page.$(L.onScreen('M4'))) {
    await page.locator('#wq button[data-chip="' + chip + '"], #wq button:has-text("' + first + '")').first().click();
    await page.waitForSelector(L.onScreen('M6') + ' .wq-item', { state: 'visible', timeout: WAIT });
  }
  const kept = await page.evaluate((c) => { try { return JSON.parse(localStorage.getItem('wq_s_' + c)).st; } catch (_) { return null; } }, round.code);
  expect(kept === s.json.st, 'the page opened another sitting, not ' + first + '\'s');
  const qof = await L.inner(page, '.wq-qof').catch(() => '');
  const n = await page.evaluate(() => { try { return (window.QS || []).length; } catch (_) { return null; } });
  return { start: s, st: s.json.st, order: s.json.order, qof, n };
}

// ═════════════════════════════════════════════ the round: a child's own set ═════════════════════════════════════


// ═════════════════════════════════════════════ the round: a child's own set ═════════════════════════════════════

on('WQ269', 'off', async (page, ctx) => withSwitches(ctx, ROUND, async () => {
  const kids = ['Zara Test', 'Ali Test', 'Hira Test', 'Sana Test', 'Omar Test', 'Bilal Test'];
  const cls = await makeClass(ctx, { kids });
  const ids = kids.map((n) => cls.kid[n.split(' ')[0]]);
  // Zara missed the originals of recall ranks 2 and 3; the class missed rank 1 more often (three children)
  const round = await makeRound(ctx, cls, { missed: { 1: [cls.kid.Ali, cls.kid.Hira, cls.kid.Sana], 2: [cls.kid.Zara], 3: [cls.kid.Zara] } });
  const noon = await afternoonQuiz(ctx, cls, round, { lineage: false });
  const dev = deviceRef();
  for (const id of ids) await sitting(ctx, id, noon, dev, { done: true, c: 2, t: 6 });
  const byId = Object.fromEntries(round.rows.map((r) => [r.id, r]));
  const want = [...round.lesson.slice(0, 5).map((r) => r.id), ...round.recall.filter((r) => [2, 3].includes(r.media.recall.rank)).map((r) => r.id)];
  await pickOnLink(page, ctx, cls.link, dev, 'Zara');
  const mark = logMark(ctx);
  // Zara opens the round from her hub's tile address and starts it on the page
  const played = await playOnPage(page, ctx, round, cls.kid.Zara, 'Zara', dev);
  ok200(played.start, 'Zara\'s start');
  const st = played.st, set = (played.order && played.order.q) || [];
  expect(set.length === 7, 'the start lists ' + set.length + ' questions, not 7: ' + JSON.stringify(played.order).slice(0, 200));
  expect(set.slice(0, 5).join() === want.slice(0, 5).join(), 'the set does not start with the round\'s first 5 lesson items, in order');
  expect(want.slice(5).every((id) => set.slice(5).includes(id)), 'the 2 recall items are not the ones Zara missed (ranks 2, 3): ' + set.slice(5).map((id) => byId[id] && byId[id].media.recall && byId[id].media.recall.rank));
  expect(/\b7\b/.test(played.qof), 'the page does not count 7 questions: "' + played.qof + '"');
  // an answer to a question outside the set is not recorded
  const outside = round.lesson[5];
  ok200(await api(page, ctx, 'POST', '/api/wq/answers', { st, a: [{ qid: outside.id, slot: String(outside.correct_option), ms: 900 }] }), 'an answer outside the set');
  const recorded = async () => (await L.rows(ctx, 'select question_id from quiz_answers a join quiz_sessions x on x.id = a.session_id where x.share_code_id = ' + q(round.scId) + ' and x.student_id = ' + q(cls.kid.Zara))).map((r) => r[0]);
  expect(!(await recorded()).includes(outside.id), 'the answer to a question outside the set was recorded');
  // 4 of the 7 answered; a resume gets the same set back
  ok200(await api(page, ctx, 'POST', '/api/wq/answers', { st, a: set.slice(0, 4).map((id) => ({ qid: id, slot: String(byId[id].correct_option), ms: 900 })) }), 'four answers');
  const again = ok200(await hubStart(page, ctx, round, cls.kid.Zara, dev, { resume_st: st }), 'the resume');
  expect(JSON.stringify((again.order || {}).q) === JSON.stringify(set), 'the resume got another set: ' + JSON.stringify(again.order).slice(0, 200));
  const fin = ok200(await api(page, ctx, 'POST', '/api/wq/finish', { st }), 'the finish with 4 of 7 answered');
  const sess = await L.rows(ctx, 'select status, total_questions_answered, correct_answers from quiz_sessions where share_code_id = ' + q(round.scId) + ' and student_id = ' + q(cls.kid.Zara));
  expect(sess.length === 1 && sess[0][0] === 'completed', 'the round sitting is ' + JSON.stringify(sess) + ' after 4 of 7 answered');
  await sleep(1500);
  const started = eventsSince(ctx, mark, 'web_quiz.round_started'), done = eventsSince(ctx, mark, 'web_quiz.round_done');
  expect(started.length === 1, 'web_quiz.round_started was logged ' + started.length + ' times for one new sitting and a resume');
  expect(done.length === 1, 'web_quiz.round_done was logged ' + done.length + ' times for the first finish');
  expect(!/Zara|Ali|student|device|"name"/.test(started[0] + done[0]), 'a round event carries more than codes and counts: ' + (started[0] + done[0]).slice(0, 300));
  // two children with the same misses: each the same set again on a resume; not all the same picks
  const same = await makeRound(ctx, cls, { day: previousSchoolDay(ctx, pktDay()), missed: { 1: ids, 2: ids, 3: ids } });
  const picks = [];
  for (const [i, id] of ids.entries()) {
    const d = deviceRef();
    await pickByLetter(page, ctx, cls.link, d, kids[i].split(' ')[0]);
    const a = ok200(await hubStart(page, ctx, same, id, d), kids[i] + '\'s start');
    const b = ok200(await hubStart(page, ctx, same, id, d, { resume_st: a.st }), kids[i] + '\'s resume');
    const ra = ((a.order || {}).q || []).slice(5).join(), rb = ((b.order || {}).q || []).slice(5).join();
    expect(ra && ra === rb, kids[i] + ' got other recall items on a resume');
    picks.push(ra);
  }
  expect(new Set(picks).size > 1, 'six children with the same misses all got the same recall items: the pick is not the sitting\'s own');
  // off: evening round and order seed both off → the whole pool, no round event
  await flip(ctx, { web_quiz_evening_round: null, web_quiz_order_seed: null });
  const m2 = logMark(ctx);
  const d2 = deviceRef();
  await pickByLetter(page, ctx, cls.link, d2, 'Omar');
  const plain = ok200(await hubStart(page, ctx, round, cls.kid.Omar, d2), 'Omar\'s start with the switches off');
  const nOrder = plain.order && plain.order.q ? plain.order.q.length : null;
  const boot = await (await page.request.get(ctx.baseUrl + '/q/' + round.code)).text();
  const served = (JSON.parse((/<script id="boot" type="application\/json">([\s\S]*?)<\/script>/.exec(boot) || [])[1] || '{}').quiz || {}).questions || [];
  expect(nOrder === null || nOrder === served.length, 'with the switches off the start still names a set of ' + nOrder);
  expect(served.length === 9, 'with the switches off the round serves ' + served.length + ' questions, not its whole pool of 9');
  await sleep(1500);
  expect(!eventsSince(ctx, m2, 'web_quiz.round_started').length, 'a round event was logged with the switches off');
  return { set: set.length, recall: set.slice(5).map((id) => byId[id].media.recall.rank), resume: 'same set', finished: sess[0], started: 1, done: 1, samePicks: [...new Set(picks)].length, off: served.length, finish: Object.keys(fin || {}).slice(0, 6) };
}));

on('WQ264', 'off', async (page, ctx) => withSwitches(ctx, ROUND, async () => {
  const out = {};
  for (const lang of ['en', 'ur']) {
    const cls = await makeClass(ctx, { lang, kids: ['Zara Test'] });
    const round = await makeRound(ctx, cls);
    const noon = await afternoonQuiz(ctx, cls, round);
    const dev = deviceRef();
    await sitting(ctx, cls.kid.Zara, noon, dev, { done: true, c: 3, t: 6 });
    await openLink(page, ctx, cls.link, dev);
    const [c] = await chips(page);
    const body = await L.text(page);
    expect(c && c.badge === READY[lang], 'the ' + lang + ' chip carries ' + JSON.stringify(c && c.badge) + ', not the deck\'s ' + JSON.stringify(READY[lang]));
    if (lang === 'ur') {
      expect(!/Quiz ready/.test(body), '"Quiz ready" is on the Urdu page');
      expect(Number(c.fw) === 400, 'the Urdu badge is drawn at weight ' + c.fw + ', not the regular Nastaliq weight');
      const font = await page.$eval('.wq-cl-ready', (e) => getComputedStyle(e).fontFamily);
      expect(/Nastaliq/i.test(font), 'the Urdu badge is not in the Nastaliq face: ' + font);
      out.font = font.split(',')[0];
    }
    expect(cps(c.badge) <= READY.cap_cp, 'the badge is ' + cps(c.badge) + ' code points, over its cap ' + READY.cap_cp);
    out[lang] = c.badge;
  }
  return out;
}));

on('WQ265', 'off', async (page, ctx) => withSwitches(ctx, { ...LINK, web_quiz_evening_round: null }, async () => {
  const cls = await makeClass(ctx);
  const round = await makeRound(ctx, cls);
  const noon = await afternoonQuiz(ctx, cls, round);
  const dev = deviceRef();
  await sitting(ctx, cls.kid.Zara, noon, dev, { done: true, c: 3, t: 6 });
  await sitting(ctx, cls.kid.Ali, noon, dev, { done: true, c: 3, t: 6 });
  const day = pktDay();
  const arrive = async () => ok200(await api(page, ctx, 'POST', '/api/wq/cl/arrive', { code: cls.link, device_ref: dev }), 'arrive');
  // the switch absent: no badge, no round read (the bot caches every round it reads, per class per day)
  let w = await openLink(page, ctx, cls.link, dev);
  const off = await chips(page);
  expect(off.length === 2 && off.every((c) => c.badge === null), 'with web_quiz_evening_round absent a chip carries a badge: ' + JSON.stringify(off));
  expect(!(await arrive()).kids.some((k) => 'round' in k || 'round_done' in k), 'the arrive answer marks a child with the switch absent');
  expect(!redis(ctx, 'exists', roundKeyCache(day, cls.classId)).startsWith('1'), 'a round was read for the class with the switch absent');
  await flip(ctx, { web_quiz_evening_round: 'false' });
  await openLink(page, ctx, cls.link, dev);
  expect((await chips(page)).every((c) => c.badge === null), 'with web_quiz_evening_round false a chip carries a badge');
  expect(!redis(ctx, 'exists', roundKeyCache(day, cls.classId)).startsWith('1'), 'a round was read for the class with the switch false');
  // on, but the ready round is another class's (this class has none today)
  await flip(ctx, { web_quiz_evening_round: 'true' });
  const other = await makeClass(ctx, { kids: ['Hira Test'] });
  await ctx.sql('delete from quiz_questions where quiz_id = ' + q(round.quizId));
  await ctx.sql('update quizzes set meta = jsonb_set(meta, \'{class_id}\', to_jsonb(' + q(other.classId) + '::text)) where id = ' + q(round.quizId));
  await openLink(page, ctx, cls.link, dev);
  expect((await chips(page)).every((c) => c.badge === null), 'a chip carries a badge for another class\'s round');
  // a round that cannot be read: its cached summary names a share code the database refuses
  redis(ctx, 'set', roundKeyCache(day, cls.classId), JSON.stringify({ quiz_id: 'x', class_id: cls.classId, round_day: day, share_code_id: 'not-a-code', round_code: 'ZZZZZZ', class_link_code: cls.link, n_recall: 1 }), 'EX', '600');
  w = await openLink(page, ctx, cls.link, dev);
  const broken = await chips(page);
  expect(broken.length === 2 && broken.every((c) => c.badge === null), 'an unreadable round marked a chip: ' + JSON.stringify(broken));
  L.healthy(w, 'the unreadable round');
  redis(ctx, 'del', roundKeyCache(day, cls.classId));
  return { absent: 'no badge, no round read', false: 'no badge, no round read', otherClass: 'no badge', unreadable: 'no badge, no error' };
}));

on('WQ266', 'off', async (page, ctx) => withSwitches(ctx, LINK, async () => {
  const out = {};
  for (const lang of ['ur', 'en']) {
    const cls = await makeClass(ctx, { lang });
    const noon = await afternoonQuiz(ctx, cls, { quizId: uuid(), lesson: [] });
    const dev = deviceRef();
    await sitting(ctx, cls.kid.Zara, noon, dev, { done: true, c: 3, t: 6 });
    await openLink(page, ctx, cls.link, dev);
    const under = await L.inner(page, '#wq-cl-other');
    await page.click('#wq-cl-other');
    await page.waitForSelector('button[data-tk]', { state: 'visible', timeout: WAIT });
    await page.click('button[data-tk]');
    await page.waitForSelector('button[data-l]', { state: 'visible', timeout: WAIT });
    await page.click('button[data-l="A"]');
    await page.waitForSelector('#wq-cl-back', { state: 'visible', timeout: WAIT });
    const back = await L.inner(page, '#wq-cl-back');
    expect(under === NOT_LISTED[lang], 'the ' + lang + ' button under the chips reads ' + JSON.stringify(under) + ', not ' + JSON.stringify(NOT_LISTED[lang]));
    expect(back === NOT_LISTED[lang], 'the ' + lang + ' link under the first names reads ' + JSON.stringify(back) + ', not ' + JSON.stringify(NOT_LISTED[lang]));
    out[lang] = [under, back];
  }
  return out;
}));

on('WQ267', 'off', async (page, ctx) => withSwitches(ctx, LINK, async () => {
  const WA = { 'user-agent': 'WhatsApp/2.23.20.0 A' };
  const PHONE = { 'user-agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36' };
  const head = async (c, headers) => {
    const html = await (await page.request.get(ctx.baseUrl + '/j/' + c, { headers })).text();
    const h = (html.split('</head>')[0] || '');
    const meta = (p) => L.unesc((h.match(new RegExp('property="' + p + '" content="([^"]*)"')) || [])[1] || '');
    return { h, title: L.unesc((h.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || ''), og: meta('og:title'), alt: meta('og:image:alt'), desc: meta('og:description'), url: meta('og:url') };
  };
  const cases = [
    { opts: { grade: 3, section: 'A', lang: 'en' }, want: 'Jugnu · Class 3 A' },
    { opts: { grade: 3, section: 'A', lang: 'ur' }, want: 'جگنو · کلاس ۳ A' },
    { opts: { grade: 5, section: null, lang: 'en' }, want: 'Jugnu · Class 5' },
    { opts: { grade: 10, section: 'A', lang: 'en' }, want: 'Jugnu · Class 10 A' },
    { opts: { grade: 'early_years', section: 'A', lang: 'en' }, want: "Jugnu's Challenge" },
    { opts: { grade: 'early_years', section: 'A', lang: 'ur' }, want: 'جگنو کا چیلنج' },
  ];
  const out = [];
  for (const c of cases) {
    const cls = await makeClass(ctx, { ...c.opts, kids: ['Zara Test'] });
    for (const headers of [WA, PHONE]) {
      const h = await head(cls.link, headers);
      expect(h.og === c.want && h.title === c.want && h.alt === c.want, cls.link + ' (' + headers['user-agent'].slice(0, 8) + ') previews as ' + JSON.stringify([h.title, h.og, h.alt]) + ', not "' + c.want + '"');
      if (c.opts.lang === 'en') expect(h.desc === 'Stories and number games. Tap to play.', 'the description reads ' + JSON.stringify(h.desc));
      expect(h.url.replace(/\/$/, '') === ctx.baseUrl.replace(/\/$/, '') || !h.url.includes(cls.link), 'og:url carries the code: ' + h.url);
      expect(!h.url.includes(cls.link), 'og:url carries the code: ' + h.url);
      for (const leak of [cls.teacherName, 'Zara', 'Evening Round School', cls.schoolId, cls.classId, cls.teacherId]) expect(!h.h.includes(leak), 'the head carries ' + leak);
    }
    out.push(c.want);
  }
  return { titles: out, note: 'the edge\'s label-form rule (any other text the bot answers keeps the generic title) is not reachable with real classes; every real class here met it' };
}));

on('WQ268', 'off', async (page, ctx) => withSwitches(ctx, { ...LINK, web_quiz_evening_round: null }, async () => {
  const cls = await makeClass(ctx);
  const noon = await afternoonQuiz(ctx, cls, { quizId: uuid(), lesson: [] });
  const played = deviceRef();
  await sitting(ctx, cls.kid.Zara, noon, played, { done: true, c: 3, t: 6 });
  const opens = async (fn) => {
    const all = () => L.botLog(ctx).split('\n').filter((l) => l.includes('"event":"web_quiz.class_link_open"') && l.includes(cls.link));
    const before = all().length;
    await fn();
    // pino writes a record's fields after its header: read once the log has settled
    let got = [];
    for (let i = 0; i < 4; i++) { await sleep(1500); got = all().slice(before); }
    return got;
  };
  const viaOf = (l) => (/"via":"([a-z]+)"/.exec(l) || [])[1];
  const dhOf = (l) => (/"dh":"([^"]+)"/.exec(l) || [])[1] || null;
  const res = {};
  for (const [name, query, dev, want] of [['forward', '?f=1', deviceRef(), 'forward'], ['reminder', '?from=push', deviceRef(), 'reminder'], ['hub', '?from=hub', deviceRef(), 'hub'],
    ['remembered', '', played, 'remembered'], ['fresh', '', deviceRef(), 'forward']]) {
    const lines = await opens(() => openLink(page, ctx, cls.link, dev, query));
    expect(lines.length === 1, name + ': ' + lines.length + ' class_link_open lines for one page load');
    expect(viaOf(lines[0]) === want, name + ': via ' + viaOf(lines[0]) + ', not ' + want);
    const dh = dhOf(lines[0]);
    expect(dh && /^[0-9a-f]{16}$/.test(dh) && !lines[0].includes(dev), name + ': the phone is not named by a one-way hash only: ' + lines[0].slice(0, 300));
    res[name] = want;
  }
  // an open with no usable reference is counted without it
  let bareR = null;
  const bare = await opens(async () => { bareR = await api(page, ctx, 'POST', '/api/wq/cl/arrive', { code: cls.link }); });
  expect(bare.length === 1 && !dhOf(bare[0]), 'an open with no usable reference (arrive ' + (bareR && bareR.status) + '): ' + JSON.stringify(bare.map((l) => l.slice(0, 200))));
  // a link-preview fetch and the teacher's own visit are never counted
  const pv = await opens(() => page.request.get(ctx.baseUrl + '/j/' + cls.link, { headers: { 'user-agent': 'WhatsApp/2.23.20.0 A' } }));
  expect(!pv.length, 'a link-preview fetch was counted');
  const jt = L.tokens(ctx).sign({ k: 'jt', c: cls.link, exp: Math.floor(Date.now() / 1000) + 3600 });
  const tv = await opens(() => openLink(page, ctx, cls.link, deviceRef(), '?t=' + encodeURIComponent(jt)));
  expect(!tv.length, 'the teacher\'s own visit was counted');
  return { ...res, noRef: 'counted, no dh', preview: 0, teacher: 0 };
}));

on('WQ272', 'off', async (page, ctx) => withSwitches(ctx, ROUND, async () => {
  const cls = await makeClass(ctx);
  const round = await makeRound(ctx, cls);
  const noon = await afternoonQuiz(ctx, cls, round);
  const dev = deviceRef();
  await sitting(ctx, cls.kid.Zara, noon, dev, { done: true, c: 3, t: 6 });
  await sitting(ctx, cls.kid.Ali, noon, dev, { done: true, c: 3, t: 6 });
  await sitting(ctx, cls.kid.Ali, round, dev, { done: true, c: 6, t: 7, ago: 5 });
  await openLink(page, ctx, cls.link, dev);
  const a = byFirst(await chips(page));
  expect(a.Ali.badge === DONE.en && a.Zara.badge === READY.en, 'finished/waiting chips read ' + JSON.stringify(a));
  expect(await page.$$eval('button[data-chip]', (bs) => bs.every((b) => b.querySelectorAll('.wq-cl-ready').length <= 1)), 'a chip carries two badges');
  expect(a.Ali.inside && a.Ali.tag === 'BUTTON', 'the done badge is not inside its chip button');
  // the round holds no recall item; Zara answered every lesson item right on the afternoon quiz; Ali played nothing today
  const cls2 = await makeClass(ctx);
  const r2 = await makeRound(ctx, cls2, { recall: false });
  const noon2 = await afternoonQuiz(ctx, cls2, r2);
  const dev2 = deviceRef();
  await sitting(ctx, cls2.kid.Zara, noon2, dev2, { done: true, c: 6, t: 6, answers: r2.lesson.map((row) => ({ row: noon2.byTail[tailOf(row)], ok: true })) });
  const other = await makeClass(ctx, { kids: ['Ali Test'] });   // Ali's play on this phone was yesterday's (another quiz, another day): nothing today
  const yQuiz = await afternoonQuiz(ctx, other, { quizId: uuid(), lesson: [] });
  await sitting(ctx, cls2.kid.Ali, yQuiz, dev2, { done: true, c: 1, t: 1, ago: 60 * 30 });
  await openLink(page, ctx, cls2.link, dev2);
  const b = byFirst(await chips(page));
  expect(b.Zara.badge === DONE.en, 'Zara (nothing left tonight) carries ' + JSON.stringify(b.Zara.badge) + ', not "Done for tonight!"');
  expect(b.Ali.badge === READY.en, 'Ali carries ' + JSON.stringify(b.Ali.badge) + ', not "Quiz ready"');
  // in Urdu
  const ur = await makeClass(ctx, { lang: 'ur', kids: ['Zara Test'] });
  const r3 = await makeRound(ctx, ur);
  const dev3 = deviceRef();
  await sitting(ctx, ur.kid.Zara, r3, dev3, { done: true, c: 5, t: 7, ago: 5 });
  await openLink(page, ctx, ur.link, dev3);
  const [u] = await chips(page);
  expect(u.badge === DONE.ur, 'the Urdu done badge reads ' + JSON.stringify(u.badge));
  expect(cps(DONE.en) <= DONE.cap_cp && cps(DONE.ur) <= DONE.cap_cp, 'the done badge is over its ' + DONE.cap_cp + ' code point cap');
  // an answers read that fails: the round's cached summary names a quiz the database refuses; the finished child is still done
  const day = pktDay();
  const sum = { quiz_id: 'not-a-uuid', class_id: cls.classId, round_day: day, share_code_id: round.scId, round_code: round.code, class_link_code: cls.link, n_recall: 0, n_items: 5 };
  redis(ctx, 'set', roundKeyCache(day, cls.classId), JSON.stringify(sum), 'EX', '600');
  await openLink(page, ctx, cls.link, dev);
  const f = byFirst(await chips(page));
  redis(ctx, 'del', roundKeyCache(day, cls.classId));
  expect(f.Zara.badge === READY.en && f.Ali.badge === DONE.en, 'with the answers read failing the chips read ' + JSON.stringify(f));
  // off: no badge either way
  await flip(ctx, { web_quiz_evening_round: null });
  await openLink(page, ctx, cls.link, dev);
  expect((await chips(page)).every((c) => c.badge === null), 'with the switch off a chip carries a badge');
  return { finished: a.Ali.badge, waiting: a.Zara.badge, nothingLeft: b.Zara.badge, urdu: u.badge, readFails: [f.Zara.badge, f.Ali.badge], off: 'none' };
}));

on('WQ280', 'off', async (page, ctx) => withSwitches(ctx, ROUND, async () => {
  await page.setViewportSize({ width: 360, height: 740 });
  const out = {};
  for (const lang of ['en', 'ur']) {
    const cls = await makeClass(ctx, { lang, kids: ['Muhammadabdulrahman Test', 'Khadijatulkubra Test'] });
    const round = await makeRound(ctx, cls);
    const noon = await afternoonQuiz(ctx, cls, round);
    const dev = deviceRef();
    await sitting(ctx, cls.kid.Muhammadabdulrahman, noon, dev, { done: true, c: 3, t: 6 });
    await sitting(ctx, cls.kid.Khadijatulkubra, round, dev, { done: true, c: 6, t: 7, ago: 5 });
    await openLink(page, ctx, cls.link, dev);
    const cs = await chips(page);
    expect(cs.length === 2 && cs.every((c) => c.badge && c.inside), lang + ': a badge leaves its chip at 360 px: ' + JSON.stringify(cs));
    expect(cs.map((c) => c.badge).sort().join('|') === [READY[lang], DONE[lang]].sort().join('|'), lang + ': the badge words changed: ' + JSON.stringify(cs.map((c) => c.badge)));
    const wide = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    expect(wide, lang + ': the page scrolls sideways at 360 px');
    out[lang] = cs.map((c) => c.badge);
  }
  return out;
}));

on('WQ281', 'off', async (page, ctx) => withSwitches(ctx, { ...LINK, web_quiz_push_remind: 'true' }, async () => {
  const cls = await makeClass(ctx);
  const dev = deviceRef();
  const steps = [];
  page.on('response', async (r) => { if (/\/api\/wq\/cl\/(arrive|teacher|letter|pick)$/.test(new URL(r.url()).pathname)) { try { steps.push({ step: new URL(r.url()).pathname.split('/').pop(), j: await r.json() }); } catch (_) { /* not JSON */ } } });
  const slot = async () => page.$eval('#wq-remind', (e) => e.innerHTML.trim().length).catch(() => 0);
  await openLink(page, ctx, cls.link, dev);
  expect(!(await slot()), 'an ask is drawn on the teacher step');
  await page.click('button[data-tk]'); await page.waitForSelector('button[data-l]', { state: 'visible', timeout: WAIT });
  expect(!(await slot()), 'an ask is drawn on the letter step');
  await page.click('button[data-l="Z"]'); await page.waitForSelector('button[data-chip]', { state: 'visible', timeout: WAIT });
  await sleep(1200);
  expect(!(await slot()), 'an ask is drawn on "Is your name here?"');
  await page.locator('button[data-chip]', { hasText: 'Zara' }).first().click();
  await page.waitForURL(/\/h\//, { timeout: WAIT }).catch(() => {});
  const before = steps.filter((s) => s.step !== 'pick');
  expect(before.length >= 3 && before.every((s) => !s.j.push_remind), 'a step before the pick carries the ask: ' + JSON.stringify(before.map((s) => [s.step, s.j.push_remind])));
  // The ask itself is the push reminder's: the bot offers it only with its five WQ_PUSH_* keys set (web-quiz-push
  // envReady). This lane's bot env has none, so the ask can never be carried here.
  const env = (() => { try { return fs.readFileSync(path.join(ctx.runDir, 'src', '.env'), 'utf8'); } catch (_) { return ''; } })();
  const missing = ['WQ_PUSH_VAPID_PUBLIC', 'WQ_PUSH_VAPID_PRIVATE', 'WQ_PUSH_VAPID_SUBJECT', 'WQ_PUSH_ENC_KEY', 'WQ_PUSH_HASH_SALT'].filter((k) => !new RegExp('^' + k + '=\\S', 'm').test(env));
  if (missing.length) return { blocked: 'no step drew an ask before the pick (checked); the pick and "Whose turn?" carrying it needs the push reminder\'s keys, and this lane\'s bot runs without ' + missing.join(', ') + ' (web-quiz-push envReady), so web_quiz_push_remind can never be effective here' };
  // the pick's own answer, the same steps through the API on another fresh phone
  const d2 = deviceRef();
  const a1 = ok200(await api(page, ctx, 'POST', '/api/wq/cl/arrive', { code: cls.link, device_ref: d2 }), 'arrive');
  const t1 = ok200(await api(page, ctx, 'POST', '/api/wq/cl/teacher', { code: cls.link, s: a1.s, tk: a1.teachers[0].tk }), 'teacher');
  const l1 = ok200(await api(page, ctx, 'POST', '/api/wq/cl/letter', { code: cls.link, s: t1.s, letter: 'Z' }), 'letter');
  const pick = ok200(await api(page, ctx, 'POST', '/api/wq/cl/pick', { code: cls.link, s: l1.s, chip: l1.kids.find((k) => k.first === 'Zara').chip, device_ref: d2 }), 'pick');
  expect(![a1, t1, l1].some((x) => x.push_remind), 'an API step before the pick carries the ask');
  expect(pick.push_remind === true && pick.remind_code === cls.link, 'the pick\'s answer does not carry the ask: ' + JSON.stringify(pick).slice(0, 200));
  // a phone that already holds a child: asked under "Whose turn?"
  const held = deviceRef();
  await sitting(ctx, cls.kid.Ali, await afternoonQuiz(ctx, cls, { quizId: uuid(), lesson: [] }), held, { done: true, c: 1, t: 1 });
  const who = ok200(await api(page, ctx, 'POST', '/api/wq/cl/arrive', { code: cls.link, device_ref: held }), 'arrive');
  expect(who.step === 'who' && who.push_remind === true, '"Whose turn?" does not carry the ask: ' + JSON.stringify(who).slice(0, 200));
  await flip(ctx, { web_quiz_push_remind: null });
  const offWho = ok200(await api(page, ctx, 'POST', '/api/wq/cl/arrive', { code: cls.link, device_ref: held }), 'arrive (off)');
  const offFresh = ok200(await api(page, ctx, 'POST', '/api/wq/cl/arrive', { code: cls.link, device_ref: deviceRef() }), 'arrive (off, fresh)');
  expect(!offWho.push_remind && !offFresh.push_remind, 'with web_quiz_push_remind off a step carries the ask');
  return { beforePick: 'no ask', pick: 'push_remind', who: 'push_remind', off: 'none' };
}));

// The round's events in the bot log, counted by the round's own code (pino writes fields after the header: settle first).
async function roundEvents(ctx, name, rc, fn) {
  const all = () => L.botLog(ctx).split('\n').filter((l) => l.includes('"event":"' + name + '"') && (!rc || l.includes(rc)));
  const before = all().length;
  const out = await fn();
  await sleep(3000);
  return { out, lines: all().slice(before) };
}

on('WQ270', 'off', async (page, ctx) => withSwitches(ctx, ROUND, async () => {
  const cls = await makeClass(ctx);
  const round = await makeRound(ctx, cls, { missed: { 1: [cls.kid.Ali] } });
  const noon = await afternoonQuiz(ctx, cls, round);
  const L6 = round.lesson;   // S1:1, S1:2, S1:4, S1:5, S1:6, S1:7
  const dev = deviceRef();
  // Zara: right on the first two of the afternoon's copies, wrong on the third
  await sitting(ctx, cls.kid.Zara, noon, dev, { done: true, c: 2, t: 3, answers: [{ row: noon.byTail[tailOf(L6[0])], ok: true }, { row: noon.byTail[tailOf(L6[1])], ok: true }, { row: noon.byTail[tailOf(L6[2])], ok: false }] });
  // the same questions answered right on another lesson's quiz, yesterday, and in the round's own earlier sitting: no swap
  await pickByLetter(page, ctx, cls.link, dev, 'Zara');
  const ev = await roundEvents(ctx, 'web_quiz.round_started', round.code, () => hubStart(page, ctx, round, cls.kid.Zara, dev));
  const s = ok200(ev.out, 'Zara\'s start');
  const set = (s.order && s.order.q) || [];
  const lessonSet = set.filter((id) => L6.some((r) => r.id === id));
  const wantLesson = L6.slice(2).map((r) => r.id);     // the two answered right left out; the miss stays; 4 left (< 5): shorter, not padded
  expect(JSON.stringify(lessonSet) === JSON.stringify(wantLesson), 'the lesson set is ' + lessonSet.map((id) => tailOf(L6.find((r) => r.id === id))) + ', not S1:4..S1:7');
  expect(!set.includes(L6[0].id) && !set.includes(L6[1].id), 'a question Zara answered right this afternoon is in her round');
  expect(set.length === 6, 'the set is ' + set.length + ' long, not 4 lesson + 2 recall');
  expect(ev.lines.length === 1 && /"swapped":2|"n_swapped":2|swap[a-z_]*":2/.test(ev.lines[0]), 'round_started does not say 2 were swapped: ' + (ev.lines[0] || '').slice(-300));
  // the answers and the finish agree on that set; a resume too, even after another tab records a right answer later
  const byId = Object.fromEntries(round.rows.map((r) => [r.id, r]));
  ok200(await api(page, ctx, 'POST', '/api/wq/answers', { st: s.st, a: [{ qid: L6[0].id, slot: String(L6[0].correct_option), ms: 800 }] }), 'an answer to a swapped question');
  const kept = (await L.rows(ctx, 'select a.question_id from quiz_answers a join quiz_sessions x on x.id = a.session_id where x.share_code_id = ' + q(round.scId))).map((r) => r[0]);
  expect(!kept.includes(L6[0].id), 'an answer to a swapped-out question was recorded');
  await sitting(ctx, cls.kid.Zara, noon, dev, { done: true, c: 1, t: 1, ago: 1, answers: [{ row: noon.byTail[tailOf(L6[2])], ok: true }] });
  const again = ok200(await hubStart(page, ctx, round, cls.kid.Zara, dev, { resume_st: s.st }), 'the resume');
  expect(JSON.stringify((again.order || {}).q) === JSON.stringify(set), 'the resume after a later right answer got another set');
  ok200(await api(page, ctx, 'POST', '/api/wq/answers', { st: s.st, a: set.map((id) => ({ qid: id, slot: String(byId[id].correct_option), ms: 800 })) }), 'the set\'s answers');
  ok200(await api(page, ctx, 'POST', '/api/wq/finish', { st: s.st }), 'the finish');
  const [sess] = await L.rows(ctx, 'select total_questions_answered, correct_answers from quiz_sessions where share_code_id = ' + q(round.scId) + ' and student_id = ' + q(cls.kid.Zara));
  expect(Number(sess[0]) === set.length, 'the finish counts ' + sess[0] + ' answers, not the set\'s ' + set.length);
  // no swap for another lesson's quiz (no lineage) or for yesterday's answers
  const cls2 = await makeClass(ctx);
  const r2 = await makeRound(ctx, cls2);
  const other = await afternoonQuiz(ctx, cls2, r2, { lineage: false });
  const lineage = await afternoonQuiz(ctx, cls2, r2);
  const d2 = deviceRef();
  await sitting(ctx, cls2.kid.Zara, other, d2, { done: true, c: 2, t: 2, answers: r2.lesson.slice(0, 2).map((row) => ({ row: other.byTail[tailOf(row)], ok: true })) });
  await sitting(ctx, cls2.kid.Zara, lineage, d2, { done: true, c: 2, t: 2, ago: 60 * 30, answers: r2.lesson.slice(2, 4).map((row) => ({ row: lineage.byTail[tailOf(row)], ok: true })) });
  await pickByLetter(page, ctx, cls2.link, d2, 'Zara');
  const s2 = ok200(await hubStart(page, ctx, r2, cls2.kid.Zara, d2), 'the second class\'s start');
  expect(JSON.stringify((s2.order.q || []).slice(0, 5)) === JSON.stringify(r2.lesson.slice(0, 5).map((r) => r.id)), 'another lesson\'s or yesterday\'s answers swapped a question');
  // the round's own earlier sitting: a second start (new sitting) after a finish is not swapped by it
  return { lesson: lessonSet.length, set: set.length, swappedEvent: (/"(?:n_)?swapped":(\d+)/.exec(ev.lines[0]) || [])[1], noSwap: 'other lesson, yesterday' };
}));

on('WQ271', 'off', async (page, ctx) => withSwitches(ctx, ROUND, async () => {
  const cls = await makeClass(ctx);
  const round = await makeRound(ctx, cls);
  const held = round.lesson[1], dropped = round.held[0];
  const today = pktDay();
  await ctx.sql("insert into quiz_item_reviews (question_id, reason, status, key_at_flag, top_wrong_option, answers_n, top_wrong_n, right_n, first_flagged_on, last_seen_on, reviewed_at) values ("
    + [q(held.id), q('dominant_wrong_option'), q('key_wrong'), q(held.correct_option), q('A'), '10', '7', '3', q(today), q(today), 'now()'].join(', ') + ')');
  const html = await (await page.request.get(ctx.baseUrl + '/q/' + round.code)).text();
  for (const r of [held, dropped]) {
    expect(!html.includes(r.question_text.slice(0, 40)), 'the page carries the stem of ' + (r === held ? 'the held' : 'the dropped') + ' question');
  }
  const boot = JSON.parse((/<script id="boot" type="application\/json">([\s\S]*?)<\/script>/.exec(html) || [])[1] || '{}');
  expect(!(boot.quiz.questions || []).some((x) => x.qid === held.id || x.qid === dropped.id), 'the page carries the key of a held or dropped question');
  const dev = deviceRef();
  await pickByLetter(page, ctx, cls.link, dev, 'Zara');
  const s = ok200(await hubStart(page, ctx, round, cls.kid.Zara, dev), 'Zara\'s start');
  const set = s.order.q;
  expect(!set.includes(held.id) && !set.includes(dropped.id), 'the set holds a held or dropped question');
  const byId = Object.fromEntries(round.rows.map((r) => [r.id, r]));
  ok200(await api(page, ctx, 'POST', '/api/wq/answers', { st: s.st, a: [held, dropped].map((r) => ({ qid: r.id, slot: String(r.correct_option), ms: 800 })) }), 'answers to the held and dropped');
  ok200(await api(page, ctx, 'POST', '/api/wq/answers', { st: s.st, a: set.map((id) => ({ qid: id, slot: String(byId[id].correct_option), ms: 800 })) }), 'the set\'s answers');
  ok200(await api(page, ctx, 'POST', '/api/wq/finish', { st: s.st }), 'the finish');
  const ans = (await L.rows(ctx, 'select a.question_id from quiz_answers a join quiz_sessions x on x.id = a.session_id where x.share_code_id = ' + q(round.scId))).map((r) => r[0]);
  expect(!ans.includes(held.id) && !ans.includes(dropped.id), 'an answer to the held or dropped question was recorded');
  const [sess] = await L.rows(ctx, 'select total_questions_answered from quiz_sessions where share_code_id = ' + q(round.scId));
  expect(Number(sess[0]) === set.length, 'the finish counts ' + sess[0] + ', not the set\'s ' + set.length);
  // a quiz that is not a round serves every row
  const noon = await afternoonQuiz(ctx, cls, round, { lineage: false });
  const h2 = await (await page.request.get(ctx.baseUrl + '/q/' + noon.code)).text();
  const b2 = JSON.parse((/<script id="boot" type="application\/json">([\s\S]*?)<\/script>/.exec(h2) || [])[1] || '{}');
  expect((b2.quiz.questions || []).length === noon.rows.length, 'the teacher\'s quiz serves ' + (b2.quiz.questions || []).length + ' of its ' + noon.rows.length + ' rows');
  return { held: 'not served, not recorded', dropped: 'not served, not recorded', set: set.length, teacherQuiz: noon.rows.length };
}));

// "Done for tonight!": a round with lesson items and no recall item, every lesson item answered right this afternoon.
async function emptyForZara(ctx, { recall = false } = {}) {
  const cls = await makeClass(ctx);
  const round = await makeRound(ctx, cls, { recall });
  const noon = await afternoonQuiz(ctx, cls, round);
  const dev = deviceRef();
  await sitting(ctx, cls.kid.Zara, noon, dev, { done: true, c: 6, t: 6, answers: round.lesson.map((row) => ({ row: noon.byTail[tailOf(row)], ok: true })) });
  await sitting(ctx, cls.kid.Ali, noon, dev, { done: true, c: 0, t: 0 });
  return { cls, round, noon, dev };
}

// The page opened from a hub tile (?k=) plays as that child at once under name-first identity (wq-identity landing).
on('WQ273', 'off', async (page, ctx) => withSwitches(ctx, { ...ROUND, web_quiz_identity: '"v2"' }, async () => {
  const { cls, round, dev } = await emptyForZara(ctx);
  await pickByLetter(page, ctx, cls.link, dev, 'Zara');
  const names = ['web_quiz.round_started', 'web_quiz.session_started', 'web_quiz.round_done_for_tonight'];
  const before = names.map((n) => L.botLog(ctx).split('\n').filter((l) => l.includes('"event":"' + n + '"') && l.includes(round.code)).length);
  const r = ok200(await hubStart(page, ctx, round, cls.kid.Zara, dev), 'Zara\'s start');
  expect(r.round_done_for_tonight === true && r.class_link_code === cls.link && r.round_code === round.code && !r.st, 'the start answered ' + JSON.stringify(r).slice(0, 200));
  expect(!(await L.one(ctx, 'select count(*) from quiz_sessions where share_code_id = ' + q(round.scId) + ' and student_id = ' + q(cls.kid.Zara))) || (await L.one(ctx, 'select count(*) from quiz_sessions where share_code_id = ' + q(round.scId) + ' and student_id = ' + q(cls.kid.Zara))) === '0', 'a sitting was opened');
  await sleep(2500);
  const after = names.map((n) => L.botLog(ctx).split('\n').filter((l) => l.includes('"event":"' + n + '"') && l.includes(round.code)).length);
  expect(after.every((n, i) => n === before[i]), 'the server logged ' + JSON.stringify(names.map((n, i) => [n, after[i] - before[i]])) + ' for that start');
  // the page: the toast words, back to the landing, the event once with the two codes
  const chip = L.tokens(ctx).chipId(round.scId, cls.kid.Zara);
  const evs = L.events(page);
  await page.goto(ctx.baseUrl + '/q/' + round.code + '?k=' + chip, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(L.onScreen('M3-done'), { state: 'visible', timeout: WAIT });
  const body = await L.text(page);
  expect(body.includes(DONE.en), 'the page does not say "Done for tonight!": ' + body.slice(0, 200));
  expect(!(await page.$(L.onScreen('M6'))), 'the page went to a quiz');
  await evs.flush(); await sleep(2000);
  const shown = evs.of('round_done_for_tonight');
  expect(shown.length === 1 && shown[0].class_link_code === cls.link && shown[0].round_code === round.code, 'the page\'s event: ' + JSON.stringify(shown));
  const logged = L.botLog(ctx).split('\n').filter((l) => l.includes('round_done_for_tonight') && l.includes(round.code));
  expect(logged.length === 1, 'web_quiz.round_done_for_tonight logged ' + logged.length + ' times');
  // a code that is not well formed is dropped from the line
  const bad = await api(page, ctx, 'POST', '/api/wq/e', { code: round.code, events: [{ n: 'round_done_for_tonight', class_link_code: 'bad code!', round_code: round.code }] });
  await sleep(2500);
  const badLine = L.botLog(ctx).split('\n').filter((l) => l.includes('round_done_for_tonight') && l.includes(round.code)).slice(1);
  expect(!badLine.some((l) => l.includes('bad code')), 'a malformed code reached the line: ' + bad.status);
  // Ali starts the same round as before, with his own set; a round with a recall item is never refused
  await pickByLetter(page, ctx, cls.link, dev, 'Ali');
  const a = ok200(await hubStart(page, ctx, round, cls.kid.Ali, dev), 'Ali\'s start');
  expect(a.st && !a.round_done_for_tonight && (a.order.q || []).length === 5, 'Ali\'s start: ' + JSON.stringify(a).slice(0, 160));
  const withRecall = await emptyForZara(ctx, { recall: true });
  await pickByLetter(page, ctx, withRecall.cls.link, withRecall.dev, 'Zara');
  const z = ok200(await hubStart(page, ctx, withRecall.round, withRecall.cls.kid.Zara, withRecall.dev), 'Zara\'s start of a round with recall');
  expect(z.st && !z.round_done_for_tonight && (z.order.q || []).length === 2, 'with a recall item Zara is refused or plays ' + JSON.stringify(z.order).slice(0, 120));
  // the switch off: the start opens as before
  const off = await emptyForZara(ctx);
  await pickByLetter(page, ctx, off.cls.link, off.dev, 'Zara');
  await flip(ctx, { web_quiz_evening_round: null });
  const o = ok200(await hubStart(page, ctx, off.round, off.cls.kid.Zara, off.dev), 'the start with the switch off');
  expect(o.st && !o.round_done_for_tonight, 'with the switch off the start still refused');
  return { refused: true, page: DONE.en, event: shown.length, ali: a.order.q.length, recallPicks: z.order.q.length, off: 'opens' };
}));

on('WQ279', 'off', async (page, ctx) => withSwitches(ctx, { ...ROUND, web_quiz_link_home: 'true' }, async () => {
  const cls = await makeClass(ctx);
  const round = await makeRound(ctx, cls);
  const dev = deviceRef();
  await pickByLetter(page, ctx, cls.link, dev, 'Ali');
  const s = ok200(await hubStart(page, ctx, round, cls.kid.Ali, dev), 'Ali\'s start');
  const byId = Object.fromEntries(round.rows.map((r) => [r.id, r]));
  ok200(await api(page, ctx, 'POST', '/api/wq/answers', { st: s.st, a: s.order.q.map((id) => ({ qid: id, slot: String(byId[id].correct_option), ms: 800 })) }), 'answers');
  const result = ok200(await api(page, ctx, 'POST', '/api/wq/finish', { st: s.st }), 'finish');
  const chip = L.tokens(ctx).chipId(round.scId, cls.kid.Ali);
  // the quiz's own link again, nothing kept in the browser
  await page.evaluate((c) => localStorage.removeItem('wq_s_' + c), round.code);
  const n0 = await L.one(ctx, 'select count(*) from quiz_sessions where share_code_id = ' + q(round.scId));
  await page.goto(ctx.baseUrl + '/q/' + round.code + '?k=' + chip, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#wq-play, #wq-play-as, ' + L.onScreen('M3-done'), { state: 'visible', timeout: WAIT });
  expect(new URL(page.url()).pathname.startsWith('/q/'), 'the round\'s link jumped to ' + new URL(page.url()).pathname.replace(/\/h\/[^/]+/, '/h/<t>'));
  if (!(await page.$(L.onScreen('M3-done')))) {
    await page.click((await page.$('#wq-play-as')) ? '#wq-play-as' : '#wq-play');
    await page.waitForSelector(L.onScreen('M3-done') + ', ' + L.onScreen('M4'), { state: 'visible', timeout: WAIT });
    if (await page.$(L.onScreen('M4'))) await page.locator('#wq button[data-chip="' + chip + '"], #wq button:has-text("Ali")').first().click();
  }
  await page.waitForSelector(L.onScreen('M3-done'), { state: 'visible', timeout: WAIT });
  expect(!(await page.$('#wq-play, #wq-play-as')), 'the "Done for tonight!" screen has a Play');
  const home = await page.$eval('#wq-done-home', (a) => a.getAttribute('href')).catch(() => null);
  expect(home && new RegExp('^/j/' + cls.link).test(home), 'its Home goes to ' + home + ', not the class link');
  expect((await L.one(ctx, 'select count(*) from quiz_sessions where share_code_id = ' + q(round.scId))) === n0, 'a new sitting was opened');
  // the hub offers the finished round nowhere
  await pickByLetter(page, ctx, cls.link, deviceRef(), 'Ali');
  const hubHtml = await page.content();
  expect(!hubHtml.includes(round.code), 'the hub offers the finished round');
  // a browser that kept the result: the finish card, no new sitting, no Play again for the round
  const keep = await L.newPhone(page);
  try {
    await phone(keep.page, ctx, dev);
    await keep.page.evaluate(([c, st, res, ch]) => localStorage.setItem('wq_s_' + c, JSON.stringify({ st, child: { first: 'Ali', chip: ch }, answers: {}, queue: [], seq: 0, wrong: [], result: res, vt: 0, vdone: 1, counted: true, reason: null, fixed: 0 })), [round.code, s.st, result, chip]);
    await keep.page.goto(ctx.baseUrl + '/q/' + round.code, { waitUntil: 'domcontentloaded' });
    await keep.page.waitForSelector('.wq-scorecard, ' + L.onScreen('M9') + ', ' + L.onScreen('M3-done'), { state: 'visible', timeout: WAIT });
    const again = await keep.page.$$eval('a, button', (els) => els.filter((e) => /Play again/i.test(e.innerText)).length);
    expect(again === 0, 'the kept finish card offers "Play again" for the round');
  } finally { await keep.close(); }
  expect((await L.one(ctx, 'select count(*) from quiz_sessions where share_code_id = ' + q(round.scId))) === n0, 'the kept card opened a sitting');
  return { reopened: 'Done for tonight!, no Play', home, hub: 'no round', kept: 'finish card, no Play again' };
}));

on('WQ284', 'off', async (page, ctx) => withSwitches(ctx, ROUND, async () => {
  const out = {};
  for (const lang of ['en', 'ur']) {
    const cls = await makeClass(ctx, { lang });
    const round = await makeRound(ctx, cls);
    expect(round.rows.length === 10 && round.held.length === 1, 'the fixture round is not 10 questions with one held');
    await L.openQuiz(page, ctx, round.code);
    const meta = await L.inner(page, '#wq .wq-small').catch(async () => L.text(page));
    const want = lang === 'en' ? /\b7 questions\b/ : /۷ سوال/;
    expect(want.test(meta), lang + ': the card says "' + meta.slice(0, 80) + '", not 7 questions');
    const og = L.og(await (await page.request.get(ctx.baseUrl + '/q/' + round.code, { headers: { 'user-agent': 'WhatsApp/2.23.20.0 A' } })).text(), 'og:description');
    // "the link preview says the same": the card's own words, «۷ سوال» in Urdu, not a Western 7
    expect(want.test(og), lang + ': the link preview says "' + og + '", the card "' + meta.slice(0, 40) + '"');
    out[lang] = meta.split('·')[0].trim(); out[lang + '_preview'] = og.split('·')[0].trim();
  }
  // a teacher's own quiz counts all its questions (the round's lesson items, 6, as the teacher's quiz)
  const cls = await makeClass(ctx);
  const round = await makeRound(ctx, cls);
  const noon = await afternoonQuiz(ctx, cls, round, { lineage: false });
  await L.openQuiz(page, ctx, noon.code);
  const t = await L.inner(page, '#wq .wq-small').catch(async () => L.text(page));
  expect(new RegExp('\\b' + noon.rows.length + ' questions').test(t), 'the teacher\'s quiz says "' + t.slice(0, 60) + '", not ' + noon.rows.length);
  return { ...out, teacher: t.split('·')[0].trim() };
}));

// ═════════════════════════════════════════════ the child's Home: tonight's tile and the past row ═════════════════

// The child's Home through the class link (a pick opens the hub; with web_quiz_home_v3 the hub draws the Home).
async function openHome(page, ctx, linkCode, dev, first, lang) {
  await pickByLetter(page, ctx, linkCode, dev, first);
  if (lang) await page.goto(page.url().replace(/([?&])l=[a-z]+/, '$1') + (page.url().includes('?') ? '&' : '?') + 'l=' + lang, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-m="H3"], [data-screen="home"]', { state: 'visible', timeout: 30000 });
  await sleep(1200);
  return homeOf(page);
}
const homeOf = (page) => page.evaluate(() => {
  const nx = document.querySelector('.wq-next[data-primary]');
  const past = document.querySelector('[data-past]');
  const pb = past && past.querySelector('a, button');
  const r = pb && pb.getBoundingClientRect();
  return {
    next: nx ? { kind: nx.getAttribute('data-kind'), src: nx.getAttribute('data-src'), href: nx.getAttribute('href'), text: nx.innerText.replace(/\s+/g, ' ').trim() } : null,
    primaries: document.querySelectorAll('[data-primary]').length,
    past: past ? { state: past.getAttribute('data-past'), tag: pb && pb.tagName, href: pb && pb.getAttribute('href'), disabled: Boolean(pb && pb.disabled), text: pb && pb.innerText.replace(/\s+/g, ' ').trim(),
      star: pb && pb.querySelector('small') ? pb.querySelector('small').innerText.trim() : null, h: r ? Math.round(r.height) : 0, opacity: pb ? getComputedStyle(pb).opacity : null,
      afterNext: Boolean(nx && (nx.compareDocumentPosition(past) & Node.DOCUMENT_POSITION_FOLLOWING)) } : null,
    html: document.documentElement.outerHTML,
    // what the page draws: its elements and their links, without the scripts' text
    drawn: (() => { const c = document.body.cloneNode(true); c.querySelectorAll('script').forEach((x) => x.remove()); return c.outerHTML; })(),
    lang: document.documentElement.lang,
  };
});
const countIn = (html, s) => html.split(s).length - 1;

on('WQ274', 'off', async (page, ctx) => withSwitches(ctx, HOME, async () => {
  const { cls, round, dev } = await emptyForZara(ctx);
  const ev = await roundEvents(ctx, 'web_quiz.round_shown', round.code, () => openHome(page, ctx, cls.link, dev, 'Zara'));
  const z = ev.out;
  expect(!(z.next && /Tonight/.test(z.next.text)) && !(z.next && (z.next.href || '').includes(round.code)), 'Zara (nothing left) is offered "Tonight\'s quiz": ' + JSON.stringify(z.next));
  expect(!ev.lines.length, 'round_shown was logged for Zara');
  const ev2 = await roundEvents(ctx, 'web_quiz.round_shown', round.code, () => openHome(page, ctx, cls.link, deviceRef(), 'Ali'));
  const a = ev2.out;
  const chip = L.tokens(ctx).chipId(round.scId, cls.kid.Ali);
  expect(a.next && /Tonight's quiz/.test(a.next.text) && a.next.href && a.next.href.includes('/q/' + round.code) && a.next.href.includes('k=' + chip), 'Ali\'s Next tile is ' + JSON.stringify(a.next));
  expect(ev2.lines.length >= 1, 'round_shown was not logged for Ali');
  // a round with a recall item keeps the tile for every child, Zara too
  const r = await emptyForZara(ctx, { recall: true });
  const z2 = await openHome(page, ctx, r.cls.link, r.dev, 'Zara');
  expect(z2.next && z2.next.href && z2.next.href.includes('/q/' + r.round.code), 'with a recall item Zara loses the tile: ' + JSON.stringify(z2.next));
  return { zara: z.next && z.next.text, ali: a.next.text, recall: 'tile kept' };
}));

on('WQ275', 'off', async (page, ctx) => withSwitches(ctx, { ...HOME, web_quiz_identity: '"v2"' }, async () => {
  const prev = previousSchoolDay(ctx, pktDay());
  const wd = new Date(prev + 'T00:00:00Z').getUTCDay();
  const EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][wd];
  const UR = { 1: 'پیر', 2: 'منگل', 3: 'بدھ', 4: 'جمعرات', 5: 'جمعہ' }[wd];
  const out = {};
  for (const lang of ['en', 'ur']) {
    const cls = await makeClass(ctx, { lang });
    const round = await makeRound(ctx, cls, { day: prev });
    // an Urdu child: her class quiz history is Urdu (a quiz of her teacher's she finished), which the Home speaks
    if (lang === 'ur') await sitting(ctx, cls.kid.Zara, await afternoonQuiz(ctx, cls, round, { lineage: false }), deviceRef(), { done: true, c: 3, t: 6, ago: 60 * 30 });
    const h = await openHome(page, ctx, cls.link, deviceRef(), 'Zara', lang === 'ur' ? 'ur' : null);
    const want = lang === 'en' ? EN + "'s quiz" : UR + ' کا کوئز';
    expect(h.past && h.past.state === 'open' && h.past.text === want, lang + ': the row reads ' + JSON.stringify(h.past && h.past.text) + ', not "' + want + '" (page lang ' + h.lang + ', ' + page.url().replace(/\/h\/[^?]+/, '/h/<t>') + ')');
    expect(h.past.afterNext, lang + ': the row is not under the Next tile');
    expect(!(h.next && (h.next.href || '').includes(round.code)), lang + ': the past round is the Next tile');
    expect(h.primaries === 1, lang + ': the Home has ' + h.primaries + ' primary buttons');
    expect(h.past.h >= 48, lang + ': the row is ' + h.past.h + ' px tall');
    const chip = L.tokens(ctx).chipId(round.scId, cls.kid.Zara);
    expect(h.past.href && h.past.href.startsWith('/q/' + round.code) && h.past.href.includes('k=' + chip), lang + ': the row links to ' + h.past.href);
    expect(countIn(h.drawn, round.code) === 1, lang + ': the round\'s code is on the page ' + countIn(h.drawn, round.code) + ' times');
    out[lang] = h.past.text;
    if (lang === 'en') {
      // a tap plays the round as the child, with the child's own set, and round_started says late
      const ev = await roundEvents(ctx, 'web_quiz.round_started', round.code, async () => {
        await page.click('[data-past] a');
        await page.waitForSelector(L.onScreen('M6') + ' .wq-item, ' + L.onScreen('M3-done'), { state: 'visible', timeout: 30000 });
      });
      expect(await page.$(L.onScreen('M6') + ' .wq-item'), 'the tap did not play the round');
      const qof = await L.inner(page, '.wq-qof').catch(() => '');
      expect(/\b7\b/.test(qof), 'the round played ' + qof + ', not the child\'s set of 7');
      expect(ev.lines.length === 1 && /"late":true/.test(ev.lines[0]), 'round_started does not say late: ' + (ev.lines[0] || 'none').slice(-200));
      out.late = true;
    }
  }
  // nothing left to play: the tap gets "Done for tonight!" and no sitting
  const e = await emptyForZara(ctx);
  await ctx.sql('update quizzes set meta = jsonb_set(meta, \'{round_day}\', to_jsonb(' + q(prev) + '::text)) where id = ' + q(e.round.quizId));
  const h2 = await openHome(page, ctx, e.cls.link, e.dev, 'Zara');
  expect(h2.past && h2.past.state === 'open', 'no past row for the empty round: ' + JSON.stringify(h2.past));
  await page.click('[data-past] a');
  await page.waitForSelector(L.onScreen('M3-done') + ', ' + L.onScreen('M6') + ' .wq-item', { state: 'visible', timeout: 30000 });
  expect(await page.$(L.onScreen('M3-done')), 'the tap on an empty past round did not say "Done for tonight!"');
  expect((await L.one(ctx, 'select count(*) from quiz_sessions where share_code_id = ' + q(e.round.scId) + ' and student_id = ' + q(e.cls.kid.Zara))) === '0', 'a sitting was opened');
  return { ...out, empty: 'Done for tonight!' };
}));

on('WQ276', 'off', async (page, ctx) => withSwitches(ctx, HOME, async () => {
  const prev = previousSchoolDay(ctx, pktDay());
  const out = {};
  for (const lang of ['en', 'ur']) {
    const cls = await makeClass(ctx, { lang });
    const round = await makeRound(ctx, cls, { day: prev });
    const dev = deviceRef();
    await sitting(ctx, cls.kid.Zara, round, dev, { done: true, c: 3, t: 7, ago: 120 });
    await sitting(ctx, cls.kid.Zara, round, dev, { done: true, c: 6, t: 7, ago: 60 });
    const h = await openHome(page, ctx, cls.link, deviceRef(), 'Zara', lang === 'ur' ? 'ur' : null);
    const star = lang === 'en' ? '⭐ 6/7' : '⭐ ۶/۷';
    expect(h.past && h.past.state === 'done' && h.past.tag === 'BUTTON' && h.past.disabled && !h.past.href, lang + ': the row is not a disabled button with no link: ' + JSON.stringify(h.past));
    expect(h.past.star === star, lang + ': the star line reads ' + JSON.stringify(h.past.star) + ', not ' + star);
    expect(Number(h.past.opacity) <= 0.6, lang + ': the row is not drawn at half strength (opacity ' + h.past.opacity + ')');
    const at = h.drawn.indexOf(round.code);
    expect(at < 0, lang + ': the round\'s code is on the page: …' + h.drawn.slice(Math.max(0, at - 160), at + 40).replace(/\s+/g, ' '));
    out[lang] = h.past.text + ' ' + h.past.star;
  }
  // a finished sitting with no score greys the row with no star line
  const cls = await makeClass(ctx);
  const round = await makeRound(ctx, cls, { day: prev });
  await sitting(ctx, cls.kid.Zara, round, deviceRef(), { done: true, c: 0, t: 0, ago: 60 });
  const h = await openHome(page, ctx, cls.link, deviceRef(), 'Zara');
  expect(h.past && h.past.state === 'done' && !h.past.star, 'a scoreless finish: ' + JSON.stringify(h.past));
  return { ...out, noScore: 'greyed, no star line' };
}));

on('WQ277', 'off', async (page, ctx) => withSwitches(ctx, HOME, async () => {
  const today = pktDay();
  const prev = previousSchoolDay(ctx, today), prev2 = previousSchoolDay(ctx, prev);
  const rows = (h) => countIn(h.html, 'data-past=');
  const cls = await makeClass(ctx);
  const r1 = await makeRound(ctx, cls, { day: prev });
  const r2 = await makeRound(ctx, cls, { day: prev2 });
  const h = await openHome(page, ctx, cls.link, deviceRef(), 'Zara');
  expect(rows(h) === 1 && h.past.href.includes(r1.code) && !h.html.includes(r2.code), 'two school days back is a row too, or the previous one is missing: ' + JSON.stringify(h.past));
  // only two school days back: no row
  const c2 = await makeClass(ctx);
  await makeRound(ctx, c2, { day: prev2 });
  expect(rows(await openHome(page, ctx, c2.link, deviceRef(), 'Zara')) === 0, 'a round two school days back drew a row');
  // the round is another class's
  const c3 = await makeClass(ctx), c4 = await makeClass(ctx, { kids: ['Hira Test'] });
  await makeRound(ctx, c4, { day: prev });
  expect(rows(await openHome(page, ctx, c3.link, deviceRef(), 'Zara')) === 0, 'another class\'s round drew a row');
  // off: no row, no round read
  await flip(ctx, { web_quiz_evening_round: null });
  const c5 = await makeClass(ctx);
  await makeRound(ctx, c5, { day: prev });
  await sleep(31000);   // the hub reads its own switch with a cache of its own as well
  const off = await openHome(page, ctx, c5.link, deviceRef(), 'Zara');
  expect(rows(off) === 0, 'with the switch off there is a row');
  expect(!redis(ctx, 'exists', roundKeyCache(prev, c5.classId)).startsWith('1'), 'with the switch off a round was read');
  return { previousOnly: true, twoBack: 'no row', otherClass: 'no row', off: 'no row, no read', note: 'a row with a non-/q/ link and a Home with no Next tile are not reachable with real rounds here' };
}));

on('WQ278', 'off', async (page, ctx) => withSwitches(ctx, { ...ROUND, web_quiz_home_v3: null }, async () => {
  const cls = await makeClass(ctx);
  const round = await makeRound(ctx, cls);
  // Zara played one of the teacher's quizzes before (so the hub knows her teacher), and the teacher's newest quiz for
  // the grade is still open and unplayed; the round, newer still, is open and unfinished
  const older = await afternoonQuiz(ctx, cls, round, { lineage: false });
  await ctx.sql("update quiz_share_codes set created_at = now() - interval '2 days' where id = " + q(older.scId));
  await sitting(ctx, cls.kid.Zara, older, deviceRef(), { done: true, c: 3, t: 6, ago: 60 * 40 });
  const own = await afternoonQuiz(ctx, cls, round, { lineage: false });
  await ctx.sql("update quiz_share_codes set created_at = now() - interval '1 hour' where id = " + q(own.scId));
  await ctx.sql('update quiz_share_codes set class_id = ' + q(cls.classId) + ' where id = ' + q(own.scId));
  const hubJson = [];
  page.on('response', async (r) => { if (/\/api\/wq\/hub\//.test(r.url())) { try { hubJson.push(await r.json()); } catch (_) { /* not JSON */ } } });
  await pickByLetter(page, ctx, cls.link, deviceRef(), 'Zara');
  await sleep(3000);
  const B = hubJson[hubJson.length - 1] || {};
  const t = B.teacher || null;
  expect(t && t.code === own.code, 'the "From your teacher" card is ' + JSON.stringify(t).slice(0, 160) + ', not the teacher\'s own quiz');
  expect(!JSON.stringify(t).includes(round.code), 'the round\'s code is on the "From your teacher" card');
  return { fromTeacher: t.code === own.code ? 'the teacher\'s own quiz' : t.code };
}));

// ═════════════════════════════════════════════ the writer and the hand-off, run as the worker runs them ══════════

// Run a piece of the bot in its own process, from this run's bot tree with the run's own env (its database, its Redis),
// exactly as bot/scripts/e2e/quiz-job.js does: `body` is the async body of a function given (R = the evening round
// module, now); what it returns comes back as JSON. Only on a test database.
const TEST_DATABASES = path.resolve(__dirname, '../../../../../bot/shared/config/known-test-databases');
function botRun(ctx, body) {
  const src = path.join(ctx.runDir, 'src');
  const js = "require(require('path').join(process.cwd(), 'bot', 'node_modules', 'dotenv')).config({ path: require('path').join(process.cwd(), '.env') });"
    + `if (!require(${JSON.stringify(TEST_DATABASES)}).testDatabase(process.env.SUPABASE_URL)) process.exit(3);`
    + "const R = require(require('path').join(process.cwd(), 'bot', 'shared', 'services', 'quiz', 'web-quiz-evening-round'));"
    + 'const say = (o) => process.stdout.write("\\n@@" + JSON.stringify(o) + "@@\\n", () => process.exit(0));'
    + '(async () => { ' + body + ' })().then(say, (e) => say({ error: String(e && e.message || e) }));';
  return new Promise((resolve, reject) => execFile(process.execPath, ['-e', js], { cwd: src, timeout: 90000, maxBuffer: 1 << 26, killSignal: 'SIGKILL', env: { ...process.env, NODE_ENV: 'development' } }, (err, out) => {
    const m = /@@(\{.*\})@@/.exec(String(out || ''));
    if (!m) return reject(new Error('the bot process said nothing: ' + String((err && err.message) || out).slice(0, 300)));
    resolve(JSON.parse(m[1]));
  }));
}
// The next PKT school day from today (today itself when it is one), as the bot's calendar says.
function schoolDay(ctx) {
  const P = pktTime(ctx);
  let t = Date.parse(pktDay() + 'T00:00:00Z');
  for (let i = 0; i < 8; i++, t += 86400000) { const iso = new Date(t).toISOString().slice(0, 10); if (P.isSchoolDay(iso)) return iso; }
  return pktDay();
}

on('WQ282', 'off', async (page, ctx) => withSwitches(ctx, { ...HOME, web_quiz_identity: '"v2"' }, async () => {
  const out = {};
  for (const [heading, want] of [[FIX.quiz.topic + ' (MCQ، مختصر و تفصیلی)', FIX.quiz.topic], [FIX.quiz.topic + ' (pronouns)', FIX.quiz.topic + ' (pronouns)']]) {
    const cls = await makeClass(ctx);
    // the generate step's output: the round's quiz row with the lesson's heading as its title and the lesson's items
    // (the sandbox round's), not yet marked; then the bot's own hand-off (afterGenerate) mints, marks and readies it
    const quizId = uuid();
    await insert(ctx, 'quizzes', [{ id: quizId, teacher_id: cls.teacherId, quiz_source: 'lp_v8', topic: heading, grade: '3', subject: FIX.quiz.subject, status: 'generating', language: 'en',
      meta: { step: 'digest', source: 'evening_round', class_id: cls.classId, round_day: pktDay(), class_link_code: cls.link, recall_src: [], lesson_date: pktDay() } }]);
    await insert(ctx, 'quiz_questions', FIX.questions.filter((r) => r.media.round === 'lesson').map((r) => {
      const { external_tail: tail, media, ...cols } = r;
      return { ...cols, id: uuid(), quiz_id: quizId, external_id: 'tq:' + quizId + ':' + tail, media: { language: 'en' } };
    }));
    const done = await botRun(ctx, 'return R.afterGenerate({ quizId: ' + JSON.stringify(quizId) + ' });');
    expect(done && done.ok && done.code, 'the hand-off did not ready the round: ' + JSON.stringify(done));
    const rc = done.code;
    const home = await openHome(page, ctx, cls.link, deviceRef(), 'Zara');
    expect(home.next && home.next.href && home.next.href.includes('/q/' + rc), 'the Home\'s Next tile is not tonight\'s quiz: ' + JSON.stringify(home.next));
    const tileHasTitle = home.next.text.includes(want);
    // the quiz page's header, from the tile
    await page.click('.wq-next[data-primary]');
    await page.waitForSelector(L.onScreen('M6') + ' .wq-item, ' + L.onScreen('M3') + ', #wq-play', { state: 'visible', timeout: 30000 });
    const pageTitle = await page.evaluate(() => { const h = document.querySelector('#wq h1, .wq-topic'); return h ? h.innerText.trim() : (document.querySelector('[data-m="M6"]') ? document.title : ''); });
    const html = await (await page.request.get(ctx.baseUrl + '/q/' + rc)).text();
    const topic = (JSON.parse((/<script id="boot" type="application\/json">([\s\S]*?)<\/script>/.exec(html) || [])[1] || '{}').quiz || {}).topic;
    expect(topic === want, 'the quiz page\'s title is ' + JSON.stringify(topic) + ', not ' + JSON.stringify(want));
    const sc = await L.one(ctx, 'select topic from quiz_share_codes where code = ' + q(rc));
    expect(sc === want, 'the round\'s code carries the title ' + JSON.stringify(sc));
    expect(!home.next.text.includes('(MCQ'), 'the tile carries the bracket: ' + home.next.text);
    out[want === FIX.quiz.topic ? 'formats' : 'content'] = { page: topic, code: sc, tileNamesIt: tileHasTitle, header: pageTitle.slice(0, 80) };
  }
  return { ...out, note: 'the teacher\'s own lesson plan heading is not read by any child page; the lesson plan side is not driven here' };
}));

on('WQ283', 'off', async (page, ctx) => withSwitches(ctx, { ...ROUND, web_quiz_class_link_canary: null }, async () => {
  const day = schoolDay(ctx);
  const cls = await makeClass(ctx);
  // the teacher took a grade 3 maths lesson plan that day (a real seeded v8 asset with its source), before the cutoff
  const [asset] = await L.rows(ctx, "select s.asset_id, s.lesson_id, s.version_stamp, s.content_hash from niete_lp_asset_sources s join niete_lp_assets a on a.id = s.asset_id where s.lesson_id like 'grade_3_%' order by s.lesson_id limit 1");
  expect(asset, 'the seed has no grade 3 lesson plan asset with its source');
  const seg = /ch(\d+)_seg(\d+)/.exec(asset[1]);
  await insert(ctx, 'niete_lp_downloads', [{ id: uuid(), user_id: cls.teacherId, lesson_id: asset[1], asset_id: asset[0], version_stamp: asset[2], content_hash: asset[3], status: 'sent',
    grade: 3, subject: 'maths', chapter_number: Number(seg[1]), segment_index: Number(seg[2]), created_at: new Date(Date.parse(day + 'T03:00:00Z')).toISOString() }]);
  const now = JSON.stringify(new Date(Date.parse(day + 'T10:00:00Z')).toISOString());   // 15:00 PKT that day
  const write = () => botRun(ctx, 'const q = []; const out = await R.writeRounds({ now: new Date(' + now + '), classIds: [' + JSON.stringify(cls.classId) + '], enqueue: async (id) => { q.push(id); } }); return { out, queued: q };');
  const rounds = async () => L.rows(ctx, "select id, status from quizzes where meta->>'source' = 'evening_round' and meta->>'class_id' = " + q(cls.classId));
  try {
    const noRow = await write();
    expect(!noRow.error && noRow.out && !noRow.out.skipped && noRow.out.day === day, 'the writer did not run for ' + day + ': ' + JSON.stringify(noRow).slice(0, 300));
    expect(noRow.out.queued === 0 && noRow.out.canary_out === 1 && !(await rounds()).length, 'with no canary row a round was written: ' + JSON.stringify(noRow).slice(0, 300));
    // no round: no badge on "Whose turn?", and the link still opens
    const dev = deviceRef();
    await sitting(ctx, cls.kid.Zara, await afternoonQuiz(ctx, cls, { quizId: uuid(), lesson: [] }), dev, { done: true, c: 1, t: 1 });
    await openLink(page, ctx, cls.link, dev);
    expect((await chips(page)).every((c) => c.badge === null), 'a chip carries a badge with no round written');
    await put(ctx, 'web_quiz_class_link_canary', '{"all": true}');
    const all = await write();
    const made = await rounds();
    expect(all.out && all.out.queued === 1 && made.length === 1 && all.queued.length === 1, 'with {"all": true} the class got ' + JSON.stringify(all).slice(0, 300));
    return { noCanary: noRow.out, all: { queued: all.out.queued, status: made[0][1] }, day, note: 'the teacher app\'s class-link card and the report\'s Class tab are teacher-portal surfaces, not driven here' };
  } finally {
    await ctx.sql("delete from quizzes where meta->>'source' = 'evening_round' and meta->>'class_id' = " + q(cls.classId) + " and status <> 'ready'");
  }
}));
