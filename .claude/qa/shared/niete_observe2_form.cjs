'use strict';
/* niete_observe2_form.cjs — the /observe2 field form and its "Check the moments" Flow, driven on their stored Flow JSON
 * (bd-kbo9h0.31.13). Called from features/observe.cjs with that driver's own helpers.
 *
 * The form is a data_exchange Flow: every screen answer is an encrypted round trip to the bot's own
 * /api/flows/observe2-form, so what the screens say after a tap is the bot's answer, not ours. The emulator plays the
 * phone (bot/scripts/e2e/flow-emulator.js): the client's own required checks (the footer stays off), If conditions,
 * the back arrow, and the pickers. A photo or a file is a REAL fixture, encrypted as WhatsApp encrypts media and served
 * over https by flow-media-host.js; the bot is restarted with NODE_EXTRA_CA_CERTS naming that host's certificate, and
 * its own roster-media.decryptMedia fetches, verifies and decrypts it — the lane checks the bytes landed in its file
 * store.
 *
 *   (B and C run first: a new visit's Start abandons the coach's open sessions and points the next recording at
 *   the newest form, so the visit whose recording is checked, A, is the last one started.)
 *   Form A  (Bilal) OBS111 refused count · OBS113 the parts · OBS116 materials · OBS117 thinking ticks · OBS120 + OBS112
 *           reopened · then the plan typed, no photos, OBS134 the picks, OBS132 a double pick, sealed with notes and
 *           "Classroom management" first, "Wait time" also; then the recording → the check (OBS115/116/118/135/149)
 *   Form B  (Bilal) OBS114 the task branch · "No plan" → OBS128 · sealed with no notes → OBS156
 *   Form C  (Bilal) OBS121 back to Part 1 · OBS124 the plan added as photos, a file, typed
 *
 * Every id is recorded once; an id a step never reached is recorded BLOCKED naming that step.
 */
const path = require('path');
const fs = require('fs');

