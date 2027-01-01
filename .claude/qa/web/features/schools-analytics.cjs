// schools-analytics — web-lane driver for tests/features/web/schools-analytics.feature: the page of the analytics-only
// accounts, with and without the rule that leaves out an average from fewer than five teachers (app_settings
// portal_analytics_hide_small_groups, dashboard/lib/small-groups.js).
// The account, schools, teachers and observations are the run's own, made once and kept. The password hash is copied from
// a demo account on THIS run's database, so no password or hash is written here. The observations are dated in a month no
// other row is in, so every average on the page comes from them and is known.
'use strict';
const { PASSWORD, DEMO, expect, landsOn, settledPath, setSetting, track, visit } = require('../lib.cjs');

const SWITCH = 'portal_analytics_hide_small_groups';
const HOME = '/portal/analytics/schools';
const NAME = 'web-analytics';
const SECTOR = 'Nilore';
const MONTH = 'from=2025-03-01&to=2025-03-31';
const NOTE = 'An average from fewer than 5 teachers shows as —';
// A school's number of teachers → the score a coach gave each of them overall and in Section B; C is 2 more, D 4 more.
const SCHOOLS = { 1: 41, 5: 60, 6: 70, 7: 80 };
// What that makes, with every teacher observed once: Avg HITL is 1321 / 19, the sector's Section B the four schools' mean.
const AVG_HITL = '69.5%';
const AVG_FICO = '52.0%'; // the Digital Coach gave its two teachers 50 and 54
const SECTOR_SCORES = '63% 65% 67%';
const LEFT_OUT = '— — —';
const shownFor = (n) => [0, 2, 4].map((more) => SCHOOLS[n] + more + '%').join(' ');

const stored = (p) => '92' + p.slice(1);
const emis = (n) => 'WEB-AN-' + n;
const report = (score) => JSON.stringify({
  scores: { overall_marks: score, overall_max_marks: 100 },
  domains: Object.fromEntries(['lesson_plan_fidelity', 'high_leverage_practices', 'student_engagement']
    .map((domain, i) => [domain, { domain_score: score + 2 * i, domain_max: 100, assessed: true }])),
});

/** The run's own schools, teachers and observations: made when they are not there yet. */
async function seed(ctx) {
  for (const [n, score] of Object.entries(SCHOOLS)) {
    const teacher = "'web-an-" + n + "-' || i";
    await ctx.sql("insert into schools (name, emis, region, is_active, is_probable_test) select 'Weblane School " + n + "', '" + emis(n) + "', '" + SECTOR
      + "', true, false where not exists (select 1 from schools where emis = '" + emis(n) + "')");
    await ctx.sql("insert into users (phone_number, name, role, school_id, school_name) select " + teacher + ", 'Weblane Testwala ' || i, 'teacher', s.id, s.name"
      + " from schools s, generate_series(1, " + n + ") i where s.emis = '" + emis(n) + "' and not exists (select 1 from users where phone_number = " + teacher + ')');
    await ctx.sql('insert into coaching_sessions (user_id, observer_user_id, observation_type, status, framework, has_lesson_plan, analysis_data, created_at)'
      + " select u.id, c.id, 'leader_observation', 'observer_review_complete', 'fico', true, '" + report(score) + "'::jsonb, '2025-03-12 10:00+05' from users u, users c"
      + " where u.phone_number like 'web-an-" + n + "-%' and c.phone_number = '" + stored(DEMO.coach) + "'"
      + " and not exists (select 1 from coaching_sessions x where x.user_id = u.id and x.observation_type = 'leader_observation')");
  }
  for (const [who, score] of [['web-an-7-1', 50], ['web-an-7-2', 54]]) {
    await ctx.sql('insert into coaching_sessions (user_id, status, framework, has_lesson_plan, analysis_data, created_at)'
      + " select u.id, 'completed', 'fico', true, '" + report(score) + "'::jsonb, '2025-03-13 10:00+05' from users u where u.phone_number = '" + who + "'"
      + ' and not exists (select 1 from coaching_sessions x where x.user_id = u.id and x.observation_type is null)');
  }
}

/** The run's analytics-only account: made when it is not there yet, and on the list of those accounts beside whoever is. */
async function account(ctx) {
  await ctx.sql("insert into users (phone_number, name, role, portal_activated, portal_password_hash, preferred_language)"
    + " select 'analytics:" + NAME + "', 'Web Testwala', 'unregistered', true, portal_password_hash, 'en' from users where phone_number = '" + stored(DEMO.teacher)
    + "' and not exists (select 1 from users where phone_number = 'analytics:" + NAME + "')");
  await ctx.sql("insert into app_settings (key, value) select 'portal_analytics_only', jsonb_build_array(id) from users where phone_number = 'analytics:" + NAME + "'"
    + ' on conflict (key) do update set value = app_settings.value || excluded.value where not app_settings.value @> excluded.value');
}

