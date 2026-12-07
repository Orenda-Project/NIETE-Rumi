// child-assess-coach/results — a session's Results (/portal/leader/assess/results/<id>) and the results dashboard
// (/portal/leader/assess/dashboard) on finished self-administered sessions this part writes into the run's own
// database (_lib seed): CT182 CT183 CT251 CT286 CT208 CT243 CT244 (bd-q8wt5e.41.5).
//
// The rows are in the shape the phone's sync and the scorer leave them (bot sa-api.service.js shapeTask / sa/level.js
// read them): one child_test_blocks row per task, responses [{ kind: 'result', mode, … }] from the phone, ai_marks from
// the scorer (spoken parts) with ai_status 'scored', or none yet ('failed', 'final:sa_score_later', a recording kept).
// Nothing here runs the battery: what the PHONE records (of_all on a rotated variant, the taps it kept) is the engine
// lane's (child-assess-engine); a leg that turns on it is reported as not driven.
'use strict';
const X = require('./_lib.cjs');
const { L } = X;

const expect = L.expect;
const strip = (s) => String(s == null ? '' : s).replace(/[⁦-⁩]/g, '').replace(/\s+/g, ' ').trim();

// ── block rows ───────────────────────────────────────────────────────────────────────────────────────────────────
const AUDIO = ['e2e/seed.webm'];
const grid = (correct, n, extra = {}) => ({ correct, attempted: n, per_minute: correct, seconds_used: 60, detail: { kind: 'grid', items: Array.from({ length: n }, (_, i) => ({ i: i + 1 })), ...extra } });
const passage = (correct, extra = {}) => ({ correct, attempted: correct + 5, per_minute: correct, seconds_used: 60, detail: { kind: 'passage', ...extra } });
const questions = (correct, of, extra = {}) => ({ correct, of, detail: { kind: 'questions', items: Array.from({ length: of }, (_, i) => ({ i: i + 1 })), ...extra } });
// a spoken part (record / oral): scored with marks, or kept and not scored yet (marks null)
const spoken = (block, marks, result = {}, mode) => ({
  block, mode: mode || (/comp|number_id|add|sub|mul|fluency/.test(block) ? 'oral' : 'record'), audio: AUDIO,
  result: { stop_reason: 'complete', ...result }, marks: marks || null,
  status: marks ? 'scored' : 'failed', reason: marks ? null : 'final:sa_score_later',
});
// a part the phone scores (tap / keypad)
const tapped = (block, result, marks) => ({ block, mode: 'tap', result: { stop_reason: 'complete', ...result }, marks: marks || null, status: marks ? 'scored' : 'pending' });
const skipped = (block, reason, mode = 'record') => ({ block, mode, result: { attempted: 0, stop_reason: reason }, marks: null, status: 'pending' });
// the picker: `correct` of `presented`, 5 options, each answer timed (tap_ms), `pre` taps before the sound in all
const pick = (block, correct, { presented = 10, pre = 0, unrated = false } = {}) => tapped(block, {
  attempted: presented, correct, options_n: 5, presented,
  answers: Array.from({ length: presented }, (_, i) => ({ tap_ms: 900 + i, pre_taps: i < pre ? 1 : 0 })),
  ...(unrated ? { unrated: true } : {}),
});
// the story questions picked from four: `correct` of the variant's `ofAll` (6, or 5 on a 5-question story)
const mcq = (block, correct, { ofAll = 6, unrated = false, presented, marks } = {}) => tapped(block, {
  attempted: presented != null ? presented : ofAll, correct, options_n: 4, of_all: ofAll,
  answers: Array.from({ length: presented != null ? presented : ofAll }, (_, i) => ({ tap_ms: 1200 + i, choice: i % 4 })),
  ...(unrated ? { unrated: true, presented: presented != null ? presented : 2 } : {}),
}, marks);

// One RDF auto session, every part scored: Urdu reaches "Understands the story", English "Letters", Maths "Numbers".
const fullRdf = () => [
  spoken('ur.letter_names5', grid(5, 5)), spoken('ur.letter_sounds5', grid(4, 5)), spoken('ur.words4', grid(4, 4)),
  spoken('ur.story_w3', passage(30)), spoken('ur.story_comp_w3', questions(4, 4)),
  spoken('en.letter_names5', grid(4, 5)), spoken('en.letter_sounds5', grid(2, 5)), spoken('en.words4', grid(1, 4)),
  spoken('en.story_w3', passage(5)), spoken('en.story_comp_w3', questions(0, 3)),
  spoken('ma.number_id8', grid(7, 8)), tapped('ma.discrimination2', { attempted: 2, correct: 0, options_n: 2 }), tapped('ma.missing4', { attempted: 4, correct: 1, options_n: 4 }),
  spoken('ma.add2i', questions(1, 2)), spoken('ma.sub2i', questions(0, 2)), spoken('ma.mul2i', questions(0, 2)),
];

