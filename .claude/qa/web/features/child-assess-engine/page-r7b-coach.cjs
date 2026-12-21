// page-r7b-coach — round 7b, the coach's controls and the stops the session keeps (bd-kbo9h0.31.25; moved here from
// child-test.feature, ids unchanged): CT109 (End test and Restart test), CT111 (coach-led End this section), CT112 (RDF
// auto, a silent read-aloud part: the reminder and one repeat), CT100 (every skip and stop is one kept event).
// CT109 / CT111 / CT100 run through the coach page on the phone (as page-coach-end.cjs: the demo coach, the demo school's
// Grade 3, child 1 Present, the block picked on the hand-over, Start): the child's page is the page's frame with a real
// session, so the events, the set-aside rows and the Results page are the server's. CT112 runs the page standalone with
// the probe's microphone (a tone at the level the driver sets: 0 = a working microphone that hears nobody).
'use strict';
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');

const LA = () => require('../../flows/leader-assess.cjs');
const LL = () => require('../../flows/lessons-lib.cjs');
const COACH = () => ({ ...LL().modeSettings('coachV2'), ...LA().BASE });

// The coach page: the Learning assessment, the demo school's Grade 3, the pre-flight (the fake microphone speaks), the
// day's list. Returns the first child's draw id.
async function toList(ph, ctx) {
  const page = ph.page;
  await LA().ready(ctx);
  await LA().clearDay(ctx);
  await LL().asRole(page, ctx, 'coach');
  for (let end = Date.now() + 75000; ;) {
    await LL().go(page, ctx, '/portal/leader/assess');
    await page.getByText('English', { exact: true }).first().click({ timeout: 8000 }).catch(() => {});
    if (/Which school\?/.test(await LL().waitText(page, /Which school\?/, 8000))) break;
    if (Date.now() > end) await LL().seeText(page, /Which school\?/, 'the Learning assessment', 1000);
    await L.sleep(5000);
  }
  await page.getByText(LA().SCHOOL, { exact: true }).last().click();
  await page.getByText('Grade 3', { exact: true }).first().click().catch(() => {});
  const pre = page.getByTestId('assess-preflight');
  if (await pre.isVisible({ timeout: 8000 }).catch(() => false)) {
    await page.getByRole('button', { name: /Check the microphone/ }).click();
    await page.getByRole('button', { name: /I heard it/ }).click({ timeout: 20000 });
    await page.getByTestId('assess-mic-ok').waitFor({ timeout: 10000 });
    await page.getByTestId('assess-preflight-ready').click();
  } else {
    await page.getByRole('button', { name: /^Ready/ }).click().catch(() => {});
  }
  await LL().seeText(page, /Test these children/, 'the day\'s list', 20000);
  const li = page.locator('li[data-testid^="assess-child-"]').first();
  return (await li.getAttribute('data-testid')).replace('assess-child-', '');
}
// On the hand-over: pick the block by its label (RDF auto / RDF manual), Start, and bind the child's page.
async function handover(ph, ctx, label, block) {
  const page = ph.page;
  const r = page.locator('label', { hasText: label }).locator('input').first();
  await r.waitFor({ timeout: 15000 });
  if (!(await r.isChecked())) await r.check();
  await page.getByRole('button', { name: /^Start/ }).first().click();
  const el = page.locator('iframe[src*="/sa/play.html"]').first();
  await el.waitFor({ timeout: 30000 });
  const src = new URL(await el.getAttribute('src'), ctx.baseUrl);
  L.expect(src.searchParams.get('block') === block, 'the child\'s page opened block ' + src.searchParams.get('block') + ', not ' + block);
  ph.session = src.searchParams.get('s');
  for (let end = Date.now() + 15000; Date.now() < end; await L.sleep(300)) { ph.target = page.frames().find((f) => /\/sa\/play\.html/.test(f.url()) && f.url().includes(ph.session)); if (ph.target) break; }
  await ph.target.waitForFunction(() => window.__sae && window.__sae.runner, null, { timeout: 30000 });
  return ph.session;
}
async function start(ph, ctx, label, block) {
  const drawId = await toList(ph, ctx);
  await ph.page.locator('[data-testid="assess-child-' + drawId + '"]').getByRole('button', { name: 'Present', exact: true }).click();
  await handover(ph, ctx, label, block);
  return drawId;
}
const sessionRow = async (ctx, drawId) => {
  const r = await ctx.sql('select id || \'|\' || coalesce(client_session_id::text, \'\') || \'|\' || status from child_test_sessions where draw_id = ' + L.q(drawId));
  const [id, client, status] = String(r || '').split('|');
  return id ? { id, client, status } : null;
};
const eventsOf = async (ctx, sessionId) => JSON.parse((await ctx.sql('select coalesce(device->\'events\', \'[]\'::jsonb)::text from child_test_sessions where id = ' + L.q(sessionId))) || '[]');
async function keptUntil(ctx, sessionId, type, n = 1, ms = 60000) {
  let kept = [];
  for (const end = Date.now() + ms; Date.now() < end; await L.sleep(2000)) { kept = (await eventsOf(ctx, sessionId)).filter((e) => e.type === type); if (kept.length >= n) break; }
  return kept;
}
// RDF manual: the coach's screens before each part, Next on each card (coach-led, the coach presses it)
const manualPolicy = (ph) => async (v) => {
  if (v.phase === 'running' && v.cell != null) {
    await L.sleep(600);
    const b = ph.target.locator('.sae-run-cell .sa-next').first();
    if (await b.isVisible().catch(() => false)) { await b.click().catch(() => {}); return 'next-card'; }
  }
  return false;
};

