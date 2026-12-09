// child-assess-coach/visit — the day's list and the visit bar (sa_per_visit) and the practice school first
// (sa_r19_practice_first): CT175 CT176 CT177 CT178 (bd-q8wt5e.41.5).
'use strict';
const X = require('./_lib.cjs');
const { LA, L } = X;

const SCHOOL = LA.SCHOOL;
const expect = L.expect;

// Set sa_per_visit (null = absent) and wait for the bot's switch cache before any list is drawn.
async function perVisit(ctx, n) {
  await X.setRows(ctx, { sa_per_visit: n });
  await X.settle();
}

async function open(page, ctx, school, grade) {
  await X.openAssess(page, ctx);
  await X.openList(page, school, grade);
  await L.seeText(page, /Test these children/, 'the day\'s list', 30000);
  return X.listView(page);
}

// ── CT178: the practice school first ──────────────────────────────────────────────────────────────────────────────
const HILL = 'Demo Hill School Bhara Kahu'; // the demo network's fourth school, made the practice (SIM) school here
// WhatsApp list rows are clipped to 24 characters with an ellipsis
const isHill = (t) => t === HILL || (typeof t === 'string' && t.endsWith('…') && HILL.startsWith(t.slice(0, -1)));
async function mockGet(ctx, p) { return (await fetch(ctx.mockUrl + p)).json(); }
// /egra from the coach's phone on this run's mock WhatsApp: the school picker's rows (titles), in order
async function egraPicker(ctx, phone) {
  const { last } = await mockGet(ctx, '/outbox?to=' + phone);
  await fetch(ctx.mockUrl + '/inject', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'text', from: phone, text: '/egra' }) });
  for (const end = Date.now() + 15000; Date.now() < end;) {
    const { items } = await mockGet(ctx, '/outbox?to=' + phone + '&after=' + last);
    const pick = (items || []).find((it) => it.list && Array.isArray(it.list.rows));
    if (pick) return { body: pick.txt, rows: pick.list.rows.map((r) => r.title) };
    const other = (items || []).find((it) => it.txt);
    if (other && !pick && Date.now() > end - 5000) return { body: other.txt, rows: [] };
    await X.sleep(500);
  }
  return { body: null, rows: [] };
}
// the coach app's school list: the server's answer (names, practice, visitToday) and the page's own order
async function appSchools(page, ctx) {
  await X.openAssess(page, ctx);
  await page.waitForTimeout(1000);
  const shown = await page.$$eval('[data-testid^="assess-school-"]', (els) => els.filter((e) => /^assess-school-[0-9a-f-]{36}$/.test(e.dataset.testid))
    .map((e) => e.querySelector('span.block.font-semibold').innerText.trim()));
  const r = await X.api(page, ctx, '/schools');
  const server = ((r.json && r.json.schools) || []).map((s) => ({ name: s.name, practice: s.practice, visitToday: s.visitToday }));
  return { shown, server };
}
async function until(fn, ok, ms = 75000) {
  let v = await fn();
  for (const end = Date.now() + ms; !ok(v) && Date.now() < end;) { await X.sleep(5000); v = await fn(); }
  return v;
}