// ── pages ────────────────────────────────────────────────────────────────────────────────────────────────────────
async function setLang(page, lang) { await page.evaluate((l) => localStorage.setItem('niete-assess-lang', l), lang); }

// Results as the page shows it: the level lines, and each task card's text by task id.
async function results(page, ctx, id, lang = 'en') {
  await setLang(page, lang);
  await L.go(page, ctx, '/portal/leader/assess/results/' + id);
  await page.locator('[data-testid="results-session"], [data-testid="results-root"] p').first().waitFor({ timeout: 30000 });
  await page.locator('[data-testid="results-session"]').waitFor({ timeout: 15000 }).catch(() => {});
  return page.evaluate(() => {
    const t = (el) => (el ? el.innerText : null);
    const levels = {};
    for (const li of document.querySelectorAll('[data-testid^="result-level-"]')) levels[li.dataset.testid.replace('result-level-', '')] = li.innerText.replace(/\n+/g, '\n');
    const tasks = {};
    for (const li of document.querySelectorAll('li[data-testid^="result-task-"]')) {
      const rows = {};
      for (const d of li.querySelectorAll('dl > div')) rows[d.querySelector('dt').innerText.trim()] = d.querySelector('dd').innerText.trim();
      tasks[li.dataset.testid.replace('result-task-', '')] = { text: li.innerText, title: t(li.querySelector('h2')), rows, floor: t(li.querySelector('[data-testid="result-guess-floor"]')) };
    }
    return { root: t(document.querySelector('[data-testid="results-root"]')), levelsBox: t(document.querySelector('[data-testid="results-levels"]')), levels, tasks };
  });
}

// The dashboard as the page shows it: the live line, the headline tile, the group table and the task cards.
async function dashboard(page, ctx, lang = 'en') {
  await setLang(page, lang);
  await L.go(page, ctx, '/portal/leader/assess/dashboard');
  await page.locator('[data-testid="dash-live"], [data-testid="dash-off"], [data-testid="dash-banner"]').first().waitFor({ timeout: 30000 });
  return page.evaluate(() => {
    const t = (el) => (el ? el.innerText : null);
    const q = (s, r = document) => r.querySelector('[data-testid="' + s + '"]');
    const cols = [...document.querySelectorAll('[data-testid^="dash-col-level-"]')].map((th) => ({ sub: th.dataset.testid.replace('dash-col-level-', ''), text: th.innerText }));
    const groups = [...document.querySelectorAll('[data-testid="dash-group-row"]')].map((tr) => ({
      key: tr.dataset.key, cells: [...tr.querySelectorAll('td')].map((td) => td.innerText.trim()), rwc: t(q('dash-group-rwc', tr)),
      levels: Object.fromEntries([...tr.querySelectorAll('[data-testid^="dash-level-"]')].map((td) => [td.dataset.testid.replace('dash-level-', ''), td.innerText.trim()])),
    }));
    const cards = {};
    for (const li of document.querySelectorAll('li[data-testid^="dash-task-"]')) {
      cards[li.dataset.testid.replace('dash-task-', '')] = { title: t(li.querySelector('h3')), masked: !!q('dash-masked', li), floor: t(q('dash-guess-floor', li)),
        before: t(q('dash-tap-before', li)), care: t(q('dash-tap-care', li)), text: li.innerText };
    }
    return { live: t(q('dash-live')), off: t(q('dash-off')), rwc: t(q('dash-rwc')), rwcSpoken: t(q('dash-rwc-spoken')), rwcTapped: t(q('dash-rwc-tapped')), cols, groups, cards };
  });
}

// The bot reads sa_r20_level / sa_r28_mcq / sa_stop_rules through 30 s caches: read the server's answer until it
// shows the switch (pred), up to 75 s.
async function serverUntil(page, ctx, path, pred, what) {
  let got = null;
  for (const end = Date.now() + 75000; Date.now() < end;) {
    got = await X.api(page, ctx, path);
    if (got.status === 200 && pred(got.json)) return got.json;
    await X.sleep(4000);
  }
  throw new Error('the server never answered ' + path + ' with ' + what + ' (last: ' + got.status + ' ' + JSON.stringify(got.json).slice(0, 200) + ')');
}
const hasLevels = (j) => Array.isArray(j && j.levels) && j.levels.length > 0;
const noLevels = (j) => j && !('levels' in j);

const RESULTS = { sa_results_view: true };
const DASH = { sa_real_dashboard: true };

