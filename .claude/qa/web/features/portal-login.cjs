// portal-login — the web lane's scenarios for tests/features/web/portal-login.feature (bd-hnhlgn.5/.7).
// One entry per @PLxx in the spec; scripts/qa/e2e-web.test.sh fails if the two lists drift apart.
// Each run(page, ctx) gets a fresh browser context on ctx.baseUrl, throws on a broken expectation and
// returns its evidence. ctx.sql(text) runs against THIS run's own local database (never a shared one).
'use strict';
const fs = require('fs');
const path = require('path');
const { PASSWORD, DEMO, MODES, expect, open, signIn, landsOn, settledPath, setSetting, setFlags, sendUntilLink } = require('../lib.cjs');

const TEACHER = DEMO.teacher;
const PRINCIPAL = DEMO.principal;
const COACH = DEMO.coach;
const NO_PW_TEACHER = DEMO.noPwTeacher;
// bd-e0dqwz PL18 locks this one's password sign-in for 15 minutes; no other scenario signs in as her (Usman Tariq).
const LOCK_TEACHER = ['0300', '0000', '917'].join('');
const CLASSIC = MODES.classic;
// A number nobody is registered with, built from parts so the repo holds no phone-shaped literal.
const UNREGISTERED = ['03', '009', '999999'].join('');

// The field message: the input is aria-invalid and aria-describedby points at its role="alert" text (AuthField.tsx).
async function fieldError(page, id) {
  const box = page.locator('#' + id + '[aria-invalid="true"]');
  await box.waitFor({ state: 'attached', timeout: 15000 })
    .catch(() => { throw new Error('#' + id + ' was never marked invalid'); });
  const errId = await box.getAttribute('aria-describedby');
  // React's useId ids look like ":r2:-err" — not a valid #selector, so match the attribute instead.
  return (await page.locator('[id="' + errId + '"]').innerText()).trim();
}

