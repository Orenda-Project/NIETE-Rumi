// leader-assess-dash — the leader-portal scenarios that need real data the demo network lacks (bd-kbo9h0.31.16): the
// results dashboard's filters, skips and stops, CWPM labels and draw-or-added view (LP33, LP07, LP08, LP10, LP11, LP09),
// and "Add a child" at a Gilgit-Baltistan school (LP30, LP31). Joined into flows/leader-assess.cjs, whose coach()
// wrapper signs the demo coach in and sets the switches; each body here seeds its rows on the run's own database
// (.claude/qa/shared/niete_sa_dashboard_seed.cjs: real sandbox sessions and a real GB school, re-pointed at the demo
// network) and takes them back after.
//
// What each number SHOULD be is worked out here from the sessions read itself (GET …/sa/sessions, the answer the page is
// drawn from), so the page is checked against the server: filters, counts, order, the <5 rule, never a child's name.
'use strict';
const path = require('path');
const L = require('./lessons-lib.cjs');
const SEED = require(path.join(__dirname, '..', '..', 'shared', 'niete_sa_dashboard_seed.cjs'));

const API = '/api/portal/leader/child-test/sa';
const STOPS = ['back', 'end_section', 'end_test', 'restart', 'silence_repeat', 'incomplete_move_on'];
const STOP_WORDS = { back: 'Back', end_section: 'End section', end_test: 'End test', restart: 'Restart', silence_repeat: 'Silence repeat',
  incomplete_move_on: 'Moved on: part not finished' };
const MODE_WORDS = { coach_led: 'Coach-led (RDF manual)', auto: 'Auto (RDF auto)' };
const PKT_MS = 5 * 3600e3;
const pktDay = (iso) => (iso ? new Date(Date.parse(iso) + PKT_MS).toISOString().slice(0, 10) : '');
const shown = (n) => (n > 0 && n < 5 ? '<5' : String(n));
const LANG_KEY = 'niete-assess-lang';

// ── the data ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** Seed the dashboard's sessions (the demo coach as fixture coach "a") with the demo coach a results admin, run body. */
async function withSessions(ctx, body) {
  const coachA = await L.userId(ctx, L.DEMO.coach);
  const s = await SEED.seed(ctx, coachA);
  try { return await body(s); } finally { await SEED.cleanup(ctx); }
}
async function sessionsRead(page, ctx) {
  const r = await page.request.get(ctx.baseUrl + API + '/sessions');
  L.expect(r.ok(), 'GET ' + API + '/sessions answered ' + r.status());
  return r.json();
}
/** The sessions read, waited for until `ready(answer)` holds (the bot keeps sa_dash_filters for 30 s). */
async function sessionsWhen(page, ctx, ready, what, ms = 60000) {
  let a;
  for (const until = Date.now() + ms; ;) {
    a = await sessionsRead(page, ctx);
    if (ready(a)) return a;
    if (Date.now() > until) throw new Error('the sessions read never ' + what + ' within ' + ms / 1000 + ' s');
    await page.waitForTimeout(3000);
  }
}
const hasDash = (a) => (a.sessions || []).length > 0 && (a.sessions || []).every((s) => 'mode' in s && 'coachId' in s && Array.isArray(s.stops));
const noDash = (a) => (a.sessions || []).length > 0 && (a.sessions || []).every((s) => !('mode' in s) && !('coachId' in s) && !('stops' in s)) && !('stopSessions' in a);

function filterRows(rows, f) {
  return rows.filter((s) => (!f.mode || s.mode === f.mode) && (!f.coachId || s.coachId === f.coachId)
    && (!f.from || pktDay(s.startedAt) >= f.from) && (!f.to || (pktDay(s.startedAt) !== '' && pktDay(s.startedAt) <= f.to)));
}
// a task's right answers as the cards count them (cohortStats.correctOf); the passage card reads CWPM instead
function correctOf(t) {
  if (!t || t.unrated === true) return null;
  if (t.score && typeof t.score.correct === 'number') return t.score.correct;
  return typeof t.correct === 'number' ? t.correct : null;
}