/** The rule on or off, the run's rows in place, and the account signed in on its one page. */
async function signedIn(page, ctx, on) {
  await setSetting(ctx, SWITCH, String(on));
  await seed(ctx);
  await account(ctx);
  track(page);
  await page.goto(ctx.baseUrl + '/portal/analytics/login', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#accountName', { state: 'visible', timeout: 20000 });
  await page.fill('#accountName', NAME);
  await page.fill('#password', PASSWORD);
  await page.click('button[type="submit"]');
  await settledPath(page, '/portal/analytics/login');
  return landsOn(page, HOME);
}

async function text(at, what) {
  await at.waitFor({ state: 'visible', timeout: 20000 }).catch(() => { throw new Error('the page has no ' + what); });
  return (await at.innerText()).replace(/\s+/g, ' ').trim();
}
const tile = (page, k) => text(page.getByTestId('tile-' + k), k + ' tile');
/** Sections B, C and D of a school's row or a sector's card, as they read. */
async function sections(at, what) {
  const read = [];
  for (const k of ['b', 'c', 'd']) read.push(await text(at.getByTestId('section-' + k), 'Section ' + k.toUpperCase() + ' for ' + what));
  return read.join(' ');
}
const note = (page) => page.getByTestId('small-groups-note');
async function saysWhy(page, where) {
  const line = await text(note(page).first(), 'line about fewer than 5 teachers on ' + where);
  expect(line.startsWith(NOTE), where + ' says: ' + line);
}
/** What the server sends the browser for the school with one teacher. */
async function sentFor(page, ctx, id, read, of) {
  const r = await page.request.get(ctx.baseUrl + '/api/portal/analytics/' + read + '?' + MONTH + '&region=' + SECTOR);
  expect(r.status() === 200, read + ' answered ' + r.status());
  return of(await r.json()).find((s) => s.schoolId === id) || {};
}
const schoolId = (ctx, n) => ctx.sql("select id from schools where emis = '" + emis(n) + "'");
/** Observations by coaches, with the sector's schools under it. */
async function observations(page, ctx) {
  await visit(page, ctx, HOME + '/observations?' + MONTH + '&region=' + SECTOR);
  const one = page.getByTestId('obs-school-' + await schoolId(ctx, 1));
  return { one, count: await text(one.getByTestId('obs-school-count'), 'count for the school with one teacher'), scores: await sections(one, 'the school with one teacher') };
}

const scenarios = [
  { id: 'AN01', title: 'With the rule on, an average from fewer than five teachers shows as —, and the page says why', run: async (page, ctx) => {
    try {
      const landed = await signedIn(page, ctx, true);
      await visit(page, ctx, HOME + '?' + MONTH);
      const [hitl, fico] = [await tile(page, 'avgHitl'), await tile(page, 'avgFico')];
      expect(hitl.includes(AVG_HITL) && hitl.includes('19 scored'), 'Avg HITL reads: ' + hitl);
      expect(fico.includes('—') && !fico.includes('%') && fico.includes('2 scored'), 'Avg FICO reads: ' + fico);
      await saysWhy(page, 'the Overview');

      const obs = await observations(page, ctx);
      expect(obs.scores === LEFT_OUT && obs.count === '1 obs', 'the school with one teacher reads: ' + obs.count + ', ' + obs.scores);
      const seven = await sections(page.getByTestId('obs-school-' + await schoolId(ctx, 7)), 'the school with seven teachers');
      expect(seven === shownFor(7), 'the school with seven teachers reads: ' + seven);
      const sector = await sections(page.getByTestId('sector-card-' + SECTOR), 'the sector');
      expect(sector === SECTOR_SCORES, 'the sector reads: ' + sector);
      await saysWhy(page, 'Observations');

      const id = await schoolId(ctx, 1);
      const a = await sentFor(page, ctx, id, 'schools', (body) => body.schools);
      expect(a.avgHitl === null && a.hitlN === 1, 'the schools read sent ' + a.avgHitl + ' from ' + a.hitlN);
      const b = await sentFor(page, ctx, id, 'observations', (body) => body.human.schools);
      expect([b.sectionB, b.sectionC, b.sectionD].every((v) => v === null) && b.sectionBN === 1, 'the observations read sent ' + b.sectionB + ' from ' + b.sectionBN);

      await visit(page, ctx, HOME + '/info?' + MONTH);
      await text(page.getByTestId('term').filter({ hasText: 'When an average shows —' }), 'definition of an average that shows —');
      return { landed, hitl, fico, one: obs.scores, seven, sector, sent: 'no score' };
    } finally { await setSetting(ctx, SWITCH, 'false').catch(() => {}); }
  } },
  { id: 'AN02', title: 'With the rule off, every average shows and the page does not mention the rule', run: async (page, ctx) => {
    await signedIn(page, ctx, false);
    await visit(page, ctx, HOME + '?' + MONTH);
    const fico = await tile(page, 'avgFico');
    expect(fico.includes(AVG_FICO) && fico.includes('2 scored'), 'Avg FICO reads: ' + fico);
    expect(await note(page).count() === 0, 'the Overview mentions the rule');
    const obs = await observations(page, ctx);
    expect(obs.scores === shownFor(1) && obs.count === '1 obs', 'the school with one teacher reads: ' + obs.count + ', ' + obs.scores);
    expect(await note(page).count() === 0, 'Observations mentions the rule');
    return { fico, one: obs.scores };
  } },
];

module.exports = { feature: 'schools-analytics', spec: 'tests/features/web/schools-analytics.feature', scenarios };