const ROWS = { sa_rdf_w3_forms: true, sa_rdf_manual: true, sa_end_test_restart: true, sa_end_section: true, sa_results_view: true };
const served = (b) => { const u = b.ui || {}; return u.end_test_restart === true && u.end_section === true && u.rdf_manual === true; };

const runs = {
  // ── CT109: End test, then Restart test ──────────────────────────────────────────────────────────────────────────
  async CT109(page, ctx) {
    return P.withSwitches(ctx, { ...COACH(), ...ROWS }, served, () => L.phone(page, ctx, { mic: 'speech' }, async (ph) => {
      const drawId = await start(ph, ctx, 'RDF auto', 'rdf_auto');
      const firstPhone = ph.session;
      await P.drive(ph, (v) => v.phase === 'running' && /^ur\./.test(v.task.id), { what: 'the first Urdu part', ms: 150000 });
      const end = ph.page.getByTestId('assess-end-test');
      await end.waitFor({ timeout: 10000 });
      L.expect(/End test \(coach\)/.test(await end.innerText()), 'the corner button reads ' + JSON.stringify(await end.innerText()));
      await end.click(); // one tap, no hold
      const ask = ph.page.getByTestId('assess-ask-end');
      await ask.waitFor({ timeout: 5000 });
      const askText = await ask.innerText();
      L.expect(/End .*test\?/.test(askText) && /Keep going/.test(askText) && /End test/.test(askText), 'the question reads ' + JSON.stringify(askText));
      await ask.getByRole('button', { name: 'End test', exact: true }).click();
      // back on the list: the child Stopped, with Restart test
      await LL().seeText(ph.page, /Test these children/, 'the list after End test', 30000);
      const row = ph.page.locator('[data-testid="assess-child-' + drawId + '"]');
      await row.getByText('Stopped', { exact: true }).waitFor({ timeout: 10000 });
      const restart = ph.page.getByTestId('assess-restart-' + drawId);
      L.expect(await restart.isVisible(), 'no Restart test on the stopped child');
      const s1 = await sessionRow(ctx, drawId);
      L.expect(s1 && s1.client === firstPhone, 'the session is not the first phone\'s: ' + JSON.stringify(s1));
      const endTest = await keptUntil(ctx, s1.id, 'end_test');
      L.expect(endTest.length === 1, endTest.length + ' end_test events kept: ' + JSON.stringify(endTest).slice(0, 300));
      // the first attempt's rows on the server before the restart (the part on show, ended by the coach)
      for (const until = Date.now() + 30000; Date.now() < until; await L.sleep(2000)) if (Number(await ctx.sql('select count(*) from child_test_blocks where session_id = ' + L.q(s1.id))) > 0) break;
      const before = (await ctx.sql('select coalesce(string_agg(block, \',\' order by block), \'\') from child_test_blocks where session_id = ' + L.q(s1.id))).split(',').filter(Boolean);
      // Restart test, and start again
      await restart.click();
      await handover(ph, ctx, 'RDF auto', 'rdf_auto');
      const secondPhone = ph.session;
      L.expect(secondPhone && secondPhone !== firstPhone, 'the restarted attempt has the same phone id ' + secondPhone);
      let s2 = null;
      for (const until = Date.now() + 30000; Date.now() < until; await L.sleep(1500)) { s2 = await sessionRow(ctx, drawId); if (s2 && s2.client === secondPhone) break; }
      L.expect(s2 && s2.id === s1.id && s2.client === secondPhone, 'the new attempt is not on the same child\'s session with the new phone id: ' + JSON.stringify({ s1, s2, secondPhone }));
      const restarts = await keptUntil(ctx, s1.id, 'restart');
      L.expect(restarts.length === 1, restarts.length + ' restart events kept');
      // the ended attempt set aside: its rows renamed zz.r1_*, never scored
      const rows = (await ctx.sql('select coalesce(string_agg(block || \':\' || coalesce(ai_status, \'\') || \':\' || coalesce(ai_reason, \'\'), \',\' order by block), \'\') from child_test_blocks where session_id = ' + L.q(s1.id))).split(',').filter(Boolean);
      const aside = rows.filter((r) => /^zz\.r1_/.test(r));
      L.expect(before.length > 0 && aside.length === before.length, 'the ended attempt\'s ' + before.length + ' row(s) ' + JSON.stringify(before) + ' are not all set aside: ' + JSON.stringify(rows));
      L.expect(aside.every((r) => !/:scored:/.test(r)), 'a set-aside row is scored: ' + JSON.stringify(aside));
      // never on Results
      const res = await ph.page.request.get(ctx.baseUrl + '/api/portal/leader/child-test/sa/session/' + s1.id + '/results');
      const body = await res.text();
      L.expect(res.status() === 200, 'the results read answered ' + res.status());
      L.expect(!/zz\.r\d/.test(body), 'a set-aside row is on Results: ' + body.slice(0, 300));
      return { end_test_kept: endTest.length, question: askText.replace(/\s+/g, ' '), stopped: true, phone: { first: firstPhone, restarted: secondPhone }, set_aside: aside, restart_kept: restarts.length };
    }));
  },

  // ── CT111: coach-led End this section ───────────────────────────────────────────────────────────────────────────
  async CT111(page, ctx) {
    return P.withSwitches(ctx, { ...COACH(), ...ROWS }, served, () => L.phone(page, ctx, { mic: 'speech' }, async (ph) => {
      await start(ph, ctx, 'RDF manual', 'rdf_manual');
      await P.drive(ph, (v) => v.phase === 'running' && /^ur\./.test(v.task.id), { what: 'the first Urdu part (coach-led)', ms: 150000, policy: manualPolicy(ph) });
      const v0 = await ph.view();
      const btn = ph.page.getByTestId('assess-end-section');
      await btn.waitFor({ timeout: 10000 });
      await btn.click();
      const ask = ph.page.getByTestId('assess-ask-section');
      await ask.waitFor({ timeout: 5000 });
      await ask.getByRole('button', { name: /^End section$/ }).click();
      const v1 = await ph.until((v) => v.task && !/^ur\./.test(v.task.id), 'the test to go on at the next section', 30000);
      L.expect(/^en\./.test(v1.task.id), 'after Urdu the test went on at ' + v1.task.id + ', not English');
      const res = await ph.results();
      const ended = res.find((r) => r.task_id === v0.task.id);
      L.expect(ended && ended.stop_reason === 'end_section', 'the part on show ended as ' + (ended && ended.stop_reason));
      const after = res.filter((r) => /^ur\./.test(r.task_id) && r.task_id !== v0.task.id);
      L.expect(after.length && after.every((r) => r.stop_reason === 'skipped_end_section'), 'the rest of Urdu: ' + JSON.stringify(after.map((r) => [r.task_id, r.stop_reason])));
      const id = await ctx.sql('select id::text from child_test_sessions where client_session_id::text = ' + L.q(ph.session) + ' or id::text = ' + L.q(ph.session) + ' limit 1');
      const kept = await keptUntil(ctx, id, 'end_section');
      L.expect(kept.length === 1 && (kept[0].data || {}).by === 'coach', kept.length + ' end_section event(s): ' + JSON.stringify(kept).slice(0, 300));
      const results = await ph.context.newPage();
      await results.goto(ctx.baseUrl + '/portal/leader/assess/results/' + id);
      const t = await LL().waitText(results, /How it ended/, 30000);
      L.expect(/How it ended/.test(t), 'the Results page has no "How it ended": ' + t.slice(0, 300));
      L.expect(/Ended by the coach/.test(t) && /Skipped/.test(t), 'the Results page does not say "Ended by the coach" and "Skipped": ' + t.slice(0, 600));
      L.expect(!/end_section|skipped_end_section/.test(t), 'the Results page shows the code: ' + t.slice(0, 400));
      return { part: v0.task.id, ended: ended.stop_reason, skipped: after.map((r) => r.task_id), next: v1.task.id, kept: kept.map((e) => e.data) };
    }));
  },

  // ── CT112: RDF auto, no voice heard on a read-aloud part ────────────────────────────────────────────────────────
  async CT112(page, ctx) {
    const rows = { sa_rdf_w3_forms: true, sa_one_at_a_time: true, sa_cell_next_only: true, sa_silence_repeat: true, sa_r20_silence_stop: null, sa_r28_ceiling: false };
    const until = (b) => { const u = b.ui || {}; return u.silence_repeat === true && u.cell_next_only === true && !('r20_silence_stop' in u) && b.lines && b.lines.silence_repeat && !b.tasks.some((t) => 'base_n' in t); };
    return P.withSwitches(ctx, rows, until, () => L.phone(page, ctx, { mic: 'speech', init: P.probeInit({ synthMic: true, micRms: 0.1 }) }, async (ph) => {
      await ph.open({ lang: 'ur', block: 'rdf_auto', only: ['ur.letter_names5', 'ur.words4'] });
      const line = ph.served.lines.silence_repeat;
      await P.setMic(ph.page, 0); // a working microphone that hears nobody
      const chunks = async (task) => ph.page.evaluate(async (id) => { const e = window.__sae; return (await e.store.chunks(e.session_id, id)).length; }, task);
      // the part runs with no voice and no Next: the ear decides, the reminder comes
      await P.drive(ph, (v) => v.phase === 'silence_reminder', { what: 'the reminder', ms: 180000, policy: async (v) => (v.phase === 'running' ? 'silent' : (v.phase === 'silence_reminder' ? 'wait' : false)) });
      const shown = String(await ph.page.locator('.sae-silence').first().innerText()).replace(/\s+/g, ' ');
      L.expect(shown.includes(line.text.replace(/\s+/g, ' ')) || shown.includes('جگنو آپ کی آواز نہیں سن سکا'), 'the reminder screen reads ' + JSON.stringify(shown));
      const again = ph.page.locator('.sae-silence .sae-primary').first();
      const againLabel = (await again.innerText()).trim();
      // Jugnu says it: the line's clip plays
      const k = String(line.audio).split('/').pop();
      let said = null;
      for (const end = Date.now() + 15000; !said && Date.now() < end; await L.sleep(250)) said = (await P.probeLog(ph.page)).audio.find((a) => a.ev === 'play()' && a.src.endsWith(k));
      L.expect(said, 'Jugnu did not say the reminder (' + k + ')');
      const ev1 = (await ph.events()).filter((e) => e.type === 'silence_repeat');
      L.expect(ev1.length === 1 && ev1[0].task_id === 'ur.letter_names5', 'silence_repeat events after the first attempt: ' + JSON.stringify(ev1));
      const kept1 = await chunks('ur.letter_names5');
      L.expect(kept1 === 0, 'the silent attempt\'s recording is kept on the phone (' + kept1 + ' chunk(s)), to be uploaded');
      // Try again: the part runs once more from its start
      await again.click();
      const v2 = await ph.until((v) => v.phase === 'running' || v.phase === 'instruction' || v.phase === 'ready', 'the part again', 30000);
      L.expect(v2.task.id === 'ur.letter_names5', 'after Try again the page is on ' + v2.task.id);
      await P.drive(ph, (v) => v.phase === 'running' && v.task.id === 'ur.letter_names5' && v.cell != null, { what: 'the part\'s first card again', ms: 60000 });
      const restartCard = (await ph.view()).cell_index;
      L.expect(restartCard === 0, 'the part ran again from card ' + restartCard + ', not its start');
      // a second silent attempt ends as before: no second reminder, the part's result is kept
      await P.drive(ph, (v) => v.phase === 'task_end' || (v.task && v.task.id !== 'ur.letter_names5') || v.phase === 'silence_reminder', { what: 'the end of the second attempt', ms: 180000, policy: async (v) => (v.phase === 'running' ? 'silent' : false) });
      const vEnd = await ph.view();
      L.expect(vEnd.phase !== 'silence_reminder', 'a second reminder came after the second silent attempt');
      const ev2 = (await ph.events()).filter((e) => e.type === 'silence_repeat');
      L.expect(ev2.length === 1, ev2.length + ' silence_repeat events after the second attempt');
      const r = (await ph.results()).find((x) => x.task_id === 'ur.letter_names5');
      L.expect(r, 'the second silent attempt left no result');
      return { reminder: shown.slice(0, 160), button: againLabel, said: k, first_attempt_chunks: kept1, again_from_card: restartCard, second: { stop: r.stop_reason, silent: r.silent || false }, events: ev2.length };
    }));
  },

  // ── CT100: every skip and stop is one kept event, past the cap ─────────────────────────────────────────────────
  // One coach-led session makes back (the coach's Back on a card), end_section, end_test and restart for real. Before
  // it, the session is filled past the kept-events cap (sa-store.js MAX_KEPT_EVENTS 200) with 230 earlier kept events
  // (visibility_lost / resumed, a KEPT type) of a past attempt, so every stop below arrives at a full session.
  // silence_repeat is CT112's; incomplete_move_on (the completion rule, which replaced under20_move_on) is CT113's.
  async CT100(page, ctx) {
    return P.withSwitches(ctx, { ...COACH(), ...ROWS, sa_back_button: true }, (b) => served(b) && (b.ui || {}).back_button === true, () => L.phone(page, ctx, { mic: 'speech' }, async (ph) => {
      const drawId = await start(ph, ctx, 'RDF manual', 'rdf_manual');
      let s = null;
      for (const until = Date.now() + 30000; Date.now() < until && !(s && s.client === ph.session); await L.sleep(1000)) s = await sessionRow(ctx, drawId);
      L.expect(s, 'Start made no session');
      const filler = Array.from({ length: 230 }, (_, i) => ({ seq: -1000 + i, type: i % 2 ? 'resumed' : 'visibility_lost', task_id: 'ur.letter_names5', at: new Date(Date.now() - 3600000 + i * 1000).toISOString(), data: null }));
      await ctx.sql('update child_test_sessions set device = jsonb_set(coalesce(device, \'{}\'::jsonb), \'{events}\', ' + L.q(JSON.stringify(filler)) + '::jsonb) where id = ' + L.q(s.id));
      // back: the coach's Back on the second card
      await P.drive(ph, (v) => v.phase === 'running' && /^ur\./.test(v.task.id) && v.cell != null, { what: 'the first card (coach-led)', ms: 150000 });
      const part = (await ph.view()).task.id;
      await ph.target.locator('.sae-run-cell .sa-next').first().click();
      await ph.until((v) => v.cell_index === 1, 'the second card', 10000);
      await ph.target.locator('.sae-back-item').first().click({ timeout: 5000 });
      await ph.until((v) => v.cell_index === 0, 'the card before', 5000);
      // end_section
      await ph.page.getByTestId('assess-end-section').click();
      await ph.page.getByTestId('assess-ask-section').getByRole('button', { name: /^End section$/ }).click();
      await ph.until((v) => v.task && /^en\./.test(v.task.id), 'English', 30000);
      // end_test, then restart
      await ph.page.getByTestId('assess-end-test').click();
      await ph.page.getByTestId('assess-ask-end').getByRole('button', { name: 'End test', exact: true }).click();
      await LL().seeText(ph.page, /Test these children/, 'the list after End test', 30000);
      await keptUntil(ctx, s.id, 'end_test');
      await ph.page.getByTestId('assess-restart-' + drawId).click();
      await handover(ph, ctx, 'RDF manual', 'rdf_manual');
      const want = ['back', 'end_section', 'end_test', 'restart'];
      let ev = [];
      for (const until = Date.now() + 60000; Date.now() < until; await L.sleep(2000)) { ev = await eventsOf(ctx, s.id); if (want.every((t) => ev.some((e) => e.type === t))) break; }
      const got = Object.fromEntries(want.map((t) => [t, ev.filter((e) => e.type === t)]));
      for (const t of want) {
        L.expect(got[t].length === 1, 'the session keeps ' + got[t].length + ' ' + t + ' event(s), not one (' + ev.length + ' events kept in all)');
        const e = got[t][0];
        L.expect(e.at && (t === 'restart' || e.task_id), t + ' kept without its part or time: ' + JSON.stringify(e));
      }
      L.expect(got.back[0].task_id === part && got.end_section[0].task_id === part, 'back / end_section name ' + got.back[0].task_id + ' / ' + got.end_section[0].task_id + ', not ' + part);
      const filled = ev.filter((e) => e.type === 'visibility_lost' || e.type === 'resumed').length;
      L.expect(filled <= 200, 'the cap did not hold: ' + filled + ' capped events kept');
      return { kept_in_all: ev.length, capped_kept: filled, stops: Object.fromEntries(want.map((t) => [t, { part: got[t][0].task_id, at: got[t][0].at, by: (got[t][0].data || {}).by || null }])) };
    }));
  },
};

const order = { CT109: 30, CT111: 30, CT100: 30, CT112: 31 };
module.exports = { runs, order, start, handover, toList };