// ── the page ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function openDash(page, ctx, lang = 'en') {
  await page.evaluate(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) { /* per device */ } }, [LANG_KEY, lang]);
  await L.go(page, ctx, '/portal/leader/assess/dashboard');
  return L.seeText(page, lang === 'en' ? /Live data: [\d,]+ sessions/ : /CWPM|نتائج|سیشن/, 'the results dashboard', 30000);
}
const tid = (page, id) => page.locator('[data-testid="' + id + '"]');
async function text(page, id) { return (await tid(page, id).first().innerText()).trim(); }
async function totalTile(page) { return (await text(page, 'dash-total')).split('\n').pop().trim(); }
async function showing(page) { return (await tid(page, 'dash-showing').count()) ? text(page, 'dash-showing') : null; }
async function groupRows(page) {
  return page.$$eval('[data-testid="dash-group-row"]', (els) => els.map((tr) => [...tr.querySelectorAll('td')].slice(0, 2).map((td) => td.innerText.trim())));
}
async function stopTotals(page) {
  const out = {};
  for (const t of STOPS) out[t] = (await tid(page, 'dash-stop-total-' + t).count()) ? Number((await text(page, 'dash-stop-total-' + t)).split('\n').pop().replace(/\D/g, '')) : null;
  return out;
}
async function stopCoachRows(page) {
  return page.$$eval('[data-testid="dash-stops-coach-row"]', (els) => els.map((tr) => ({ coach: tr.getAttribute('data-coach'), total: Number(tr.getAttribute('data-total')),
    sessions: Number(tr.getAttribute('data-sessions')), cells: [...tr.querySelectorAll('td')].map((td) => td.innerText.trim()) })));
}
async function stopItems(page) {
  return page.$$eval('[data-testid="dash-stops-item"]', (els) => els.map((li) => ({ type: li.getAttribute('data-type'), text: li.innerText.replace(/\s+/g, ' ').trim() })));
}
async function originRows(page) {
  return page.$$eval('[data-testid="dash-origin-coach-row"]', (els) => els.map((tr) => ({ coach: tr.getAttribute('data-coach'), drawn: Number(tr.getAttribute('data-drawn')),
    added: Number(tr.getAttribute('data-added')), cells: [...tr.querySelectorAll('td')].map((td) => td.innerText.trim()) })));
}
async function setFilter(page, f) {
  await tid(page, f.mode ? 'dash-mode-' + f.mode : 'dash-mode-all').click();
  if (f.from !== undefined) await tid(page, 'dash-date-from').fill(f.from || '');
  if (f.to !== undefined) await tid(page, 'dash-date-to').fill(f.to || '');
  if (f.coachId !== undefined) await tid(page, 'dash-coach').selectOption(f.coachId || '');
  await page.waitForTimeout(400);
}

/** Everything the board shows for filter f, against what the sessions read says it must be. Returns what it compared. */
async function checkBoard(page, a, f, label) {
  const rows = filterRows(a.sessions, f);
  const stopRows = [...rows, ...filterRows(a.stopSessions || [], f)];
  const narrowed = Boolean(f.mode || f.coachId || f.from || f.to);
  const want = { showing: narrowed ? 'Showing ' + rows.length + ' of ' + a.sessions.length + ' sessions' : null, total: shown(rows.length) };
  const got = { showing: await showing(page), total: await totalTile(page) };
  L.expect(got.showing === want.showing, label + ': the count line reads ' + JSON.stringify(got.showing) + ', expected ' + JSON.stringify(want.showing));
  L.expect(got.total === want.total, label + ': the Students tile reads ' + got.total + ', expected ' + want.total);
  // the sub-region table: one row per sub-region, its N (or <5)
  const bySector = new Map();
  for (const s of rows) bySector.set(s.sector || 'Sub-region not set', (bySector.get(s.sector || 'Sub-region not set') || 0) + 1);
  const wantGroups = [...bySector.entries()].map(([k, n]) => k + '=' + shown(n)).sort();
  const gotGroups = (await groupRows(page)).map(([k, n]) => k + '=' + n).sort();
  L.expect(JSON.stringify(gotGroups) === JSON.stringify(wantGroups), label + ': the sub-region table reads ' + JSON.stringify(gotGroups) + ', expected ' + JSON.stringify(wantGroups));
  // the task cards on show: a card's numbers are hidden exactly when 1-4 children have a score on it
  const cards = await page.$$eval('[data-testid^="dash-task-"]', (els) => els.map((li) => ({ id: li.getAttribute('data-testid').slice('dash-task-'.length), masked: !!li.querySelector('[data-testid="dash-masked"]') })));
  const cardsWrong = cards.filter((c) => !/\.story_w3$/.test(c.id)).filter((c) => {
    const n = rows.filter((s) => correctOf((s.results.tasks || []).find((t) => t.taskId === c.id)) !== null).length;
    return c.masked !== (n > 0 && n < 5);
  });
  L.expect(cards.length && !cardsWrong.length, label + ': task cards hide numbers wrongly: ' + JSON.stringify(cardsWrong) + ' (cards ' + cards.length + ')');
  // skips and stops: the type tiles, and the coach rows' sessions
  const wantStops = Object.fromEntries(STOPS.map((t) => [t, stopRows.reduce((n, s) => n + (s.stops || []).filter((e) => e.type === t).length, 0)]));
  const gotStops = await stopTotals(page);
  L.expect(JSON.stringify(gotStops) === JSON.stringify(wantStops), label + ': the stop tiles read ' + JSON.stringify(gotStops) + ', expected ' + JSON.stringify(wantStops));
  const coachRows = await stopCoachRows(page);
  const sessionsIn = coachRows.reduce((n, r) => n + r.sessions, 0);
  L.expect(sessionsIn === stopRows.length, label + ': the stops table counts ' + sessionsIn + ' sessions, expected ' + stopRows.length);
  return { rows: rows.length, stopRows: stopRows.length, stops: wantStops, groups: wantGroups, cards: cards.length };
}

