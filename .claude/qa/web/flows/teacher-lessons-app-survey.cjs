// teacher-lessons-app-survey — a grades 1-5 plan opened in the teacher app gets the WhatsApp "Was it useful?" survey
// (bd-qvevax.2), moved from tests/features/whatsapp/niete/lesson-plan.feature @L71 @L91 @L92 @L93 (bd-q8wt5e.42). They
// need the portal AND the bot, so the WhatsApp-only mock lane could not run them; the web stack has both and its mock
// WhatsApp (ctx.mockUrl) is where the survey lands.
//
// How the open happens here: the demo stack holds the catalogue but not the plans' PDFs, so the viewer's own file read
// (GET /api/portal/curriculum/lp/<id>/file) answers 502 and the viewer falls back to GET …/pdf, today's way — the read
// that records the open (portal.routes.js: source 'external') and tells the bot (POST /api/internal/lp/open-survey).
// Each scenario makes exactly that read under the signed-in teacher's own session. The survey is scheduled 30 s after
// the open; the bot logs every decision as lp.app_open_survey with its reason.
'use strict';
const L = require('./lessons-lib.cjs');
const base = require('../lib.cjs');

const SURVEY = /Was (it|this plan) useful|useful\?/i;
const PHONE = (local) => '92' + local.replace(/^0/, '');
const SURVEY_WAIT = 75000;   // scheduled 30 s after the open, through the queue worker
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The survey's own switch (the app's survey bar) off, so WhatsApp is where she is asked; the teacher app v2 on.
const SETTINGS = { ...L.modeSettings('teacherV2'), portal_lp_feedback_bar: false };

