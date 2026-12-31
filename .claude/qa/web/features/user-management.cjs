// user-management — web-lane driver for tests/features/web/user-management.feature: the Admin role's one screen.
// The admin account is the run's own: its password hash is copied from a demo account on THIS run's database, so no
// password or hash is written here. People it makes are "… Testwala" on numbers no other scenario uses.
'use strict';
const { PASSWORD, DEMO, expect, asRole, landsOn, settledPath, setSetting, track } = require('../lib.cjs');

const HOME = '/portal/admin/users';
const LIST = '/api/portal/user-admin/users?page=1';
const NAME = 'web-admin';
const local = (n) => ['0300', '0000', n].join('');
const stored = (p) => '92' + p.slice(1);
const one = async (ctx, q) => String(await ctx.sql(q)).split('\n')[0].trim();

async function admin(page, ctx, on = true) {
  await setSetting(ctx, 'portal_user_management', on ? 'true' : 'false');
  await ctx.sql("insert into users (phone_number, name, role, portal_activated, portal_password_hash, preferred_language) "
    + "select 'admin:" + NAME + "', 'Web Testwala', 'admin', true, portal_password_hash, 'en' from users where phone_number = '" + stored(DEMO.teacher)
    + "' and not exists (select 1 from users where phone_number = 'admin:" + NAME + "')");
  await ctx.sql("update users set preferred_language = 'en' where phone_number = 'admin:" + NAME + "'"); // UM08 leaves it in Urdu
  track(page);
  await page.goto(ctx.baseUrl + '/portal/analytics/login', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#accountName', { state: 'visible', timeout: 20000 });
  await page.fill('#accountName', NAME);
  await page.fill('#password', PASSWORD);
  await page.click('button[type="submit"]');
  await settledPath(page, '/portal/analytics/login');
  return landsOn(page, HOME);
}
const says = (page, text) => page.getByText(text).first().waitFor({ state: 'visible', timeout: 20000 })
  .catch(() => { throw new Error('the page never said ' + text); });
const schools = async (ctx) => String(await ctx.sql(
  "select s.id || '|' || s.name from schools s where s.is_active and exists (select 1 from users u where u.school_id = s.id and u.deleted_at is null) order by s.name limit 2",
)).split('\n').filter(Boolean).map((l) => { const [id, ...n] = l.split('|'); return { id: id.trim(), name: n.join('|').trim() }; });

async function fillNew(page, ctx, { role, phone, name, school, level }) {
  await page.goto(ctx.baseUrl + HOME + '/new', { waitUntil: 'domcontentloaded' });
  await page.getByRole('radio', { name: role, exact: true }).click();
  await page.getByTestId('user-phone').fill(phone);
  await page.getByTestId('user-name').fill(name);
  await page.getByRole('button', { name: 'Select school' }).click();
  const tray = page.getByRole('dialog');
  await tray.getByRole('searchbox').fill(school.name);
  await tray.getByRole('button', { name: school.name }).first().click();
  if (level) await page.getByRole('checkbox', { name: level }).or(page.getByRole('button', { name: level, exact: true })).first().click();
  await page.getByTestId('user-save').click();
}
const personRow = (ctx, phone) => one(ctx, "select count(*) || '|' || max(role) || '|' || max(name) || '|' || coalesce(max(school_id::text), 'none') from users where phone_number = '" + stored(phone) + "' and deleted_at is null");

const scenarios = [
  { id: 'UM01', title: 'An admin signs in with an account name and gets User management, nothing else', run: async (page, ctx) => {
    const landed = await admin(page, ctx);
    await says(page, /^\d+ found$/);
    const tabs = await page.locator('main a[href="/portal/admin/users"], main a[href="/portal/admin/schools"]').count();
    expect(tabs === 2, 'expected the two tabs, found ' + tabs);
    await page.goto(ctx.baseUrl + '/portal/teacher', { waitUntil: 'domcontentloaded' });
    return { landed, back: await landsOn(page, HOME) };
  } },
  { id: 'UM02', title: 'With the switch off the admin is told so, and no list is served', run: async (page, ctx) => {
    await admin(page, ctx, false);
    await says(page, 'User management is not switched on yet.');
    const status = (await page.request.get(ctx.baseUrl + LIST)).status();
    expect(status === 404, 'the list answered ' + status);
    return { status };
  } },
  { id: 'UM03', title: 'The admin adds a teacher to a school, then removes that teacher from it', run: async (page, ctx) => {
    await admin(page, ctx);
    const [school] = await schools(ctx);
    const phone = local('971');
    await fillNew(page, ctx, { role: 'Teacher', phone, name: 'Nadia Testwala', school, level: 'Primary' });
    await says(page, 'User added');
    const added = await personRow(ctx, phone);
    expect(added === '1|teacher|Nadia Testwala|' + school.id, 'saved as ' + added);
    await page.getByRole('button', { name: 'Remove from school' }).click();
    await page.getByRole('button', { name: 'Yes, remove' }).click();
    await says(page, 'Removed from school');
    const kept = await personRow(ctx, phone);
    expect(/^1\|.*\|Nadia Testwala\|none$/.test(kept), 'after the removal: ' + kept);
    return { data: 'checked' };
  } },
  { id: 'UM04', title: 'Adding a number that is already on record shows who holds it before anything is saved', run: async (page, ctx) => {
    await admin(page, ctx);
    const [a, b] = await schools(ctx);
    const phone = local('972');
    await ctx.sql("insert into users (phone_number, name, role, school_id, school_name) values ('" + stored(phone) + "', 'Rabia Testwala', 'teacher', '" + a.id + "', '" + a.name.replace(/'/g, "''") + "')");
    const before = await personRow(ctx, phone);
    await fillNew(page, ctx, { role: 'Principal', phone, name: 'Rabia Testwala', school: b });
    await says(page, /Rabia Testwala is already on record: Teacher/);
    await page.getByRole('button', { name: 'Cancel' }).click();
    const after = await personRow(ctx, phone);
    expect(after === before, 'was ' + before + ', now ' + after);
    return { data: 'checked' };
  } },
  { id: 'UM05', title: 'A school with people in it cannot be deactivated', run: async (page, ctx) => {
    await admin(page, ctx);
    const [school] = await schools(ctx);
    await page.goto(ctx.baseUrl + '/portal/admin/schools/' + school.id, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Deactivate school' }).click();
    await page.getByRole('button', { name: 'Yes, deactivate' }).click();
    await says(page, /^Still here: .* Move them first\.$/);
    const active = await one(ctx, "select is_active from schools where id = '" + school.id + "'");
    expect(/^t/.test(active), 'the school is_active is ' + active);
    return { data: 'checked' };
  } },
  { id: 'UM06', title: 'A teacher or a coach cannot open User management or read its lists', run: async (page, ctx) => {
    await setSetting(ctx, 'portal_user_management', 'true');
    const seen = {};
    for (const role of ['teacher', 'coach']) {
      await page.context().clearCookies();
      await asRole(page, ctx, role, 'v2');
      await page.goto(ctx.baseUrl + HOME, { waitUntil: 'domcontentloaded' });
      const landed = await settledPath(page, HOME);
      expect(!landed.startsWith('/portal/admin'), 'a ' + role + ' stayed on ' + landed);
      const status = (await page.request.get(ctx.baseUrl + LIST)).status();
      expect(status === 403, 'the list answered a ' + role + ' with ' + status);
      seen[role] = { landed, status };
    }
    return seen;
  } },
  { id: 'UM07', title: 'The admin adds a school, deactivates it and makes it active again', run: async (page, ctx) => {
    await admin(page, ctx);
    const name = 'Testwala Weblane School';
    const row = () => one(ctx, "select count(*) || '|' || bool_and(is_active) from schools where name = '" + name + "'");
    await page.goto(ctx.baseUrl + '/portal/admin/schools/new', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('school-name').fill(name);
    await page.getByRole('button', { name: /Sector or district/ }).click();
    await page.getByRole('dialog').getByRole('button').filter({ hasText: /[A-Za-z]/ }).first().click();
    await page.getByTestId('school-save').click();
    await says(page, 'School added');
    const added = await row();
    expect(added === '1|true', 'after adding: ' + added);
    await page.getByRole('button', { name: 'Deactivate school' }).click();
    await page.getByRole('button', { name: 'Yes, deactivate' }).click();
    await page.getByRole('button', { name: 'Make active again' }).waitFor({ state: 'visible', timeout: 20000 });
    const off = await row();
    expect(off === '1|false', 'after deactivating: ' + off);
    const offered = await (await page.request.get(ctx.baseUrl + '/api/portal/user-admin/schools?status=active&page=1&q=' + encodeURIComponent(name))).json();
    expect(offered.total === 0, 'an inactive school is still offered');
    await page.getByRole('button', { name: 'Make active again' }).click();
    await page.getByRole('button', { name: 'Deactivate school' }).waitFor({ state: 'visible', timeout: 20000 });
    const on = await row();
    expect(on === '1|true', 'after reactivating: ' + on);
    return { data: 'checked' };
  } },
  { id: 'UM08', title: 'In Urdu the page turns right-to-left and an English school name keeps its own order', run: async (page, ctx) => {
    await admin(page, ctx);
    const [school] = await schools(ctx);
    const id = await one(ctx, "select id from users where school_id = '" + school.id + "' and role = 'teacher' and deleted_at is null limit 1");
    await page.getByRole('button', { name: 'اردو' }).click();
    await says(page, 'صارفین کا انتظام');
    expect(await page.locator('div[dir="rtl"][lang="ur"]').count() > 0, 'the page did not turn right-to-left');
    await page.goto(ctx.baseUrl + HOME + '/' + id, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'اسکول سے ہٹائیں' }).click();
    const text = await page.getByRole('dialog').innerText();
    expect(text.includes('\u2066' + school.name + '\u2069'), 'the school name is not one unbroken run in the question');
    return { rtl: true };
  } },
  { id: 'UM09', title: 'Changing a number to one another working teacher holds is refused, and neither account changes', run: async (page, ctx) => {
    await admin(page, ctx);
    const [school] = await schools(ctx);
    const [a, b] = [local('973'), local('974')];
    for (const [phone, name] of [[a, 'Amna Testwala'], [b, 'Sana Testwala']]) {
      await ctx.sql("insert into users (phone_number, name, role, school_id) values ('" + stored(phone) + "', '" + name + "', 'teacher', '" + school.id + "')");
    }
    const before = [await personRow(ctx, a), await personRow(ctx, b)];
    const id = await one(ctx, "select id from users where phone_number = '" + stored(a) + "'");
    await page.goto(ctx.baseUrl + HOME + '/' + id, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('user-phone').fill(b);
    await page.getByTestId('user-save').click();
    await says(page, /already used by another account/);
    const after = [await personRow(ctx, a), await personRow(ctx, b)];
    expect(after.join() === before.join(), 'was ' + before.join() + ', now ' + after.join());
    return { data: 'checked' };
  } },
  { id: 'UM10', title: 'A number that is not a full mobile number is named, and nobody is added', run: async (page, ctx) => {
    await admin(page, ctx);
    const [school] = await schools(ctx);
    await fillNew(page, ctx, { role: 'Teacher', phone: ['0300', '975'].join(''), name: 'Hina Testwala', school, level: 'Primary' });
    await says(page, 'That is not a mobile number. It starts with 03 and has 11 digits.');
    const made = await one(ctx, "select count(*) from users where name = 'Hina Testwala'");
    expect(made === '0', made + ' account(s) made');
    return { data: 'checked' };
  } },
];

module.exports = { feature: 'user-management', spec: 'tests/features/web/user-management.feature', scenarios };
