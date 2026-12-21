// @mock-lane — R24–R29 only ("Is this you?", registration-itu.cjs: a NEW number per scenario). R01–R23 stay on the chrome lane: the bot caches the shared driver's registration at stack start and the stack is shared across features, so R01/R03/R06 would see the cached 'registered' state; on the mock lane they record DEFERRED.
/* registration.feature — @e2e scenarios across the v5 Flow's five screens (bd-x7aprz.2) and the front door (R14–R19), one process.
 * Precondition: the driver must be UNREGISTERED (no name, registration flags clear — the bot's
 * isRegistered() gate) so /register opens the Flow. users.name is the only name column.
 * Scenario order is deliberate — it walks the Flow once and harvests several scenarios per pass. */
const V = (c, ev) => [c ? 'PASS' : 'FAIL', ev];
// The v5 school step searches the schools table. Sandbox carries IMSG (I-VIII) G-7/3-2 at EMIS 215 (a real,
// non-test row); the option title drops the level bracket (registration-endpoint.js schoolOption).
const SEARCH_EMIS = '215';
const SEARCH_HIT = /G-7\/3-2/;
const SEARCH_TITLE = 'IMSG G-7/3-2';

// The welcome card in either language: a never-seen number (the mock lane's fresh tester) starts in the tenant's default
// language, Urdu, where the shared chrome-lane driver keeps her English choice (bd-kbo9h0.19).
const WELCOME = /Welcome|خوش آمدید/i;
const CTA = 'Get started|شروع کریں';