async function openPlan(page, ctx, lessonId) {
  const r = await page.request.get(ctx.baseUrl + '/api/portal/curriculum/lp/' + lessonId + '/pdf');
  const j = await r.json().catch(() => null);
  L.expect(r.status() === 200 && j && j.available === true, 'the app could not open ' + lessonId + ': ' + r.status() + ' ' + JSON.stringify(j).slice(0, 120));
  return j;
}
async function opensOf(ctx, userId, lessonId) {
  return (await ctx.sql("select source from niete_lp_opens where user_id = " + L.q(userId) + " and plan_ref = " + L.q(lessonId) + " order by created_at")).split('\n').filter(Boolean);
}
// Her chat: every message the bot sent her after `after` (a mock outbox seq).
async function chat(ctx, phone, after) {
  const { items } = await base.mock(ctx, 'GET', '/outbox?to=' + phone + '&after=' + (after || 0));
  return items || [];
}
async function lastSeq(ctx, phone) { return (await base.mock(ctx, 'GET', '/outbox?to=' + phone)).last || 0; }
async function waitSurvey(ctx, phone, after, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const hit = (await chat(ctx, phone, after)).find((i) => SURVEY.test(i.txt || '') && (i.btns || []).length);
    if (hit) return { hit, ms: Date.now() - t0 };
    await sleep(2000);
  }
  return { hit: null, ms: Date.now() - t0 };
}
// The bot's log as one block per record (pino pretty: a header line, then indented fields).
function botBlocks(ctx) {
  try { return require('fs').readFileSync(require('path').join(ctx.runDir, 'bot.log'), 'utf8').replace(/\x1b\[[0-9;]*m/g, '').split(/\n(?=\[\d{4}-)/); } catch (_) { return []; }
}
// The bot's decision for this open (lp.app_open_survey), from the run's bot log.
function decision(ctx, lessonId) {
  let log = '';
  try { log = require('fs').readFileSync(require('path').join(ctx.runDir, 'bot.log'), 'utf8').replace(/\x1b\[[0-9;]*m/g, ''); } catch (_) { return null; }
  const blocks = log.split(/\n(?=\[\d{4}-)/).filter((b) => /lp\.app_open_survey/.test(b) && b.includes('"' + lessonId + '"'));
  const last = blocks[blocks.length - 1] || '';
  const f = (k) => (last.match(new RegExp('\\b' + k + ': "?([^"\\n]*)"?')) || [])[1] || null;
  return last ? { outcome: f('outcome'), reason: f('reason') } : null;
}
async function decided(ctx, lessonId, n, ms) {
  const t0 = Date.now(); let d = null;
  while (Date.now() - t0 < ms) {
    d = decision(ctx, lessonId);
    const count = (() => { try { return require('fs').readFileSync(require('path').join(ctx.runDir, 'bot.log'), 'utf8').replace(/\x1b\[[0-9;]*m/g, '').split(/\n(?=\[\d{4}-)/).filter((b) => /lp\.app_open_survey/.test(b) && b.includes('"' + lessonId + '"')).length; } catch (_) { return 0; } })();
    if (d && count >= n) return d;
    await sleep(500);
  }
  return d;
}
// A message from her, so her 24-hour window is open (she asked for the link on WhatsApp).
async function saysHello(ctx, phone) {
  const after = await lastSeq(ctx, phone);
  await base.mock(ctx, 'POST', '/inject', { kind: 'text', from: phone, text: 'hi' });
  const t0 = Date.now();
  while (Date.now() - t0 < 30000) { if ((await chat(ctx, phone, after)).length) break; await sleep(1000); }
  await sleep(3000);   // let the reply to "hi" (a menu card) finish, so it is not mistaken for anything after
  return lastSeq(ctx, phone);
}
const teacherAs = (role, body) => async (page, ctx) => L.withSettings(ctx, SETTINGS, async () => {
  L.watch(page);
  await L.asRole(page, ctx, role);
  return body(page, ctx);
});

const scenarios = [
  { id: 'L71', title: 'A plan I read in the teacher app gets the same "Was it useful?" survey on WhatsApp',
    run: teacherAs('teacher', async (page, ctx) => {
      const lesson = 'grade_4_math_ch1_seg2';
      const phone = PHONE(L.DEMO.teacher), userId = await L.userId(ctx, L.DEMO.teacher);
      const delivered = await ctx.sql("select count(*) from niete_lp_downloads where user_id = " + L.q(userId) + " and lesson_id = " + L.q(lesson) + " and status = 'sent'");
      L.expect(String(delivered).trim() === '0', 'the plan was already delivered to her on WhatsApp');
      const after = await saysHello(ctx, phone);
      const t0 = Date.now();
      await openPlan(page, ctx, lesson);
      const s = await waitSurvey(ctx, phone, after, SURVEY_WAIT);
      L.expect(s.hit, 'no "Was it useful?" survey reached her chat within ' + SURVEY_WAIT / 1000 + ' s of the open (bot: ' + JSON.stringify(decision(ctx, lesson)) + ')');
      const took = Date.now() - t0;
      L.expect(took >= 20000, 'the survey came ' + took + ' ms after the open, not about 30 s later');
      L.expect(s.hit.btns.some((b) => /👍 Yes, useful/.test(b)) && s.hit.btns.some((b) => /👎 Not really/.test(b)), 'the survey\'s buttons are ' + JSON.stringify(s.hit.btns));
      const ids = ((((s.hit.raw || {}).interactive || {}).action || {}).buttons || []).map((b) => b.reply && b.reply.id);
      const yesId = ids.find((i) => /^lp_feedback_yes_/.test(i || ''));
      L.expect(yesId, 'the 👍 button carries no lp_feedback_yes_<plan> id: ' + JSON.stringify(ids));
      const planRow = yesId.replace(/^lp_feedback_yes_/, '');
      // 👍: a 🙏 reaction on the tap, and the answer stored against the plan. A reaction is an API call, not a message:
      // the mock counts it ("signal reaction → <phone>" in mock.log) and never queues it, so the emoji is read from the
      // bot's own send log, tied to this tap by its correlation id.
      const mockLog = () => { try { return require('fs').readFileSync(require('path').join(ctx.runDir, 'mock.log'), 'utf8'); } catch (_) { return ''; } };
      const signalsBefore = (mockLog().match(new RegExp('signal reaction → ' + phone, 'g')) || []).length;
      await base.mock(ctx, 'POST', '/inject', { kind: 'button', from: phone, id: yesId, title: '👍 Yes, useful' });
      let row = '', ack = null;
      const t1 = Date.now();
      while (Date.now() - t1 < 30000) {
        row = String(await ctx.sql("select coalesce(useful::text, '') from lp_feedback where lesson_plan_id = " + L.q(planRow) + " limit 1").catch(() => '')).trim();
        const blocks = botBlocks(ctx);
        const receipt = blocks.find((b) => /LP Feedback: 👍 receipted/.test(b) && b.includes(planRow));
        const corr = receipt && (receipt.match(/correlationId: "([^"]+)"/) || [])[1];
        // a reaction replaces the one before it on the same message: the LAST one this tap sent is what she sees
        const sent = corr && blocks.filter((b) => /Reaction sent successfully/.test(b) && b.includes('"' + corr + '"')).pop();
        if (sent) ack = { emoji: (sent.match(/emoji: "([^"]+)"/) || [])[1], via: (receipt.match(/via: "([^"]+)"/) || [])[1] };
        if (row && ack) break;
        await sleep(1000);
      }
      const signals = (mockLog().match(new RegExp('signal reaction → ' + phone, 'g')) || []).length - signalsBefore;
      L.expect(ack && ack.emoji === '🙏' && ack.via === 'reaction', 'the tap was not answered with a 🙏 reaction: ' + JSON.stringify(ack));
      L.expect(signals >= 1, 'no reaction reached her chat (the mock saw ' + signals + ')');
      L.expect(row === 't' || row === 'true', 'no 👍 stored against the lesson plan (lp_feedback.useful = ' + JSON.stringify(row) + ')');
      const emoji = ack.emoji;
      const opens = await opensOf(ctx, userId, lesson);
      return { opens, surveyAfterMs: took, buttons: s.hit.btns, reaction: emoji, lpFeedback: { lesson_plan_id: planRow, useful: row } };
    }) },

  { id: 'L91', title: 'Opening the same plan in the app a second time asks nothing',
    run: teacherAs('teacher', async (page, ctx) => {
      const lesson = 'grade_4_math_ch1_seg3';
      const phone = PHONE(L.DEMO.teacher), userId = await L.userId(ctx, L.DEMO.teacher);
      const after = await saysHello(ctx, phone);
      const from = botBlocks(ctx).length;
      await openPlan(page, ctx, lesson);
      const first = await waitSurvey(ctx, phone, after, SURVEY_WAIT);
      L.expect(first.hit, 'the first open got no survey (bot: ' + JSON.stringify(decision(ctx, lesson)) + ')');
      // "an hour later": the first open is moved an hour back (past the portal's 5-minute repeat window, lp-activity
      // DEDUPE_MINUTES), so the second open is recorded as a new one and reaches the bot's earlier_open guard
      await ctx.sql("update niete_lp_opens set opened_at = opened_at - interval '61 minutes', created_at = created_at - interval '61 minutes' where user_id = "
        + L.q(userId) + " and plan_ref = " + L.q(lesson));
      const after2 = await lastSeq(ctx, phone);
      await openPlan(page, ctx, lesson);
      await sleep(3000);
      const second = await waitSurvey(ctx, phone, after2, 45000);
      L.expect(!second.hit, 'a second survey arrived for the same plan');
      const asks = botBlocks(ctx).slice(from).filter((x) => /lp\.app_open_survey/.test(x) && x.includes('"' + lesson + '"'));
      L.expect(asks.length === 2, 'the bot was asked about ' + asks.length + ' open(s) of the plan, not 2');
      L.expect(/outcome: "skipped"/.test(asks[1]) && /reason: "earlier_open"/.test(asks[1]), 'the second open was not skipped as an earlier open: ' + asks[1].slice(0, 300));
      return { opens: await opensOf(ctx, userId, lesson), botDecisions: asks.map((x) => ((x.match(/outcome: "([^"]+)"/) || [])[1] || '') + ' ' + ((x.match(/reason: "([^"]+)"/) || [])[1] || '')) };
    }) },

  { id: 'L92', title: 'A plan that was already delivered to me on WhatsApp is not asked about again when I open it in the app',
    run: teacherAs('teacher', async (page, ctx) => {
      const lesson = 'grade_4_math_ch1_seg4';
      const phone = PHONE(L.DEMO.teacher), userId = await L.userId(ctx, L.DEMO.teacher);
      // the WhatsApp delivery the bot writes when it sends a grades 1-5 plan (niete_lp_downloads 'sent')
      await ctx.sql("insert into niete_lp_downloads (user_id, lesson_id, phone, status, grade, subject, chapter_number, segment_index) values ("
        + [L.q(userId), L.q(lesson), L.q(phone), "'sent'", 4, "'math'", 1, 4].join(', ') + ')');
      const after = await saysHello(ctx, phone);
      await openPlan(page, ctx, lesson);
      const d = await decided(ctx, lesson, 1, 20000);
      const s = await waitSurvey(ctx, phone, after, 45000);
      L.expect(!s.hit, 'a survey arrived for a plan already delivered on WhatsApp');
      L.expect(d && d.outcome === 'skipped' && d.reason === 'delivered_on_whatsapp', 'the open was not skipped as delivered on WhatsApp: ' + JSON.stringify(d));
      return { decision: d, opens: await opensOf(ctx, userId, lesson) };
    }) },

  { id: 'L93', title: 'Outside my 24-hour WhatsApp window a plan opened in the app sends nothing, not even a template',
    run: async (page, ctx) => L.withSettings(ctx, SETTINGS, async () => {
      // a teacher who has not written to the bot on this stack: her window is closed
      // the demo seed's teacher Kamran Ali, read from the run's database by name
      const stored = String(await ctx.sql("select phone_number from users where name = 'Kamran Ali' and role = 'teacher' limit 1")).trim();
      L.expect(/^92\d{10}$/.test(stored), 'the demo seed has no teacher Kamran Ali');
      const local = '0' + stored.slice(2);
      L.watch(page);
      await base.open(page, ctx);
      await base.signIn(page, local, base.PASSWORD);
      const home = await base.settledPath(page, '/portal/login');
      L.expect(home !== '/portal/login', 'teacher ' + local + ' could not sign in');
      const phone = PHONE(local), userId = await L.userId(ctx, local);
      const inbound = await ctx.sql("select count(*) from conversations where user_id = " + L.q(userId) + " and created_at > now() - interval '24 hours'").catch(() => '?');
      const lesson = 'grade_4_math_ch1_seg5';
      const after = await lastSeq(ctx, phone);
      await openPlan(page, ctx, lesson);
      const d = await decided(ctx, lesson, 1, 20000);
      await sleep(40000);
      const sent = await chat(ctx, phone, after);
      L.expect(!sent.length, 'her chat got ' + sent.length + ' message(s): ' + JSON.stringify(sent.map((i) => ({ type: i.type, txt: (i.txt || '').slice(0, 60), template: i.template && i.template.name }))));
      L.expect(d && d.outcome === 'skipped' && d.reason === 'window_closed', 'the open was not skipped for a closed window: ' + JSON.stringify(d));
      return { decision: d, messages: 0, inboundLast24h: String(inbound).trim() };
    }) },
];

module.exports = scenarios;