const MEDIA = path.resolve(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'media');
const FLOWS = path.resolve(__dirname, '..', 'fixtures', 'flows');
const SC = () => { try { return require(path.join(__dirname, '..', 'engine', 'bin', 'stack-control.cjs')); } catch (_) { return null; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (s, n = 300) => String(s == null ? '' : s).replace(/\s+/g, ' ').slice(0, n);

const NAMES = {
  OBS111: 'Part 1 refuses a number that cannot be right',
  OBS112: 'A form reopened after Part 1 continues with Part 2',
  OBS113: 'Part 1 is up to and including guided practice, and Part 2 is independent practice and the wrap-up',
  OBS114: 'With work of their own, Part 2 asks what the teacher did and what children did when stuck',
  OBS115: "The teacher's checking moves during independent practice reach the levels they evidence",
  OBS116: 'Part 1 asks what materials were used, and they are named, not scored',
  OBS117: "Part 2 asks what the children's work showed: repeating, or reasoning",
  OBS118: 'The check and the brief group the thinking indicators as "Thinking"',
  OBS120: 'A reopened form shows the notes I typed',
  OBS121: 'Going back to Part 1 does not empty Part 2',
  OBS124: "A plan the bot didn't give the teacher is added in the form as photos, a file, or typed text",
  OBS128: 'No lesson plan goes on to the photos, then the seal',
  OBS132: 'The same thing cannot be picked twice',
  OBS134: '"Work on first" offers the coaching focus areas coaches asked for, and says what each choice means',
  OBS135: "A coaching focus area carries through the check, the brief and the teacher's report",
  OBS149: 'With a picked plan, the check shows each step of the plan pre-rated from the recording',
  OBS156: 'With no notes typed, the "Record sealed" message is unchanged',
};
const IDS = Object.keys(NAMES);
const CHECK_IDS = ['OBS115', 'OBS116', 'OBS118', 'OBS135', 'OBS149'];

module.exports = async function observe2Form(ctx) {
  const { api, want, rec, toBrief, collect, isFlow, brief, stackEnv } = ctx;
  if (!want(...IDS)) return;
  const done = new Set();
  const R = (id, verdict, ev, ms = 0) => { if (done.has(id) || !want(id)) return; done.add(id); rec(id, NAMES[id], verdict, ev, ms); };
  const P = (id, cond, ev, ms) => R(id, cond ? 'PASS' : 'FAIL', ev, ms);
  const B = (id, reason, ev) => R(id, 'BLOCKED', { reason, ...(ev || {}) });
  const blockRest = (why) => { for (const id of IDS) if (!done.has(id)) B(id, why); };

  // ── the lane: real Flow ids with stored JSON, a media host the bot trusts ──
  const sc = SC();
  const runDir = sc && sc.runDir && sc.runDir();
  if (!runDir) return blockRest('no RUN_DIR: the field form needs the mock stack (its bot is restarted to trust the media host)');
  const env = stackEnv() || {};
  let manifest = { flows: [] };
  try { manifest = JSON.parse(fs.readFileSync(path.join(FLOWS, 'manifest.json'), 'utf8')); } catch (_) { /* below */ }
  const stored = (v) => (manifest.flows || []).some((f) => f.envVar === v && String(f.flowId) === String(env[v]));
  for (const v of ['OBSERVE2_FIELD_FORM_FLOW_ID', 'OBSERVE2_CHECK_FLOW_ID', 'OBSERVE_VISIT_FLOW_ID']) {
    if (!env[v] || !stored(v)) return blockRest(`the lane's ${v} (${env[v] || 'unset'}) has no stored Flow JSON in fixtures/flows/manifest.json`);
  }
  const LS = require(path.join(__dirname, 'niete_lane_seed.cjs')).laneClient();
  if (LS.refused) return blockRest(LS.refused);
  let host = null;
  try {
    host = await require(path.join(runDir, 'src', 'bot', 'scripts', 'e2e', 'flow-media-host.js')).startMediaHost({ dir: path.join(runDir, 'flow-media') });
  } catch (e) { return blockRest('the media host did not start: ' + short(e.message, 160)); }
  const on = await sc.restart('bot', { NODE_EXTRA_CA_CERTS: host.caFile });
  if (!on || !on.ok) { await host.close(); return blockRest('stack-control.restart(bot) with NODE_EXTRA_CA_CERTS failed: ' + short(JSON.stringify(on), 160)); }

  const formRow = async (id) => ((await LS.get(`observation_field_forms?id=eq.${id}&select=*`)) || [])[0] || null;
  // the run's own file store (local-r2.js), to see that a picked file was decrypted and stored by the bot
  const r2Has = async (key) => {
    try {
      const parts = fs.readFileSync(path.join(runDir, 'ports'), 'utf8').trim().split(/\s+/);
      const res = await fetch(`http://127.0.0.1:${parts[4]}/${env.R2_BUCKET_NAME}/${key}`);
      return res.ok ? (await res.arrayBuffer()).byteLength : 0;
    } catch (_) { return 0; }
  };
  const em = () => api.flow();
  const probe = () => (em() && em().isOpen() ? em().probe() : { screen: null, text: '', items: [], errors: {} });
  const labels = () => probe().items.filter((i) => i.kind === 'option').map((i) => i.name);
  const opts = (name) => probe().items.filter((i) => i.kind === 'option' && i.name === name).map((i) => i.title);
  const pick = (title, field) => em().pick(title, { field, exact: true });
  const type = (field, text) => em().type(String(text), { field });
  const tap = (label) => api.flowClick(label, { exact: true, settleMs: 1500 });
  const tick = (label) => api.flowClick(label, { settleMs: 300 });   // the OptIn

  let schoolName = null;
  await api.setRole('coach');   // the walk is a coach's, whatever ran before it
  const seed = await api.setRoster({ langs: ['ur', 'en'] });
  if (!seed || !seed.ok) { await host.close(); await sc.restart('bot', {}); return blockRest('the fixture roster could not be seeded: ' + short(JSON.stringify(seed), 160)); }
  schoolName = seed.schoolName;

  // A new /observe2 visit of `teacher`, through to the live form card: planner → Start → 40 minutes (→ Grade 1-5).
  const newForm = async (teacher) => {
    api.closeFlow(); await api.resetFlow(); await api.resetObserve(); await api.freshReset();
    const r0 = await api.sendWait('/observe2', 120000);
    const got0 = await api.fresh();
    const card0 = got0.find(isFlow);
    if (!card0) return { err: 'no planner card after /observe2: ' + short(got0.map((m) => m.txt || '').join(' | ') || r0.txt, 200) };
    const op = await api.openFlow('.', { from: card0 });
    if (!op.ok) return { err: 'planner did not open: ' + op.err };
    const b = await toBrief(schoolName, teacher);
    if (b.errs.length) return { err: 'walk to the brief failed: ' + b.errs.join(', ') };
    await api.flowClick('Record the lesson now', { settleMs: 2500 });
    await api.freshReset();
    await api.flowClick('Start observation', { settleMs: 3000 });
    await api.flowComplete(60000);
    const got = await collect(40000, (x) => !!(x.list && x.list.rows.some((r) => /^obs2_period:/.test(r.id))));
    if (!got.hit) return { err: 'no period list', seen: got.seen.map(brief) };
    const row = got.hit.list.rows.find((r) => r.title === '40 minutes');
    await api.freshReset(); await api.tapId('list', row.id, row.title);
    const isLive = (x) => isFlow(x) && /^Before the lesson starts:/.test(x.txt || '');
    let c = await collect(40000, (x) => isLive(x) || !!(x.list && x.list.rows.some((r) => r.title === 'Grade 1-5')));
    if (c.hit && !isLive(c.hit)) {
      const g = c.hit.list.rows.find((r) => r.title === 'Grade 1-5');
      await api.freshReset(); await api.tapId('list', g.id, g.title);
      c = await collect(40000, isLive);
    }
    if (!c.hit) return { err: 'no live form card', seen: c.seen.map(brief) };
    const tok = String(((c.hit.raw.interactive.action || {}).parameters || {}).flow_token || '');
    return { card: c.hit, formId: tok.split(':')[2] || null };
  };
  const openForm = async (card) => {
    api.closeFlow(); await api.resetFlow();
    const op = await api.openFlow('Open the form', { from: card });
    return op.ok ? { ok: true, screen: probe().screen } : { ok: false, err: op.err };
  };
  const errs = (...rs) => rs.filter((r) => r && r.ok === false).map((r) => r.err);
  const PART1 = { present: 32, spoke: 20, picked: 'Several without hands up', groups: 'No, alone or as a whole class', materials: 'The children used them', used: ['Charts or pictures', 'Materials the teacher made'], change: 'No' };
  const fillPart1 = (o) => {
    const rs = [type('present', o.present), type('p1_spoke', o.spoke), pick(o.picked, 'p1_picked'), pick(o.groups, 'p1_groups'), pick(o.materials, 'p1_materials')];
    for (const u of o.used || []) rs.push(pick(u, 'p1_used'));
    rs.push(pick(o.change, 'p1_change'));
    if (o.notes) rs.push(type('p1_notes', o.notes));
    return errs(...rs);
  };
  const fillPart2 = (o) => {
    const rs = [type('p2_spoke', o.spoke || 12), type('p2_new', o.fresh || 3), pick(o.task, 'p2_task')];
    for (const t of o.teacher || []) rs.push(pick(t, 'p2_teacher'));
    if (o.stuck) rs.push(pick(o.stuck, 'p2_stuck'));
    for (const t of o.think || []) rs.push(pick(t, 'p2_think'));
    rs.push(pick(o.change || 'No', 'p2_change'));
    if (o.notes) rs.push(type('p2_notes', o.notes));
    return errs(...rs);
  };
  const sealedChat = async () => (await collect(45000, (x) => /Record sealed at/.test(x.txt || ''))).hit;

  let formA = null;
  try {
    let s = Date.now(); let o; let e;
    // ═══════════ Form B: the task branch, no plan, no notes ═══════════
    s = Date.now();
    const Bf = await newForm('Bilal Ahmed');
    if (Bf.err) throw Object.assign(new Error('form B: ' + Bf.err), { stage: 'form B' });
    o = await openForm(Bf.card);
    fillPart1({ ...PART1, materials: 'Nobody, though they would help', used: [] });
    await tap('Part 1 done');
    if (probe().screen !== 'PART_TWO') throw Object.assign(new Error('form B Part 1 not saved: on ' + probe().screen + ', missing ' + JSON.stringify(em().missing()) + ', errors ' + short(JSON.stringify(probe().errors))), { stage: 'form B' });
    // OBS114
    const fB = fillPart2({ task: 'Every child had a task', think: ['Repeated or copied it'] });
    const teacherOpts = opts('p2_teacher'); const stuckOpts = opts('p2_stuck');
    const miss = em().missing();
    const tOff = await tap('Part 2 done');
    const stillP2 = probe().screen;
    pick('No work on their own', 'p2_task');
    const shownAfterNone = [...new Set(labels())];
    const missNone = em().missing();
    const tOn = await tap('Part 2 done');
    const rowB = await formRow(Bf.formId);
    P('OBS114', !fB.length
        && JSON.stringify(teacherOpts) === JSON.stringify(['Went round the room', 'Looked at their work', 'Asked children one by one', 'Helped those who were stuck', 'Re-explained a common mistake', 'Gave more to early finishers', 'Stayed at the front'])
        && JSON.stringify(stuckOpts) === JSON.stringify(['No one tried', 'Tried only when sure', '2+ tried while unsure', 'Tried unasked, kept going', 'Nobody got stuck'])
        && JSON.stringify(miss) === JSON.stringify(['While they worked, the teacher', 'When the work got hard']) && tOff.ok === false && stillP2 === 'PART_TWO'
        && !shownAfterNone.includes('p2_teacher') && !shownAfterNone.includes('p2_stuck') && !missNone.length && tOn.ok && probe().screen === 'LESSON_PLAN' && rowB && !!rowB.part2_done_at,
      { via: 'flow-emulator', teacher: teacherOpts, stuck: stuckOpts, askedFor: miss, tapWithBothEmpty: tOff, staysOn: stillP2,
        afterNoWork: { fields: shownAfterNone, missing: missNone, tap: tOn, screen: probe().screen, part2_done_at: rowB && rowB.part2_done_at } }, Date.now() - s);
    // OBS128 — no plan → the photo question → no photos → the seal screen
    s = Date.now();
    pick('No plan for this lesson', 'lp');
    const t128 = await tap('Next');
    const pPh = probe();
    pick('No photos', 'photo_how');
    const t128b = await tap('Next');
    const pAf = probe();
    P('OBS128', t128.ok && pPh.screen === 'PHOTOS' && /How will you add photos\?/.test(pPh.text) && t128b.ok && pAf.screen === 'AFTER'
        && /Lesson plan: there was no lesson plan for this lesson\./.test(pAf.text) && /No photos\./.test(pAf.text),
      { via: 'flow-emulator', photosScreen: pPh.screen, sealScreen: pAf.screen, lines: short(pAf.text.split('\n').slice(0, 5).join(' | '), 400) }, Date.now() - s);
    // OBS156 — sealed with every notes box empty
    s = Date.now();
    pick('Nothing to report', 'incident'); pick('Questions that make them think', 'priority'); tick('Seal this record');
    await api.freshReset();
    const t156 = await tap('Seal and send');
    const sealedB = probe().screen;
    if (sealedB === 'SEALED') await tap('Done');
    const msgB = await sealedChat();
    const tB = (msgB && msgB.txt) || '';
    P('OBS156', t156.ok && sealedB === 'SEALED' && /Record sealed at \d\d:\d\d\. Your answers are locked\./.test(tB) && /Now the recording:/.test(tB)
        && /Send it here as a \*Document\*/.test(tB) && !/Your notes, as you wrote them/.test(tB) && /I'll listen to it and send you the moments I found, to check against what you saw\.$/.test(tB.trim()),
      { via: 'flow-emulator', screen: sealedB, chat: tB }, Date.now() - s);

    // ═══════════ Form C: back to Part 1, and the plan added three ways ═══════════
    s = Date.now();
    const Cf = await newForm('Bilal Ahmed');
    if (Cf.err) throw Object.assign(new Error('form C: ' + Cf.err), { stage: 'form C' });
    o = await openForm(Cf.card);
    fillPart1({ ...PART1, materials: 'Nobody, though they would help', used: [] });
    await tap('Part 1 done');
    fillPart2({ task: 'Only some children', teacher: ['Went round the room'], stuck: 'Tried only when sure', think: ['Solved a new problem', 'Their own example or link'], change: 'No', notes: '30 min: three groups finished early' });
    const t2c = await tap('Part 2 done');
    const at = probe().screen;
    const b1 = em().back(); const b2 = em().back();
    const onP1 = probe().screen;
    const t1c = await tap('Part 1 done');
    const pp = probe();
    const val = (n) => (pp.items.find((i) => i.name === n && i.kind === 'input') || {}).value;
    const sel = (n) => pp.items.filter((i) => i.kind === 'option' && i.name === n && i.selected).map((i) => i.title);
    P('OBS121', t2c.ok && at === 'LESSON_PLAN' && b1.ok && b2.ok && onP1 === 'PART_ONE' && t1c.ok && pp.screen === 'PART_TWO'
        && JSON.stringify(sel('p2_task')) === JSON.stringify(['Only some children']) && JSON.stringify(sel('p2_think')) === JSON.stringify(['Solved a new problem', 'Their own example or link'])
        && JSON.stringify(sel('p2_change')) === JSON.stringify(['No']) && val('p2_notes') === '30 min: three groups finished early'
        && !val('p2_spoke') && !val('p2_new'),
      { via: 'flow-emulator', savedPart2: t2c, wentBack: [b1, b2], resent: t1c, screen: pp.screen,
        part2: { p2_task: sel('p2_task'), p2_think: sel('p2_think'), p2_change: sel('p2_change'), p2_notes: val('p2_notes'), counts: [val('p2_spoke') || '', val('p2_new') || ''] } }, Date.now() - s);
    // OBS124 — the three ways in
    s = Date.now();
    fillPart2({ task: 'Only some children', teacher: ['Went round the room'], stuck: 'Tried only when sure', change: 'No' });
    await tap('Part 2 done');
    const way = async (how, add) => {
      pick('Followed a lesson plan', 'lp'); pick('Upload new', 'lp_pick'); pick(how, 'lp_how');
      const tn = await tap('Next');
      const heading = probe();
      const added = await add();
      const tn2 = await tap('Next');
      if (probe().screen === 'PHOTOS') { pick('No photos', 'photo_how'); await tap('Next'); }
      const af = probe();
      return { tn, screen: heading.screen, heading: (heading.text.match(/Photos of the lesson plan|The lesson plan file|Type the lesson plan/) || [null])[0], added, tn2, seal: af.screen, line: (af.text.match(/Lesson plan:[^\n]*/) || [''])[0] };
    };
    const back = (n) => { for (let i = 0; i < n; i++) em().back(); };
    const rows = [];
    rows.push(await way('Photos of the paper plan', () => em().attach('lp_photos', [
      { path: path.join(MEDIA, 'textbook_page.png'), mime: 'image/png' }, { path: path.join(MEDIA, 'board_fractions.png'), mime: 'image/png' }], { host })));
    await sleep(3000);
    const rowPhotos = await formRow(Cf.formId);
    const keysP = ((rowPhotos && rowPhotos.answers && rowPhotos.answers.lp_upload) || {}).keys || [];
    const storedP = []; for (const k of keysP) storedP.push(await r2Has(k));
    back(3);   // AFTER → PHOTOS → LP_PHOTOS → LESSON_PLAN
    rows.push(await way('A PDF or Word file', () => em().attach('lp_file', [{ path: path.join(MEDIA, 'lesson_plan_fractions_g5.pdf'), mime: 'application/pdf' }], { host })));
    await sleep(3000);
    const rowFile = await formRow(Cf.formId);
    const keysF = ((rowFile && rowFile.answers && rowFile.answers.lp_upload) || {}).keys || [];
    const storedF = []; for (const k of keysF) storedF.push(await r2Has(k));
    back(2);   // AFTER → LP_FILE → LESSON_PLAN (the photo step was answered: the file goes straight to AFTER)
    rows.push(await way('Type it', () => type('lp_text', 'Warm-up: a counting song. Explanation: halves with paper strips. Practice: fold and name the parts. Wrap-up: which is bigger?')));
    const want124 = [['Photos of the lesson plan', /Lesson plan: 2 photos of the plan,/], ['The lesson plan file', /Lesson plan: the file you added,/], ['Type the lesson plan', /Lesson plan: the plan you typed,/]];
    const ok124 = rows.every((r, i) => r.tn.ok && r.heading === want124[i][0] && r.added && r.added.ok && r.seal === 'AFTER' && want124[i][1].test(r.line) && /To change it, go back\./.test(r.line));
    P('OBS124', ok124 && keysP.length === 2 && storedP.every((n) => n > 0) && keysF.length === 1 && storedF.every((n) => n > 0),
      { via: 'flow-emulator (photos and the PDF are real fixture files, sent as WhatsApp encrypted media and decrypted by the bot)',
        rows: rows.map((r) => ({ heading: r.heading, added: r.added, seal: r.seal, line: r.line })),
        storedByTheBot: { photos: keysP.map((k, i) => ({ key: k, bytes: storedP[i] })), file: keysF.map((k, i) => ({ key: k, bytes: storedF[i] })) } }, Date.now() - s);
    api.closeFlow();

    // ═══════════ Form A ═══════════
    s = Date.now();
    const A = await newForm('Bilal Ahmed');
    if (A.err) throw Object.assign(new Error('form A: ' + A.err), { stage: 'form A' });
    formA = A;
    o = await openForm(A.card);
    if (!o.ok || o.screen !== 'PART_ONE') throw Object.assign(new Error('form A did not open on Part 1: ' + (o.err || o.screen)), { stage: 'form A' });
    const p1Text = probe().text;
    // OBS111 — 32 present, 40 spoke
    e = fillPart1({ ...PART1, spoke: 40, notes: '8 min: board wiped' });
    const usedOpts = opts('p1_used');
    const t111 = await tap('Part 1 done');
    const p111 = probe();
    const row111 = await formRow(A.formId);
    P('OBS111', !e.length && t111.ok && p111.screen === 'PART_ONE' && p111.errors.p1_spoke === "Can't be more than the 32 children present."
        && p111.items.find((i) => i.name === 'p1_spoke').value === '40' && row111 && !row111.part1_done_at && !(row111.answers || {}).p1_spoke,
      { via: 'flow-emulator', fill: e, tap: t111, screen: p111.screen, errors: p111.errors, saved: row111 && { part1_done_at: row111.part1_done_at, answers: row111.answers } }, Date.now() - s);
    // OBS113 — Part 1's hint, then Part 2's heading, hint and questions
    s = Date.now();
    type('p1_spoke', 20);
    const t1 = await tap('Part 1 done');
    const p2 = probe();
    const p2Fields = [...new Set(p2.items.filter((i) => i.kind === 'option').map((i) => i.name))];
    const p2Labels = p2.text;
    P('OBS113', t1.ok && /Up to and including guided practice\. When the children start independent practice, tap "Part 1 done"/.test(p1Text)
        && p2.screen === 'PART_TWO' && /Part 2: independent practice/.test(p2.text) && /Independent practice and the wrap-up/.test(p2.text)
        && /Did each child have a task\?/.test(p2.text) && JSON.stringify(opts('p2_task')) === JSON.stringify(['Every child had a task', 'Only some children', 'No work on their own'])
        && !/Who did the teacher ask\?|Did children work together\?|Who used books or materials\?/.test(p2Labels),
      { via: 'flow-emulator', part1Hint: short(p1Text.match(/Up to and including[^\n]*/) || '', 200), tap: t1, screen: p2.screen, part2: short(p2.text, 600), part2Fields: p2Fields, p2_task: opts('p2_task') }, Date.now() - s);
    // OBS120 + OBS112 — close and reopen: WhatsApp starts it afresh (CONTINUE), Continue → Part 2
    s = Date.now();
    o = await openForm(A.card);
    const pc = probe();
    P('OBS120', o.ok && pc.screen === 'CONTINUE' && /Part 1 is saved/.test(pc.text) && /Your notes, kept with the record:\nPart 1: 8 min: board wiped/.test(pc.text),
      { via: 'flow-emulator', opened: o, screen: pc.screen, text: short(pc.text, 400) }, Date.now() - s);
    const tc = await tap('Continue');
    const pAfter = probe();
    P('OBS112', o.ok && pc.screen === 'CONTINUE' && /Part 1 is saved/.test(pc.text) && /Carry on with Part 2: independent practice and the wrap-up, to minute 40\./.test(pc.text)
        && tc.ok && pAfter.screen === 'PART_TWO',
      { via: 'flow-emulator', opensOn: pc.screen, continueText: short(pc.text, 300), continueTap: tc, then: pAfter.screen,
        note: 'the emulator cannot restore a form the way the phone does shortly after closing (no request reaches the bot then); it plays the "WhatsApp starts the form afresh" path the scenario names' }, Date.now() - s);
    // OBS117 — what children's work showed; nothing ticked
    s = Date.now();
    const thinkOpts = opts('p2_think');
    e = fillPart2({ task: 'Every child had a task', teacher: ['Asked children one by one', 'Re-explained a common mistake'], stuck: '2+ tried while unsure' });
    const miss117 = em().missing();
    const t117 = await tap('Part 2 done');
    const p117 = probe();
    const thinkWanted = ['Repeated or copied it', 'Explained why or how', 'Solved a new problem', 'Asked a question about it', 'Their own example or link'];
    if (JSON.stringify(thinkOpts) !== JSON.stringify(thinkWanted) || !/What children's work showed/.test(p117.text)) {
      P('OBS117', false, { via: 'flow-emulator', options: thinkOpts }, Date.now() - s);
    } else {
      // The stored Flow marks the box required (CheckboxGroup required: true), so the client holds the footer and no
      // request reaches the bot: the bot's own line (rules.js "Tick what you saw, …") is for a request that arrives
      // without ticks. What WhatsApp prints under an empty required box is the client's own text, which no lane renders.
      B('OBS117', 'the stored Flow marks "What children\'s work showed" required, so with nothing ticked the client keeps "Part 2 done" off and sends nothing: the line the scenario names is the bot\'s answer to a request that never leaves the phone (rules.js validate), and the client\'s own message under an empty required box is not rendered by any lane. The options and the refused tap are driven and right.',
        { via: 'flow-emulator', options: thinkOpts, fill: e, missing: miss117, tap: t117, screen: p117.screen });
    }
    // Part 2 for the check: thinking ticks (OBS118), a note
    for (const t of ['Explained why or how', 'Asked a question about it']) pick(t, 'p2_think');
    type('p2_notes', '22 min: pairs checked answers');
    const t2 = await tap('Part 2 done');
    if (!t2.ok || probe().screen !== 'LESSON_PLAN') throw Object.assign(new Error('form A Part 2 not saved: ' + JSON.stringify(t2) + ' ' + short(JSON.stringify(probe().errors))), { stage: 'form A Part 2' });
    // the plan, typed (a plan the check grades, OBS149), then no photos
    pick('Followed a lesson plan', 'lp'); pick('Upload new', 'lp_pick'); pick('Type it', 'lp_how');
    await tap('Next');
    if (probe().screen !== 'LP_TEXT') throw Object.assign(new Error('form A: Type it did not open LP_TEXT: ' + probe().screen), { stage: 'form A plan' });
    type('lp_text', 'Warm-up: count in tens to 100 together. Explanation: show halves and quarters with paper strips. Guided practice: children fold strips in pairs and name each part. Independent practice: shade the fraction on the worksheet. Wrap-up: two children explain which is bigger, a half or a quarter. Homework: colour one half and one quarter of two shapes at home.');
    await tap('Next');
    pick('No photos', 'photo_how'); await tap('Next');
    const pA = probe();
    if (pA.screen !== 'AFTER') throw Object.assign(new Error('form A did not reach "Before you seal": ' + pA.screen + ' ' + short(JSON.stringify(pA.errors))), { stage: 'form A seal screen' });
    // OBS134 — the three Dropdowns
    s = Date.now();
    const pr = opts('priority'); const a1 = opts('also_1'); const a2 = opts('also_2');
    const desc = (id) => (probe().items.find((i) => i.name === 'priority' && i.id === id) || {}).text || '';
    const after = (arr, x, y) => arr.indexOf(x) === arr.indexOf(y) + 1;
    P('OBS134', after(pr, 'Wait time after a question', 'Children asking questions')
        && after(pr, 'Classroom management', 'Smooth switches of activity') && after(pr, 'Classroom rules', 'Classroom management')
        && JSON.stringify(pr.slice(-3)) === JSON.stringify(["Following the plan's steps", 'An engaging warm-up', 'Effective lesson closure'])
        && /whole 5-step lesson plan/i.test(desc('plan')) && /lesson plan fidelity and classroom structure/i.test(desc('plan'))
        && /assigning and managing group work/i.test(desc('C7'))
        && JSON.stringify(a1) === JSON.stringify(['Nothing else', ...pr]) && JSON.stringify(a2) === JSON.stringify(a1),
      { via: 'flow-emulator', workOnFirst: pr, plan: desc('plan'), groupWork: desc('C7'), alsoSameAfterNothingElse: JSON.stringify(a1) === JSON.stringify(['Nothing else', ...pr]), andAlsoSame: JSON.stringify(a2) === JSON.stringify(a1) }, Date.now() - s);
    // OBS132 — the same pick twice
    s = Date.now();
    pick('Nothing to report', 'incident'); pick('Real group work', 'priority'); pick('Real group work', 'also_1'); tick('Seal this record');
    const t132 = await tap('Seal and send');
    const p132 = probe();
    const row132 = await formRow(A.formId);
    P('OBS132', t132.ok && p132.screen === 'AFTER' && /That is already your first pick\. Choose another, or "Nothing else"\./.test(p132.text) && row132 && !row132.sealed_at,
      { via: 'flow-emulator', tap: t132, screen: p132.screen, errors: p132.errors, bottom: short((p132.text.match(/That is already[^\n]*|\d+ answers need a look\./) || [''])[0]), sealed_at: row132 && row132.sealed_at }, Date.now() - s);
    // seal: Classroom management first, Wait time also (OBS135)
    pick('Classroom management', 'priority'); pick('Wait time after a question', 'also_1');
    await api.freshReset();
    if (!probe().items.find((i) => i.kind === 'optin').value) tick('Seal this record');
    const tSeal = await tap('Seal and send');
    if (probe().screen !== 'SEALED') throw Object.assign(new Error('form A was not sealed: ' + JSON.stringify(tSeal) + ' ' + short(JSON.stringify(probe().errors))), { stage: 'form A seal' });
    await tap('Done');
    const sealMsgA = await sealedChat();
    formA.sealMsg = sealMsgA; formA.usedOpts = usedOpts;

    // ═══════════ Form A's recording and the check ═══════════
    if (want(...CHECK_IDS)) await require(path.join(__dirname, 'niete_observe2_check.cjs'))({ ...ctx, formA, formRow, R, P, B, NAMES, host, probe, pick, type, tap });
  } catch (err) {
    blockRest('not reached: ' + (err.stage ? err.stage + ' — ' : '') + short(err.message, 400));
  } finally {
    blockRest('not reached: an earlier step of the field-form walk stopped');
    api.closeFlow(); await api.resetFlow();
    await sc.restart('bot', {});
    try { await host.close(); } catch (_) { /* gone */ }
  }
};
module.exports.IDS = IDS;
