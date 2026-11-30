// child-assess-coach/gb — "Add a child" (sa_add_child) at a Gilgit-Baltistan school and, as before, at an ICT one:
// CT305 CT313 CT315 CT311 (bd-q8wt5e.41.5).
//
// The demo network's schools are all Islamabad (ICT) ones, so each scenario adds the school it needs to the run's own
// database (_lib gbSchool: region 'Gilgit-Baltistan' — the region registry's moawin row — or 'Urban-I' for an ICT one,
// linked to the demo coach, with the roster asked for) and removes everything at it afterwards. "Yesterday" is the
// rows of today's visit moved back a day: the draws marked tested, their day key dated yesterday.
'use strict';
const crypto = require('crypto');
const X = require('./_lib.cjs');
const { LA, L } = X;

const expect = L.expect;
const NO_LIST = 'This school has no class list for this grade yet.';
const ALL_TESTED = 'Every child in this grade has been tested this term.';

// the Learning assessment at `school`, `grade` (null: no grade step, every grade off): the page's text afterwards
async function openAt(page, ctx, school, grade) {
  await X.openAssess(page, ctx);
  await page.getByText(school, { exact: true }).last().click();
  if (grade) await page.getByText('Grade ' + grade, { exact: true }).first().click();
  const ready = page.getByRole('button', { name: /^Ready/ });
  const landed = page.getByText(/Test these children|This school has no class list|Every child in this grade has been tested|This school is not on your list/).first();
  await ready.or(landed).first().waitFor({ timeout: 30000 });
  if (await ready.isVisible().catch(() => false)) await ready.click();
  await landed.waitFor({ timeout: 30000 });
  await page.waitForTimeout(800);
  return L.bodyText(page);
}
const hasAdd = async (page) => (await page.locator('[data-testid="assess-add-child"]').count()) > 0;
async function addChild(page, name) {
  await page.locator('[data-testid="assess-add-child"]').click();
  const form = page.locator('[data-testid="assess-add-child-form"]');
  await form.locator('input[type="text"]').first().fill(name);
  await form.getByRole('button', { name: 'Add to the list', exact: true }).click();
  await page.locator('[data-testid^="assess-child-"]').filter({ hasText: name }).first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(500);
}
const forgetVisits = (page) => page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('assess:')) localStorage.removeItem(k); });

// "yesterday": the school's draws tested, their visit (day key) dated yesterday; the phone's memory of today cleared
async function moveToYesterday(ctx, page, schoolId) {
  const s = X.q(schoolId);
  await ctx.sql("update child_test_draws set status = 'tested', tested_at = now() - interval '1 day', "
    + "visit_key = regexp_replace(visit_key, ':[0-9]{4}-[0-9]{2}-[0-9]{2}', ':' || to_char((now() at time zone 'Asia/Karachi') - interval '1 day', 'YYYY-MM-DD')) "
    + "where school_id = " + s + " and visit_key is not null");
  await forgetVisits(page);
}
// The draws at a school by status, and today's draws named (the day list)
const drawsAt = (ctx, id) => ctx.sql("select coalesce(string_agg(st.student_name || ':' || d.status || ':' || coalesce(d.list_slot, ''), ',' order by d.created_at, d.draw_rank), '') "
  + 'from child_test_draws d join students st on st.id = d.student_id where d.school_id = ' + X.q(id));
const zaras = (ctx) => ctx.sql("select count(*) from students where student_name = 'Zara'");

const ADD = { sa_add_child: true };

