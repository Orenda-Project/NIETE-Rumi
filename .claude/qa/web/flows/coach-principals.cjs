// coach-principals — CPP01–CPP06 (PR #7026, #7042): principals on the coach's screens. Two app_settings region lists, both off
// by default (dashboard/lib/coach-card-principals.js): principals_visible_regions adds the School card's "Observations by
// principals" list, and those observations are then not coach observations; coach_card_principals_teach_regions counts a principal as a teacher on the School
// card, My schools and Home. The demo principal has made no observation, so a scenario that needs one seeds it here: a
// copy of the demo coach's own reviewed observation (so its report opens), made a few minutes ago. Every scenario deletes
// what it seeded, puts both lists back as it found them and leaves the School card switch OFF, which the other
// coach-portal and portal-smoke scenarios expect. CPP06 is the principal on the coach's observation page, in their own app.
'use strict';
const { DEMO, MODES, expect, asRole, watch, visit, setSetting, setFlags } = require('../lib.cjs');

const CARD = 'portal_coach_school_card';
const SHOWN = 'principals_visible_regions';
const TEACH = 'coach_card_principals_teach_regions';
const PRINCIPAL_APP = 'portal_principal_app';
const SCHOOL = 'DEMO-001'; // the demo principal's school
const PAGE = '/portal/coach/school/' + SCHOOL;
const HEADING = 'Observations by principals';
const e164 = (p) => '92' + p.slice(1);
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();

async function getJson(page, url) {
  const r = await page.evaluate((u) => fetch(u, { credentials: 'include' }).then(async (x) => ({ status: x.status, body: await x.json() })), url);
  expect(r.status === 200, 'GET ' + url + ' answered ' + r.status);
  return r.body;
}