async function runChromeLane({ api, rec, sleep, want, home = null }) {
  const t = () => Date.now();
  let s, r;
  await api.resetFlow();          // a Flow remembers its screen across opens

  // R01 — /register opens the Flow
  s = t();
  r = await api.sendWait('/register');
  rec('R01', '/register opens the registration Flow',
      ...V(WELCOME.test(r.txt) && r.btns.some(b => new RegExp(CTA, 'i').test(b)),
           { head: (r.txt || '').split('\n')[0], btns: r.btns, botWaitMs: r.waitedMs }), t() - s);

  if (want('R06')) {
    // R06 — case-insensitive
    s = t();
    r = await api.sendWait('/REGISTER');
    rec('R06', '/register is case-insensitive',
        ...V(WELCOME.test(r.txt) || /already registered/i.test(r.txt),
             { head: (r.txt || '').split('\n')[0], botWaitMs: r.waitedMs }), t() - s);
  }

  // R12 searches for a school: `schools` is not a seed table, so on the run's own database the driver seeds the
  // one row the search must find and purges it at the end (niete_registration_db.py seed-school, bd-v4mdcv).
  const seedSchool = api.caps && api.caps.method === 'mock';
  if (seedSchool && want('R12')) { try { api.db('seed-school'); } catch (_) {} }
  if (want('R02', 'R09', 'R07', 'R12', 'R03', 'R11', 'R05', 'R08')) {
    // ---- v5 (bd-x7aprz.2): open the Flow once and harvest R02 / R09 / R07 / R11 / R12 / R03 / R05 ----
    // Screens: name + language → role (Teacher/Principal) + school search → pick a school → grades +
    // subjects → done. The first screen is static and bilingual ("Name / نام", "Language / زبان").
    s = t();
    const op = await api.openFlow(CTA);
    let first = op.ok ? await api.flowProbe() : { text: '' };
    const onFirst = (txt) => /Name/i.test(txt) && /Language|زبان/i.test(txt);
    if (op.ok && !onFirst(first.text)) {      // resumed mid-journey — restart it
      await api.resetFlow();
      await api.sendWait('/register');
      const op2 = await api.openFlow(CTA);
      if (op2.ok) first = await api.flowProbe();
    }
    rec('R02', 'The registration Flow first screen asks for a name and a language',
        ...V(op.ok && onFirst(first.text) && !/Country/i.test(first.text),
             { opened: op.ok, screen: first.text.slice(0, 130), err: op.err }), t() - s);
    if (!op.ok) { rec('R09', 'required fields', 'BLOCKED', { reason: 'Flow did not open' });
                  return; }
    // R09 — Next disabled with the name empty (the language is pre-selected, so name is the one gate)
    s = t();
    const nx = await api.flowState('^Next');
    const nameEmptyDisabled = nx.found && nx.disabled;
    rec('R09', 'A required field on the personal-info screen must be provided',
        ...V(nameEmptyDisabled, { nameEmptyDisabled,
             note: 'enforced by a disabled submit, so no inline "required" message is reachable' }), t() - s);

    // R07 — the second screen: role (Teacher or Principal ONLY) + the school search
    s = t();
    await api.flowType('Mahnoor');
    await api.flowClick('English', { exact: true, settleMs: 300 });   // the assertions below read English
    await api.flowClick('Next / آگے', { exact: true, settleMs: 2000 });
    let p = await api.flowProbe();
    const r07 = {
      role: /Your role/i.test(p.text), principal: /Principal/i.test(p.text),
      noLeaderRoles: !/\bCoach\b|\bAEO\b/i.test(p.text), search: /School name or EMIS/i.test(p.text),
    };
    rec('R07', 'The second screen asks the role (Teacher or Principal only) and searches for a school',
        ...V(Object.values(r07).every(Boolean), { ...r07, screen: p.text.slice(0, 140) }), t() - s);

    // R11 (picked here, checked after completion) — Principal
    await api.flowClick('Principal / Head Teacher', { exact: true, settleMs: 300 });

    // R12 — the search: an EMIS code finds its school, and "My school isn't here" is always offered
    s = t();
    await api.flowType(SEARCH_EMIS);
    await api.flowClick('Search', { exact: true, settleMs: 2500 });
    p = await api.flowProbe();
    const found = SEARCH_HIT.test(p.text);
    const wayOut = /My school isn.t here/i.test(p.text);
    rec('R12', 'A school search finds the school, with a "My school isn\'t here" way out',
        ...V(found && wayOut, { searched: SEARCH_EMIS, found, wayOut, screen: p.text.slice(0, 160) }), t() - s);
    await api.flowClick(found ? SEARCH_TITLE : 'My school isn’t here', { exact: false, settleMs: 300 });
    await api.flowClick('Next', { exact: true, settleMs: 2000 });

    // grades + subjects, then Finish
    s = t();
    await api.flowClick('Grade 2', { exact: true, settleMs: 300 });
    await api.flowClick('Urdu', { exact: true, settleMs: 300 });
    const fin = await api.flowState('^Finish$');
    rec('R13-pre', 'Finish is enabled on the grades and subjects screen',
        ...V(fin.found && !fin.disabled, { submit: fin }), t() - s);
    if (!(fin.found && !fin.disabled)) {
      for (const [id, nm] of [['R03', 'Completing the Flow registers the teacher'],
                              ['R05', 'completion greeting names the teacher'],
                              ['R08', 'already-registered teacher is not re-onboarded']])
        rec(id, nm, 'BLOCKED', { reason: 'Finish never enabled — see R13-pre' }, 0);
      return;
    }

    // R03 / R05 — complete and read the greeting
    s = t();
    await api.flowClick('Finish', { exact: true, settleMs: 2500 });
    await api.flowClick('Done', { exact: true, settleMs: 1500 });
    api.closeFlow();
    // Poll the replies for the registration confirmation. Mock-capable: api.fresh() reads the mock
    // outbox on the mock lane and the WhatsApp Web transcript on chrome — the same helper lesson-plan
    // uses on both lanes.
    const GREET = /registering|شکریہ|all set|portal/i;
    const gt0 = Date.now();
    const g = { ok: false, waitedMs: 0, txt: '', btns: [] };
    while (Date.now() - gt0 < 90000) {
      for (const rr of await api.fresh()) {
        const txt = rr.txt || '';
        if (txt) { g.txt = txt; g.btns = rr.btns || []; }
        if (GREET.test(txt)) { g.ok = true; g.txt = txt; g.btns = rr.btns || []; break; }
      }
      if (g.ok) break;
      await sleep(700);
    }
    g.waitedMs = Date.now() - gt0;
    // The welcome is ONE cta_url message whose button opens the portal through the signed /go link
    // (flow-response.handler.js sendRegistrationWelcome). The 7-day /portal/setup/ link is gone.
    const portalButton = (g.btns || []).some((b) => /Open portal|پورٹل کھولیں/.test(String(b)))
      || /\/go\//.test(g.txt || '');
    const nameInGreeting = /Mahnoor/.test(g.txt || '');
    rec('R03', 'Completing the Flow registers the teacher', ...V(g.ok && portalButton,
        { greeting: (g.txt || '').slice(0, 150), portalButton, btns: g.btns,
          namePresent: nameInGreeting, botWaitMs: g.waitedMs }), t() - s);
    // R11 — did the selected role persist? (Coach and AEO are never offered — R07)
    s = t();
    const look = api.db('lookup');
    const roleLine = ((look.user || '').split('\n').find(l => l.includes('"role"'))) || '';
    const fnAfter  = ((look.user || '').split('\n').find(l => l.includes('"name"'))) || '';
    // "" is as unpersisted as null — the bot's gate (isRegistered) reads a non-empty `name`.
    const fnValue = (fnAfter.match(/"name":\s*"?([^",]*)"?/) || [,''])[1].trim();
    const namePersisted = !!fnValue && fnValue !== 'null';
    const rolePersisted = /principal/i.test(roleLine);
    rec('R11', 'The registration Flow persists the selected role',
        rolePersisted ? 'PASS' : 'FAIL',
        { picked: 'Principal / Head Teacher', dbRole: roleLine.trim() || '(not found)' }, t() - s);

    rec('R05', 'The completion greeting names the teacher, in the language she chose',
        nameInGreeting ? 'PASS' : 'FAIL',
        { nameInGreeting, note: nameInGreeting ? 'name present' : 'name dropped — F-REG1 regressed' }, 0);

    // R08 — already registered short-circuits
    s = t();
    if (!namePersisted) {
      rec('R08', 'An already-registered teacher is not re-onboarded', 'BLOCKED',
          { reason: 'the already-registered gate reads users.name, and no name was persisted by the completed Flow (same root defect as R05/R11) — so this path is unreachable on this build',
            dbName: fnAfter.trim() }, 0);
    } else {
      r = await api.sendWait('/register');
      // Since 2026-10-16 a registered teacher gets the Flow to UPDATE her details, never "already registered".
      rec('R08', 'An already-registered teacher gets the Flow to update her details',
          ...V(/Update your details|تفصیلات درست کریں/i.test(r.txt) && !/already registered/i.test(r.txt),
               { reply: (r.txt || '').slice(0, 110), btns: r.btns, botWaitMs: r.waitedMs }), t() - s);
    }
  }

  if (want('R13')) {
    // R13 — "My school isn't here": she can finish, and the pass writes no school. Needs an
    // unregistered account again, so it runs on its own after the main pass.
    s = t();
    api.db('unregister');
    const before = api.db('lookup');
    const schoolBefore = ((before.user || '').split('\n').find(l => l.includes('"school_id"'))) || '';
    await api.resetFlow();
    await api.sendWait('/register');
    const o13 = await api.openFlow(CTA);
    if (o13.ok) {
      await api.flowType('Mahnoor');
      await api.flowClick('Next / آگے', { exact: true, settleMs: 2000 });
      await api.flowType('zzqx no such school');
      await api.flowClick('Search', { exact: true, settleMs: 2500 });
      const pick = await api.flowProbe();
      const onlyWayOut = /My school isn.t here/i.test(pick.text);
      await api.flowClick('My school isn’t here', { exact: false, settleMs: 300 });
      await api.flowClick('Next', { exact: true, settleMs: 2000 });
      await api.flowClick('Finish', { exact: true, settleMs: 2500 });
      await api.flowClick('Done', { exact: true, settleMs: 1500 });
      api.closeFlow();
      const after = api.db('lookup');
      const schoolAfter = ((after.user || '').split('\n').find(l => l.includes('"school_id"'))) || '';
      const regLine = ((after.user || '').split('\n').find(l => l.includes('"registration_completed"'))) || '';
      const completed = /true/.test(regLine);
      rec('R13', 'A teacher whose school is not listed can finish without one',
          (onlyWayOut && completed && schoolAfter === schoolBefore) ? 'PASS' : 'FAIL',
          { onlyWayOut, completed, schoolBefore: schoolBefore.trim(), schoolAfter: schoolAfter.trim() }, t() - s);
    } else {
      rec('R13', 'A teacher whose school is not listed can finish without one', 'BLOCKED', { reason: 'Flow did not open' }, t() - s);
    }
  }

  // ---- the front door (2026-10-16): every way of asking, /portal, school features ----
  const REG_FLOW = (x) => /Welcome to NIETE|خوش آمدید|Update your details|تفصیلات درست کریں|First, your school|پہلے آپ کا اسکول/i.test(x.txt || '');
  if (want('R14')) {
    s = t();
    const asked = ['Register', 'Register me', 'i need to register', '/registered', '/ register', 'Type/register', 'رجسٹر'];
    const got = [];
    for (const msg of asked) {
      api.db('unregister');
      await api.resetFlow();
      const x = await api.sendWait(msg);
      got.push({ msg, flow: REG_FLOW(x), oldGuide: /ask for your name|نام پوچھوں گی/i.test(x.txt || '') });
    }
    rec('R14', 'Every way of asking to register opens the registration Flow',
        ...V(got.every((g) => g.flow && !g.oldGuide), { got }), t() - s);
  }
  if (want('R15') && !home) {
    // R15 asks whether these words are read as a request to REGISTER (registration-intent.js). On the mock lane it runs
    // as the shared driver — registered, with a school — because an unregistered number saying "attendance register"
    // reaches attendance, which asks her school first (registration-invite reason school_feature, R18/R21): a correct
    // school gate, not the intent this scenario is about (run 20261203-093440, bot.log). On chrome it is the driver.
    s = t();
    const said = ['attendance register', 'Mera registration number kia hai'];
    const got = [];
    const who = home || api;
    await who.resetFlow();
    for (const msg of said) {
      const x = await who.sendWait(msg);
      got.push({ msg, flow: REG_FLOW(x), head: (x.txt || '').split('\n')[0].slice(0, 60) });
    }
    rec('R15', 'Talking about a register is not a registration request',
        ...V(got.every((g) => !g.flow), { got, as: home ? 'the shared driver (registered, with a school)' : 'the driver' }), t() - s);
  }
  if (want('R16') && !home) {
    rec('R16', "A new person's first message is answered first, then the Flow is offered once", 'DEFERRED',
        { reason: 'needs a number that has never been offered the form (users.registration_started_at is NULL) — the driver account is stamped after its first offer and api.db has no action that clears the stamp; the ordering and once-only rules are covered by tests/registration/front-door-invite.test.js and registration-invite.service.test.js' }, 0);
  }
  if (want('R17')) {
    s = t();
    api.db('unregister');
    await api.resetFlow();
    r = await api.sendWait('/portal');
    rec('R17', '/portal from someone not yet registered opens the registration Flow',
        ...V(REG_FLOW(r) && !/portal\/setup\//i.test(r.txt || ''), { head: (r.txt || '').split('\n')[0], botWaitMs: r.waitedMs }), t() - s);
  }
  if (want('R18')) {
    s = t();
    const got = [];
    for (const cmd of ['/classes', '/roster']) {
      api.db('unregister');
      await api.resetFlow();
      const x = await api.sendWait(cmd);
      got.push({ cmd, school: /First, your school|پہلے آپ کا اسکول/i.test(x.txt || '') });
    }
    rec('R18', 'A feature that needs a school asks an unregistered person to register first',
        ...V(got.every((g) => g.school), { got }), t() - s);
  }
  if (want('R19')) {
    rec('R19', 'After the first lesson plan, a person already offered the Flow is not asked her name in chat', 'DEFERRED',
        { reason: 'the guard lives in the lesson-plan WORKER\'s after-delivery trigger (feature-registration.service checkAndTriggerRegistration, called by lesson-plan-generation.worker for a grounded plan); a grounded plan renders through Gamma, which the lane\'s cassettes do not hold (lesson-plan L90), and the K-5 catalogue delivery the lane can make never calls that trigger (text-message.handler offerRegistrationAfterReply), so driving it would pass without reaching the guard. Unit: tests/registration/after-first-feature-invite.test.js' }, 0);
  }

  if (want('R20') && !home) {
    rec('R20', 'A partly-known adult is offered the form once, after her reply', 'DEFERRED',
        { reason: 'needs an account with a name but no school (or no teacher role) AND users.registration_started_at NULL — api.db can neither set a name without a school nor clear the stamp; the predicate and the once-only offer are covered by tests/registration/needs-registration-form.test.js and front-door-invite.test.js' }, 0);
  }
  if (want('R21') && !home) {
    rec('R21', 'A registered teacher with no school is asked for it before a school feature', 'DEFERRED',
        { reason: 'needs a REGISTERED account with users.school_id NULL — api.db has no action that sets one; covered by tests/registration/front-door-invite.test.js (/classes, /roster, completed-without-school, coach)' }, 0);
  }

  if (want('R22') && !home) {
    rec('R22', 'A greeting-only first message gets one message — the welcome invite', 'DEFERRED',
        { reason: 'needs an account never offered the form (users.registration_started_at NULL) — api.db cannot clear the stamp; the greeting door, the one-message rule and the once-only claim are covered by tests/registration/front-door-invite.test.js, greeting-only.test.js and registration-invite.service.test.js' }, 0);
  }

  if (want('R10')) {
    // R10 needs an unregistered account again — left to the DB step, reported as deferred
    // R10 — abandon a fresh Flow and prove nothing was recorded
    s = t();
    api.db('unregister');
    await api.resetFlow();
    const r10open = await api.sendWait('/register');
    const o10 = await api.openFlow(CTA);
    await api.flowAria('Cancel', 1500);
    api.closeFlow();
    const after = api.db('lookup');
    const fnLine = ((after.user || '').split('\n').find(l => l.includes('"name"'))) || '';
    const stillUnreg = /null/i.test(fnLine);
    const canReopen = WELCOME.test(r10open.txt || '');
    rec('R10', 'Abandoning the Flow leaves the teacher unregistered',
        (stillUnreg && canReopen && o10.ok) ? 'PASS' : 'FAIL',
        { reopened: canReopen, flowOpened: o10.ok, dbName: fnLine.trim(), stillUnregistered: stillUnreg }, t() - s);
  }
  if (seedSchool) { try { api.db('purge-school'); } catch (_) {} }

}

/** The never-registered number the mock-lane walk (R01–R22) runs as (bd-kbo9h0.19.1). Its own prefix, 92398: the
 *  "Is this you?" testers (registration-itu phonesFor) are 92397… and 92396…, so however many testers that file adds,
 *  none of them is this number — tester 9 was, and R01 met "Update your details". Derived from the driver like theirs,
 *  so two machines' slots never share it. Twelve digits, like the driver. */
function walkPhone(driver) { return '92398' + String(driver).replace(/\D+/g, '').slice(-6) + '1'; }
exports.walkPhone = walkPhone;

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// bd-kbo9h0.31.23 — the front door on the mock lane: R16 R20 R21 R22 R23. Each Given is an account no shared driver
// can be ("never messaged", "never offered the form", "a name but no school"), so each is its OWN number on the run's
// own database: a number that has never messaged (its first message makes the row, as for a real teacher), or a row
// written straight into users the way a roster import or coach leaves one (niete_lane_seed laneClient, local only).
// Numbers: 92394 + the driver's last five digits + two digits — a prefix no other driver uses (walkPhone 92398,
// registration-itu 92397/92396, attendance 92398), so a slot never meets another file's tester.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
function frontDoorPhone(driver, k) { return '92394' + String(driver).replace(/\D+/g, '').slice(-5) + String(k).padStart(2, '0'); }
exports.frontDoorPhone = frontDoorPhone;

const { UX_STRINGS: UXS } = require(require('path').resolve(__dirname, '..', '..', '..', '..', 'bot/shared/config/ux-strings.js'));
const inBoth = (k) => [UXS[k].en, UXS[k].ur];
/** The registration Flow invite, by its header (registration-invite.service.js: one message, header + body). */
const INVITE = (m) => !!m.flow && /Welcome to NIETE|خوش آمدید|One more thing|ایک اور بات|Update your details|تفصیلات درست کریں|First, your school|پہلے آپ کا اسکول/.test(m.txt || '');
const isFollowup = (m) => INVITE(m) && inBoth('registrationInviteFollowupHeader').some((h) => (m.txt || '').includes(h));
const isWelcome = (m) => INVITE(m) && inBoth('registrationInviteWelcomeBody').some((b) => (m.txt || '').includes(b.split('\n')[0].slice(0, 40)));
const isSchool = (m) => INVITE(m) && inBoth('registrationInviteSchoolHeader').some((h) => (m.txt || '').includes(h));
const LP_CATALOGUE = (m) => (!!m.flow || (m.btns || []).length > 0) && /سبق کے منصوبے|Lesson Plans/.test(m.txt || '') && !INVITE(m);
const brief = (all) => all.map((m) => ({ txt: String(m.txt || '').slice(0, 110), btns: m.btns, flow: !!m.flow, invite: INVITE(m) || undefined }));

/** Everything the bot sent `who` for one message, in order, after a settle. */
async function turn(who, text, settleMs = 6000, timeoutMs = 120000) {
  await who.freshReset();
  const first = await who.sendWait(text, timeoutMs);
  await new Promise((r) => setTimeout(r, settleMs));
  const items = await who.fresh();
  return items.length ? items : (first && first.ok ? [first] : []);
}

async function frontDoor({ api, rec, sleep, want }) {
  const ids = ['R15', 'R16', 'R20', 'R21', 'R22', 'R23'];
  if (!ids.some((id) => want(id))) return;
  const path = require('path');
  const Seed = require(path.join(__dirname, '..', 'niete_lane_seed.cjs'));
  const SC = require(path.join(__dirname, '..', '..', 'engine', 'bin', 'stack-control.cjs'));
  const LS = Seed.laneClient();
  const N = {
    R15: 'Talking about a register is not a registration request',
    R16: "A new person's first message is answered first, then the Flow is offered once",
    R20: 'A partly-known adult is offered the form once, after her reply',
    R21: 'A registered teacher with no school is asked for it before a school feature',
    R22: 'A greeting-only first message gets one message — the welcome invite',
    R23: 'A lesson-plan first message gets the catalogue alone; the registration Flow comes on a later turn',
  };
  const R = (id, ...v) => { if (want(id)) rec(id, N[id], ...v); };
  if (LS.refused) { for (const id of ids) R(id, 'BLOCKED', { reason: LS.refused }, 0); return; }
  const drv = process.env.E2E_DRIVER || (api.tenant && api.tenant.driver) || '0';
  let k = 0;
  /** A number that has never messaged the bot on this database (its row, if any, would make the Given false). */
  const fresh = async () => {
    for (;;) {
      const phone = frontDoorPhone(drv, ++k);
      const rows = await LS.get(`users?select=id&phone_number=eq.${phone}`);
      if (!rows.length) return phone;
    }
  };
  const userOf = async (phone) => (await LS.get(`users?select=id,name,role,school_id,registration_completed,registration_started_at,preferred_language,language_locked&phone_number=eq.${phone}`))[0] || null;
  const step = async (id, fn) => {
    if (!want(id)) return;
    const s = Date.now();
    try { R(id, ...(await fn()), Date.now() - s); } catch (e) { R(id, 'FAIL', { err: String(e.message || e).slice(0, 200) }, Date.now() - s); }
  };

  // R15 — registration-intent.js on a registered teacher WITH a school: an unregistered number (or one with no school)
  // saying "attendance register" reaches attendance, which first asks her school (registration-invite reason
  // school_feature, R18/R21) — a correct school gate, not the intent this scenario is about (run 20261203-093440 and the
  // shared driver, which has no school: run 20261208-1314). So she is a complete teacher of her own.
  await step('R15', async () => {
    let school = null;
    try {
      [school] = await LS.insert('schools', [{ name: 'E2E Register Words School', region: 'Islamabad', source_system: 'qa_e2e_frontdoor', is_active: true }]);
      const phone = await fresh();
      await LS.insert('users', [{ phone_number: phone, name: 'Amna Front Door', role: 'teacher', school_id: school.id, registration_completed: true, registration_state: 'completed', preferred_language: 'en' }]);
      const me = api.as(phone);
      const got = [];
      for (const msg of ['attendance register', 'Mera registration number kia hai']) {
        const a = await turn(me, msg, 5000);
        got.push({ msg, registrationFlow: a.some(INVITE), answered: a.some((m) => !INVITE(m) && (m.txt || m.flow)), messages: brief(a) });
      }
      return V(got.every((g) => !g.registrationFlow && g.answered), { got, as: 'a registered teacher with a school, her own number' });
    } finally { if (school) await LS.del(`schools?id=eq.${school.id}`).catch(() => {}); }
  });

  // R16 — first message answered, THEN "One more thing" (no second greeting); the next message brings no second Flow.
  await step('R16', async () => {
    const phone = await fresh(); const me = api.as(phone);
    const a = await turn(me, 'Assalam o alaikum, can you help me plan a lesson?', 8000);
    const iInv = a.findIndex(INVITE);
    const answered = iInv > 0 && a.slice(0, iInv).some((m) => !INVITE(m));
    const u1 = await userOf(phone);
    const b = await turn(me, '/menu', 5000);
    return V(answered && a.filter(INVITE).length === 1 && isFollowup(a[iInv]) && !isWelcome(a[iInv]) && !!(u1 && u1.registration_started_at)
      && b.length > 0 && !b.some(INVITE),
      { phone, first: brief(a), inviteAt: iInv, followupHeader: iInv >= 0 && isFollowup(a[iInv]), stampedAt: u1 && u1.registration_started_at, second: brief(b) });
  });

  // R20 — two partly-known adults, each a row as a roster import leaves it, never offered the form.
  await step('R20', async () => {
    let school = null;
    const legs = {};
    try {
      [school] = await LS.insert('schools', [{ name: 'E2E Front Door School', region: 'Islamabad', source_system: 'qa_e2e_frontdoor', is_active: true }]);
      for (const [leg, row] of [['nameNoSchool', { name: 'Sadia Front Door', role: 'teacher', school_id: null }],
                                ['nameSchoolNoRole', { name: 'Nadia Front Door', role: null, school_id: school.id }]]) {
        const phone = await fresh();
        await LS.insert('users', [{ phone_number: phone, ...row }]);
        const me = api.as(phone);
        const a = await turn(me, '/menu', 6000);
        const iInv = a.findIndex(INVITE);
        const answeredFirst = iInv > 0 && a.slice(0, iInv).some((m) => !INVITE(m));
        const b = await turn(me, '/menu', 5000);
        const u = await userOf(phone);
        legs[leg] = { ok: answeredFirst && a.filter(INVITE).length === 1 && !b.some(INVITE) && !!(u && u.registration_started_at),
          first: brief(a), inviteAt: iInv, second: brief(b), stampedAt: u && u.registration_started_at };
      }
    } finally {
      if (school) await LS.del(`schools?id=eq.${school.id}`).catch(() => {});
    }
    return V(Object.values(legs).every((l) => l.ok), legs);
  });

  // R21 — registered, no school: /classes and /roster each bring "First, your school", never the feature.
  await step('R21', async () => {
    const legs = {};
    for (const [cmd, feature] of [['/classes', /class manager|Manage (my )?classes|جماعتوں کا انتظام/i], ['/roster', /roster|attendance register|حاضری رجسٹر/i]]) {
      const phone = await fresh();
      await LS.insert('users', [{ phone_number: phone, name: 'Rabia Front Door', role: 'teacher', school_id: null, registration_completed: true, registration_state: 'completed' }]);
      const a = await turn(api.as(phone), cmd, 6000);
      const school = a.filter(isSchool);
      const opened = a.some((m) => !INVITE(m) && (!!m.flow || feature.test(m.txt || '')));
      const coach = a.some((m) => /ask your coach|اپنے کوچ/i.test(m.txt || ''));
      legs[cmd] = { ok: school.length === 1 && !opened && !coach, schoolInvite: school.length, featureOpened: opened, toldAskCoach: coach, messages: brief(a) };
    }
    return V(Object.values(legs).every((l) => l.ok), legs);
  });

  // R22 — a greeting-only first message: ONE message, the welcome invite; the same greeting again is answered, no Flow.
  await step('R22', async () => {
    const legs = {};
    for (const g of ['hi', 'Assalam o alaikum', 'السلام علیکم']) {
      const phone = await fresh(); const me = api.as(phone);
      const a = await turn(me, g, 6000);
      const b = await turn(me, g, 6000);
      legs[g] = { ok: a.length === 1 && isWelcome(a[0]) && b.length > 0 && !b.some(INVITE), first: brief(a), again: brief(b) };
    }
    return V(Object.values(legs).every((l) => l.ok), legs);
  });

  // R23 — behind REGISTRATION_AFTER_PLAN=true on the bot: a lesson-plan first message gets the catalogue and no Flow;
  // "hi" next is answered and brings the registration Flow once.
  await step('R23', async () => {
    if (!SC.runDir()) return ['BLOCKED', { reason: 'no RUN_DIR: the bot is restarted with REGISTRATION_AFTER_PLAN=true by stack-control, which needs the mock stack' }];
    const rb = await SC.restart('bot', { REGISTRATION_AFTER_PLAN: 'true' });
    if (!(rb && rb.ok)) return ['BLOCKED', { reason: 'could not restart the bot with REGISTRATION_AFTER_PLAN=true: ' + JSON.stringify(rb).slice(0, 160) }];
    const legs = {};
    try {
      for (const ask of ['lesson plan', 'I need a lesson plan on fractions for class 4', 'لیسن پلان']) {
        const phone = await fresh(); const me = api.as(phone);
        const a = await turn(me, ask, 8000);
        const b = await turn(me, 'hi', 6000);
        // "hi" is answered: by a reply of its own, or — her first greeting while never offered the form — by the welcome
        // invite, which greets her and names what the bot does (the greeting door, R22: that invite IS the answer).
        legs[ask] = { ok: a.some(LP_CATALOGUE) && !a.some(INVITE) && b.filter(INVITE).length === 1 && (b.some((m) => !INVITE(m)) || b.some(isWelcome)),
          first: brief(a), hi: brief(b) };
      }
    } finally {
      await SC.restart('bot', {});
    }
    return V(Object.values(legs).every((l) => l.ok), legs);
  });
}

exports.run = async ({ api, rec, sleep, want = () => true }) => {
  const itu = require('../registration-itu.cjs');
  const mock = !!(api.caps && api.caps.method === 'mock');
  const ituRun = async () => {
    const r = await itu.drive({ api, rec, sleep, want });
    if (!mock) r('R23');   // the mock lane drives R23 at the front door
    r('R24'); r('R25'); r('R26'); r('R27'); r('R28'); r('R29'); r('R30'); r('R31'); r('R32'); r('R33');
  };
  if (mock) {
    // The shared driver is registered before this feature runs (the stack is shared and the bot caches it), so the
    // Flow walk runs as a NEW, never-registered number on the run's own database — the same move R24–R29 make
    // (bd-kbo9h0.19), walkPhone: a prefix registration-itu's per-scenario numbers never use. "Is this you?" runs
    // FIRST: the walk registers a teacher at the QA school and purges that school at its end, which leaves R24–R30
    // with the wrong school on the shared run database.
    await ituRun();
    await runChromeLane({ api: api.as(walkPhone(process.env.E2E_DRIVER || (api.tenant && api.tenant.driver) || '0')), rec, sleep, want, home: api });
    await frontDoor({ api, rec, sleep, want });
  } else {
    await runChromeLane({ api, rec, sleep, want });
    await ituRun();
  }
};