const runs = {
  CT178: async (page, ctx) => {
    await LA.ready(ctx);
    expect(ctx.mockUrl, 'no mock WhatsApp for this run (WEB_MOCK_URL)');
    const coachUser = await X.coachId(ctx);
    const phone = await ctx.sql('select phone_number from users where id = ' + X.q(coachUser));
    const hill = await ctx.sql("select id from schools where emis = 'DEMO-004'");
    // the practice school linked to the coach, and today's visit at the Model School (last by name)
    const linkId = await ctx.sql('insert into leader_schools (leader_user_id, source, school_ext_id, school_name, emis, school_id, name_match_quality) values ('
      + X.q(coachUser) + ", 'niete_ict', 'niete:DEMO-004', " + X.q(HILL) + ", 'DEMO-004', " + X.q(hill) + ", 'exact') returning id");
    const visit = await ctx.sql("insert into observation_field_forms (observer_user_id, rubric_version, visit_context, answers, photos, evidence_review) values ("
      + X.q(coachUser) + ", 'e2e', " + X.q(JSON.stringify({ school_ext_id: 'niete:DEMO-001' })) + "::jsonb, '{}'::jsonb, '[]'::jsonb, '{}'::jsonb) returning id");
    try {
      await ctx.sql('update schools set is_probable_test = true where id = ' + X.q(hill));
      return await X.coach(page, ctx, { sa_r19_practice_first: true, sa_hide_practice: null }, async () => {
        // ON
        const wa = await until(() => egraPicker(ctx, phone), (v) => isHill(v.rows[0]));
        expect(isHill(wa.rows[0]), 'with the switch on /egra\'s school picker starts with ' + JSON.stringify(wa.rows));
        const ownWa = wa.rows.slice(1);
        expect(JSON.stringify(ownWa) === JSON.stringify([...ownWa].sort((a, b) => a.localeCompare(b))) && ownWa.length >= 2, 'after the practice school /egra lists ' + JSON.stringify(ownWa) + ', not by name');
        const app = await until(() => appSchools(page, ctx), (v) => v.shown[0] === HILL);
        expect(app.shown[0] === HILL, 'with the switch on the coach app lists ' + JSON.stringify(app.shown));
        expect(app.shown[1] === SCHOOL, 'today\'s visit (' + SCHOOL + ') is not second, under the practice school: ' + JSON.stringify(app.shown));
        const mark = app.server.find((s) => s.name === HILL);
        expect(mark && mark.practice === true && app.server.filter((s) => s.practice === true).length === 1, 'the server does not mark the practice school (alone) practice: ' + JSON.stringify(app.server));
        // OFF
        await X.setRows(ctx, { sa_r19_practice_first: null });
        const waOff = await until(() => egraPicker(ctx, phone), (v) => v.rows.length > 0 && !isHill(v.rows[0]));
        expect(JSON.stringify(waOff.rows) === JSON.stringify([...waOff.rows].sort((a, b) => a.localeCompare(b))), 'with the switch absent /egra lists ' + JSON.stringify(waOff.rows) + ', not by name');
        const appOff = await until(() => appSchools(page, ctx), (v) => v.shown[0] === SCHOOL);
        const restOff = appOff.shown.slice(1);
        expect(appOff.shown[0] === SCHOOL && JSON.stringify(restOff) === JSON.stringify([...restOff].sort((a, b) => a.localeCompare(b))), 'with the switch absent the coach app lists ' + JSON.stringify(appOff.shown) + ' (today\'s visit first, then by name)');
        expect(appOff.server.every((s) => s.practice === undefined), 'with the switch absent the server still marks practice: ' + JSON.stringify(appOff.server));
        return { on: { whatsapp: wa.rows, app: app.shown }, off: { whatsapp: waOff.rows, app: appOff.shown }, practiceSchool: HILL,
          note: 'the practice school is the demo network\'s fourth school flagged is_probable_test (the demo has no SIM school); "marked practice" is the server\'s practice:true, which the page orders by (it prints no practice label)' };
      });
    } finally {
      await ctx.sql('update schools set is_probable_test = false where id = ' + X.q(hill));
      await ctx.sql('delete from leader_schools where id = ' + X.q(linkId));
      await ctx.sql('delete from observation_field_forms where id = ' + X.q(visit));
    }
  },

  CT175: async (page, ctx) => X.coach(page, ctx, { sa_per_visit: null }, async () => {
    await perVisit(ctx, 3);
    try {
      const v = await open(page, ctx, SCHOOL, 3);
      expect(v.kids.length === 3, 'sa_per_visit 3: the list has ' + v.kids.length + ' children: ' + JSON.stringify(v.kids.map((k) => k.name)));
      expect(v.alternates.length === 2, 'sa_per_visit 3: ' + v.alternates.length + ' alternates: ' + JSON.stringify(v.alternates));
      expect(/Children done 0\/3/.test(v.bar), 'the visit bar reads ' + JSON.stringify(v.bar));
      // mark the first child absent
      const first = v.kids[0];
      await page.locator('[data-testid="assess-child-' + first.drawId + '"]').getByRole('button', { name: 'Absent', exact: true }).click();
      let after = null;
      for (const end = Date.now() + 20000; Date.now() < end;) {
        await page.waitForTimeout(1000);
        after = await X.listView(page);
        if (after.kids.some((k) => k.name === v.alternates[0])) break;
      }
      const names = after.kids.map((k) => k.name);
      expect(names.includes(v.alternates[0]), 'after Absent the first alternate shown (' + v.alternates[0] + ') is not on the list: ' + JSON.stringify(names)
        + '; the alternates were shown as ' + JSON.stringify(v.alternates) + ' and are now ' + JSON.stringify(after.alternates));
      expect(after.alternates.length === 2, 'after Absent the alternates are ' + JSON.stringify(after.alternates) + ' (not topped up to 2)');
      expect(!after.alternates.includes(v.alternates[0]), 'the alternate who moved up is still among the alternates');
      return { before: { kids: v.kids.map((k) => k.name), alternates: v.alternates, bar: v.bar }, after: { kids: names, alternates: after.alternates } };
    } finally { await X.setRows(ctx, { sa_per_visit: null }); }
  }),

  CT176: async (page, ctx) => X.coach(page, ctx, { sa_per_visit: null }, async () => {
    try {
      await perVisit(ctx, null);
      // a visit's list drawn with 5 children (the switch absent): Grade 3 at the Model School
      const five = await open(page, ctx, SCHOOL, 3);
      expect(five.kids.length === 5 && five.alternates.length === 2, 'with sa_per_visit absent a new visit lists ' + five.kids.length + ' children and ' + five.alternates.length + ' alternates');
      expect(/Children done 0\/5/.test(five.bar), 'the bar reads ' + JSON.stringify(five.bar));
      await perVisit(ctx, 3);
      // the switch is live: a list drawn now (Grade 5 at the Model School) holds 3
      const fresh = await open(page, ctx, SCHOOL, 5);
      expect(fresh.kids.length === 3, 'with sa_per_visit 3 a list drawn now has ' + fresh.kids.length + ' children (the switch is not live)');
      // and the list drawn before keeps its size and its children
      const again = await open(page, ctx, SCHOOL, 3);
      expect(JSON.stringify(again.kids.map((k) => k.name)) === JSON.stringify(five.kids.map((k) => k.name)), 'the list drawn at 5 changed: ' + JSON.stringify(again.kids.map((k) => k.name)) + ' vs ' + JSON.stringify(five.kids.map((k) => k.name)));
      expect(JSON.stringify(again.alternates) === JSON.stringify(five.alternates), 'its alternates changed: ' + JSON.stringify(again.alternates) + ' vs ' + JSON.stringify(five.alternates));
      expect(/Children done 0\/5/.test(again.bar), 'the reopened list\'s bar reads ' + JSON.stringify(again.bar));
      return { drawnAt5: five.kids.map((k) => k.name), alternates: five.alternates, newListAt3: fresh.kids.length, reopened: again.kids.map((k) => k.name) };
    } finally { await X.setRows(ctx, { sa_per_visit: null }); }
  }),

  CT177: async (page, ctx) => X.coach(page, ctx, { sa_per_visit: null }, async () => {
    try {
      await perVisit(ctx, 3);
      const v = await open(page, ctx, SCHOOL, 3);
      expect(v.label === 'Time for the whole visit (3 children)', 'the label reads ' + JSON.stringify(v.label));
      expect(v.clock === '00:00 / 60:00', 'the clock reads ' + JSON.stringify(v.clock));
      const big = await page.locator('[data-testid="assess-visit-clock"]').evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      const small = await page.locator('[data-testid="assess-visit-time-label"]').evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      expect(big >= 1.5 * small, 'the clock (' + big + 'px) is not large beside its label (' + small + 'px)');
      // Urdu: the page's own language button, on the same list
      await page.getByRole('button', { name: 'اردو', exact: true }).click();
      await page.waitForFunction(() => /بچوں/.test((document.querySelector('[data-testid="assess-visit-time-label"]') || {}).innerText || ''), null, { timeout: 10000 });
      const ur = await X.listView(page);
      const strip = (s) => String(s || '').replace(/[⁦-⁩]/g, '');
      expect(strip(ur.label) === 'پورے دورے کا وقت (۳ بچوں کے لیے)', 'the Urdu label reads ' + JSON.stringify(ur.label));
      // English digits in Urdu too (the Urdu zero «۰» reads as a dot), painted left to right inside the RTL page
      expect(strip(ur.clock) === '00:00 / 60:00', 'the Urdu clock reads ' + JSON.stringify(ur.clock));
      expect(!/[۰-۹٠-٩]/.test(ur.clock || ''), 'the Urdu clock has Urdu or Arabic-Indic digits: ' + JSON.stringify(ur.clock));
      const paint = await page.evaluate(() => {
        const span = document.querySelector('[data-testid="assess-visit-clock"] [dir="ltr"]');
        const t = span && span.firstChild;
        if (!t || !t.textContent) return null;
        const s = t.textContent;
        const at = (i) => { const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 1); return r.getBoundingClientRect().left; };
        const digits = [...s].map((c, i) => (/\d/.test(c) ? i : -1)).filter((i) => i >= 0);
        return { dir: getComputedStyle(span).direction, firstLeft: at(digits[0]), lastLeft: at(digits[digits.length - 1]) };
      });
      expect(paint && paint.dir === 'ltr' && paint.firstLeft < paint.lastLeft, 'the Urdu clock does not paint left to right: ' + JSON.stringify(paint));
      await page.getByRole('button', { name: 'English', exact: true }).click();
      // the clock runs from the first Present (the server's session started_at): mark child 1 present, then move that
      // start back to 59 and to 61 minutes ago and read the clock's colour each time
      const first = v.kids[0];
      await page.locator('[data-testid="assess-child-' + first.drawId + '"]').getByRole('button', { name: 'Present', exact: true }).click();
      await page.getByRole('button', { name: /^Start/ }).first().click();
      const sid = async () => ctx.sql('select id from child_test_sessions where draw_id = ' + X.q(first.drawId));
      for (const end = Date.now() + 20000; !(await sid()) && Date.now() < end;) await page.waitForTimeout(1000);
      const session = await sid();
      expect(session, 'Present made no session for ' + first.name);
      const at = async (min) => {
        await ctx.sql("update child_test_sessions set started_at = now() - interval '" + min + " minutes' where id = " + X.q(session));
        const r = await open(page, ctx, SCHOOL, 3);
        return { clock: r.clock, red: r.clockRed };
      };
      const m59 = await at(59);
      expect(/^59:\d\d \/ 60:00$/.test(m59.clock) && m59.red === false, 'at 59 minutes the clock reads ' + JSON.stringify(m59));
      const m61 = await at(61);
      expect(/^61:\d\d \/ 60:00$/.test(m61.clock) && m61.red === true, 'at 61 minutes the clock reads ' + JSON.stringify(m61));
      // a list drawn at 5 (the switch absent) reads as today
      // (a new visit: the server's rows and this phone's memory of the visit above both cleared)
      await X.clearAll(ctx);
      await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('assess:')) localStorage.removeItem(k); });
      await perVisit(ctx, null);
      const five = await open(page, ctx, SCHOOL, 3);
      expect(five.label === 'Time for the whole visit (5 children)' && five.clock === '00:00 / 45:00', 'a list drawn at 5 reads ' + JSON.stringify([five.label, five.clock]));
      return { at3: [v.label, v.clock], m59, m61, urdu: [strip(ur.label), strip(ur.clock)], at5: [five.label, five.clock], fontPx: { clock: big, label: small } };
    } finally {
      await page.evaluate(() => localStorage.setItem('niete-assess-lang', 'en')).catch(() => {});
      await X.setRows(ctx, { sa_per_visit: null });
    }
  }),
};

module.exports = { runs, order: { CT178: 1, CT175: 1, CT177: 2, CT176: 3 } };
