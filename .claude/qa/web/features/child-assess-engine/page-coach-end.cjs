// page-coach-end — the coach's End this section in RDF auto (bd-q8wt5e.41.2): CT181. Driven through the coach page on
// the phone: the demo coach signs in, checks the microphone on the pre-flight (the fake microphone speaking), opens the
// demo school's Grade 3, marks child 1 Present, picks RDF auto and taps Start; the child's page runs in the page's frame
// with a real session, so the session's events and the Results page are the server's.
'use strict';
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');

// the coach page's own rows (the demo coach's mode, the Learning assessment) join the content switches, all put back after
const COACH = () => ({ ...require('../../flows/lessons-lib.cjs').modeSettings('coachV2'), ...require('../../flows/leader-assess.cjs').BASE });
const ROWS = { sa_rdf_w3_forms: true, sa_end_section: true, sa_results_view: true, sa_r8_counts: false, sa_r28_letter_pick: false, sa_r28_ceiling: false };

async function startRdfAuto(ph, ctx, rows, opts = {}) {
  const LA = require('../../flows/leader-assess.cjs');
  const LL = require('../../flows/lessons-lib.cjs');
  const page = ph.page;
  await LA.ready(ctx);
  await LA.clearDay(ctx);
  void rows; // set (and put back) by the caller's withSwitches
  await LL.asRole(page, ctx, 'coach');
  for (let end = Date.now() + 75000; ;) {
    await LL.go(page, ctx, '/portal/leader/assess');
    await page.getByText('English', { exact: true }).first().click({ timeout: 8000 }).catch(() => {});
    if (/Which school\?/.test(await LL.waitText(page, /Which school\?/, 8000))) break;
    if (Date.now() > end) await LL.seeText(page, /Which school\?/, 'the Learning assessment', 1000);
    await L.sleep(5000);
  }
  if (opts.getReady) {
    // the Get ready card: the demo school's Grade 3 put on the phone before the visit (flows/leader-assess.cjs LP27)
    await LL.seeText(page, /Get ready for offline/, 'the Learning assessment');
    for (const b of await page.locator('input[type="checkbox"]').all()) if (await b.isChecked()) await b.uncheck();
    await page.locator('label', { hasText: LA.SCHOOL }).locator('input[type="checkbox"]').check();
    const g3 = page.locator('[role="group"]').first().locator('button', { hasText: /^\s*3\s*$/ });
    if (await g3.count() && await g3.getAttribute('aria-pressed') !== 'true') await g3.click();
    await page.getByRole('button', { name: /^Get ready$/ }).click();
    await LL.seeText(page, /Ready for offline ✓/, 'Get ready', 180000);
  }
  await page.getByText(LA.SCHOOL, { exact: true }).last().click();
  await page.getByText('Grade 3', { exact: true }).first().click().catch(() => {});
  // the pre-flight: the microphone checked (the fake one speaks), heard, then Ready
  const pre = page.getByTestId('assess-preflight');
  if (await pre.isVisible({ timeout: 8000 }).catch(() => false)) {
    await page.getByRole('button', { name: /Check the microphone/ }).click();
    await page.getByRole('button', { name: /I heard it/ }).click({ timeout: 20000 });
    await page.getByTestId('assess-mic-ok').waitFor({ timeout: 10000 });
    await page.getByTestId('assess-preflight-ready').click();
  } else {
    await page.getByRole('button', { name: /^Ready/ }).click().catch(() => {});
  }
  await LL.seeText(page, /Test these children/, 'the day\'s list', 20000);
  await page.getByText('Present', { exact: true }).first().click();
  // the handover: RDF auto, then Start
  const rdf = page.locator('label', { hasText: 'RDF auto' }).locator('input').first();
  await rdf.waitFor({ timeout: 15000 });
  if (!(await rdf.isChecked())) await rdf.check();
  await page.getByRole('button', { name: /^Start/ }).first().click();
  const el = page.locator('iframe[src*="/sa/play.html"]').first();
  await el.waitFor({ timeout: 30000 });
  const src = new URL(await el.getAttribute('src'), ctx.baseUrl);
  L.expect(src.searchParams.get('block') === 'rdf_auto', 'the child\'s page opened block ' + src.searchParams.get('block') + ', not rdf_auto');
  ph.session = src.searchParams.get('s');
  ph.target = page.frames().find((f) => /\/sa\/play\.html/.test(f.url()));
  await ph.target.waitForFunction(() => window.__sae && window.__sae.runner, null, { timeout: 30000 });
  return ph;
}