/** The demo principal's school (region, principal, teachers by name) and a way to seed the principal's observations. */
async function setup(ctx, lists) {
  const region = await ctx.sql('select region from schools where emis = ' + q(SCHOOL));
  const people = (await ctx.sql('select u.role, u.id, u.name from users u join schools s on s.id = u.school_id where s.emis = ' + q(SCHOOL)
    + " and u.role in ('teacher', 'principal') and u.is_test_user is not true and u.deleted_at is null order by u.name")).split('\n').map((l) => l.split('|'));
  const teachers = people.filter((p) => p[0] === 'teacher').map(([, id, name]) => ({ id, name }));
  const [principal] = people.filter((p) => p[0] === 'principal').map(([, id, name]) => ({ id, name }));
  expect(region && principal && teachers.length === 3, SCHOOL + ' is not a school with a region, 3 teachers and 1 principal: ' + people.length + ' people');
  const made = await ctx.sql('select count(*) from coaching_sessions where observer_user_id = ' + q(principal.id));
  expect(made === '0', 'the demo principal already has ' + made + ' observations');

  const before = {};
  for (const key of [SHOWN, TEACH, PRINCIPAL_APP]) before[key] = await ctx.sql('select value::text from app_settings where key = ' + q(key));
  const list = (key, on) => (on ? setSetting(ctx, key, JSON.stringify([region])) : ctx.sql('delete from app_settings where key = ' + q(key)));
  await list(SHOWN, lists.shown);
  await list(TEACH, lists.teach);

  /** The principal's observation of `teacher`, or `observer`'s, `mins` minutes old: finished (reviewed) or still waiting for the review. */
  const seeded = [];
  const observe = async (teacher, finished, mins, observer = principal.id) => {
    const id = (await ctx.sql('insert into coaching_sessions (user_id, observer_user_id, observation_type, status, debrief_status, framework, has_lesson_plan, analysis_data, created_at)'
      + ' select ' + q(teacher.id) + ', ' + q(observer) + ", 'leader_observation', " + q(finished ? 'observer_review_complete' : 'awaiting_observer_review')
      + ", 'pending', s.framework, s.has_lesson_plan, s.analysis_data - 'teacher_delivery', now() - interval '" + mins + " minutes'"
      + ' from coaching_sessions s join users c on c.id = s.observer_user_id where c.phone_number = ' + q(e164(DEMO.coach))
      + " and s.observation_type = 'leader_observation' and s.status = 'observer_review_complete' and s.analysis_data is not null"
      + ' order by s.created_at desc limit 1 returning id')).split('\n')[0];
    expect(id, 'the demo coach has no reviewed observation to copy');
    seeded.push(id);
    return id;
  };
  const restore = async () => {
    if (seeded.length) await ctx.sql('delete from coaching_sessions where id in (' + seeded.map(q).join(', ') + ')').catch(() => {});
    for (const key of [SHOWN, TEACH, PRINCIPAL_APP]) await (before[key] ? setSetting(ctx, key, before[key].replace(/'/g, "''")) : list(key, false)).catch(() => {});
    await setSetting(ctx, CARD, 'false').catch(() => {});
  };
  return { region, principal, teachers, list, observe, restore };
}

/** Coach app v2 and the School card on, the demo coach signed in and /config agreeing. */
async function signedIn(page, ctx) {
  await setFlags(ctx, { ...MODES.coachV2, [CARD]: true });
  await asRole(page, ctx, 'coach', null);
  for (const end = Date.now() + 45000; ; await page.waitForTimeout(1000)) {
    if ((await getJson(page, '/api/portal/config')).features.schoolCard === true) return watch(page);
    expect(Date.now() < end, '/config never turned the School card on');
  }
}

async function shown(page, testId, what) {
  const el = page.getByTestId(testId).first();
  await el.waitFor({ state: 'visible', timeout: 20000 }).catch(() => { throw new Error('no ' + what + ' on ' + new URL(page.url()).pathname); });
  return el;
}
const bodyText = (page) => page.evaluate(() => document.body.innerText);
function healthy(w, where) {
  expect(!w.errors.length, where + ': uncaught page error — ' + w.errors[0]);
  expect(!w.fivexx.length, where + ': API returned ' + [...new Set(w.fivexx)].join(', '));
}

/** One person's row on the Teachers tab, its school opened in full. */
async function teacherRow(page, ctx, name) {
  await visit(page, ctx, '/portal/coach/people?tab=teachers');
  const group = page.locator('[data-testid="school-group"][data-school$="' + SCHOOL + '"]');
  await group.waitFor({ state: 'visible', timeout: 20000 });
  if (await group.getByTestId('school-toggle').getAttribute('aria-expanded') !== 'true') await group.getByTestId('school-toggle').click();
  const all = group.getByRole('button', { name: /^Show all/ });
  if (await all.count()) await all.click();
  return group.getByTestId('teacher-row').filter({ hasText: name });
}

/** What My schools, the Teachers tab and Home say about teachers, and how the Teachers tab lists the principal. */
async function teacherCounts(page, ctx, principal) {
  await visit(page, ctx, '/portal/coach/people');
  await shown(page, 'school-card', 'school on My schools');
  const card = page.getByTestId('school-card').filter({ has: page.locator('a[href^="' + PAGE + '"]') });
  const school = (oneLine(await card.innerText()).match(/(\d+) teachers?\b/) || [])[1];
  const tab = (oneLine(await page.getByTestId('tab').filter({ hasText: /Teachers/ }).innerText()).match(/(\d+)$/) || [])[1];
  const home = (await getJson(page, '/api/portal/coach/home')).home.counts.teachers; // the slim Home draws no teacher count
  const onCard = (await getJson(page, '/api/portal' + PAGE.replace('/portal', '') + '/card')).school.teachers;
  const row = await teacherRow(page, ctx, principal.name);
  const listed = (await row.count()) === 1 && /Principal$/.test(oneLine(await row.innerText()));
  return { school: Number(school), tab: Number(tab), home, onCard, listed };
}

module.exports = [
  { id: 'CPP01', title: 'Coach app v2 with the School card on: a school in a listed region shows the observations its principal made, finished and not finished', run: async (page, ctx) => {
    const s = await setup(ctx, { shown: true });
    try {
      const [first, second] = s.teachers;
      const done = await s.observe(first, true, 3);
      await s.observe(second, false, 2);
      const w = await signedIn(page, ctx);
      await visit(page, ctx, PAGE);
      await page.getByRole('radio', { name: 'This month' }).click();
      await page.waitForURL(/period=month/, { timeout: 15000 });
      const text = oneLine(await (await shown(page, 'principal-observations', '"' + HEADING + '" list')).innerText());
      expect((await bodyText(page)).includes(HEADING), 'the list has no "' + HEADING + '" heading');
      expect(text.startsWith('1 finished · 1 not finished'), 'the list says: ' + text.slice(0, 60));
      const rows = page.getByTestId('principal-observations').locator('[data-history-row]');
      expect((await rows.count()) === 2, 'the list has ' + (await rows.count()) + ' rows, not 2');
      const seen = [];
      for (const [teacher, chip] of [[first, 'Finished'], [second, 'Not finished']]) {
        const row = oneLine(await rows.filter({ hasText: teacher.name }).innerText());
        // the made-up observations are minutes old, so a run just after midnight says Yesterday
        expect(new RegExp('by ' + s.principal.name + ' · (Today|Yesterday) ' + chip + '$').test(row), teacher.name + "'s row does not name the principal, the day and " + chip + ': ' + row);
        expect(!/\d+\s*%|\d\s*\/\s*\d/.test(row), 'a row shows a score: ' + row);
        seen.push(row);
      }
      const open = rows.filter({ hasText: second.name });
      expect(!(await open.locator('a, button').count()), 'the "Not finished" row can be opened');
      const here = page.url();
      await open.click();
      await page.waitForTimeout(500);
      expect(page.url() === here, 'tapping "Not finished" opened ' + new URL(page.url()).pathname);
      await rows.filter({ hasText: first.name }).locator('a').click();
      await page.waitForURL('**/portal/coach/session/' + done + '?period=month', { timeout: 15000 });
      await shown(page, 'overall', 'overall score');
      await shown(page, 'coach-view', '"Coach view" chip');
      healthy(w, "the principal's observations");
      return { school: SCHOOL, summary: '1 finished · 1 not finished', rows: seen.length, report: 'opened in the coach view' };
    } finally { await s.restore(); }
  } },

  { id: 'CPP02', title: 'Coach app v2 with the School card on: a listed school with no observations by its principal says so', run: async (page, ctx) => {
    const s = await setup(ctx, { shown: true });
    try {
      const w = await signedIn(page, ctx);
      await visit(page, ctx, PAGE + '?period=week');
      const empty = oneLine(await (await shown(page, 'no-principal-obs', 'empty "' + HEADING + '" line')).innerText());
      expect(empty.endsWith('No observations by principals this week'), 'the empty line says: ' + empty);
      expect((await bodyText(page)).includes(HEADING), 'the section has no "' + HEADING + '" heading');
      expect(!(await page.getByTestId('principal-observations').count()), 'the list shows with nothing to list');
      healthy(w, 'the School card');
      return { school: SCHOOL, says: empty };
    } finally { await s.restore(); }
  } },

  { id: 'CPP03', title: 'Coach app v2 with the School card on: with principals_visible_regions off, the School card has no Observations by principals', run: async (page, ctx) => {
    const s = await setup(ctx, { shown: true });
    try {
      await s.observe(s.teachers[0], true, 2);
      const w = await signedIn(page, ctx);
      const read = () => getJson(page, '/api/portal/coach/school/' + SCHOOL + '/card');
      // the same card with the list on. The observation is in the list OR a coach observation, never both, so only the coach
      // observations, their scores and the last visit may differ
      const { principalObservations, ...on } = await read();
      expect(principalObservations && principalObservations.done === 1, 'with the list on, the card does not carry the observation: ' + JSON.stringify(principalObservations));
      await s.list(SHOWN, false);
      const off = await read();
      expect(!('principalObservations' in off), 'with the list off, the card still carries the observations');
      expect(off.coachObservations.count === on.coachObservations.count + 1 && off.scores.coach.count === on.scores.coach.count + 1,
        'the observation is not a coach observation with the list off only: ' + on.coachObservations.count + ' on, ' + off.coachObservations.count + ' off');
      const rest = ({ coachObservations, scores, school, teachers, ...c }) => ({
        ...c, dc: scores.dc, school: { ...school, lastVisitDaysAgo: null }, teachers: teachers.map((t) => ({ ...t, lastVisitDaysAgo: null })),
      });
      const [a, b] = [rest(on), rest(off)];
      const moved = Object.keys({ ...a, ...b }).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
      expect(!moved.length, 'the list changes the rest of the card: ' + moved.join(', '));
      await visit(page, ctx, PAGE);
      for (const [id, what] of [['overview', 'overview card'], ['teacher-table', 'teacher table'], ['manage', 'Manage group']]) await shown(page, id, what);
      expect(!(await bodyText(page)).includes(HEADING), 'the School card shows "' + HEADING + '" with the list off');
      expect(!(await page.getByTestId('principal-observations').count()) && !(await page.getByTestId('no-principal-obs').count()), 'the section shows with the list off');
      healthy(w, 'the School card');
      return { school: SCHOOL, sameParts: Object.keys(off).length };
    } finally { await s.restore(); }
  } },

  { id: 'CPP04', title: 'Coach app v2: where principals teach, My schools and Home count the principal as a teacher, as the School card does', run: async (page, ctx) => {
    const s = await setup(ctx, { teach: true });
    try {
      const w = await signedIn(page, ctx);
      const on = await teacherCounts(page, ctx, s.principal);
      expect(on.school === 4 && on.onCard === 4, 'the school does not say 4 teachers where principals teach: ' + JSON.stringify(on));
      await s.list(TEACH, false);
      const off = await teacherCounts(page, ctx, s.principal);
      expect(off.school === 3 && off.onCard === 3, 'the school does not say 3 teachers with the list off: ' + JSON.stringify(off));
      expect(on.tab === off.tab + 1 && on.home === off.home + 1 && on.tab === on.home, "the Teachers tab's number and Home do not count the principal: " + JSON.stringify({ on, off }));
      expect(on.listed && off.listed, 'the Teachers tab does not list the principal, tagged Principal: ' + JSON.stringify({ on: on.listed, off: off.listed }));
      healthy(w, 'My schools');
      return { school: SCHOOL, on, off };
    } finally { await s.restore(); }
  } },

  { id: 'CPP05', title: "Coach app v2: where principals are shown apart, a teacher's row names the principal's visit beside the coach's", run: async (page, ctx) => {
    const s = await setup(ctx, { shown: true });
    try {
      const [teacher] = s.teachers;
      await s.observe(teacher, true, 2);
      const w = await signedIn(page, ctx);
      const says = async () => oneLine(await (await teacherRow(page, ctx, teacher.name)).innerText());
      // the made-up observation is minutes old, so a run just after midnight may say 1d
      const on = await says();
      expect(/(No coach visits yet|Coach visit \d+d) · Principal visit [01]d/.test(on), 'the row does not name both visits: ' + on);
      await s.list(SHOWN, false);
      const off = await says();
      expect(/Last visit [01]d/.test(off) && !/Principal visit|[Cc]oach visit/.test(off), 'with the list off, the row is not as before: ' + off);
      healthy(w, 'the Teachers tab');
      return { school: SCHOOL, on, off };
    } finally { await s.restore(); }
  } },

  { id: 'CPP06', title: 'Principal app: an observation they made opens; one a coach made of the same teacher does not', run: async (page, ctx) => {
    const s = await setup(ctx, {});
    try {
      const [teacher] = s.teachers;
      const coach = await ctx.sql('select id from users where phone_number = ' + q(e164(DEMO.coach)));
      const made = await s.observe(teacher, true, 3);
      const byCoach = await s.observe(teacher, true, 2, coach);
      await setSetting(ctx, PRINCIPAL_APP, 'true');
      await asRole(page, ctx, 'principal', 'teacherV2');
      const at = (id) => '/portal/teacher/principal/observation/' + id;
      const opened = await visit(page, ctx, at(made), { heading: new RegExp('^' + teacher.name) });
      await visit(page, ctx, at(byCoach));
      await page.getByText('Could not load').first().waitFor({ state: 'visible', timeout: 20000 })
        .catch(async () => { throw new Error("the coach's observation does not say Could not load: " + oneLine(await bodyText(page)).slice(0, 160)); });
      expect(!(await bodyText(page)).includes(teacher.name), "the coach's observation names the teacher");
      healthy(watch(page), "the coach's observation");
      return { school: SCHOOL, opened: opened.heading, byCoach: 'Could not load' };
    } finally { await s.restore(); }
  } },
];
