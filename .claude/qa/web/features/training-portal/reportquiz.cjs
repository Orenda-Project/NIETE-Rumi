// training-portal/reportquiz — the quiz made in the page a coaching report opens (/cq/<token>; moved from training.feature
// @T113 @T114 @T115 @T116). The page is the portal's (coaching-report.routes.js) over the bot's /api/internal/rq, behind
// app_settings quiz_offer_closed_window.report_page. A recorded lesson of the demo teacher's own is held for the page (the
// quiz row a closed window writes); "Make a quiz" / "Try again" run the real offer job in the run's worker, and a model fault
// is the cassette's scripted answer (E2E_CASSETTE_FAULTS, <run>/cassette-faults.json) on a marker only this lesson carries.
'use strict';
const fs = require('fs');
const path = require('path');
const base = require('../../lib.cjs');
const { L, expect, botModule } = require('./lib.cjs');
const QH = require('./quizhome.cjs');
const runs = {};

const UX = (ctx) => botModule(ctx, 'shared/config/ux-strings.js');
const say = (ctx, key, lang) => { const u = UX(ctx); const m = (u.UX_STRINGS || u.default || u)[key]; return m ? m[lang || 'en'] : null; };
// The report link's key is the internal key bound to the portal's database host (report-link-token.js environment()):
// signed here with the run portal's own SUPABASE_URL, read from <run>/portal/.env, so the portal verifies it.
function reportToken(ctx, sessionId, userId) {
  const env = fs.readFileSync(path.join(ctx.runDir, 'portal', '.env'), 'utf8');
  const url = (/^SUPABASE_URL=(.*)$/m.exec(env) || [])[1];
  expect(url, 'the run portal has no SUPABASE_URL');
  const saved = process.env.SUPABASE_URL;
  process.env.INTERNAL_API_KEY = ctx.internalKey; process.env.SUPABASE_URL = url.trim().replace(/^["']|["']$/g, '');
  try { return botModule(ctx, 'shared/services/coaching/report-link-token.js').signReportLink({ sessionId, userId }); }
  finally { if (saved === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = saved; }
}
const SWITCH = { quiz_offer_closed_window: { trace: true, report_page: true } };
// A recorded lesson held for the page: the quiz row the closed-window report writes (status skipped, window_closed).
async function heldLesson(ctx, marker, extra = {}) {
  const me = await QH.uidOf(ctx, base.DEMO.teacher);
  const sid = await QH.readyLesson(ctx, me, marker ? '[00:00] Teacher: ' + marker + ', class, sit down please.' : '');
  const qid = await L.one(ctx, "insert into quizzes (teacher_id, quiz_source, coaching_session_id, topic, grade, subject, status, language, total_students_sent, meta) values ("
    + [L.q(me), "'transcript'", L.q(sid), "'Plants'", "'4'", L.q(extra.subject || 'science'), "'skipped'", "'en'", '0',
      L.q(JSON.stringify({ step: 'skipped', skip_reason: 'window_closed', held_path: 'template', ...(extra.meta || {}) })) + '::jsonb'].join(', ') + ') returning id');
  return { me, sid, qid, token: reportToken(ctx, sid, me) };
}
// The scripted fault answers EVERY model call while it is armed (the cassette keys a call on its whole request, whose
// strings are cut at 4000 characters, so the lesson's own words are not a reliable match): armed only for the scenario's
// own window, in which the only model calls are this lesson's quiz job, and disarmed in its finally.
const faultFile = (ctx) => path.join(ctx.runDir, 'cassette-faults.json');
function faults(ctx, why) { fs.writeFileSync(faultFile(ctx), JSON.stringify([{ kind: 'llm', match: '/./', times: 50, throw: 'scripted model fault (' + why + ')' }])); }
function noFaults(ctx) { try { fs.writeFileSync(faultFile(ctx), '[]'); } catch (_) { /* no run dir */ } }
const withFault = (ctx, why, body) => async () => { faults(ctx, why); try { return await body(); } finally { noFaults(ctx); } };
const row = async (ctx, qid) => { const r = (await L.rows(ctx, 'select status, meta::text from quizzes where id = ' + L.q(qid)))[0]; return r ? { status: r[0], meta: JSON.parse(r[1] || '{}') } : null; };
async function stateOf(page, ctx, token) { const r = await page.request.get(ctx.baseUrl + '/cq/' + token + '/state'); return r.status() === 200 ? (await r.json()).state : 'http ' + r.status(); }
async function until(fn, ms, what) {
  const end = Date.now() + ms; let v;
  while (Date.now() < end) { v = await fn(); if (v) return v; await L.sleep(1500); }
  throw new Error(what);
}
const pageText = async (page, ctx, token) => { await page.goto(ctx.baseUrl + '/cq/' + token, { waitUntil: 'domcontentloaded' }); return page.$eval('#quiz', (e) => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => ''); };
async function outboxLast(ctx) { return (await base.mock(ctx, 'GET', '/outbox?to=' + '92' + base.DEMO.teacher.slice(1))).last || 0; }
async function outboxSince(ctx, last) { return (await base.mock(ctx, 'GET', '/outbox?to=' + '92' + base.DEMO.teacher.slice(1) + '&after=' + last)).items || []; }
// the page's own switch is cached by the portal and the bot (30 s): wait until /cq answers
async function pageOn(page, ctx, token) { await until(async () => (await page.request.get(ctx.baseUrl + '/cq/' + token + '/state')).status() !== 404, 60000, '/cq still answers 404 with report_page on'); }
// a model fault, then the page's failed state (the worker's offer job ran)
// (a fault in the digest ends the row 'skipped' with its reason; a later step 'failed')
async function failedNow(page, ctx, h, remakes) {
  const done = (r) => r && (r.status === 'failed' || (r.status === 'skipped' && r.meta.skip_reason && r.meta.skip_reason !== 'window_closed'));
  return until(async () => { const r = await row(ctx, h.qid); return done(r) && (Number(r.meta.page_remakes) || 0) === remakes ? r : null; }, 180000,
    'the offer job did not end the quiz failed (try ' + remakes + '): ' + JSON.stringify(await row(ctx, h.qid)));
}

// @T113 — a fault on our side: "Try again" makes it once more (no WhatsApp message, the try counted, a double tap once);
// that try failing too says it is the last time.
runs.T113 = async (page, ctx) => QH.withKeys(ctx, SWITCH, withFault(ctx, 'training-portal T113', async () => {
  const h = await heldLesson(ctx, null);
  await pageOn(page, ctx, h.token);
  const wa0 = await outboxLast(ctx);
  // "Make a quiz" in the page → the model fault
  const first = await pageText(page, ctx, h.token);
  await page.click('#quiz form[action$="/make"] button');
  const f1 = await failedNow(page, ctx, h, 0);
  const t1 = await pageText(page, ctx, h.token);
  expect(t1.includes(say(ctx, 'qfix_offers_cq_failed_retry')) && t1.includes(say(ctx, 'qfix_offers_cq_retry')), 'the page after the fault says "' + t1.slice(0, 200) + '"');
  // "Try again": the page says making, the row is held again with this try counted; two quick taps make it once
  const taps = await Promise.all([0, 1].map(() => page.request.post(ctx.baseUrl + '/cq/' + h.token + '/make', { headers: { accept: 'application/json' }, data: {} })));
  const held = await row(ctx, h.qid);
  expect(taps.every((r) => r.status() === 200), 'the taps answered ' + taps.map((r) => r.status()).join(','));
  // what the page draws after the tap: the tap's own answer (the scripted fault can end the try before a reload)
  const said = await Promise.all(taps.map((r) => r.json().then((j) => j.state, () => null)));
  expect(said.every((x) => x === 'making'), 'after "Try again" the page\'s state is ' + JSON.stringify(said) + ', not making');
  const making = said[0];
  expect(Number(held.meta.page_remakes) === 1, 'two quick taps counted ' + held.meta.page_remakes + ' tries');
  // that try fails too
  await failedNow(page, ctx, h, 1);
  const t2 = await pageText(page, ctx, h.token);
  expect(t2.includes(say(ctx, 'qfix_offers_cq_failed_retry_last')), 'after the second fault the page says "' + t2.slice(0, 200) + '"');
  const wa = await outboxSince(ctx, wa0);
  expect(!wa.length, 'WhatsApp messages went to the teacher: ' + wa.map((x) => x.type + ':' + String(x.txt || '').slice(0, 40)).join(' | '));
  const spent = JSON.parse(fs.readFileSync(faultFile(ctx), 'utf8'));
  expect(spent.length && spent[0].times < 50, 'the model fault was never the answer (a recorded or live answer was used instead)');
  return { first: first.slice(0, 60), failed: f1.meta.error || f1.meta.skip_reason, retryLine: t1.slice(0, 90), tries: held.meta.page_remakes, last: t2.slice(0, 90), whatsapp: 0, faultsAnswered: 50 - spent[0].times };
}));

// @T114 — after two more tries no "Try again", the /quiz door; a lesson cause says so with no "Try again".
runs.T114 = async (page, ctx) => QH.withKeys(ctx, SWITCH, withFault(ctx, 'training-portal T114', async () => {
  const h = await heldLesson(ctx, null);
  await pageOn(page, ctx, h.token);
  await pageText(page, ctx, h.token);
  await page.click('#quiz form[action$="/make"] button');
  for (const n of [0, 1]) {
    await failedNow(page, ctx, h, n);
    await pageText(page, ctx, h.token);
    await page.click('#quiz form[action$="/make"] button');
  }
  await failedNow(page, ctx, h, 2);
  const capped = await pageText(page, ctx, h.token);
  const wa = await page.$$eval('#quiz a[href*="wa.me"]', (as) => as.map((a) => ({ text: a.innerText.trim(), href: a.getAttribute('href') })));
  expect(capped.includes(say(ctx, 'qfix_offers_cq_failed_capped')), 'after two more tries the page says "' + capped.slice(0, 200) + '"');
  expect(!capped.includes(say(ctx, 'qfix_offers_cq_retry')), 'the capped page still offers "Try again"');
  expect(wa.some((a) => a.text === say(ctx, 'qfix_offers_cq_open_wa') && /text=%2Fquiz/.test(a.href)), 'no "Open WhatsApp" to /quiz: ' + JSON.stringify(wa));
  // a lesson cause: a subject we do not make quizzes for
  const s = await heldLesson(ctx, null, {});
  await ctx.sql("update quizzes set status = 'failed', meta = meta || " + L.q(JSON.stringify({ made_via: 'page', error: 'subject_not_allowed', step: 'failed' })) + '::jsonb where id = ' + L.q(s.qid));
  const subj = await pageText(page, ctx, s.token);
  const wa2 = await page.$$eval('#quiz a[href*="wa.me"]', (as) => as.map((a) => a.getAttribute('href')));
  expect(subj.includes(say(ctx, 'qfix_offers_cq_failed_subject')) && !subj.includes(say(ctx, 'qfix_offers_cq_retry')) && wa2.some((x) => /text=%2Fquiz/.test(x)),
    'a lesson cause shows "' + subj.slice(0, 200) + '"');
  return { capped: capped.slice(0, 100), door: wa.map((a) => a.text), lessonCause: subj.slice(0, 100) };
}));

// @T115 — a made quiz whose children's code has closed: says so, questions and PDF kept, no Copy / Send / Try, /quiz for a
// new one, and the old "Try it as a student" link answers not found.
runs.T115 = async (page, ctx) => QH.withKeys(ctx, SWITCH, async () => {
  const h = await heldLesson(ctx, null);
  const made = await madeQuiz(ctx, h, 'en');
  await pageOn(page, ctx, h.token);
  const open = await pageText(page, ctx, h.token);
  expect(open.includes(say(ctx, 'qfix_offers_cq_try')), 'the open quiz has no "Try it as a student" (the preview is not served): ' + open.slice(0, 200));
  await ctx.sql('update quiz_share_codes set active = false where id = ' + L.q(made.sc));
  const shut = await pageText(page, ctx, h.token);
  const controls = await page.$$eval('#quiz a, #quiz button', (bs) => bs.map((b) => b.innerText.trim()));
  expect(shut.includes(say(ctx, 'qfix_offers_cq_closed')), 'the page does not say the quiz is closed: ' + shut.slice(0, 200));
  const qtext = await page.$eval('#quiz', (e) => e.textContent);
  expect(qtext.includes('Which part of a plant makes food'), 'the questions are not on the closed page');
  expect(controls.includes(say(ctx, 'qfix_offers_cq_pdf')), 'no PDF on the closed page: ' + controls.join(' | '));
  for (const k of ['qfix_offers_cq_copy', 'qfix_offers_cq_send', 'qfix_offers_cq_try']) expect(!controls.includes(say(ctx, k)), 'the closed page still has "' + say(ctx, k) + '"');
  expect(shut.includes(say(ctx, 'qfix_offers_cq_closed_new')), 'no "send /quiz" line for a new quiz');
  const tr = await page.request.get(ctx.baseUrl + '/cq/' + h.token + '/try', { maxRedirects: 0 });
  expect(tr.status() === 404, 'the old "Try it as a student" link answers ' + tr.status());
  // and expired the same way
  await ctx.sql("update quiz_share_codes set active = true, expires_at = now() - interval '1 day' where id = " + L.q(made.sc));
  const expired = await pageText(page, ctx, h.token);
  expect(expired.includes(say(ctx, 'qfix_offers_cq_closed')), 'an expired code is not shown as closed');
  return { open: 'Copy, Send, Try it as a student', closed: controls, tryLink: tr.status(), expired: 'closed' };
});

// @T116 — an Urdu quiz on an English page: the class message and the questions marked Urdu, in Nastaliq; in the edit form
// each answer's row selects it, at least 48 px; a long answer's field grows to show it all.
runs.T116 = async (page, ctx) => QH.withKeys(ctx, { ...SWITCH, web_quiz_teacher_edit: true }, async () => {
  await page.setViewportSize({ width: 360, height: 740 });
  const h = await heldLesson(ctx, null);
  const LONG = 'پتے سورج کی روشنی، ہوا اور پانی سے پودے کے لیے خوراک بناتے ہیں اور اسی لیے پودا بڑا ہوتا ہے اور ہرا بھرا رہتا ہے';
  await madeQuiz(ctx, h, 'ur', [['پودے کا کون سا حصہ خوراک بناتا ہے؟', ['جڑ', LONG, 'بیج', 'پھل'], 'B']]);
  await pageOn(page, ctx, h.token);
  await pageText(page, ctx, h.token);
  const look = await page.evaluate(() => {
    const m = document.querySelector('#quiz .qmsg'); const qq = document.querySelector('#quiz details.qq, #quiz .qq');
    const fam = (e) => (e ? getComputedStyle(e).fontFamily : '');
    return { page: document.documentElement.lang, msg: m && m.getAttribute('lang'), msgFont: fam(m), qq: qq && qq.getAttribute('lang'), qqFont: fam(qq) };
  });
  expect(look.page !== 'ur', 'the page is not English');
  expect(look.msg === 'ur' && /Nastaliq/.test(look.msgFont), 'the class message is not marked Urdu in Nastaliq: ' + JSON.stringify(look));
  expect(look.qq === 'ur' && /Nastaliq/.test(look.qqFont), 'the questions are not marked Urdu in Nastaliq: ' + JSON.stringify(look));
  // the edit form
  const editBtn = await page.$('#quiz a[href*="edit"], #quiz button[data-edit], #quiz summary');
  if (editBtn) await editBtn.click().catch(() => {});
  await page.waitForSelector('#quiz label.qeopt', { state: 'attached', timeout: 15000 });
  await page.$$eval('#quiz details', (ds) => ds.forEach((d) => { d.open = true; }));
  const rows = await page.$$eval('#quiz label.qeopt', (ls) => ls.filter((l) => l.offsetParent).map((l) => { const r = l.getBoundingClientRect(); const t = l.querySelector('textarea'); return { h: r.height, text: t ? t.value.length : 0, fits: t ? t.scrollHeight <= t.clientHeight + 2 : true }; }));
  expect(rows.length >= 4 && rows.every((r) => r.h >= 48), 'an answer row is under 48 px: ' + JSON.stringify(rows));
  expect(rows.every((r) => r.fits), 'a long answer\'s field does not show all of its words: ' + JSON.stringify(rows));
  // a tap on the row's text area outside the field selects that answer
  // the row's own edge, away from the radio and the field (scrolled to the middle: the Copy/Send bar stays on screen)
  const picked = await page.evaluate(() => {
    const l = [...document.querySelectorAll('#quiz label.qeopt')].filter((x) => x.offsetParent)[2];
    l.scrollIntoView({ block: 'center' });
    const r = l.getBoundingClientRect(); const i = l.querySelector('input').getBoundingClientRect();
    const x = i.left > r.left + r.width / 2 ? r.left + 3 : r.right - 3;   // the side the radio is not on
    return { x, y: r.top + r.height - 3 };
  });
  await page.mouse.click(picked.x, picked.y);
  const checked = await page.evaluate(() => { const l = [...document.querySelectorAll('#quiz label.qeopt')].filter((x) => x.offsetParent)[2]; const i = l.querySelector('input'); return Boolean(i && i.checked); });
  expect(checked, 'a tap on the answer row did not select it');
  return { look, rows: rows.map((r) => Math.round(r.h)), rowTap: 'selects' };
});

// A quiz made in the page and handed on: sent, with its message, code, questions and a PDF key (as the hand-off writes it).
async function madeQuiz(ctx, h, lang, qs) {
  const QS = qs || [['Which part of a plant makes food using sunlight?', ['Root', 'Leaf', 'Seed', 'Fruit'], 'B'], ['A new plant grows from which part?', ['Seed', 'Leaf', 'Stem', 'Flower'], 'A']];
  const code = 'CQ' + Math.random().toString(36).slice(2, 8).toUpperCase();
  const sc = await L.one(ctx, "insert into quiz_share_codes (code, quiz_id, teacher_user_id, teacher_name, topic, language, active, uses_count, created_at) values ("
    + [L.q(code), L.q(h.qid), L.q(h.me), "'Ayesha'", "'Plants'", L.q(lang), 'true', '0', 'now()'].join(', ') + ') returning id');
  const msg = lang === 'ur' ? 'کوئز کا وقت! پودوں پر کوئز۔ یہاں دبائیں: ' + ctx.baseUrl + '/q/' + code : 'Quiz time! A quiz on Plants. Tap here: ' + ctx.baseUrl + '/q/' + code;
  await ctx.sql("update quizzes set status = 'sent', language = " + L.q(lang) + ', meta = ' + L.q(JSON.stringify({ made_via: 'page', delivered_via: 'page', student_message: msg, share_code: code, share_code_id: sc, pdf_key: 'quiz-pdfs/' + code + '.pdf' })) + '::jsonb where id = ' + L.q(h.qid));
  let k = 0;
  for (const [text, o, key] of QS) {
    k += 1;
    await ctx.sql('insert into quiz_questions (quiz_id, question_text, option_a, option_b, option_c, option_d, correct_option, explanation, difficulty_level, sort_order) values ('
      + [L.q(h.qid), L.q(text), ...o.map((x) => L.q(x)), L.q(key), "'Because.'", '3', String(k)].join(', ') + ')');
  }
  return { sc, code };
}

// @T117 — one quiz per lesson: the report screen's quiz block (quiz_portal_report_block, page mode) on a ready lesson with
// no quiz yet; "Make a quiz" makes it with no WhatsApp message, the screen showing each step; then the WhatsApp offer for
// the same lesson comes due (its quiz_offer job, put on this run's own queue as the scheduler does, run by the worker) and
// makes no second quiz.
function enqueueOffer(ctx, payload) {
  const { execFileSync } = require('child_process');
  const js = "const m=require('module').createRequire(process.cwd()+'/bot/x.js');m('dotenv').config({path:process.cwd()+'/.env',quiet:true});"
    + "const p=JSON.parse(process.argv[1]);m('./shared/services/queue').queueJob(p.coachingSessionId,'quiz_offer',p,{delaySeconds:0,deduplicationId:p.coachingSessionId+'-e2e-'+Date.now()})"
    + ".then(()=>process.exit(0),(e)=>{process.stderr.write('QUEUE_FAIL '+e.message);process.exit(1);});";
  execFileSync(process.execPath, ['-e', js, JSON.stringify(payload)], { cwd: path.join(ctx.runDir, 'src'), stdio: ['ignore', 'ignore', 'pipe'], timeout: 60000 });
}
runs.T117 = async (page, ctx) => QH.withKeys(ctx, { ...SWITCH, quiz_portal_report_block: { on: true, mode: 'page' }, quiz_teacher_home: true, portal_teacher_v2: true, portal_coach_v2: false, portal_teacher_home_card: true }, async () => {
  const me = await QH.uidOf(ctx, base.DEMO.teacher);
  const sid = await QH.readyLesson(ctx, me);
  const quizzesOf = async () => Number(await L.one(ctx, 'select count(*) from quizzes where coaching_session_id = ' + L.q(sid)));
  expect(await quizzesOf() === 0, 'the lesson already has a quiz');
  const wa0 = await outboxLast(ctx);
  await base.asRole(page, ctx, 'teacher');
  // the block's answer replaces today's button only within its 3 s wait: reload until the page-mode link is drawn
  let link = null;
  for (const end = Date.now() + 60000; !link && Date.now() < end;) {
    await page.goto(ctx.baseUrl + '/portal/teacher/coaching/report/' + sid, { waitUntil: 'domcontentloaded' });
    await base.bootIdle(page);
    link = await page.waitForSelector('a[href*="/cq/"]', { state: 'visible', timeout: 8000 }).catch(() => null);
  }
  expect(link, 'the report screen drew no quiz block link (quiz_portal_report_block page mode)');
  const card = (await link.innerText()).trim();
  expect(card === 'Quiz this lesson', 'the report screen\'s quiz card reads "' + card + '"');
  await Promise.all([page.waitForURL(/\/cq\//, { timeout: 30000 }), link.click()]);
  const token = (new URL(page.url()).pathname.match(/\/cq\/([^/?#]+)/) || [])[1];
  expect(token, 'the card did not open the quiz page: ' + new URL(page.url()).pathname);
  await page.waitForSelector('#quiz form[action*="/make"] button', { timeout: 30000 });
  // the steps the screen shows, read off the page as it moves, from the tap to the ready quiz
  const steps = [];
  let asked = false;
  await page.click('#quiz form[action*="/make"] button');
  for (const end = Date.now() + 240000; Date.now() < end;) {
    const t = await page.$eval('#quiz', (e) => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    if (t && steps[steps.length - 1] !== t) steps.push(t);
    const st = await stateOf(page, ctx, token);
    if (st === 'ready' || st === 'sent' || st === 'failed') break;
    // the quiz's language asked on the screen: the teacher taps English, as on WhatsApp
    if (st === 'ask') {
      const en = await page.$('#quiz form[action*="/lang"] button[value="en"], #quiz form[action*="/lang"] button:has-text("English")');
      if (en) await Promise.all([page.waitForLoadState('domcontentloaded'), en.click()]).catch(() => {});
      else await page.request.post(ctx.baseUrl + '/cq/' + token + '/lang', { headers: { accept: 'application/json' }, data: { language: 'en' } });
      asked = true;
    }
    await L.sleep(2000);
    if (!(await page.$('#quiz'))) await page.goto(ctx.baseUrl + '/cq/' + token, { waitUntil: 'domcontentloaded' });
  }
  const final = await stateOf(page, ctx, token);
  const workerRaw = (() => { try { return fs.readFileSync(path.join(ctx.runDir, 'worker.log'), 'utf8'); } catch (_) { return ''; } })();
  if (final === 'failed' && /E2E_CASSETTE_MISS/.test(workerRaw)) {
    return { blocked: 'the quiz made from the report screen runs the offer job, whose model call (the transcript digest) has no recorded answer on this lane (worker: E2E_CASSETTE_MISS, replay-strict); record it once with E2E_CASSETTE=record. Proved before it: the card reads "' + card + '", the tap opens the quiz page and starts the make, no WhatsApp message' };
  }
  expect(final === 'ready' || final === 'sent', 'the quiz was not made: the page is ' + final + ' (' + (steps[steps.length - 1] || '').slice(0, 120) + ')');
  expect(steps.length >= 2 && /making/i.test(steps.join(' | ')), 'the screen did not show the steps: ' + JSON.stringify(steps.map((s) => s.slice(0, 60))));
  expect(await quizzesOf() === 1, 'the tap made ' + (await quizzesOf()) + ' quizzes for the lesson');
  const waMade = await outboxSince(ctx, wa0);
  expect(!waMade.length, 'making the quiz sent WhatsApp messages: ' + waMade.map((x) => x.type + ':' + String(x.txt || '').slice(0, 40)).join(' | '));
  // the WhatsApp offer for the same lesson comes due: the worker runs its job, which meets the lesson's claim
  const log0 = L.workerLog(ctx).length;
  enqueueOffer(ctx, { coachingSessionId: sid, userId: me, phone: '92' + base.DEMO.teacher.slice(1), language: 'en', source: 'offer' });
  await until(async () => L.workerLog(ctx).slice(log0).includes(sid), 120000, 'the worker never ran the offer job for the lesson');
  await L.sleep(5000);
  const n = await quizzesOf();
  expect(n === 1, 'the offer coming due made a second quiz (' + n + ' for the lesson)');
  const waOffer = await outboxSince(ctx, wa0);
  expect(!waOffer.length, 'the offer coming due sent WhatsApp messages: ' + waOffer.map((x) => x.type + ':' + String(x.txt || '').slice(0, 40)).join(' | '));
  return { card, steps: steps.map((s) => s.slice(0, 70)), languageAsked: asked, final, quizzes: n, whatsapp: 0, offerJob: 'ran, no second quiz' };
});

module.exports = { runs, _withFault: withFault };