const runs = {
  async CT181(page, ctx) {
    // OFF first is impossible to order cheaply (the server holds an ON 60 s): ON, then OFF
    const on = await P.withSwitches(ctx, { ...COACH(), ...ROWS, sa_r20_auto_end_section: true }, (b) => (b.ui || {}).r20_auto_end_section === true && (b.ui || {}).end_section === true, () =>
      L.phone(page, ctx, { mic: 'speech' }, async (ph) => {
        await startRdfAuto(ph, ctx, { ...ROWS, sa_r20_auto_end_section: true });
        // the child goes to the first Urdu part's first word; the coach ends the section there
        await P.drive(ph, (v) => v.phase === 'running' && /^ur\./.test(v.task.id), { what: 'the first Urdu part', ms: 150000 });
        const v0 = await ph.view();
        const btn = ph.page.getByTestId('assess-end-section');
        await btn.waitFor({ timeout: 10000 });
        await btn.click();
        await ph.page.getByRole('button', { name: /^End section$/ }).click({ timeout: 5000 });
        const v1 = await ph.until((v) => v.task && !/^ur\./.test(v.task.id), 'the test to go on at the next subject', 30000);
        const res = await ph.results();
        const ended = res.find((r) => r.task_id === v0.task.id);
        const urdu = res.filter((r) => /^ur\./.test(r.task_id));
        L.expect(ended && ended.stop_reason === 'end_section', 'the part on show ended as ' + (ended && ended.stop_reason));
        const after = urdu.filter((r) => r.task_id !== v0.task.id);
        L.expect(after.length && after.every((r) => r.stop_reason === 'skipped_end_section'), 'the rest of Urdu: ' + JSON.stringify(after.map((r) => [r.task_id, r.stop_reason])));
        // the server keeps one end_section event, by the coach
        let kept = [];
        for (const end = Date.now() + 60000; Date.now() < end; await L.sleep(2000)) { kept = (await ph.serverEvents()).filter((e) => e.type === 'end_section'); if (kept.length) break; }
        L.expect(kept.length === 1 && JSON.stringify(kept[0]).includes('coach'), 'the session keeps ' + kept.length + ' end_section event(s): ' + JSON.stringify(kept).slice(0, 300));
        // the Results page: How it ended
        const id = await ctx.sql('select id::text from child_test_sessions where id::text = ' + L.q(ph.session) + ' or client_session_id::text = ' + L.q(ph.session) + ' limit 1');
        const results = await ph.context.newPage();
        await results.goto(ctx.baseUrl + '/portal/leader/assess/results/' + (id || ph.session));
        const LL = require('../../flows/lessons-lib.cjs');
        const t = await LL.waitText(results, /How it ended/, 20000);
        L.expect(/How it ended/.test(t), 'the Results page has no "How it ended": ' + t.slice(0, 300));
        L.expect(/Ended by the coach/.test(t) && /Skipped/.test(t), 'the Results page does not say "Ended by the coach" and "Skipped": ' + t.slice(0, 600));
        L.expect(!/end_section|skipped_end_section/.test(t), 'the Results page shows the code: ' + t.slice(0, 400));
        return { part: v0.task.id, ended: ended.stop_reason, skipped: after.map((r) => r.task_id), next: v1.task.id, kept: kept.map((e) => e.value || e.data || null) };
      }));
    const off = await P.withSwitches(ctx, { ...COACH(), ...ROWS, sa_r20_auto_end_section: false }, (b) => !(b.ui || {}).r20_auto_end_section && (b.ui || {}).end_section === true, () =>
      L.phone(page, ctx, { mic: 'speech' }, async (ph) => {
        // the portal reads its switches through a 30 s cache: wait it out after the OFF
        await L.sleep(31000);
        await startRdfAuto(ph, ctx, { ...ROWS, sa_r20_auto_end_section: false });
        await P.drive(ph, (v) => v.phase === 'running' && /^ur\./.test(v.task.id), { what: 'the first Urdu part', ms: 150000 });
        const shown = await ph.page.getByTestId('assess-end-section').count();
        L.expect(!shown, 'RDF auto with sa_r20_auto_end_section off shows End this section');
        return { end_section_buttons: shown };
      }));
    return { on, off };
  },
};

const order = { CT181: 90 };
module.exports = { runs, order, startRdfAuto, COACH };
