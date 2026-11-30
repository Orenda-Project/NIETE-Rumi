// teacher-quiz-home-foot — the foot of the teacher's quiz home (/quiz/teacher/<token>): "Open my portal"
// (app_settings quiz_teacher_home_portal_link) and "Try it as a student" (app_settings web_quiz_practice_play). Moved from
// tests/features/whatsapp/niete/training.feature @T709 @T995 (bd-q8wt5e.42): the quiz home is a page the bot serves
// through the portal, so the web stack is where it can be opened. Joined to the generated teacher-home driver by
// .claude/qa/web/gen_page_features.py (EXTRA).
//
// The page is opened with a home token the run's bot would sign (teacher-home.token.js, the run's own bot tree and key),
// with the door it was opened from: 'menu' (WhatsApp: "quiz", then "Open my quiz home") or 'portal' (the portal's card).
// Both switches ride the page's settings read, cached 30 s in the bot, so each change is followed by reloading the page
// until it shows the change.
'use strict';
const fs = require('fs');
const path = require('path');
const base = require('../lib.cjs');
const { DEMO, expect, watch } = base;

const KEYS = ['quiz_teacher_home', 'quiz_teacher_home_portal_link', 'web_quiz_practice_play', 'quiz_student_join', 'portal_teacher_v2', 'portal_coach_v2'];
const SWITCH_WAIT_MS = 50000;
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const e164 = (p) => '92' + p.slice(1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withKeys(ctx, set, body) {
  const prev = {};
  for (const k of KEYS) prev[k] = await ctx.sql('select value::text from app_settings where key = ' + q(k));
  try {
    for (const [k, v] of Object.entries(set)) {
      if (v === null) await ctx.sql('delete from app_settings where key = ' + q(k));
      else await base.setSetting(ctx, k, JSON.stringify(v));
    }
    return await body();
  } finally {
    for (const k of KEYS) {
      if (prev[k]) await base.setSetting(ctx, k, prev[k]);
      else await ctx.sql('delete from app_settings where key = ' + q(k));
    }
  }
}
async function uidOf(ctx, local) {
  const id = String(await ctx.sql('select id from users where phone_number = ' + q(e164(local)))).trim();
  expect(id, 'no demo user ' + local);
  return id;
}
function homeToken(ctx, uid, via, lang) {
  const saved = { k: process.env.INTERNAL_API_KEY, s: process.env.WEB_QUIZ_TOKEN_SECRET };
  try {
    process.env.INTERNAL_API_KEY = ctx.internalKey; delete process.env.WEB_QUIZ_TOKEN_SECRET;
    return require(path.join(ctx.runDir, 'src', 'bot', 'shared', 'services', 'first-touch', 'teacher-home.token.js')).signTeacherHome({ uid, lang: lang || 'en', via });
  } finally {
    if (saved.k === undefined) delete process.env.INTERNAL_API_KEY; else process.env.INTERNAL_API_KEY = saved.k;
    if (saved.s !== undefined) process.env.WEB_QUIZ_TOKEN_SECRET = saved.s;
  }
}
// Open the quiz home and read its foot: { portal: {shown, text, href} | null, tryStudent: {shown, href} }.
async function foot(page, ctx, tok) {
  await page.goto(ctx.baseUrl + '/quiz/teacher/' + encodeURIComponent(tok), { waitUntil: 'domcontentloaded' });
  await page.locator('#th-main[data-ready]').waitFor({ timeout: 30000 });
  return page.evaluate(() => {
    const read = (id) => { const e = document.getElementById(id); return e ? { shown: !e.hidden && getComputedStyle(e).display !== 'none', text: e.innerText.trim(), href: e.getAttribute('href') } : null; };
    return { portal: read('th-portal'), tryStudent: read('th-try') };
  });
}
// Reload until `ok(foot)` holds (the bot's 30 s settings cache), or fail with what it last showed.
async function footUntil(page, ctx, tok, ok, what) {
  const t0 = Date.now(); let f = null;
  while (Date.now() - t0 < SWITCH_WAIT_MS) { f = await foot(page, ctx, tok); if (ok(f)) return f; await sleep(3000); }
  throw new Error(what + ' — after ' + SWITCH_WAIT_MS / 1000 + ' s the foot shows ' + JSON.stringify(f));
}
const botLog = (ctx) => { try { return fs.readFileSync(path.join(ctx.runDir, 'bot.log'), 'utf8').replace(/\x1b\[[0-9;]*m/g, ''); } catch (_) { return ''; } };

const scenarios = [
  { id: 'T709', title: 'The teacher\'s quiz home has a way to the portal Home',
    run: async (page, ctx) => withKeys(ctx, { quiz_teacher_home: true, quiz_teacher_home_portal_link: true, portal_teacher_v2: true, portal_coach_v2: false }, async () => {
      const w = watch(page);
      const uid = await uidOf(ctx, DEMO.teacher);
      // opened from WhatsApp ("quiz", then "Open my quiz home")
      const en = await footUntil(page, ctx, homeToken(ctx, uid, 'menu', 'en'), (f) => f.portal && f.portal.shown, '"Open my portal" never showed');
      expect(en.portal.text === 'Open my portal', 'the foot reads "' + en.portal.text + '"');
      expect(/\/go\/[^/]+$/.test(en.portal.href || ''), 'the link is not the portal\'s signed /go/ link: ' + String(en.portal.href).replace(/\/go\/.+/, '/go/<token>'));
      const ur = await foot(page, ctx, homeToken(ctx, uid, 'menu', 'ur'));
      expect(ur.portal && ur.portal.shown && ur.portal.text === 'اپنا پورٹل کھولیں', 'the Urdu foot reads ' + JSON.stringify(ur.portal && ur.portal.text));
      // the tap, on a phone not signed in to the portal: it opens already signed in as her, on her Home
      const phone = await page.context().browser().newContext({ viewport: { width: 412, height: 915 } });
      let landed, greeting;
      try {
        const p = await phone.newPage();
        await foot(p, ctx, homeToken(ctx, uid, 'menu', 'en'));
        await p.click('#th-portal');
        landed = await base.settledPath(p, '__never__');
        greeting = await p.evaluate(() => [...document.querySelectorAll('h1, h2')].map((h) => h.innerText.trim()).join(' | '));
      } finally { await phone.close(); }
      expect(landed === '/portal/teacher', 'the link settled on ' + landed + ', not her Home');
      expect(/Ayesha/.test(greeting), 'her Home does not greet her: ' + greeting);
      // opened from the portal's own card: no link (the browser's back is the way)
      const fromPortal = await foot(page, ctx, homeToken(ctx, uid, 'portal', 'en'));
      expect(!fromPortal.portal || !fromPortal.portal.shown, 'the quiz home opened from the portal still offers "Open my portal"');
      expect(!w.errors.length && !w.fivexx.length, 'page error or 5xx: ' + JSON.stringify(w));
      return { en: en.portal.text, ur: ur.portal.text, landed, greeting: greeting.slice(0, 80), fromPortal: 'no link' };
    }) },

  { id: 'T995', title: 'With web_quiz_practice_play on, every teacher\'s quiz home offers "Try it as a student"',
    // "Try it as a student" is a practice join (web-quiz-student-join practiceJoinUrl), which is only signed while the join's
    // own switch quiz_student_join is on — for a coach as for a teacher; with it off the link is null once the join's
    // 30 s switch cache is warm. So the join is on here, and only web_quiz_practice_play changes.
    run: async (page, ctx) => withKeys(ctx, { quiz_teacher_home: true, quiz_student_join: true, web_quiz_practice_play: true }, async () => {
      const w = watch(page);
      const teacher = await uidOf(ctx, DEMO.teacher), coach = await uidOf(ctx, DEMO.coach);
      const role = String(await ctx.sql('select role from users where id = ' + q(teacher))).trim();
      expect(role === 'teacher', 'the demo teacher\'s role is ' + role);
      const mark = botLog(ctx).length;
      const on = await footUntil(page, ctx, homeToken(ctx, teacher, 'menu'), (f) => f.tryStudent && f.tryStudent.shown, 'a teacher\'s home never offered "Try it as a student"');
      expect(on.tryStudent.text === 'Try it as a student' && on.tryStudent.href, 'the foot\'s practice link: ' + JSON.stringify(on.tryStudent));
      // the home's open event: whose home it is, coach or teacher, never a name
      await sleep(1000);
      const opens = botLog(ctx).slice(mark).split(/\n(?=\[\d{4}-)/).filter((b) => /teacher_home_open/.test(b));
      expect(opens.length, 'no teacher_home_open event was logged');
      const last = opens[opens.length - 1];
      expect(/role: "teacher"/.test(last), 'the open event does not say teacher: ' + last.slice(0, 400));
      expect(!/Ayesha|Siddiqui/.test(last) && !last.includes(e164(DEMO.teacher)), 'the open event carries a name or a phone');
      // off (absent): a teacher no longer, a coach still
      await ctx.sql("delete from app_settings where key = 'web_quiz_practice_play'");
      const off = await footUntil(page, ctx, homeToken(ctx, teacher, 'menu'), (f) => f.tryStudent && !f.tryStudent.shown, 'with the switch off a teacher is still offered it');
      const coachFoot = await foot(page, ctx, homeToken(ctx, coach, 'menu'));
      expect(coachFoot.tryStudent && coachFoot.tryStudent.shown, 'with the switch off the coach is not offered it');
      const coachOpen = botLog(ctx).slice(mark).split(/\n(?=\[\d{4}-)/).filter((b) => /teacher_home_open/.test(b)).pop() || '';
      expect(/role: "coach"/.test(coachOpen), 'the coach\'s open event does not say coach: ' + coachOpen.slice(0, 300));
      expect(!w.errors.length && !w.fivexx.length, 'page error or 5xx: ' + JSON.stringify(w));
      return { teacherOn: on.tryStudent.shown, teacherOff: off.tryStudent.shown, coachOff: coachFoot.tryStudent.shown, events: ['teacher', 'coach'],
        note: '"the grade-only practice join that writes nothing" is web-quiz-practice-play / its unit test; this checks the link is offered' };
    }) },
];

module.exports = scenarios;
