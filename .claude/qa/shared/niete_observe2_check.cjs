'use strict';
/* niete_observe2_check.cjs — form A's recording and the "Check the moments" Flow (bd-kbo9h0.31.13), called from
 * niete_observe2_form.cjs once form A is sealed (Part 1: children used charts and the teacher's own materials;
 * Part 2: every child had a task, the teacher asked one by one and re-explained a common mistake, children explained
 * why and asked a question; a typed plan; "Classroom management" first, "Wait time after a question" also).
 *
 * The recording is the lane's lesson fixture sent as a Document, as the sealed message asks. Its transcript and the
 * model calls after it (moments, the plan grading, the brief) replay from recorded cassettes; a call with none is a
 * miss the lane refuses, and the scenarios it stops are BLOCKED naming it. The check is walked screen by screen: each
 * heard moment is answered by its first choice, every pre-set level is kept, and on the plan's steps one step is
 * changed before "Add it all up". What each screen showed is the evidence.
 */
const path = require('path');

const MEDIA = path.resolve(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'media');
const AUDIO = 'hameeda_16min.m4a';
const short = (s, n = 300) => String(s == null ? '' : s).replace(/\s+/g, ' ').slice(0, n);

const ADDED_AFTER = (screens) => { const i = screens.findIndex((x) => x.screen === 'FIDELITY'); return i >= 0 && screens.slice(i + 1).some((x) => /^ADDED/.test(x.screen || '')); };