// ── LP33 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
async function lp33(page, ctx) {
  return withSessions(ctx, async () => {
    const a = await sessionsWhen(page, ctx, hasDash, 'carried the dashboard fields (sa_dash_filters)');
    await openDash(page, ctx);
    const chips = [await text(page, 'dash-mode-all'), await text(page, 'dash-mode-coach_led'), await text(page, 'dash-mode-auto')];
    L.expect(JSON.stringify(chips) === JSON.stringify(['Coach-led and auto', 'Coach-led (RDF manual)', 'Auto (RDF auto)']), 'the mode filter reads ' + JSON.stringify(chips));
    const all = await checkBoard(page, a, {}, 'all modes');
    await setFilter(page, { mode: 'coach_led' });
    const led = await checkBoard(page, a, { mode: 'coach_led' }, 'Coach-led (RDF manual)');
    const wrongMode = (await stopItems(page)).filter((i) => !i.text.includes(MODE_WORDS.coach_led));
    L.expect(!wrongMode.length, 'with Coach-led picked the stops list still lists ' + JSON.stringify(wrongMode.slice(0, 2)));
    L.expect(led.rows > 0 && led.rows < all.rows, 'the coach-led filter did not narrow the board (' + led.rows + ' of ' + all.rows + ')');
    await setFilter(page, { mode: 'auto' });
    const auto = await checkBoard(page, a, { mode: 'auto' }, 'Auto (RDF auto)');
    return { all, coachLed: led, auto };
  });
}