const runs = {
  CT305: async (page, ctx) => {
    await LA.ready(ctx);
    const gb = await X.gbSchool(ctx, { roster: {} });
    try {
      return await X.coach(page, ctx, ADD, async () => {
        await X.settle();
        const zarasBefore = Number(await zaras(ctx));
        const t = await openAt(page, ctx, gb.name, 3);
        expect(t.includes(NO_LIST), 'the empty Grade 3 reads ' + JSON.stringify(t.slice(-300)));
        expect(await hasAdd(page), 'no "Add a child" under the message at a Gilgit-Baltistan school');
        await addChild(page, 'Zara');
        const v = await X.listView(page);
        expect(v.kids.length === 1 && v.kids[0].name === 'Zara', 'today\'s list is ' + JSON.stringify(v.kids.map((k) => k.name)));
        const card = page.locator('[data-testid="assess-child-' + v.kids[0].drawId + '"]');
        expect((await card.innerText()).trim().startsWith('1'), 'Zara is not child 1: ' + JSON.stringify(await card.innerText()));
        for (const b of ['Present', 'Absent', 'Refused']) expect(await card.getByRole('button', { name: b, exact: true }).count() === 1, 'Zara\'s card has no ' + b);
        const r = await X.rosterOf(ctx, gb.id);
        expect(r.classes === 'grade_3:A:morning' && r.students === 'Zara' && r.enrolments === 1, 'the school\'s roster is ' + JSON.stringify(r));
        expect(Number(await zaras(ctx)) === zarasBefore + 1, 'a Zara was written somewhere else too');
        // again: the same list; a second child joins it
        await forgetVisits(page);
        await openAt(page, ctx, gb.name, 3);
        const again = await X.listView(page);
        expect(JSON.stringify(again.kids.map((k) => k.name)) === '["Zara"]', 'opening again lists ' + JSON.stringify(again.kids.map((k) => k.name)));
        await addChild(page, 'Bilal');
        const two = await X.listView(page);
        expect(JSON.stringify(two.kids.map((k) => k.name)) === '["Zara","Bilal"]', 'a second child added: ' + JSON.stringify(two.kids.map((k) => k.name)));
        // Present starts her session
        const zara = two.kids[0];
        await page.locator('[data-testid="assess-child-' + zara.drawId + '"]').getByRole('button', { name: 'Present', exact: true }).click();
        await page.getByRole('button', { name: /^Start/ }).first().click();
        await page.locator('iframe[src*="/sa/play.html"]').first().waitFor({ timeout: 30000 });
        const session = await ctx.sql("select id || ':' || item_bank_version || ':' || school_id from child_test_sessions where draw_id = " + X.q(zara.drawId));
        expect(session && session.endsWith(':sa-battery:' + gb.id), 'Present + Start made no self-administered session for Zara (' + session + ')');
        return { roster: r, list: two.kids.map((k) => k.name), session: session.split(':')[0] };
      });
    } finally { await gb.cleanup(); }
  },

  CT313: async (page, ctx) => {
    await LA.ready(ctx);
    const gb = await X.gbSchool(ctx, { roster: {} });
    const ict = await X.gbSchool(ctx, { name: 'E2E ICT School Tarnol', emis: 'E2E-ICT-002', region: 'Urban-I', roster: { 3: 2 } });
    try {
      return await X.coach(page, ctx, ADD, async () => {
        await X.settle();
        // yesterday at the GB school: two children added, both tested
        await openAt(page, ctx, gb.name, 3);
        await addChild(page, 'Zara');
        await addChild(page, 'Bilal');
        await moveToYesterday(ctx, page, gb.id);
        // yesterday at the ICT school: its 2 children listed and tested
        await openAt(page, ctx, ict.name, 3);
        await moveToYesterday(ctx, page, ict.id);
        // today
        const t = await openAt(page, ctx, gb.name, 3);
        expect(t.includes(ALL_TESTED), 'today the GB school reads ' + JSON.stringify(t.slice(-300)));
        expect(await hasAdd(page), 'no "Add a child" under "' + ALL_TESTED + '"');
        await addChild(page, 'Sana');
        const v = await X.listView(page);
        expect(JSON.stringify(v.kids.map((k) => k.name)) === '["Sana"]', 'today\'s list is ' + JSON.stringify(v.kids.map((k) => k.name)));
        const before = await X.rosterOf(ctx, ict.id);
        const ti = await openAt(page, ctx, ict.name, 3);
        expect(ti.includes(ALL_TESTED) && !(await hasAdd(page)), 'the ICT school in the same state reads ' + JSON.stringify(ti.slice(-200)) + (await hasAdd(page) ? ' with "Add a child"' : ''));
        const after = await X.rosterOf(ctx, ict.id);
        expect(JSON.stringify(before) === JSON.stringify(after), 'the ICT school\'s roster changed: ' + JSON.stringify([before, after]));
        return { gb: v.kids.map((k) => k.name), gbDraws: await drawsAt(ctx, gb.id), ict: ALL_TESTED };
      });
    } finally { await gb.cleanup(); await ict.cleanup(); }
  },

  CT315: async (page, ctx) => {
    await LA.ready(ctx);
    const empty = await X.gbSchool(ctx, { name: 'E2E ICT School Nilore', emis: 'E2E-ICT-003', region: 'Urban-I', roster: {} });
    const g5 = await X.gbSchool(ctx, { name: 'E2E ICT School Sihala B', emis: 'E2E-ICT-004', region: 'Urban-I', roster: { 5: 12 } });
    try {
      return await X.coach(page, ctx, ADD, async () => {
        await X.settle();
        const out = {};
        const check = async (label, school, grade) => {
          const before = await X.rosterOf(ctx, school.id);
          const t = await openAt(page, ctx, school.name, grade);
          expect(t.includes(NO_LIST), label + ': the page reads ' + JSON.stringify(t.slice(-200)));
          expect(!(await hasAdd(page)), label + ': "Add a child" shows at an ICT school');
          const after = await X.rosterOf(ctx, school.id);
          expect(JSON.stringify(before) === JSON.stringify(after), label + ': the roster changed ' + JSON.stringify([before, after]));
          out[label] = after;
        };
        await check('empty, Grade 3', empty, 3);
        await check('Grade 3 missing beside a Grade 5 of 12', g5, 3);
        // a child added before any list is drawn (the app's own call; the page offers no button there)
        const before = await X.rosterOf(ctx, empty.id);
        const add = await X.api(page, ctx, '/child', { method: 'POST', body: { schoolId: empty.id, grade: 3, listGrade: 3, firstName: 'Zara', clientChildId: crypto.randomUUID() } });
        expect(add.status !== 200 && !(add.json && add.json.list), 'the add before any list answered ' + add.status + ' ' + JSON.stringify(add.json));
        expect(JSON.stringify(await X.rosterOf(ctx, empty.id)) === JSON.stringify(before), 'the refused add wrote to the roster');
        out.addBeforeList = add.status + ' ' + JSON.stringify(add.json);
        // every grade off
        await X.setRows(ctx, { sa_all_grades: null });
        await X.settle();
        await forgetVisits(page);
        await check('every grade off', empty, null);
        return out;
      });
    } finally { await empty.cleanup(); await g5.cleanup(); }
  },

  CT311: async (page, ctx) => {
    await LA.ready(ctx);
    const gb = await X.gbSchool(ctx, { roster: { 5: 12 } });
    const ict = await X.gbSchool(ctx, { name: 'E2E ICT School Tarnol', emis: 'E2E-ICT-002', region: 'Urban-I', roster: { 5: 12 } });
    const other = await X.gbSchool(ctx, { name: 'E2E GB School Hunza', emis: 'E2E-GB-002', link: false, roster: { 5: 12 } });
    try {
      // every grade off: the day's list is the visit's own (the draw alternates 3 / 5)
      return await X.coach(page, ctx, { ...ADD, sa_all_grades: null }, async () => {
        await X.settle();
        const add = (schoolId, name) => X.api(page, ctx, '/child', { method: 'POST', body: { schoolId, grade: 3, firstName: name, clientChildId: crypto.randomUUID() } });
        const a = await add(gb.id, 'Zara');
        const list = a.json && a.json.list;
        expect(a.status === 200 && list, 'the add before the list answered ' + a.status + ' ' + JSON.stringify(a.json));
        const names = list.children.map((c) => c.firstName);
        expect(Number(list.grade) === 5 && list.children.length === 6 && names[5] === 'Zara' && list.children.slice(0, 5).every((c) => Number(c.grade) === 5),
          'the list is Grade ' + list.grade + ': ' + JSON.stringify(list.children.map((c) => c.firstName + ':' + c.grade))
          + ' (list.grade is rows[0].grade of an unordered read: draw/index.js listFor, bd-q8wt5e.45)');
        const today = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
        expect(String(list.visit && list.visit.visitKey).includes(':' + gb.id + ':' + today), 'the list opened is not today\'s at this school: ' + JSON.stringify(list.visit));
        // the page opens that same drawn list, the added child last — never a list of her alone
        await openAt(page, ctx, gb.name, null);
        const v = await X.listView(page);
        expect(v.kids.length === 6 && v.kids[5].name === 'Zara', 'the page lists ' + JSON.stringify(v.kids.map((k) => k.name)));
        // an ICT school in the same state: refused, nothing drawn or written
        const ib = await X.rosterOf(ctx, ict.id);
        const i = await add(ict.id, 'Zara');
        expect(i.status !== 200 && !(i.json && i.json.list), 'the ICT add answered ' + i.status + ' ' + JSON.stringify(i.json));
        const ia = await X.rosterOf(ctx, ict.id);
        expect(JSON.stringify(ib) === JSON.stringify(ia) && ia.draws === 0, 'the ICT school was written to: ' + JSON.stringify([ib, ia]));
        // a school that is not the coach's: the add is refused and nothing is written there
        const ob = await X.rosterOf(ctx, other.id);
        const o = await add(other.id, 'Zara');
        expect(o.status !== 200 && !(o.json && o.json.list), 'the add at a school not the coach\'s answered ' + o.status + ' ' + JSON.stringify(o.json));
        expect(JSON.stringify(await X.rosterOf(ctx, other.id)) === JSON.stringify(ob), 'the other school was written to');
        // …and the page there: the school picked while linked, the link gone before the list opens: its message only
        const gone = await X.gbSchool(ctx, { name: 'E2E GB School Ghizer', emis: 'E2E-GB-003', roster: {} });
        let notMine;
        try {
          await X.openAssess(page, ctx);
          await page.getByText(gone.name, { exact: true }).last().click();
          await ctx.sql('delete from leader_schools where school_id = ' + X.q(gone.id));
          const ready = page.getByRole('button', { name: /^Ready/ });
          const landed = page.getByText(/Test these children|This school has no class list|Every child in this grade|This school is not on your list|Could not load/).first();
          await ready.or(landed).first().waitFor({ timeout: 30000 });
          if (await ready.isVisible().catch(() => false)) await ready.click();
          await landed.waitFor({ timeout: 30000 });
          notMine = (await L.bodyText(page)).split('Learning Assessment').pop().split('Training Library')[0].trim();
          const answer = await X.api(page, ctx, '/list?schoolId=' + gone.id + '&grade=3');
          expect(!(await hasAdd(page)), 'a school not the coach\'s shows "Add a child"');
          expect(/This school is not on your list\./.test(notMine), 'a school not the coach\'s reads ' + JSON.stringify(notMine) + ', not "This school is not on your list." '
            + '(the server answers its list ' + answer.status + ' ' + JSON.stringify(answer.json) + ': no `reason`, and the page names the message only for reason not_found)',
          { page: notMine, server: { status: answer.status, body: answer.json } });
        } finally { await gone.cleanup(); }
        return { blocked: 'checked: Zara added before the list opens joins the drawn Grade 5 list last (6 children, today\'s day key at this school), the page opens that list, '
          + 'the ICT add is refused with nothing drawn or written, and a school not the coach\'s refuses the add and shows only "This school is not on your list." with no "Add a child". '
          + 'Not driven: a day list for ANOTHER DAY — the app\'s add names no day (the server dates the visit by its own clock), so no request from the page can ask for one; '
          + 'that refusal is the draw\'s own (tests/child-test/L3/sa-add-child-empty-roster.test.js)', list: names };
      });
    } finally { await gb.cleanup(); await ict.cleanup(); await other.cleanup(); }
  },
};

module.exports = { runs, order: { CT305: 20, CT313: 21, CT315: 22, CT311: 23 } };