module.exports = async function observe2Check(ctx) {
  const { api, collect, isFlow, brief, formA, formRow, P, B, probe, tap } = ctx;
  const IDS = ['OBS115', 'OBS116', 'OBS118', 'OBS135', 'OBS149'];
  const blockAll = (reason, ev) => { for (const id of IDS) B(id, reason, ev); };

  // The plan is graded in the worker only with LP_FIDELITY_ENABLED (off in local-lane.env): switched on for this visit
  // (OBS149 needs a graded plan), put back in the finally below.
  let sc = null; try { sc = require(path.join(__dirname, '..', 'engine', 'bin', 'stack-control.cjs')); } catch (_) { /* below */ }
  const fid = sc ? await sc.restart('worker', { LP_FIDELITY_ENABLED: 'true' }) : null;
  try {
  // ── the recording, as a Document ──
  await api.freshReset();
  const up = await api.upload(path.join(MEDIA, AUDIO), 'Document', 180000);
  const isCheck = (m) => isFlow(m) && ((m.btns || []).includes('Check the moments'));
  const got = await collect(900000, (m) => isCheck(m) || /couldn't read the moments|without timings|team has been told/i.test(m.txt || ''));
  const row0 = await formRow(formA.formId);
  if (!got.hit || !isCheck(got.hit)) {
    return blockAll('the check never opened after form A\'s recording: ' + (got.hit ? short(got.hit.txt, 200) : 'no "Check the moments" card in 15 minutes'),
      { upload: short(up.txt, 200), chat: got.seen.map(brief).slice(-8), form: row0 && { coaching_session_id: row0.coaching_session_id, moments_ready_at: row0.moments_ready_at, rubric_version: row0.rubric_version, fidelity: row0.rumi_moments && row0.rumi_moments.fidelity && row0.rumi_moments.fidelity.status } });
  }
  const op = await api.openFlow('Check the moments', { from: got.hit });
  if (!op.ok) return blockAll('the check card did not open: ' + op.err);

  // ── the walk ──
  const screens = [];
  let changedStep = null;
  for (let i = 0; i < 24; i++) {
    const p = probe();
    if (!p.screen) break;
    const opts = p.items.filter((x) => x.kind === 'option');
    const sel = {}; for (const x of opts) if (x.selected) sel[x.name] = x.title;
    screens.push({ screen: p.screen, text: p.text, selected: opts.filter((x) => x.selected).map((x) => `${x.name}=${x.title}`), sel, errors: p.errors });
    if (p.screen === 'DONE') { await tap((p.items.find((x) => x.kind === 'footer') || {}).text || 'Done'); break; }
    const em = api.flow();
    // FIDELITY: change the first step's answer to "Partly done" (a step I saw differently)
    if (p.screen === 'FIDELITY' && !changedStep) {
      const first = opts.find((x) => /^fid_|step/i.test(x.name || '') && x.title === 'Partly done' && !x.selected);
      if (first) { em.pick('Partly done', { field: first.name, exact: true }); changedStep = first.name; }
    }
    // Fill only what holds the footer, by field: a level the coach must set (FICO17 v6's "From the room": nothing is
    // chosen for you) gets its first level, a count box a count, a reason box a reason of 20+ characters.
    const filled = [];
    for (let k = 0; k < 40; k++) {
      const miss = em.missingFields(); if (!miss.length) break;
      const m = miss[0];
      if (['RadioButtonsGroup', 'Dropdown', 'CheckboxGroup', 'ChipsSelector'].includes(m.type)) {
        const first = em.probe().items.find((x) => x.kind === 'option' && x.name === m.name && !x.disabled);
        if (!first) break;
        em.pick(first.title, { field: m.name, exact: true }); filled.push(`${m.name}=${first.title}`);
      } else {
        const v = /count|how many|number|children/i.test(m.label) && m.type === 'TextInput' ? '6' : 'E2E: what the coach saw in the room for this level, in the lesson.';
        em.type(v, { field: m.name }); filled.push(`${m.name}=${v.slice(0, 12)}`);
      }
    }
    if (filled.length) screens[screens.length - 1].filled = filled;
    const f = em.probe().items.find((x) => x.kind === 'footer');
    if (!f) break;
    const c = await tap(f.text);
    if (!c.ok) { screens.push({ refused: c.err, missing: em.missing() }); break; }
  }
  api.closeFlow();
  const chat = await collect(240000, (m) => (m.btns || []).includes('Debrief now'));
  // since bd-ra8xu.33 the check hands the visit to /observe's debrief: the brief comes with "Debrief now"
  let debriefTap = null;
  if (chat.hit) { await api.freshReset(); debriefTap = await api.tapAndWait('Debrief now', 180000); }
  const later = await collect(60000, () => false);
  const msgs = [...chat.seen, ...(debriefTap ? [{ txt: debriefTap.txt }] : []), ...later.seen];
  const allChat = msgs.map((m) => m.txt || '').join('\n\n');
  const row = await formRow(formA.formId);
  const T = (id) => (screens.find((x) => x.screen === id) || {}).text || '';
  const allText = screens.map((x) => x.text || '').join('\n');
  const v6 = row && row.rubric_version === 'fico17_v6';
  const ev = (extra) => ({ ...(v6 ? { note: 'the visit was stamped fico17_v6 when it was made (the lane\'s rubric switch), so the check is v6\'s: the room levels (C3 C5 C7 D3 D4 D2) are set by the coach from blank, Rumi\'s other levels follow with v6 titles; the scenario describes the v5 check' } : {}), via: 'flow-emulator', screens: screens.map((x) => ({ screen: x.screen, sel: x.sel, filled: x.filled, text: short(x.text, 2500), refused: x.refused, missing: x.missing })), rubric: row && row.rubric_version, ...extra });
  const reached = screens.some((x) => x.screen === 'DONE' || x.screen === 'PRIORITY');
  if (!reached) return blockAll('the check walk stopped before "Work on first": ' + JSON.stringify(screens[screens.length - 1]).slice(0, 300), ev({}));

  // A level as the check pre-set it (the first time its screen showed), and the "because" line under its heading.
  const level = (code) => { for (const x of screens) if (x.sel && x.sel[code + '_final']) return x.sel[code + '_final']; return null; };
  const lineOf = (heading) => { const m = allText.match(new RegExp('(?:^|\n)' + heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\n([^\n]*)')); return m ? m[1] : ''; };
  const C2_ORDER = ['Wrong answers ignored', 'Marked wrong, little reason', 'Explained why, twice or more', "Child fixed it; new way shown"];
  // OBS115 — C2 at least "Marked wrong, little reason", its line names both moves; C3 keeps Part 1's level and names asking one by one
  const c2 = level('C2'), c3 = level('C3'), c2l = lineOf('When an answer was wrong'), c3l = lineOf('Who got to answer');
  P('OBS115', C2_ORDER.indexOf(c2) >= 1 && /one by one/i.test(c2l) && /re-?explain/i.test(c2l) && /one by one/i.test(c3l) && c3 === 'Quiet children picked often',
    ev({ C2: c2, c2Line: c2l, C3: c3, c3Line: c3l, part1Picked: 'Several without hands up' }));
  // OBS116 — "What was used?" listed the four kinds; "Books and materials" pre-filled "Children used them", naming the two
  const c8 = level('C8'), c8l = lineOf('Books and materials');
  P('OBS116', JSON.stringify(formA.usedOpts) === JSON.stringify(['Textbook or board', 'Charts or pictures', 'Objects or manipulatives', 'Materials the teacher made'])
      && /Children used them/.test(c8 || '') && /Used: charts or pictures; materials the teacher made/i.test(c8l),
    ev({ whatWasUsedOptions: formA.usedOpts, C8: c8, c8Line: c8l }));
  // OBS118 — the "Thinking:" rows, the own-questions pre-fill and its line, the brief's "Children's thinking:" block
  const heads = ["Thinking: The teacher's questions", "Thinking: Children's reasoning", 'Thinking: Trying when unsure', "Thinking: Children's own questions", 'Thinking: Explaining why', 'Thinking: Links to real life'];
  const d5 = level('D5'), d5l = lineOf("Thinking: Children's own questions");
  P('OBS118', heads.every((h) => allText.includes(h)) && d5 === 'A question about the content' && /ask/i.test(d5l) && /Children's thinking:/.test(allChat.replace(/[*_]/g, '')),
    ev({ headsMissing: heads.filter((h) => !allText.includes(h)), D5: d5, d5Line: d5l, brief: short(allChat, 1500) }));
  // OBS149 — the plan's steps, pre-rated; changed and re-scored
  const fid = T('FIDELITY');
  if (!fid) {
    const fs0 = row && row.rumi_moments && row.rumi_moments.fidelity;
    if (fs0 && fs0.status && fs0.status !== 'ok') P('OBS149', false, ev({ why: 'the typed plan was not graded: ' + JSON.stringify(fs0).slice(0, 300) }));
    else B('OBS149', 'no "Did the lesson follow the plan?" screen: the typed plan has no grading on the record (rumi_moments.fidelity ' + JSON.stringify(fs0 || null).slice(0, 160) + '), so the check went straight to the levels', ev({}));
  } else {
    // the spec's clauses: how many steps, how many count, done / partly / not done; each step's phase, the step, what the
    // recording showed and a pre-selected answer from the six; a step that does not count says "(not counted)";
    // a changed step re-scores the result (evidence_review.fidelity) and the levels follow.
    const fsel = (screens.find((x) => x.screen === 'FIDELITY') || {}).sel || {};
    const six = ['Done as planned', 'Done another way, as good', 'Done another way, better', 'Partly done', 'Not done', "Couldn't tell"];
    const graded = row && row.rumi_moments && row.rumi_moments.fidelity;
    const reviewed = row && row.evidence_review && row.evidence_review.fidelity;
    const hdr = (fid.match(/The plan has \d+ steps[^\n]*\n?[^\n]*\(\d+%\)\./) || [''])[0];
    P('OBS149', /Did the lesson follow the plan\?/.test(fid) && /The plan has (\d+) steps; (\d+) count toward the result\./.test(fid)
        && /From the recording: .*\d+ (done|not done|partly)/.test(fid) && /Step 1 of \d+ · [A-Z][^:]+:/.test(fid) && /From the recording: /.test(fid.split('Step 1 of')[1] || '')
        && six.every((x) => fid.includes(x)) && Object.keys(fsel).length >= 1 && /\(not counted\)/.test(fid)
        && !!changedStep && !!reviewed && !!graded && reviewed.fidelity_pct !== graded.fidelity_pct && ADDED_AFTER(screens),
      ev({ header: hdr, notCounted: (fid.match(/Step \d+ of \d+[^:]*\(not counted\)[^\n]*/) || [null])[0], preselected: fsel, changedStep,
        rescored: { recording: graded && graded.fidelity_pct, afterMyAnswers: reviewed && reviewed.fidelity_pct } }));
  }
  // OBS135 — the picks through the check and the brief; the teacher's report is after the debrief
  const pri = T('PRIORITY');
  const plainChat = allChat.replace(/[*_\u2066-\u2069]/g, '');
  const priSel = (screens.find((x) => x.screen === 'PRIORITY') || {}).sel || {};
  const briefOk = /Work on first: Classroom management/.test(plainChat) && /Also work on: Wait time after a question/.test(plainChat);
  if (!(priSel.priority_final === 'Classroom management' && priSel.also_final_1 === 'Wait time after a question' && briefOk)) P('OBS135', false, ev({ priority: priSel, debriefTap: debriefTap && { ok: debriefTap.ok }, brief: short(plainChat, 2500) }));
  else {
    // bd-kbo9h0.31.22: on to the teacher's report — the debrief recording, the coach card, "Send report", the preview. The
    // report's horizon is the stored narrative the preview image was drawn from (narrative-store; observe2-horizon pins its
    // title to "Work on first"); the levels are the session's scores, read at the check's submit and again at the preview.
    const sid = row && row.coaching_session_id;
    const sess = async () => { const r = sid ? await api.rows('coaching_sessions', { id: sid }) : null; return (r && r.ok && r.rows && r.rows[0] && r.rows[0].analysis_data) || {}; };
    const scoresOf = (a) => JSON.stringify(a.scores || null);
    const a0 = await sess();
    await api.freshReset();
    const dr = await api.upload(path.join(MEDIA, 'debrief', 'debrief_respectful_obs2.ogg'), 'Audio', 180000);
    const card = await collect(480000, (m) => (m.btns || []).some((b) => /^Send report$/.test(b)) || !!m.img);
    const hasSend = (m) => (m.btns || []).some((b) => /^Send report$/.test(b));
    // the card and "Send report" land in one read: look through everything collected, not only the hit
    let sendMsg = card.seen.find(hasSend) || null;
    if (!sendMsg) { const more = await collect(60000, hasSend); sendMsg = more.hit; card.seen.push(...more.seen); }
    let preview = null; let pv = { seen: [] };
    if (sendMsg) { await api.freshReset(); await api.tapAndWait('Send report', 120000); pv = await collect(300000, (m) => (m.btns || []).some((b) => /^Send now$/.test(b))); preview = pv.hit; }
    const a1 = await sess();
    const n = a1.report_narrative || {};
    const ev135 = ev({ priority: priSel, brief: short(plainChat, 1200), sessionId: sid, debrief: short(dr.txt, 160), coachCard: card.seen.some((m) => m.img),
      preview: preview && short(preview.txt, 200), previewImage: pv.seen.some((m) => m.img), horizon: { title: n.horizon_title || null, note: short(n.horizon_note, 200) },
      focus_area: a1.focus_area || null, scoresUnchanged: scoresOf(a0) === scoresOf(a1), scores: short(scoresOf(a1), 300) });
    if (!sendMsg || !preview) B('OBS135', 'the check and the brief carry the picks (driven and right); the walk on to the teacher\'s report stopped: ' + (!sendMsg ? 'no "Send report" after the debrief recording' : 'no preview with "Send now"'), { ...ev135, chat: [...card.seen, ...pv.seen].map(brief).slice(-8) });
    else {
      P('OBS135', /Classroom management/.test(n.horizon_title || '') && ev135.scoresUnchanged && pv.seen.some((m) => m.img), ev135);
      const cx = ((preview.raw && preview.raw.interactive && preview.raw.interactive.action && preview.raw.interactive.action.buttons) || []).find((b) => /^Cancel$/.test((b.reply || {}).title || ''));
      if (cx) { await api.freshReset(); await api.tapId('button', cx.reply.id, 'Cancel'); await collect(6000, null); }
    }
  }
  } finally {
    if (fid && fid.ok) await sc.restart('worker', {});
  }
};