// CT251's phone: the engine page (child-assess-engine's own helpers), coach-led, the story and its questions only
async function fivePhone(page, ctx) {
  const E = require('../child-assess-engine/_mcq-lib.cjs');
  const R = require('../child-assess-engine/mcq-read.cjs');
  const EL = require('../child-assess-engine/lib.cjs');
  const b = await EL.battery(ctx, E.FORM.ur);
  const t = b.tasks.find((x) => x.id === E.MCQ.ur);
  expect(t, 'the served battery has no ' + E.MCQ.ur + ' (sa_r28_mcq not served)');
  const k = (t.variants || []).findIndex((v) => (v.items || []).length === 5);
  expect(k >= 0, 'the served story questions have no 5-question version: ' + JSON.stringify((t.variants || []).map((v) => [v.id, (v.items || []).length])));
  // the page's own hash (sa-page.js hash: FNV-1a); a session id whose version is the 5-question one
  const hash = (s) => { let x = 0x811c9dc5; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0; } return x; };
  let session = null;
  for (let n = 0; !session; n++) { const s = 'e2e5q' + Date.now().toString(36) + n; if (hash(s) % t.variants.length === k) session = s; }
  return E.run(page, ctx, { manual: true, only: [E.STORY.ur, E.MCQ.ur], session }, async (ph) => {
    const story = b.tasks.find((x) => x.id === E.STORY.ur);
    const shown = R.versionOf(story, await R.readStory(ph, 29)); // 30 words read
    let asked = 0;
    for (;;) {
      const v = await require('../child-assess-engine/_pick-lib.cjs').advance(ph, (x) => (x.phase === 'running' && x.task && x.task.kind === 'mcq') || x.phase === 'battery_end', 'the questions', 150000);
      if (v.phase !== 'running') break;
      asked++;
      await E.answerOn(ph, asked === 5 ? [0, 1, 2, 3].find((i) => i !== v.item.target_index) : v.item.target_index);
    }
    const r = (await ph.results()).find((x) => x.task_id === E.MCQ.ur) || null;
    return { session, five: t.variants[k].id, story_shown: shown, questions: asked, mcq: r && { of_all: r.of_all, correct: r.correct, attempted: r.attempted, variant: r.variant, unavailable: r.unavailable || 0 } };
  });
}