// ── LP07 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
async function signInAs(page, ctx, phone) {
  await page.context().clearCookies();
  await page.goto(ctx.baseUrl + '/portal/login', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#phoneNumber', { state: 'visible', timeout: 30000 });
  await page.fill('#phoneNumber', phone);
  await page.fill('#password', 'Demo2026');
  await page.click('button[type="submit"]');
  for (const until = Date.now() + 30000; new URL(page.url()).pathname === '/portal/login' && Date.now() < until;) await page.waitForTimeout(500);
  L.expect(new URL(page.url()).pathname !== '/portal/login', phone + ' could not sign in');
}
async function lp07(page, ctx) {
  return withSessions(ctx, async (seeded) => {
    const a = await sessionsWhen(page, ctx, hasDash, 'carried the dashboard fields (sa_dash_filters)');
    const coaches = [...new Set(a.sessions.map((s) => s.coachId))];
    L.expect(coaches.length === 2, 'a results admin reads ' + coaches.length + ' coaches\' sessions, expected the 2 seeded');
    await openDash(page, ctx);
    // a range whose ends cut through the data, and whose end falls between a session's UTC day and its Pakistan day
    const days = [...new Set(a.sessions.map((s) => pktDay(s.startedAt)))].sort();
    const edge = a.sessions.find((s) => pktDay(s.startedAt) !== String(s.startedAt).slice(0, 10));
    const to = edge ? String(edge.startedAt).slice(0, 10) : days[days.length - 2];
    const from = days.find((d) => d > days[0] && d <= to) || days[0];
    await setFilter(page, { from, to });
    const dated = await checkBoard(page, a, { from, to }, 'From ' + from + ' To ' + to);
    // the coach picker: the coach with sessions in the range and the most of them
    const inRange = filterRows(a.sessions, { from, to });
    const pick = coaches.map((id) => [id, inRange.filter((s) => s.coachId === id).length]).sort((x, y) => y[1] - x[1])[0][0];
    const options = await page.$$eval('[data-testid="dash-coach"] option', (els) => els.map((o) => o.value));
    L.expect(JSON.stringify(options.filter(Boolean).sort()) === JSON.stringify([...coaches].sort()), 'the Coach picker offers ' + JSON.stringify(options));
    await setFilter(page, { from, to, coachId: pick });
    const coached = await checkBoard(page, a, { from, to, coachId: pick }, 'one coach in the range');
    await setFilter(page, { mode: 'coach_led', from, to, coachId: pick });
    const both = await checkBoard(page, a, { mode: 'coach_led', from, to, coachId: pick }, 'one coach, coach-led, in the range');
    // a plain coach (not a results admin): no coach picker, only their own sessions
    await signInAs(page, ctx, '0' + SEED.COACH_B.phone.slice(2));
    const own = await sessionsRead(page, ctx);
    L.expect(own.sessions.length && own.sessions.every((s) => s.coachId === seeded.coachB), 'the plain coach reads sessions that are not theirs: ' + JSON.stringify([...new Set(own.sessions.map((s) => s.coachId))]));
    await openDash(page, ctx);
    L.expect(!(await tid(page, 'dash-coach').count()), 'a plain coach sees a Coach picker');
    const t = await L.bodyText(page);
    L.expect(t.includes('Live data: ' + own.sessions.length + ' sessions'), 'the plain coach\'s board does not read "Live data: ' + own.sessions.length + ' sessions"');
    return { from, to, edgeSession: !!edge, dated, coached, both, plainCoach: own.sessions.length };
  });
}

// ── LP08 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
async function lp08(page, ctx) {
  return withSessions(ctx, async (seeded) => {
    const a = await sessionsWhen(page, ctx, hasDash, 'carried the dashboard fields (sa_dash_filters)');
    const all = [...a.sessions, ...(a.stopSessions || [])];
    await openDash(page, ctx);
    // the type tiles (checkBoard) and the stop-only session: in the stops view, never in the results
    const board = await checkBoard(page, a, {}, 'every session');
    L.expect((a.stopSessions || []).length >= 1, 'the sessions read has no session with a stop and no task (stopSessions)');
    L.expect(await totalTile(page) === shown(a.sessions.length), 'the stop-only session is counted in the results');
    for (const t of STOPS) L.expect(board.stops[t] > 0, 'the seeded data carries no ' + t + ' to show');
    const tiles = await page.$$eval('[data-testid^="dash-stop-total-"]', (els) => els.map((e) => e.innerText.split('\n')[0].trim()));
    for (const t of STOPS) L.expect(tiles.includes(STOP_WORDS[t]), 'no "' + STOP_WORDS[t] + '" count under Skips and stops (' + JSON.stringify(tiles) + ')');
    // each coach: their sessions, each type, total, per session — the most first
    const want = new Map();
    for (const s of all) {
      const k = want.get(s.coachId) || { sessions: 0, total: 0 };
      k.sessions += 1; k.total += (s.stops || []).filter((e) => STOPS.includes(e.type)).length; want.set(s.coachId, k);
    }
    const rows = await stopCoachRows(page);
    for (const r of rows) {
      const w = want.get(r.coach);
      L.expect(w && w.sessions === r.sessions && w.total === r.total, 'coach row ' + r.cells[0] + ': ' + r.sessions + ' sessions / ' + r.total + ' stops, expected ' + JSON.stringify(w));
      L.expect(r.cells.includes((Math.round((r.total / r.sessions) * 10) / 10).toString()), 'coach row ' + r.cells[0] + ' has no per-session number ' + (r.total / r.sessions));
    }
    L.expect(rows.length === want.size, 'the stops table has ' + rows.length + ' coaches, expected ' + want.size);
    L.expect(rows.every((r, i) => !i || rows[i - 1].total >= r.total), 'the coach with the most stops is not first: ' + JSON.stringify(rows.map((r) => r.total)));
    // the list: newest first, time · school · grade · mode, type and subtask with its language, never a child's name
    const items = await stopItems(page);
    const events = all.flatMap((s) => (s.stops || []).filter((e) => STOPS.includes(e.type)).map((e) => ({ ...e, s })))
      .sort((x, y) => String(y.at || '').localeCompare(String(x.at || '')));
    L.expect(items.length === events.length, 'the list holds ' + items.length + ' skips and stops, expected ' + events.length);
    L.expect(JSON.stringify(items.map((i) => i.type)) === JSON.stringify(events.map((e) => e.type)), 'the list is not newest first: ' + JSON.stringify(items.map((i) => i.type).slice(0, 8)));
    const bad = [];
    items.forEach((it, i) => {
      const e = events[i];
      const parts = [STOP_WORDS[e.type], e.s.schoolName, 'Grade ' + e.s.grade, MODE_WORDS[e.s.mode]];
      if (e.taskId) parts.push(/^ur\./.test(e.taskId) ? '(Urdu)' : /^en\./.test(e.taskId) ? '(English)' : '');
      const when = new Date(Date.parse(e.at) + PKT_MS).toISOString();
      parts.push(when.slice(8, 10) + '/' + when.slice(5, 7) + ' ' + when.slice(11, 16));
      const miss = parts.filter((p) => p && !it.text.includes(p));
      if (miss.length) bad.push({ i, text: it.text.slice(0, 160), missing: miss });
    });
    L.expect(!bad.length, 'list lines lack their parts: ' + JSON.stringify(bad.slice(0, 2)));
    const names = (await ctx.sql('select st.student_name from child_test_sessions s join students st on st.id = s.student_id where s.id in ('
      + SEED.idsOf().sessions.map(L.q).join(', ') + ')')).split('\n').filter(Boolean);
    const named = items.filter((it) => names.some((n) => it.text.includes(n) || it.text.includes(n.split(' ')[0] + ' ')));
    L.expect(names.length && !named.length, 'a stop line names a child: ' + JSON.stringify(named.slice(0, 1)));
    // every filter applies here too
    await setFilter(page, { mode: 'coach_led', coachId: seeded.coachA });
    const led = await checkBoard(page, a, { mode: 'coach_led', coachId: seeded.coachA }, 'stops under coach-led and one coach');
    await setFilter(page, { mode: null, coachId: '' });
    // in Urdu the school and coach names stay whole and in place
    await page.getByRole('button', { name: 'اردو' }).click();
    await page.waitForTimeout(800);
    const ur = await stopItems(page);
    const coachName = new Map(all.map((s) => [s.coachId, s.coachName]));
    const broken = ur.filter((it, i) => !it.text.includes(events[i].s.schoolName) || !it.text.includes(coachName.get(events[i].s.coachId)));
    L.expect(ur.length === items.length && !broken.length, 'in Urdu a line breaks its school or coach name: ' + JSON.stringify(broken.slice(0, 1)));
    return { blocked: 'checked: the six types counted (' + JSON.stringify(board.stops) + '), the stop-only session in the stops view and not the results, '
      + rows.length + ' coach rows heaviest first with their per-session numbers, ' + items.length + ' lines newest first with time, school, grade, mode, type and '
      + 'subtask language and no child\'s name, the filters (coach-led + one coach: ' + led.stopRows + ' sessions), and the names whole in Urdu. '
      + 'Not checked: "an earlier Under 20% move-on event is still listed … and not counted" needs an under20_move_on event, and none exists to copy: '
      + 'the sandbox\'s 483 self-administered sessions carry none, and today\'s sink no longer keeps that type (sa-api.service.js KEPT), so no real row can show it' };
  });
}

// ── LP10 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
async function lp10(page, ctx, setCwpm) {
  return withSessions(ctx, async () => {
    const a = await sessionsWhen(page, ctx, hasDash, 'carried the dashboard fields (sa_dash_filters)');
    await openDash(page, ctx);
    let t = await L.bodyText(page);
    for (const w of ['CWPM (median)', 'Mean CWPM', 'CWPM, correct words per minute = correct words × 60 ÷ the seconds the child read (60 at most).']) {
      L.expect(t.includes(w), 'the dashboard with sa_cwpm on has no "' + w + '"');
    }
    const head = await page.$$eval('[data-testid="dash-groups"] th', (els) => els.map((e) => e.innerText.trim()));
    L.expect(head.includes('CWPM') && !head.includes('WPM'), 'the sub-region table\'s column reads ' + JSON.stringify(head));
    L.expect(!/\bwords per minute\b(?! \(clpm)/i.test(t.replace(/correct words per minute/gi, '')), 'a words-per-minute number on the dashboard is not labelled CWPM');
    // maths keeps "per minute": its fluency card never says CWPM (its numbers show only for 5 children or more)
    const fluency = (await tid(page, 'dash-task-ma.fluency1m').count()) ? await text(page, 'dash-task-ma.fluency1m') : '';
    L.expect(fluency && !/CWPM/.test(fluency) && /Correct answers in 60 seconds/.test(fluency)
      && (/Fewer than 5 children/.test(fluency) || /Mean correct per minute/.test(fluency)), 'the maths fluency card reads ' + JSON.stringify(fluency.slice(0, 200)));
    // a session's Results: the familiar-words and passage rows read CWPM, How scoring works gives the formula, maths keeps per minute
    // a session whose familiar words were scored (a per_minute in the scorer's numbers: a row "Score · …" on Results)
    const scoredWords = (x) => (x.results.tasks || []).some((k) => /\.words4$/.test(k.taskId) && k.score && typeof k.score.per_minute === 'number');
    const s = a.sessions.find((x) => scoredWords(x) && (x.results.tasks || []).some((k) => /^ma\./.test(k.taskId))) || a.sessions.find(scoredWords);
    L.expect(s, 'no seeded session has a scored familiar-words task');
    await L.go(page, ctx, '/portal/leader/assess/results/' + s.results.session.id);
    t = await L.seeText(page, /How scoring works/, 'the session\'s Results', 30000);
    await page.getByText('How scoring works', { exact: true }).first().click().catch(() => {});
    await page.waitForTimeout(500);
    t = await L.bodyText(page);
    L.expect(t.includes('CWPM (correct words per minute)'), 'Results shows no "CWPM (correct words per minute)" on a words row');
    L.expect(t.includes('CWPM, correct words per minute (familiar words and the passage) = correct words × 60 ÷ the seconds the child read (60 at most).'), 'How scoring works gives no CWPM formula');
    // the review: a words task's app score reads "<n> CWPM"
    await L.go(page, ctx, '/portal/leader/assess/review/' + s.results.session.id);
    const rv = await L.waitText(page, /\d+ CWPM|per minute|App/, 30000);
    const reviewCwpm = /\d+ CWPM/.test(rv);
    // with sa_cwpm off every label is as before
    await setCwpm(null);
    await openDash(page, ctx);
    for (let i = 0; i < 10 && /CWPM/.test(await L.bodyText(page)); i++) { await page.waitForTimeout(3000); await openDash(page, ctx); }
    t = await L.bodyText(page);
    L.expect(!/CWPM/.test(t), 'with sa_cwpm off the dashboard still says CWPM');
    for (const w of ['Words per minute (median)', 'Mean words per minute']) L.expect(t.includes(w), 'with sa_cwpm off the dashboard has no "' + w + '"');
    L.expect(reviewCwpm, 'the review of ' + s.results.session.id.slice(0, 8) + ' shows no words task\'s app score as "<n> CWPM" (saw: ' + JSON.stringify(rv.replace(/\s+/g, ' ').slice(0, 200)) + ')');
    return { session: s.results.session.id.slice(0, 8), reviewCwpm };
  });
}

// ── LP11 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
async function lp11(page, ctx) {
  return withSessions(ctx, async (seeded) => {
    const a = await sessionsWhen(page, ctx, hasDash, 'carried the dashboard fields (sa_dash_filters)');
    await openDash(page, ctx);
    const check = async (f, label) => {
      const rows = [...filterRows(a.sessions, f), ...filterRows(a.stopSessions || [], f)];
      const drawn = rows.filter((s) => s.origin === 'drawn').length;
      const added = rows.filter((s) => s.origin === 'added').length;
      // the tile's number is its second line ("12 · 55%" for the added tile)
      const tile = async (id) => Number(((await tid(page, id).locator('p').nth(1).innerText()).match(/[\d,]+/) || [''])[0].replace(/,/g, '') || NaN);
      const got = { drawn: await tile('dash-origin-drawn'), added: await tile('dash-origin-added') };
      L.expect(got.drawn === drawn && got.added === added, label + ': draw / added read ' + JSON.stringify(got) + ', expected ' + JSON.stringify({ drawn, added }));
      const share = drawn + added ? Math.round((added / (drawn + added)) * 100) + '%' : null;
      if (share) L.expect((await text(page, 'dash-origin-added')).includes(share), label + ': the added tile does not give the share ' + share);
      const coachRows = await originRows(page);
      const shareOf = (r) => (r.drawn + r.added ? r.added / (r.drawn + r.added) : 0);
      L.expect(coachRows.every((r, i) => !i || shareOf(coachRows[i - 1]) >= shareOf(r)), label + ': the coach who added the most is not first: ' + JSON.stringify(coachRows.map((r) => [r.drawn, r.added])));
      for (const r of coachRows) {
        const mine = rows.filter((s) => s.coachId === r.coach);
        L.expect(r.drawn === mine.filter((s) => s.origin === 'drawn').length && r.added === mine.filter((s) => s.origin === 'added').length, label + ': coach row ' + r.cells[0] + ' reads ' + r.drawn + '/' + r.added);
        const pct = (r.drawn + r.added) ? Math.round(shareOf(r) * 100) + '%' : null;
        if (pct) L.expect(r.cells.some((c) => c.includes(pct)), label + ': coach row ' + r.cells[0] + ' has no % added ' + pct);
      }
      return { drawn, added, coaches: coachRows.length };
    };
    const all = await check({}, 'every session');
    L.expect(all.drawn > 0 && all.added > 0, 'the seeded data does not have both drawn and added children: ' + JSON.stringify(all));
    const days = [...new Set(a.sessions.map((s) => pktDay(s.startedAt)))].sort();
    await setFilter(page, { mode: 'coach_led' });
    const led = await check({ mode: 'coach_led' }, 'coach-led');
    await setFilter(page, { mode: null, from: days[1], to: days[days.length - 1] });
    const dated = await check({ from: days[1], to: days[days.length - 1] }, 'a date range');
    await setFilter(page, { from: '', to: '', coachId: seeded.coachB });
    const one = await check({ coachId: seeded.coachB }, 'one coach');
    return { all, coachLed: led, dated, oneCoach: one };
  });
}

// ── LP09 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
async function lp09(page, ctx) {
  return withSessions(ctx, async () => {
    // the bot holds sa_dash_filters for 30 s (dash-filters-switch.js TTL_MS): read until its answer has dropped the fields
    const a = await sessionsWhen(page, ctx, noDash, 'dropped the mode, coach and stops fields with sa_dash_filters off', 75000);
    await openDash(page, ctx);
    for (const id of ['dash-mode-all', 'dash-mode-coach_led', 'dash-date-from', 'dash-date-to', 'dash-coach', 'dash-stops', 'dash-origin']) {
      L.expect(!(await tid(page, id).count()), 'with sa_dash_filters off the dashboard shows ' + id);
    }
    await L.noText(page, /Skips and stops|Coach-led and auto/, 'the dashboard with sa_dash_filters off');
    // the fields sa_dash_filters adds (sa-api.service.js dashFieldsOf, stopSessions): none of them, the rest as before
    const keys = [...new Set(a.sessions.flatMap((s) => Object.keys(s)))].sort();
    const dashKeys = keys.filter((k) => ['mode', 'block', 'coachId', 'coachName', 'startedAt', 'stops', 'origin'].includes(k));
    L.expect(!dashKeys.length && !('stopSessions' in a), 'with sa_dash_filters off the sessions read carries ' + JSON.stringify(dashKeys));
    for (const k of ['grade', 'results', 'schoolId', 'schoolName', 'sector']) L.expect(keys.includes(k), 'the sessions read lost ' + k);
    L.expect(await totalTile(page) === shown(a.sessions.length), 'the board counts ' + (await totalTile(page)) + ' of ' + a.sessions.length + ' sessions');
    return { sessions: a.sessions.length, keys };
  });
}

// ── LP30 / LP31: "Add a child" at a Gilgit-Baltistan school ──────────────────────────────────────────────────────────
const GRADE = 4;
async function listApi(page, ctx, schoolId, grade) {
  const r = await page.request.get(ctx.baseUrl + API + '/list?schoolId=' + encodeURIComponent(schoolId) + '&grade=' + grade);
  let body = null; try { body = await r.json(); } catch (_) { /* not json */ }
  return { status: r.status(), body };
}
async function seeProblem(page, re, what) { return L.seeText(page, re, what, 20000); }
async function addOnPage(page, name) {
  const add = page.locator('[data-testid="assess-add-child"]');
  await add.waitFor({ timeout: 15000 });
  await add.click();
  const form = page.locator('[data-testid="assess-add-child-form"]');
  const picked = await form.locator('select').inputValue();
  await form.locator('input[type="text"]').first().fill(name);
  await form.locator('button[type="submit"]').click();
  return picked;
}

/** A one-child roster in GRADE at a school (a class of the run's academic session, as the demo seed writes them). */
async function oneChildRoster(ctx, schoolId, name) {
  const session = await ctx.sql("select session_code from classes c join schools s on s.id = c.school_id where s.emis = 'DEMO-001' limit 1");
  const classId = await ctx.sql('insert into classes (school_id, grade_code, section, shift_code, session_code, is_active) values ('
    + L.q(schoolId) + ", 'grade_" + GRADE + "', 'A', 'morning', " + L.q(session) + ', true) returning id');
  const studentId = await ctx.sql('insert into students (student_name, school_id, roll_number, is_active, status) values (' + L.q(name) + ', ' + L.q(schoolId) + ", 1, true, 'active') returning id");
  await ctx.sql('insert into class_enrollments (class_id, student_id, roll_number, enrolled_on, is_active) values (' + L.q(classId) + ', ' + L.q(studentId) + ', 1, current_date - 60, true)');
  return { classId, studentId };
}
/** The coach's first visit, made by the app's own calls today, then moved to yesterday: every child on the roster tested. */
async function earlierVisit(page, ctx, schoolId) {
  const first = await listApi(page, ctx, schoolId, GRADE);
  L.expect(first.status === 200 && first.body && first.body.list, 'the first visit\'s list did not open: ' + first.status + ' ' + JSON.stringify(first.body).slice(0, 160));
  for (const c of first.body.list.children || []) {
    const r = await page.request.post(ctx.baseUrl + API + '/outcome', { data: { schoolId, drawId: c.drawId, outcome: 'present', grade: GRADE } });
    L.expect(r.ok(), 'present on the first visit answered ' + r.status());
  }
  const today = await ctx.sql("select to_char((now() at time zone 'Asia/Karachi')::date, 'YYYY-MM-DD')");
  const yday = await ctx.sql("select to_char((now() at time zone 'Asia/Karachi')::date - 1, 'YYYY-MM-DD')");
  await ctx.sql("update child_test_draws set visit_key = replace(visit_key, ':" + today + "', ':" + yday + "'), history = replace(history::text, ':" + today + "', ':" + yday + "')::jsonb, "
    + "tested_at = tested_at - interval '1 day', outcome_at = outcome_at - interval '1 day' where school_id = " + L.q(schoolId));
  await ctx.sql("update child_test_sessions set visit_key = replace(visit_key, ':" + today + "', ':" + yday + "'), started_at = started_at - interval '1 day', "
    + "created_at = created_at - interval '1 day' where school_id = " + L.q(schoolId));
  const tested = await ctx.sql("select count(*) from child_test_draws where status = 'tested' and school_id = " + L.q(schoolId));
  L.expect(Number(tested) === (first.body.list.children || []).length && Number(tested) > 0, 'the first visit tested ' + tested + ' children');
  return Number(tested);
}

/** LP30: run inside coach({ sa_add_child: true }); openList(page, school, grade) opens a school's grade. */
async function lp30(page, ctx, { openList, setAddChild }) {
  const coachId = await L.userId(ctx, L.DEMO.coach);
  const gb = await SEED.seedGb(ctx, coachId);
  try {
    await L.go(page, ctx, '/portal/leader/assess');
    await page.getByText('English', { exact: true }).first().click().catch(() => {});
    await openList(page, gb.name, GRADE);
    await seeProblem(page, /This school has no class list for this grade yet\./, 'a Gilgit-Baltistan school with nobody in Grade ' + GRADE);
    const picked = await addOnPage(page, 'Zara');
    L.expect(Number(picked) === GRADE, '"Add a child" opened with Grade ' + picked + ' picked, not the chosen Grade ' + GRADE);
    const t = await seeProblem(page, /Zara[\s\S]*Present|Present[\s\S]*Zara/, 'today\'s list after adding Zara');
    L.expect(!/This school has no class list for this grade yet\./.test(t), 'the no-class-list message stayed after the child was added');
    // with sa_add_child off: only the message (Grade 2, still nobody there)
    await setAddChild(null);
    await L.go(page, ctx, '/portal/leader/assess');
    await page.getByText('English', { exact: true }).first().click().catch(() => {});
    await openList(page, gb.name, 2);
    await seeProblem(page, /This school has no class list for this grade yet\./, 'Grade 2 at the GB school with sa_add_child off');
    await page.waitForTimeout(1000);
    L.expect(!(await page.locator('[data-testid="assess-add-child"]').count()), 'with sa_add_child off the page still offers "Add a child"');
    // a school that is not theirs: the link goes, and the list read refuses it (no addOpens)
    await setAddChild(true);
    await ctx.sql('delete from leader_schools where id = ' + L.q(gb.linkId));
    const notMine = await listApi(page, ctx, gb.schoolId, 3);
    L.expect(notMine.status !== 200 && !(notMine.body && notMine.body.addOpens), 'a GB school that is not the coach\'s answered ' + notMine.status + ' ' + JSON.stringify(notMine.body).slice(0, 120));
    return { school: gb.emis, grade: GRADE, notTheirs: notMine.status };
  } finally { await SEED.takeGb(ctx); }
}

/** LP31: run inside coach({ sa_add_child: true }). */
async function lp31(page, ctx, { openList }) {
  const coachId = await L.userId(ctx, L.DEMO.coach);
  const gb = await SEED.seedGb(ctx, coachId);
  // the ICT school in the same state: the demo network's fourth school (DEMO-004, an ICT sector), linked for the scenario
  const ict = { id: await ctx.sql("select id from schools where emis = 'DEMO-004'"), name: 'Demo Hill School Bhara Kahu' };
  const ictLink = await ctx.sql('insert into leader_schools (leader_user_id, source, school_ext_id, school_name, emis, school_id, name_match_quality) values ('
    + L.q(coachId) + ", 'niete_ict', 'niete:DEMO-004', " + L.q(ict.name) + ", 'DEMO-004', " + L.q(ict.id) + ", 'exact') returning id");
  const ictRoster = await oneChildRoster(ctx, ict.id, 'Hamza Khalid');
  try {
    await oneChildRoster(ctx, gb.schoolId, 'Iqra Naveed');
    const tested = await earlierVisit(page, ctx, gb.schoolId);
    await earlierVisit(page, ctx, ict.id);
    await L.go(page, ctx, '/portal/leader/assess');
    await page.getByText('English', { exact: true }).first().click().catch(() => {});
    await openList(page, gb.name, GRADE);
    await seeProblem(page, /Every child in this grade has been tested this term\./, 'the GB school\'s second visit');
    await addOnPage(page, 'Zara');
    const t = await seeProblem(page, /Zara[\s\S]*Present|Present[\s\S]*Zara/, 'today\'s list after adding Zara');
    L.expect(!/Every child in this grade has been tested this term\./.test(t), 'the every-child-tested message stayed after the child was added');
    // the ICT school in the same state: only the message
    await L.go(page, ctx, '/portal/leader/assess');
    await page.getByText('English', { exact: true }).first().click().catch(() => {});
    await openList(page, ict.name, GRADE);
    await seeProblem(page, /Every child in this grade has been tested this term\./, 'the ICT school\'s second visit');
    await page.waitForTimeout(1000);
    L.expect(!(await page.locator('[data-testid="assess-add-child"]').count()), 'the ICT school in the same state offers "Add a child"');
    return { school: gb.emis, grade: GRADE, testedEarlier: tested };
  } finally {
    const id = L.q(ict.id);
    await ctx.sql('delete from child_test_blocks where session_id in (select id from child_test_sessions where school_id = ' + id + ')');
    await ctx.sql('delete from child_test_sessions where school_id = ' + id);
    await ctx.sql('delete from child_test_draws where school_id = ' + id);
    await ctx.sql('delete from class_enrollments where class_id = ' + L.q(ictRoster.classId));
    await ctx.sql('delete from students where id = ' + L.q(ictRoster.studentId));
    await ctx.sql('delete from classes where id = ' + L.q(ictRoster.classId));
    await ctx.sql('delete from leader_schools where id = ' + L.q(ictLink));
    await SEED.takeGb(ctx);
  }
}

module.exports = { COACH_B_ID: SEED.COACH_B.id, lp33, lp07, lp08, lp10, lp11, lp09, lp30, lp31, pktDay, filterRows };