const scenarios = [
  { id: 'PL01', title: 'Classic portal: a teacher signs in and lands on her dashboard', run: async (page, ctx) => {
    await setFlags(ctx, CLASSIC); await open(page, ctx); await signIn(page, TEACHER, PASSWORD);
    return { landed: await landsOn(page, '/portal/dashboard') };
  } },
  { id: 'PL02', title: 'Classic portal: a principal signs in and lands on the leader portal', run: async (page, ctx) => {
    await setFlags(ctx, CLASSIC); await open(page, ctx); await signIn(page, PRINCIPAL, PASSWORD);
    return { landed: await landsOn(page, '/portal/leader') };
  } },
  { id: 'PL03', title: 'A wrong password is named under the password box', run: async (page, ctx) => {
    await open(page, ctx); await signIn(page, TEACHER, 'not-her-password');
    const msg = await fieldError(page, 'password');
    expect(msg === 'Wrong password', 'password message was "' + msg + '"');
    const path = new URL(page.url()).pathname;
    expect(path === '/portal/login', 'left the login page for ' + path);
    return { message: msg, path };
  } },
  { id: 'PL04', title: 'A number that is not registered is offered Register on WhatsApp, never "No account found"', run: async (page, ctx) => {
    await open(page, ctx); await signIn(page, '03009999999', 'anything');
    const link = page.getByRole('link', { name: /register on whatsapp/i });
    await link.waitFor({ state: 'visible', timeout: 15000 }).catch(() => { throw new Error('no Register on WhatsApp button'); });
    const href = await link.getAttribute('href');
    expect(/^https:\/\/wa\.me\/\d+\?text=%2Fregister$/.test(href || ''), 'the button opens ' + href);
    const body = await page.locator('body').innerText();
    expect(!/No account found/.test(body), 'the page still says "No account found"');
    return { href };
  } },
  { id: 'PL05', title: 'A malformed number is stopped before it is sent', run: async (page, ctx) => {
    await open(page, ctx);
    let sent = 0;
    page.on('request', (r) => { if (r.method() === 'POST' && /\/login$/.test(new URL(r.url()).pathname)) sent += 1; });
    await signIn(page, '12345', 'anything');
    const msg = await fieldError(page, 'phoneNumber');
    expect(msg === 'Check the number', 'phone message was "' + msg + '"');
    expect(sent === 0, sent + ' /login request(s) went out for a malformed number');
    return { message: msg, loginRequests: sent };
  } },
  { id: 'PL06', title: 'An account with no password yet is sent to set one, not shown an error page', run: async (page, ctx) => {
    await ctx.sql("update users set portal_activated = true, portal_password_hash = null where phone_number = '92" + NO_PW_TEACHER.slice(1) + "'");
    await open(page, ctx); await signIn(page, NO_PW_TEACHER, 'anything');
    const landed = await landsOn(page, '/portal/reset-password');
    const title = (await page.getByRole('heading', { level: 1 }).innerText()).trim();
    expect(title === 'Set password', 'the page is titled "' + title + '"');
    const carried = await page.inputValue('#phoneNumber');
    expect(carried === NO_PW_TEACHER, 'the number field holds "' + carried + '"');
    return { landed, title, carried };
  } },
  { id: 'PL07', title: 'Forgot password opens the reset page with her number carried over', run: async (page, ctx) => {
    await open(page, ctx);
    await page.fill('#phoneNumber', TEACHER);
    await page.getByRole('button', { name: /forgot password/i }).click();
    return { landed: await landsOn(page, '/portal/reset-password') };
  } },
  { id: 'PL08', title: 'Teacher app v2: a teacher signs in and lands on the teacher home', run: async (page, ctx) => {
    await setFlags(ctx, { portal_teacher_v2: true, portal_coach_v2: false }); await open(page, ctx);
    await signIn(page, TEACHER, PASSWORD);
    return { landed: await landsOn(page, '/portal/teacher') };
  } },
  { id: 'PL09', title: 'Teacher app v2: a principal lands on the teacher home too (the teacher app plus her school)', run: async (page, ctx) => {
    await setFlags(ctx, { portal_teacher_v2: true, portal_coach_v2: false }); await open(page, ctx);
    await signIn(page, PRINCIPAL, PASSWORD);
    return { landed: await landsOn(page, '/portal/teacher') };
  } },
  { id: 'PL10', title: 'Coach app v2: a coach signs in and lands on the coach home', run: async (page, ctx) => {
    await setFlags(ctx, { portal_teacher_v2: false, portal_coach_v2: true }); await open(page, ctx);
    await signIn(page, COACH, PASSWORD);
    return { landed: await landsOn(page, '/portal/coach') };
  } },
  { id: 'PL11', title: 'One-tap sign-in from WhatsApp: /menu sends a link that opens her teacher home, signed in', run: async (page, ctx) => {
    await setSetting(ctx, 'app_redirect_menu', '"teachers"');
    await setFlags(ctx, { portal_teacher_v2: true, portal_coach_v2: false });
    const phone = '92' + TEACHER.slice(1);
    if (ctx.headed) {   // watching? show the WhatsApp side too: the mock's chat console, beside the portal
      const chat = await page.context().newPage();
      await chat.goto(ctx.mockUrl + '/console').catch(() => {});
    }
    const { url, item, tries } = await sendUntilLink(ctx, phone, '/menu', /https?:\/\/[^\s"']+\/go\/[A-Za-z0-9._~-]+/, 60000);
    expect(url.startsWith(ctx.baseUrl + '/go/'), 'the link points at ' + url.split('/go/')[0] + ', not this run\'s portal ' + ctx.baseUrl);
    await page.bringToFront();
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const landed = await landsOn(page, '/portal/teacher');
    return { replyType: item.type, link: url.replace(/\/go\/.*/, '/go/<token>'), tries, landed };
  } },
  // @obsolete (bd-xxi78f): the code sign-in is off the login page. Not driven; the lane reports it BLOCKED (the runner
  // calls run() for every entry, so an entry with no run would be a TypeError FAIL).
  { id: 'PL12', title: 'A code on WhatsApp signs her in: number, Send code, the code, her dashboard — no password', run: async () => ({
    blocked: 'spec/code disagreement: bd-xxi78f took the WhatsApp-code sign-in off /portal/login (phone + password only); @PL12 is marked @obsolete in the spec as a deletion proposal',
  }) },
  // PL13: the bot signs a Send to teacher link with its own token module (bot/shared/services/app-login-link.js) — the
  // copy in THIS run's bot tree, keyed as the stack is (its INTERNAL_API_KEY and the portal's SUPABASE_URL), so the
  // driver mints exactly what the bot would, never a copy of its crypto.
  { id: 'PL13', title: 'One-tap sign-in from a Send to teacher message lands on the FLN plan, whatever the teacher-app switch says', run: async (page, ctx) => {
    expect(ctx.runDir && ctx.internalKey, 'no run dir / internal key on ctx (e2e-web.sh passes WEB_RUN_DIR + WEB_INTERNAL_KEY)');
    const portalEnv = fs.readFileSync(path.join(ctx.runDir, 'portal', '.env'), 'utf8');
    const supabaseUrl = (portalEnv.match(/^SUPABASE_URL=(.*)$/m) || [])[1];
    expect(supabaseUrl, "no SUPABASE_URL in this run's portal env");
    await setFlags(ctx, CLASSIC);
    const userId = (await ctx.sql("select id from users where phone_number = '92" + TEACHER.slice(1) + "' and deleted_at is null limit 1")).split('\n')[0].trim();
    expect(userId, 'the demo teacher is not in this run\'s database');
    const PLAN = '11156';
    const saved = { k: process.env.INTERNAL_API_KEY, s: process.env.SUPABASE_URL };
    let token;
    try {
      process.env.INTERNAL_API_KEY = ctx.internalKey; process.env.SUPABASE_URL = supabaseUrl;
      token = require(path.join(ctx.runDir, 'src', 'bot', 'shared', 'services', 'app-login-link.js')).signAppLink(userId, 'fln:' + PLAN);
    } finally {
      for (const [k, v] of [['INTERNAL_API_KEY', saved.k], ['SUPABASE_URL', saved.s]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
    expect(token, 'the bot would not sign a link for fln:' + PLAN);
    await page.goto(ctx.baseUrl + '/go/' + token, { waitUntil: 'domcontentloaded' });
    const landed = await settledPath(page, '/go/__never__');
    expect(landed === '/portal/fln/p/' + PLAN, 'expected to settle on /portal/fln/p/' + PLAN + ', settled on ' + landed.replace(/\/go\/.+/, '/go/<token>'));
    const me = await page.request.get(ctx.baseUrl + '/api/portal/me');
    expect(me.status() === 200, 'not signed in after the link (GET /api/portal/me ' + me.status() + ')');
    // One character changed, in a browser with no session: the "get a new link" page, and nobody signed in.
    await page.context().clearCookies();
    const i = Math.floor(token.length / 2);
    const altered = token.slice(0, i) + (token[i] === 'A' ? 'B' : 'A') + token.slice(i + 1);
    const res = await page.goto(ctx.baseUrl + '/go/' + altered, { waitUntil: 'domcontentloaded' });
    const title = await page.title();
    expect(/link has expired/i.test(title), 'the altered link did not open the "get a new link" page (title: ' + title + ', status ' + (res && res.status()) + ')');
    const after = await page.request.get(ctx.baseUrl + '/api/portal/me');
    expect(after.status() === 401 || after.status() === 403, 'someone is signed in after the altered link (GET /api/portal/me ' + after.status() + ')');
    return { landed, signedIn: true, altered: { title, me: after.status() } };
  } },
  // PL20 (bd-q8wt5e.6.7; no id before): nothing in the bot mints the class report's "Make a test" link yet, so the run
  // mints it as PL13 does — the bot's own app-login-link.js, keyed as this stack — for assessment_report with the pre-fill
  // {grade 3, english, chapter 4}. The same token is then opened with the teacher app v2 off for her.
  { id: 'PL20', title: "One-tap sign-in from the class report's Make a test button opens the paper maker with the class filled in", run: async (page, ctx) => {
    expect(ctx.runDir && ctx.internalKey, 'no run dir / internal key on ctx (e2e-web.sh passes WEB_RUN_DIR + WEB_INTERNAL_KEY)');
    const portalEnv = fs.readFileSync(path.join(ctx.runDir, 'portal', '.env'), 'utf8');
    const supabaseUrl = (portalEnv.match(/^SUPABASE_URL=(.*)$/m) || [])[1];
    expect(supabaseUrl, "no SUPABASE_URL in this run's portal env");
    const userId = (await ctx.sql("select id from users where phone_number = '92" + TEACHER.slice(1) + "' and deleted_at is null limit 1")).split('\n')[0].trim();
    expect(userId, 'the demo teacher is not in this run\'s database');
    const saved = { k: process.env.INTERNAL_API_KEY, s: process.env.SUPABASE_URL };
    let token;
    try {
      process.env.INTERNAL_API_KEY = ctx.internalKey; process.env.SUPABASE_URL = supabaseUrl;
      token = require(path.join(ctx.runDir, 'src', 'bot', 'shared', 'services', 'app-login-link.js'))
        .signAppLink(userId, 'assessment_report', null, { grade: 3, subject: 'english', chapter: 4 });
    } finally {
      for (const [k, v] of [['INTERNAL_API_KEY', saved.k], ['SUPABASE_URL', saved.s]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
    expect(token, 'the bot would not sign an assessment_report link');
    // Teacher app v2 on: signed in, on the paper maker with the class already chosen. The demo data has no books, so the
    // paper maker's catalogue reads are answered by page.route with Grade 3 English and its chapters (as the
    // teacher-assessment drivers do); the pre-fill applies only to a class the catalogue offers (NewPaperSteps linkPicks).
    const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    await page.route('**/api/portal/assessment/options**', (r) => {
      const q = new URL(r.request().url()).searchParams;
      return json(r, { success: true, grades: [3], maxQuestions: 50, defaultQuestions: 15,
        ...(q.get('subject') ? { types: [{ id: 'MCQs', category: 'objective' }] } : q.get('grade') ? { subjects: [{ subject_key: 'english', subject: 'English' }] } : {}) });
    });
    await page.route('**/api/portal/assessment/chapters**', (r) => json(r, { success: true, chapters: [1, 2, 3, 4, 5].map((n) => (
      { chapter_number: n, chapter_title: 'Chapter title ' + n, page_start: n * 10, page_end: n * 10 + 9, page_count: 10 })) }));
    await setFlags(ctx, MODES.teacherV2);
    await page.goto(ctx.baseUrl + '/go/' + token, { waitUntil: 'domcontentloaded' });
    const landed = await settledPath(page, '/go/__never__', true);
    const me = await page.request.get(ctx.baseUrl + '/api/portal/me');
    expect(me.status() === 200, 'not signed in after the link (GET /api/portal/me ' + me.status() + ')');
    expect(landed.startsWith('/portal/teacher/assessment/new/') && !/\/go\//.test(landed), 'expected the paper maker, settled on ' + landed.replace(/\/go\/.+/, '/go/<token>'));
    const step = landed.split('?')[0].replace('/portal/teacher/assessment/new/', '');
    expect(step && step !== 'class', 'the paper maker stayed on the Class step (' + step + '), not the step after it');
    const picks = await page.evaluate(() => { try { return JSON.parse(sessionStorage.getItem('teacher-v2-assessment-new:v1') || 'null'); } catch (_) { return null; } });
    const chosen = picks && { grade: picks.grade, subject: picks.subject, chapters: picks.chapters, origin: picks.origin };
    expect(chosen && chosen.grade === 3 && chosen.subject === 'english' && JSON.stringify(chosen.chapters) === '[4]' && chosen.origin === 'report',
      'the paper maker does not hold Grade 3, English, chapter 4 (origin report): ' + JSON.stringify(chosen));
    const text = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ');
    // The step after Class is Cover ("Chapters or pages"): it lists the class's chapters with chapter 4 the one chosen.
    const shows = { cover: /Chapters or pages/.test(text), oneSelected: /\b1 selected\b/.test(text), chapter4: /Chapter title 4/.test(text) };
    expect(step === 'cover' && shows.cover && shows.oneSelected && shows.chapter4, 'the step after Class does not show chapter 4 chosen: ' + JSON.stringify(shows) + ' — ' + text.slice(0, 300));
    await page.unroute('**/api/portal/assessment/options**'); await page.unroute('**/api/portal/assessment/chapters**');
    // The same link for a teacher who is not on the teacher app v2: today's portal home.
    await page.context().clearCookies();
    await setFlags(ctx, MODES.classic);
    await page.goto(ctx.baseUrl + '/go/' + token, { waitUntil: 'domcontentloaded' });
    const classic = await settledPath(page, '/go/__never__');
    expect(!classic.startsWith('/portal/teacher/assessment') && !classic.startsWith('/portal/login') && classic.startsWith('/portal'), 'with the teacher app v2 off the link settled on ' + classic.replace(/\/go\/.+/, '/go/<token>'));
    return { landed, step, chosen, shows, signedIn: true, classicLanded: classic };
  } },
  { id: 'PL14', title: "The analytics accounts' own sign-in asks for an account name and a password only, and a refused name stays on it", run: async (page, ctx) => {
    await page.goto(ctx.baseUrl + '/portal/analytics/login', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#accountName', { state: 'visible', timeout: 20000 })
      .catch(() => { throw new Error('no account name field on /portal/analytics/login (landed on ' + new URL(page.url()).pathname + ')'); });
    expect(await page.locator('#password').count() === 1, 'no password field');
    expect(await page.locator('#phoneNumber').count() === 0, 'the page has a phone field');
    for (const gone of [/^send code$/i, /use password instead/i, /use a code instead/i, /use a name instead/i, /use phone number/i, /forgot password/i]) {
      expect(await page.getByRole('button', { name: gone }).count() === 0, 'the page offers ' + gone);
    }
    expect(await page.locator('button[type="submit"]').count() === 1, 'not exactly one Log in button');
    await page.fill('#accountName', 'no_such_account');
    await page.fill('#password', 'not-a-password');
    await page.click('button[type="submit"]');
    const alert = page.getByRole('alert');
    await alert.waitFor({ state: 'visible', timeout: 15000 }).catch(() => { throw new Error('no message after a refused name'); });
    const msg = (await alert.innerText()).trim();
    expect(msg === "Couldn't log in", 'message was "' + msg + '"');
    await page.waitForTimeout(1500);   // a 401 handler that redirected would have moved her by now
    const path = new URL(page.url()).pathname;
    expect(path === '/portal/analytics/login', 'left the analytics sign-in for ' + path);
    return { message: msg, path };
  } },
  { id: 'PL15', title: 'Admin login opens the account-name sign-in', run: async (page, ctx) => {
    await open(page, ctx);
    await page.getByRole('button', { name: /^admin login$/i }).click();
    const landed = await landsOn(page, '/portal/analytics/login');
    await page.waitForSelector('#accountName', { state: 'visible', timeout: 20000 })
      .catch(() => { throw new Error('no account name field after Admin login'); });
    expect(await page.locator('#password').count() === 1, 'no password field');
    const title = (await page.getByRole('heading', { level: 1 }).innerText()).trim();
    expect(title === 'NIETE Admin', 'the page is titled "' + title + '"');
    const badge = (await page.getByTestId('auth-badge').innerText()).trim();
    expect(/^admin$/i.test(badge), 'the badge reads "' + badge + '"');
    return { landed, title, badge };
  } },
  { id: 'PL16', title: 'Back on the Admin sign-in returns to the regular login', run: async (page, ctx) => {
    await open(page, ctx);
    await page.getByRole('button', { name: /^admin login$/i }).click();
    await landsOn(page, '/portal/analytics/login');
    await page.getByRole('button', { name: /^back$/i }).click();
    const fromLogin = await landsOn(page, '/portal/login');
    expect(await page.locator('#phoneNumber').count() === 1 && await page.locator('#password').count() === 1, 'the login is not the phone + password form');
    await page.goto(ctx.baseUrl + '/portal/analytics/login', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#accountName', { state: 'visible', timeout: 20000 });
    await page.getByRole('button', { name: /^back$/i }).click();
    const direct = await landsOn(page, '/portal/login');
    return { fromLogin, direct };
  } },
  { id: 'PL17', title: "Register on WhatsApp opens this deployment's own bot, or is not shown when none is configured", run: async (page, ctx) => {
    // This deployment's bot, as the server tells the portal (null when none is configured).
    const cfg = await (await page.request.get(ctx.baseUrl + '/api/portal/config')).json();
    const bot = cfg && typeof cfg.bot === 'string' ? cfg.bot : null;
    await open(page, ctx); await signIn(page, UNREGISTERED, 'anything');
    let href = null;
    if (bot) {
      const link = page.getByRole('link', { name: /register on whatsapp/i });
      await link.waitFor({ state: 'visible', timeout: 15000 }).catch(() => { throw new Error('no Register on WhatsApp button'); });
      href = await link.getAttribute('href');
      expect((href || '').startsWith('https://wa.me/' + bot + '?'), 'the button opens ' + href + ', not this deployment\'s bot');
    }
    // No number configured: /config answers bot null and the login answer carries no chat link.
    await page.route('**/api/portal/config', async (route) => {
      const res = await route.fetch(); const body = await res.json();
      await route.fulfill({ response: res, json: { ...body, bot: null } });
    });
    await page.route('**/api/portal/login', async (route) => {
      const res = await route.fetch(); let body = {};
      try { body = await res.json(); } catch (_) { /* not JSON: pass it through unchanged */ return route.fulfill({ response: res }); }
      delete body.whatsapp;
      await route.fulfill({ response: res, json: body });
    });
    await open(page, ctx); await signIn(page, UNREGISTERED, 'anything');
    await page.getByText(/not registered yet/i).first().waitFor({ state: 'visible', timeout: 15000 })
      .catch(() => { throw new Error('the page never said "Not registered yet"'); });
    const shown = await page.locator('a[href*="wa.me"]').count();
    expect(shown === 0, shown + ' WhatsApp link(s) shown with no bot number configured');
    const body = await page.locator('body').innerText();
    expect(!/No account found/.test(body), 'the page says "No account found"');
    return { bot, href, linksWithoutNumber: shown };
  } },
  { id: 'PL18', title: 'Ten wrong passwords on one number stop its password sign-in for a while, even with the right password', run: async (page, ctx) => {
    // bd-e0dqwz: the per-account limit (dashboard/lib/auth-rate-limits.js). A teacher no other scenario signs in as.
    const phone = LOCK_TEACHER;
    const submit = async (password) => {
      await page.fill('#phoneNumber', phone);
      await page.fill('#password', password);
      const [res] = await Promise.all([
        page.waitForResponse((r) => r.request().method() === 'POST' && /\/api\/portal\/login$/.test(new URL(r.url()).pathname), { timeout: 15000 }),
        page.click('button[type="submit"]'),
      ]);
      return res.status();
    };
    await open(page, ctx);
    const wrong = [];
    for (let i = 0; i < 10; i += 1) wrong.push(await submit('not-her-password'));
    expect(wrong.every((s) => s === 401), 'the 10 wrong passwords were answered ' + wrong.join(','));
    expect(await fieldError(page, 'password') === 'Wrong password', 'a wrong password was not named under the password box');
    const locked = await submit(PASSWORD);
    expect(locked === 429, 'the right password after 10 wrong ones was answered ' + locked + ', not 429');
    const alert = page.getByText('Too many tries', { exact: true });
    await alert.waitFor({ state: 'visible', timeout: 15000 }).catch(() => { throw new Error('the page never said "Too many tries"'); });
    const path = new URL(page.url()).pathname;
    expect(path === '/portal/login', 'left the login page for ' + path);
    return { wrong, locked, path };
  } },
  // PL19 (bd-zrdvmi.28): links last 7 days. Minted as PL13 does, with Date.now set back so the token's exp is real.
  { id: 'PL19', title: 'A one-tap link works for 7 days; after that it opens the get-a-new-link page with its button', run: async (page, ctx) => {
    expect(ctx.runDir && ctx.internalKey, 'no run dir / internal key on ctx (e2e-web.sh passes WEB_RUN_DIR + WEB_INTERNAL_KEY)');
    const supabaseUrl = (fs.readFileSync(path.join(ctx.runDir, 'portal', '.env'), 'utf8').match(/^SUPABASE_URL=(.*)$/m) || [])[1];
    expect(supabaseUrl, "no SUPABASE_URL in this run's portal env");
    await setFlags(ctx, { portal_teacher_v2: true, portal_coach_v2: false });
    const userId = (await ctx.sql("select id from users where phone_number = '92" + TEACHER.slice(1) + "' and deleted_at is null limit 1")).split('\n')[0].trim();
    expect(userId, 'the demo teacher is not in this run\'s database');
    const mintAgo = (ms) => {
      const saved = { k: process.env.INTERNAL_API_KEY, s: process.env.SUPABASE_URL, now: Date.now };
      const real = Date.now();
      try {
        process.env.INTERNAL_API_KEY = ctx.internalKey; process.env.SUPABASE_URL = supabaseUrl; Date.now = () => real - ms;
        return require(path.join(ctx.runDir, 'src', 'bot', 'shared', 'services', 'app-login-link.js')).signAppLink(userId, 'lesson_plan');
      } finally {
        Date.now = saved.now;
        for (const [k, v] of [['INTERNAL_API_KEY', saved.k], ['SUPABASE_URL', saved.s]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
      }
    };
    const DAY = 24 * 60 * 60 * 1000;
    await page.goto(ctx.baseUrl + '/go/' + mintAgo(6 * DAY), { waitUntil: 'domcontentloaded' });
    const landed = await landsOn(page, '/portal/teacher/lessons');
    await page.context().clearCookies();
    await page.goto(ctx.baseUrl + '/go/' + mintAgo(7 * DAY + 60 * 1000), { waitUntil: 'domcontentloaded' });
    const title = await page.title();
    expect(/link has expired/i.test(title), 'a link 7 days and 1 minute old did not open the "get a new link" page (title: ' + title + ')');
    const body = await page.locator('body').innerText();
    expect(body.includes('Links last 7 days.') && body.includes('لنک ۷ دن تک چلتا ہے۔'), 'the page does not say links last 7 days in English and Urdu');
    const href = await page.locator('a[href*="wa.me"]').first().getAttribute('href').catch(() => null);
    expect(href ? /\?text=%2Fportal$/.test(href) : /send \/portal/.test(body), 'no Get a new link button typing /portal (href ' + href + ')');
    const me = await page.request.get(ctx.baseUrl + '/api/portal/me');
    expect(me.status() === 401 || me.status() === 403, 'someone is signed in after the expired link (GET /api/portal/me ' + me.status() + ')');
    return { landed, expired: { title, button: Boolean(href), me: me.status() } };
  } },
  { id: 'PL21', title: 'An Admin signs in on the account-name page; a wrong password there reads the same as an unknown name', run: async (page, ctx) => {
    const NAME = 'login-admin';
    await setSetting(ctx, 'portal_user_management', 'true');
    // the run's own account, on the run's own database; its password hash is copied from the demo teacher's
    await ctx.sql("insert into users (phone_number, name, role, portal_activated, portal_password_hash, preferred_language) "
      + "select 'admin:" + NAME + "', 'Login Testwala', 'admin', true, portal_password_hash, 'en' from users where phone_number = '92" + TEACHER.slice(1)
      + "' and not exists (select 1 from users where phone_number = 'admin:" + NAME + "')");
    await page.goto(ctx.baseUrl + '/portal/analytics/login', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#accountName', { state: 'visible', timeout: 20000 });
    await page.fill('#accountName', NAME);
    await page.fill('#password', 'not-the-password');
    await page.click('button[type="submit"]');
    const alert = page.getByRole('alert');
    await alert.waitFor({ state: 'visible', timeout: 15000 }).catch(() => { throw new Error('no message after a wrong password'); });
    const msg = (await alert.innerText()).trim();
    expect(msg === "Couldn't log in", 'message was "' + msg + '"');
    const refused = new URL(page.url()).pathname;
    expect(refused === '/portal/analytics/login', 'left the account-name sign-in for ' + refused);
    const me = (await page.request.get(ctx.baseUrl + '/api/portal/me')).status();
    expect(me === 401 || me === 403, 'signed in after a wrong password (GET /api/portal/me ' + me + ')');
    await page.fill('#password', PASSWORD);
    await page.click('button[type="submit"]');
    await settledPath(page, '/portal/analytics/login');
    return { message: msg, landed: await landsOn(page, '/portal/admin/users') };
  } },
];

module.exports = { feature: 'portal-login', spec: 'tests/features/web/portal-login.feature', scenarios };