const runs = {
  CT182: async (page, ctx) => X.coach(page, ctx, { ...RESULTS, sa_r20_level: true }, async () => {
    // Urdu: the story questions kept, not scored yet (Story, more to come). English: the letter names not scored yet,
    // the letter sounds a silence stop ended (Waiting for scores, Stopped: no answer). Maths: Numbers, then the coach
    // ended the section at the missing number (Stopped by the coach).
    const blocks = [
      spoken('ur.letter_names5', grid(5, 5)), spoken('ur.letter_sounds5', grid(4, 5)), spoken('ur.words4', grid(4, 4)),
      spoken('ur.story_w3', passage(30)), spoken('ur.story_comp_w3', null),
      spoken('en.letter_names5', null), spoken('en.letter_sounds5', grid(0, 5), { stop_reason: 'early_stop_silence' }),
      skipped('en.words4', 'skipped_incomplete'), skipped('en.story_w3', 'skipped_incomplete'), skipped('en.story_comp_w3', 'skipped_no_first_line', 'oral'),
      spoken('ma.number_id8', grid(7, 8)), tapped('ma.discrimination2', { attempted: 2, correct: 0, options_n: 2 }),
      tapped('ma.missing4', { attempted: 1, correct: 0, options_n: 4, stop_reason: 'end_section' }),
      skipped('ma.add2i', 'skipped_end_section', 'oral'), skipped('ma.sub2i', 'skipped_end_section', 'oral'), skipped('ma.mul2i', 'skipped_end_section', 'oral'), skipped('ma.fluency1m', 'skipped_end_section', 'oral'),
    ];
    const events = [{ type: 'end_section', task_id: 'ma.missing4', at: new Date().toISOString(), data: { by: 'coach' } }];
    return X.withSeed(ctx, [{ grade: 3, blocks, events }], async ([id]) => {
      await serverUntil(page, ctx, '/session/' + id + '/results', hasLevels, 'levels (sa_r20_level on)');
      const en = await results(page, ctx, id, 'en');
      const ur = en.levels.ur || '', eng = en.levels.en || '', ma = en.levels.ma || '';
      expect(/Level in each subject/.test(en.levelsBox || ''), 'no "Level in each subject" box above the task cards: ' + JSON.stringify(en.levelsBox));
      expect(en.root.indexOf('Level in each subject') < en.root.indexOf('Letter names'), 'the level box is not above the task cards');
      expect(/Urdu\nReached: Story questions\nLevel: Story \(more to come\)/.test(ur), 'Urdu reads ' + JSON.stringify(ur));
      expect(/English\nReached: Letter sounds\nLevel: Waiting for scores\nStopped: no answer/.test(eng), 'English reads ' + JSON.stringify(eng));
      expect(/Maths\nReached: Missing number\nLevel: Numbers\nStopped by the coach/.test(ma), 'Maths reads ' + JSON.stringify(ma));
      const urp = await results(page, ctx, id, 'ur');
      const u = Object.fromEntries(Object.entries(urp.levels).map(([k, v]) => [k, strip(v)]));
      expect(u.ur && u.ur.includes('ٹیسٹ کہاں تک پہنچا: کہانی کے سوال') && u.ur.includes('سطح: کہانی (مزید نمبر آنے ہیں)'), 'Urdu page, Urdu subject reads ' + JSON.stringify(u.ur));
      expect(u.en && u.en.includes('سطح: نمبروں کا انتظار ہے') && u.en.includes('ٹیسٹ رک گیا: کوئی جواب نہیں'), 'Urdu page, English subject reads ' + JSON.stringify(u.en));
      expect(u.ma && u.ma.includes('سطح: اعداد کی پہچان') && u.ma.includes('کوچ نے ختم کیا'), 'Urdu page, Maths subject reads ' + JSON.stringify(u.ma));
      // OFF: exactly as before: no level box, the same task cards
      await X.setRows(ctx, { sa_r20_level: null });
      await serverUntil(page, ctx, '/session/' + id + '/results', noLevels, 'no levels (sa_r20_level off)');
      const off = await results(page, ctx, id, 'en');
      expect(!off.levelsBox && !Object.keys(off.levels).length, 'with sa_r20_level off the page still shows levels: ' + JSON.stringify(off.levelsBox));
      expect(JSON.stringify(off.tasks) === JSON.stringify(en.tasks), 'with sa_r20_level off the task cards differ from those beside the levels');
      return { en: en.levels, ur: u, offTasks: Object.keys(off.tasks).length };
    });
  }),

  CT183: async (page, ctx) => X.coach(page, ctx, { ...DASH, sa_r20_level: true }, async () => {
    // Urban-I: 5 children at the Model School; Sihala: 2 at the Boys School (fewer than 5)
    const specs = [...Array.from({ length: 5 }, () => ({ grade: 3, blocks: fullRdf() })),
      ...Array.from({ length: 2 }, () => ({ school: 'Demo Boys School Sihala', grade: 3, blocks: fullRdf() }))];
    return X.withSeed(ctx, specs, async () => {
      await serverUntil(page, ctx, '/sessions', (j) => (j.sessions || []).length === 7 && j.sessions.every((s) => hasLevels(s.results)), 'levels on every session');
      const d = await dashboard(page, ctx, 'en');
      expect(/Live data: 7 sessions/.test(d.live || ''), 'the dashboard reads ' + JSON.stringify(d.live));
      expect(JSON.stringify(d.cols.map((c) => c.text)) === JSON.stringify(['Urdu level', 'English level', 'Maths level']), 'the level columns are ' + JSON.stringify(d.cols));
      const urban = d.groups.find((g) => g.key === 'Urban-I');
      const sihala = d.groups.find((g) => g.key === 'Sihala');
      expect(urban && JSON.stringify(urban.levels) === JSON.stringify({ ur: 'Understands the story', en: 'Letters', ma: 'Numbers' }), 'Urban-I\'s levels read ' + JSON.stringify(urban));
      expect(sihala && JSON.stringify(sihala.levels) === JSON.stringify({ ur: '–', en: '–', ma: '–' }), 'Sihala (2 children) reads ' + JSON.stringify(sihala));
      await X.setRows(ctx, { sa_r20_level: null });
      await serverUntil(page, ctx, '/sessions', (j) => (j.sessions || []).length === 7 && j.sessions.every((s) => noLevels(s.results)), 'no levels');
      const off = await dashboard(page, ctx, 'en');
      expect(off.cols.length === 0 && off.groups.every((g) => !Object.keys(g.levels).length), 'with sa_r20_level off the table still has level columns: ' + JSON.stringify(off.cols));
      return { on: { cols: d.cols.map((c) => c.text), urban: urban.levels, sihala: sihala.levels }, offCols: off.cols.length };
    });
  }),

  CT251: async (page, ctx) => {
    // the phone first (the battery engine, coach-led): a session whose story version is the 5-question one — the page
    // rotates by its session id (sa-page.js rotate: hash(session) % versions) — the child reads 30 words, taps 4 of the 5
    // right: what the phone records is what the stored result below carries
    const phone = await fivePhone(page, ctx);
    expect(phone.mcq && phone.mcq.of_all === 5 && phone.mcq.correct === 4 && phone.mcq.variant === phone.five && phone.questions === 5, 'the phone did not record the 5-question story as 4 of 5: ' + JSON.stringify(phone));
    const out = await X.coach(page, ctx, { ...RESULTS, ...DASH, sa_r28_mcq: true, sa_r20_level: true }, async () => {
    // the 5-question story: 4 of the 5 right, of_all 5 as the phone recorded it above; the scorer has applied the reading
    // floor (the passage was read: 30 words) and credits the taps
    const five = () => [spoken('ur.letter_names5', grid(5, 5)), spoken('ur.letter_sounds5', grid(5, 5)), spoken('ur.words4', grid(4, 4)), spoken('ur.story_w3', passage(30)),
      mcq('ur.story_mcq_w3', phone.mcq.correct, { ofAll: phone.mcq.of_all, marks: { tap_correct: 4, tap_attempted: 5, options_n: 4, chance_corrected: 3.67, detail: { kind: 'mcq', gate: 'read' } } })];
    return X.withSeed(ctx, Array.from({ length: 5 }, () => ({ grade: 3, blocks: five() })), async (ids) => {
      const j = await serverUntil(page, ctx, '/session/' + ids[0] + '/results', hasLevels, 'levels');
      const row = (j.tasks || []).find((t) => t.taskId === 'ur.story_mcq_w3');
      expect(row && row.ofAll === 5 && row.correct === 4, 'the server reads the MCQ as ' + JSON.stringify(row));
      const r = await results(page, ctx, ids[0], 'en');
      const card = r.tasks['ur.story_mcq_w3'];
      expect(card && card.floor === 'By guessing alone, 1.6% of children reach 4 of 5.', 'Results\' guessing line reads ' + JSON.stringify(card && card.floor));
      expect(!/of 6/.test(card.text), 'the 5-question card mentions 6: ' + JSON.stringify(card.text));
      expect(/Level: Understands the story/.test(r.levels.ur || ''), 'the child does not meet the comprehension rung: ' + JSON.stringify(r.levels.ur));
      const d = await dashboard(page, ctx, 'en');
      expect(/100%/.test(d.rwc || '') && /listen and tap/.test(d.rwc || ''), 'the 80%+ share (4 of 5 each) reads ' + JSON.stringify(d.rwc));
      const dc = d.cards['ur.story_mcq_w3'] || {};
      expect(dc.floor === 'By guessing alone, 1.6% of children reach 4 of 5.', 'the dashboard\'s guessing line reads ' + JSON.stringify(dc.floor));
      return { results: { floor: card.floor, level: r.levels.ur, text: card.text }, dashboard: { rwc: d.rwc, floor: dc.floor } };
    });
    });
    return Object.assign({ phone }, out);
  },

  CT286: async (page, ctx) => X.coach(page, ctx, { ...RESULTS, sa_r28_mcq: true, sa_stop_rules: true }, async () => {
    // the passage read stopped on its first line (EGRA's rule); the child tapped all 6 questions (3 of them right on
    // the phone); the scorer withheld them: 0 credited, the taps kept
    const gated = [spoken('ur.story_w3', passage(0, { stopped_by_rule: true })),
      mcq('ur.story_mcq_w3', 3, { marks: { tap_correct: 0, tap_attempted: 6, options_n: 4, chance_corrected: 0, detail: { kind: 'mcq', stop_detail: 'comprehension' } } })];
    // the spoken questions withheld the same way (not asked: no recording)
    const oral = [spoken('ur.story_w3', passage(0, { stopped_by_rule: true })),
      { block: 'ur.story_comp_w3', mode: 'oral', result: { stop_reason: 'skipped_no_first_line', attempted: 0 }, marks: { correct: 0, of: 4, detail: { kind: 'questions', stop_detail: 'comprehension' } }, status: 'scored' }];
    return X.withSeed(ctx, [{ grade: 3, blocks: gated }, { grade: 3, blocks: oral }], async ([tapId, oralId]) => {
      await serverUntil(page, ctx, '/session/' + tapId + '/results', (j) => (j.tasks || []).some((t) => t.stopReason === 'comprehension_not_counted'), 'the MCQ not counted');
      const r = await results(page, ctx, tapId, 'en');
      const c = r.tasks['ur.story_mcq_w3'];
      expect(c, 'no MCQ card on Results');
      const want = { Attempted: '6', Correct: '0', 'Options per tile': '4', 'Chance-corrected score': '0', 'How it ended': 'Not counted: the reading stopped early (EGRA\'s rule). Scored 0.' };
      for (const [k, v] of Object.entries(want)) expect(c.rows[k] === v, 'the MCQ row\'s ' + k + ' reads ' + JSON.stringify(c.rows[k]) + ', not ' + JSON.stringify(v));
      expect(!c.floor && !/By guessing alone/.test(c.text), 'a guessing line is shown beside the withheld MCQ: ' + JSON.stringify(c.floor));
      // the taps: kept on the server, never on the page
      const kept = JSON.parse(await ctx.sql("select responses::text from child_test_blocks where session_id = " + X.q(tapId) + " and block = 'ur.story_mcq_w3'"));
      expect(Array.isArray(kept[0].answers) && kept[0].answers.length === 6 && kept[0].correct === 3, 'the server does not keep the child\'s 6 taps');
      expect(!/choice|\b3 of 6\b/.test(c.text) && c.rows.Correct === '0', 'the page shows the child\'s own taps: ' + JSON.stringify(c.text));
      const ru = await results(page, ctx, tapId, 'ur');
      expect(strip(ru.tasks['ur.story_mcq_w3'].text).includes('نمبر نہیں گنے گئے: پڑھائی پہلے ہی رک گئی تھی (EGRA کا اصول)۔ نمبر: ۰'), 'the Urdu MCQ row reads ' + JSON.stringify(ru.tasks['ur.story_mcq_w3'].text));
      await serverUntil(page, ctx, '/session/' + oralId + '/results', (j) => (j.tasks || []).some((t) => t.stopReason === 'comprehension_not_asked'), 'the spoken questions not asked (sa_stop_rules on)');
      const o = await results(page, ctx, oralId, 'en');
      const oc = o.tasks['ur.story_comp_w3'];
      expect(oc && oc.rows['How it ended'] === 'Questions not asked: the reading stopped early. Scored 0.', 'the spoken questions read ' + JSON.stringify(oc && oc.rows));
      // OFF: a tapped MCQ synced while sa_r28_mcq is off (no reading floor applied: the phone's own count) never
      // carries the floor's stop
      await X.setRows(ctx, { sa_r28_mcq: null });
      return X.withSeed(ctx, [{ grade: 3, blocks: [spoken('ur.story_w3', passage(0, { stopped_by_rule: true })), mcq('ur.story_mcq_w3', 3)] }], async ([offId]) => {
        await X.settle();
        const off = await results(page, ctx, offId, 'en');
        const oc2 = off.tasks['ur.story_mcq_w3'];
        expect(oc2 && !/Not counted|Questions not asked/.test(oc2.text), 'with sa_r28_mcq off a tapped row carries the reading floor\'s stop: ' + JSON.stringify(oc2 && oc2.rows));
        return { mcq: c.rows, oral: oc.rows['How it ended'], off: oc2.rows, note: 'sa_stop_rules on (the spoken questions\' "not asked" line is that switch\'s)' };
      });
    });
  }),

  CT208: async (page, ctx) => X.coach(page, ctx, { ...RESULTS, ...DASH, sa_r28_letter_pick: true, sa_r28_mcq: true }, async () => {
    // first: a cohort with only today's spoken tasks — no tapped card
    const old = () => [spoken('ur.letter_sounds5', grid(3, 5)), spoken('ur.story_w3', passage(24)), spoken('ur.story_comp_w3', questions(3, 4))];
    const none = await X.withSeed(ctx, Array.from({ length: 5 }, () => ({ grade: 3, blocks: old() })), async () => dashboard(page, ctx, 'en'));
    expect(!none.cards['ur.letter_pick10'] && !none.cards['ur.story_mcq_w3'], 'with no tapped score in view a tapped card shows: ' + JSON.stringify(Object.keys(none.cards)));
    // then: 5 children on today's tasks, 5 on the tapped ones (one picker heard too few items), and a timed task run past its first items
    const tap = (i) => [spoken('ur.letter_names5', grid(9, 10, { of_base: 5, correct_base: 4 })), spoken('ur.story_w3', passage(30)),
      i === 0 ? pick('ur.letter_pick10', 1, { presented: 2, unrated: true }) : pick('ur.letter_pick10', 8), mcq('ur.story_mcq_w3', 5)];
    const specs = [...Array.from({ length: 5 }, () => ({ grade: 3, blocks: old() })), ...Array.from({ length: 5 }, (_, i) => ({ grade: 3, blocks: tap(i) }))];
    return X.withSeed(ctx, specs, async (ids) => {
      const d = await dashboard(page, ctx, 'en');
      expect(d.cards['ur.letter_pick10'] && d.cards['ur.letter_pick10'].title === 'Letter sounds (listen and tap)', 'the picker card is ' + JSON.stringify(d.cards['ur.letter_pick10']));
      expect(d.cards['ur.story_mcq_w3'] && d.cards['ur.story_mcq_w3'].title === 'Story questions (listen and tap)', 'the MCQ card is ' + JSON.stringify(d.cards['ur.story_mcq_w3']));
      // the old spoken tasks: their own cards, under their own titles (as with no tapped task in view), never the tapped ones'
      const oldTitles = ['ur.letter_sounds5', 'ur.story_comp_w3'].map((k) => d.cards[k] && d.cards[k].title);
      expect(JSON.stringify(oldTitles) === JSON.stringify(['ur.letter_sounds5', 'ur.story_comp_w3'].map((k) => none.cards[k] && none.cards[k].title))
        && oldTitles.every((x) => x && !/listen and tap/.test(x)), 'the old spoken cards are ' + JSON.stringify(oldTitles));
      const unrated = await results(page, ctx, ids[5], 'en');
      const u = unrated.tasks['ur.letter_pick10'];
      expect(u && u.title === 'Letter sounds (listen and tap)' && u.rows.Score === 'not rated (too few items heard)' && !('Correct' in u.rows) && !('Chance-corrected score' in u.rows),
        'the picker heard too little reads ' + JSON.stringify(u && u.rows));
      const ln = unrated.tasks['ur.letter_names5'];
      expect(ln && ln.rows['First 5 correct'] === '4 of 5' && 'Score · Correct per minute' in ln.rows, 'the extended timed task reads ' + JSON.stringify(ln && ln.rows));
      const rated = await results(page, ctx, ids[6], 'en');
      expect(rated.tasks['ur.story_mcq_w3'] && rated.tasks['ur.story_mcq_w3'].title === 'Story questions (listen and tap)', 'Results\' MCQ title reads ' + JSON.stringify(rated.tasks['ur.story_mcq_w3']));
      // Urdu: the spec's words «حروف کی آوازیں (سن کر ٹیپ)» and «کہانی کے سوال (سن کر ٹیپ)»
      const du = await dashboard(page, ctx, 'ur');
      const ru = await results(page, ctx, ids[6], 'ur');
      const urTitles = { dashPick: strip(du.cards['ur.letter_pick10'].title), dashMcq: strip(du.cards['ur.story_mcq_w3'].title),
        resPick: strip(ru.tasks['ur.letter_pick10'].title), resMcq: strip(ru.tasks['ur.story_mcq_w3'].title) };
      const want = { dashPick: 'حروف کی آوازیں (سن کر ٹیپ)', dashMcq: 'کہانی کے سوال (سن کر ٹیپ)', resPick: 'حروف کی آوازیں (سن کر ٹیپ)', resMcq: 'کہانی کے سوال (سن کر ٹیپ)' };
      const bad = Object.keys(want).filter((k) => urTitles[k] !== want[k]);
      expect(!bad.length, 'the Urdu tapped titles read ' + JSON.stringify(urTitles) + ', the spec says ' + JSON.stringify(want)
        + ' (the product\'s words are «سن کر چُنیں»: dashboardCopy.ts tasks, the item bank\'s titles; see known-findings)', { urTitles });
      return { en: { pick: d.cards['ur.letter_pick10'].title, mcq: d.cards['ur.story_mcq_w3'].title }, urTitles, unrated: u.rows, firstN: ln.rows['First 5 correct'] };
    });
  }),

  CT243: async (page, ctx) => X.coach(page, ctx, { ...DASH, sa_r28_mcq: true }, async () => {
    const story = () => spoken('ur.story_w3', passage(30));
    const comp = (c) => [story(), spoken('ur.story_comp_w3', questions(c, 4))];
    const tap = (c) => [story(), mcq('ur.story_mcq_w3', c)];
    // spoken: 2 of 3 at 80%+ (67%); tapped: 3 of 3 (100%); one more tapped child heard too few questions (unrated)
    const mixed = [comp(4), comp(4), comp(1), tap(5), tap(6), tap(5), [story(), mcq('ur.story_mcq_w3', 0, { unrated: true, presented: 2 })]].map((blocks) => ({ grade: 3, blocks }));
    const both = await X.withSeed(ctx, mixed, async () => ({ en: await dashboard(page, ctx, 'en'), ur: await dashboard(page, ctx, 'ur') }));
    const e = both.en;
    expect(e.rwcSpoken === 'spoken\n67%' && e.rwcTapped === 'listen and tap\n100%', 'the headline reads ' + JSON.stringify([e.rwcSpoken, e.rwcTapped]) + ' (an unrated child counted would make tapped 75%)');
    expect(!/\b83%|\b71%|\b80%/.test(e.rwc.replace('80% or more', '')), 'a pooled share shows in the headline: ' + JSON.stringify(e.rwc));
    const urban = e.groups.find((g) => g.key === 'Urban-I');
    expect(urban && urban.rwc === 'spoken 67% · listen and tap 100%', 'the Urban-I row reads ' + JSON.stringify(urban && urban.rwc));
    // one form only: today's tile, one number
    const one = await X.withSeed(ctx, [tap(5), tap(6), tap(2), tap(5), tap(5)].map((blocks) => ({ grade: 3, blocks })), async () => dashboard(page, ctx, 'en'));
    expect(!one.rwcSpoken && !one.rwcTapped && /80%/.test(one.rwc) && /listen and tap/.test(one.rwc), 'a tapped-only cohort reads ' + JSON.stringify(one.rwc));
    // Urdu labels (spec: «بول کر» and «سن کر ٹیپ»)
    const u = [strip(both.ur.rwcSpoken), strip(both.ur.rwcTapped)];
    expect(u[0].startsWith('بول کر') && u[1].startsWith('سن کر ٹیپ'), 'the Urdu labels read ' + JSON.stringify(u) + ', the spec says «بول کر» and «سن کر ٹیپ» '
      + '(the product\'s word is «سن کر چُنیں»: dashboardCopy.ts rwcTapped; see known-findings)', { urdu: u });
    return { headline: [e.rwcSpoken, e.rwcTapped], row: urban.rwc, oneForm: one.rwc, urdu: u };
  }),

  CT244: async (page, ctx) => X.coach(page, ctx, { ...RESULTS, ...DASH, sa_r28_letter_pick: true, sa_r28_mcq: true, sa_r20_level: true }, async () => {
    // 5 children on both tapped tasks; 8 taps before the sound over 50 picker answers (16%, above 10%); child 1: 1 of 10
    const kid = (pre) => [spoken('ur.story_w3', passage(30)), pick('ur.letter_pick10', 8, { pre }), mcq('ur.story_mcq_w3', 5)];
    const specs = [1, 2, 2, 2, 1].map((pre) => ({ grade: 3, blocks: kid(pre) }));
    const out = await X.withSeed(ctx, specs, async (ids) => {
      await serverUntil(page, ctx, '/session/' + ids[0] + '/results', hasLevels, 'levels');
      const d = await dashboard(page, ctx, 'en');
      const pk = d.cards['ur.letter_pick10'] || {}, mq = d.cards['ur.story_mcq_w3'] || {};
      expect(mq.floor === 'By guessing alone, 3.8% of children reach 4 of 6.', 'the dashboard\'s story-questions line reads ' + JSON.stringify(mq.floor));
      expect(pk.floor === 'By guessing alone, 0.008% of children reach 8 of 10 (0.6% reach 6 of 10).', 'the dashboard\'s letter-sounds line reads ' + JSON.stringify(pk.floor));
      expect(pk.before === 'Taps before the sound: 16% of items' && pk.care === 'read with care', 'the picker card\'s tap-before line reads ' + JSON.stringify([pk.before, pk.care]));
      expect(!mq.before, 'the MCQ card has a tap-before line');
      const r = await results(page, ctx, ids[0], 'en');
      const rp = r.tasks['ur.letter_pick10'], rm = r.tasks['ur.story_mcq_w3'];
      expect(rm.floor === 'By guessing alone, 3.8% of children reach 4 of 6.', 'Results\' story-questions line reads ' + JSON.stringify(rm.floor));
      expect(rp.floor === 'By guessing alone, 0.008% of children reach 8 of 10 (0.6% reach 6 of 10).', 'Results\' letter-sounds line reads ' + JSON.stringify(rp.floor));
      expect(rp.rows['Taps before the sound'] === '1 of 10', 'Results\' own count reads ' + JSON.stringify(rp.rows['Taps before the sound']));
      // no score, band or level moves: the counts are the stored ones and the level is the one the counts give
      expect(rp.rows.Correct === '8' && rm.rows.Correct === '5', 'the scores read ' + JSON.stringify([rp.rows.Correct, rm.rows.Correct]));
      // 8 of 10 picked meets the letters rung (0.8); no familiar-words part was taken, so the walk stops there
      expect(/Level: Letters$/.test(r.levels.ur || ''), 'the level reads ' + JSON.stringify(r.levels.ur));
      return { dash: { pick: [pk.floor, pk.before, pk.care], mcq: mq.floor }, results: { pick: rp.floor, mcq: rm.floor, before: rp.rows['Taps before the sound'] } };
    });
    // fewer than 5 children: the cards are hidden, with neither line
    const few = await X.withSeed(ctx, [1, 0, 0, 0].map((pre) => ({ grade: 3, blocks: kid(pre) })), async () => dashboard(page, ctx, 'en'));
    for (const k of ['ur.letter_pick10', 'ur.story_mcq_w3']) {
      const c = few.cards[k] || {};
      expect(c.masked && !c.floor && !c.before, 'with 4 children the ' + k + ' card reads ' + JSON.stringify(c));
    }
    return { ...out, fewer: 'masked, no lines' };
  }),
};

module.exports = { runs, order: { CT182: 10, CT183: 11, CT251: 12, CT286: 13, CT208: 14, CT243: 15, CT244: 16 } };
