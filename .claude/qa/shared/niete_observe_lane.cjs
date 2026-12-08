'use strict';
/* niete_observe_lane.cjs — observe.feature scenarios that need lane data the fixture roster does not have
 * (bd-kbo9h0.31.7). Called from features/observe.cjs after the main chain, with that driver's own helpers.
 *
 *   OBS16   a report send with an EMPTY roster: a copy of the chain's finished observation as an UNBOUND capture
 *           (user_id = the coach), the coach's saved roster emptied, then "Send report" → the typed name + number
 *   OBS17   a school with more than 18 teachers: 18 extra teacher users at the fixture school
 *   OBS76   a merged account: a retired twin of Ayesha (deleted_at, phone merged:<its id>) at the same school
 *   OBS95   her own "Make my own" plans on the lesson-plan list (two ready for one lesson, a failed one, one still
 *           being written, and another teacher's) — picked, confirmed, attached
 *   OBS103  a recent lesson plan picked → "Do you want to proceed?" → Yes → linked
 *   OBS104  a recent lesson plan picked → "Change lesson plan" → the list again, nothing linked → another plan
 *
 * Every seed goes to the run's own local database only (niete_lane_seed.cjs refuses a shared one) and is taken
 * back in a finally. The ids are literal first arguments of rr/rb so check-scenario-coverage.py sees them.
 */
const path = require('path');
const fs = require('fs');
const Seed = require(path.join(__dirname, 'niete_lane_seed.cjs'));

const MEDIA = path.resolve(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'media');
const LP_PDF = path.join(MEDIA, 'lesson_plan_fractions_g5.pdf');
const AUDIO = 'hameeda_16min.m4a';
const LESSON_A = 'grade_4_math_ch5_seg1';   // the recording teaches types of fractions
const LESSON_B = 'grade_4_math_ch5_seg3';
const SC = () => { try { return require(path.join(__dirname, '..', 'engine', 'bin', 'stack-control.cjs')); } catch (_) { return null; } };
const iso = (ms) => new Date(ms).toISOString();
const short = (s, n = 220) => String(s == null ? '' : s).replace(/\s+/g, ' ').slice(0, n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lastJson = (r) => { const line = String((r && r.out) || '').trim().split('\n').reverse().find((l) => l.trim().startsWith('{')); try { return line ? JSON.parse(line) : null; } catch (_) { return null; } };
const plain = (s) => String(s || '').replace(/[⁦-⁩*]/g, '');
const btnId = (m, re) => { const a = m && m.raw && m.raw.interactive && m.raw.interactive.action; const b = ((a && a.buttons) || []).find((x) => re.test((x.reply || {}).title || '')); return b ? b.reply.id : null; };
const isLpList = (m) => !!(m && m.list && (m.list.rows || []).some((r) => /^lp_(select|own|upload|none)_/.test(r.id || '')));
const planRows = (m) => (m.list.rows || []).filter((r) => /^lp_(select|own)_/.test(r.id || ''));
const sessionOfRow = (id) => (String(id).match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i) || [])[1] || null;

/** Put a file into the run's own file store (local-r2.js: signatures are not checked, writes stay in the run). */
async function putRunFile(key, file, env) {
  const sc = SC(); const dir = sc && sc.runDir();
  if (!dir) return { ok: false, err: 'NO_RUN_DIR' };
  const parts = fs.readFileSync(path.join(dir, 'ports'), 'utf8').trim().split(/\s+/);
  const port = parts[4]; const bucket = env && env.R2_BUCKET_NAME;
  if (!port || !bucket) return { ok: false, err: 'no local file store on this run (ports: ' + parts.join(' ') + ', bucket: ' + bucket + ')' };
  const res = await fetch(`http://127.0.0.1:${port}/${bucket}/${key}`, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: fs.readFileSync(file) });
  return { ok: res.ok, status: res.status };
}

/** OBS98 — open the graded observation's FICO form, read Section B's move lines and boxes, submit every screen untouched,
 *  then read what the submit recorded (analysis_data.observer_edit_summary, lp_fidelity.observer_edited). */
async function sectionBWalk({ api, rr, rb, collect, form, sid, LS }) {
  const t0 = Date.now();
  const R = require(path.join(__dirname, 'niete_observe_report.cjs'));
  const before = (await LS.get(`coaching_sessions?id=eq.${sid}&select=analysis_data`))[0] || {};
  const lp0 = (before.analysis_data || {}).lp_fidelity || {};
  const fo = await api.openFlow('.', { from: form });
  if (!fo.ok) { rb('OBS98', 'the FICO form did not open: ' + fo.err); return; }
  const screens = []; let secB = null;
  let p = await api.flowProbe();
  for (let i = 0; i < 12 && p.screen && p.screen !== 'SUCCESS'; i++) {
    const inputs = (p.items || []).filter((x) => x.kind === 'input');
    screens.push(p.screen);
    if (!secB && /Measured lesson-plan fidelity/.test(p.text || '')) secB = { screen: p.screen, text: p.text, moves: R.sectionBMoves(p.text, inputs) };
    const ft = (p.items || []).find((x) => x.kind === 'footer');
    if (!ft) break;
    const c = await api.flowClick(ft.text, { settleMs: 3000 });
    if (c && c.ok === false) { screens.push('refused: ' + c.err); break; }
    p = await api.flowProbe();
  }
  await api.freshReset();
  if (p.screen === 'SUCCESS') await api.flowClick('Done', { settleMs: 2000 });
  const ack = await collect(90000, (m) => (m.btns || []).includes('Debrief now'));
  const after = (await LS.get(`coaching_sessions?id=eq.${sid}&select=status,analysis_data`))[0] || {};
  const ad = after.analysis_data || {};
  const sum = ad.observer_edit_summary || null;
  const lp1 = ad.lp_fidelity || {};
  const ev = { screens, sectionB: secB && { screen: secB.screen, head: short(secB.text, 400), moves: secB.moves.map((m) => ({ k: m.k, move: short(m.move, 80), why: short(m.why, 140), evidence: short(m.evidence, 120) })) },
    graderVerdicts: (lp0.moves || []).slice(0, (secB && secB.moves.length) || 0).map((m) => m.verdict), lpStatus: lp0.status,
    submitted: { status: after.status, ack: ack.hit ? short(ack.hit.txt, 120) : null, observer_edit_summary: sum, observer_edited: lp1.observer_edited === true, fidelity_pct: [lp0.fidelity_pct, lp1.fidelity_pct] } };
  if (lp0.status !== 'ok') { rb('OBS98', 'the Given is not met: the plan was linked but Section B was not measured (lp_fidelity.status ' + lp0.status + ')', ev); return; }
  if (!secB) { rb('OBS98', 'the form showed no Section B move screen ("Measured lesson-plan fidelity") although the plan was graded', ev); return; }
  const mv = secB.moves;
  const reasons = mv.every((m) => !!m.why);
  const boxes = mv.every((m) => m.evidenceBox && m.evidence !== null && (m.evidence.length > 0));
  const verdicts = new Set(ev.graderVerdicts);
  rr('OBS98', mv.length > 0 && reasons && boxes && !!sum && sum.fidelity_evidence_changed === 0 && sum.fidelity_verdicts_changed === 0 && !ev.submitted.observer_edited && lp1.fidelity_pct === lp0.fidelity_pct,
    { ...ev, verdictsShown: [...verdicts], note: 'each move line\'s "Why:" is the grader\'s rationale for whatever verdict it gave; the box holds the quote (or the reason when nothing was heard); every screen was submitted untouched' }, Date.now() - t0);
}

/** OBS30 — cancel an observation whose FICO form was already sent (the visit Flow: Complete the form → the observation →
 *  Cancel this observation → Yes, cancel it), then open the OLD form message twice: the chat gets the catalogue sentence
 *  once (observe-mewaka-endpoint flow_terminal_refused, send-once for 300 s) and nothing is saved. */
async function cancelThenReopen({ api, rr, rb, collect, visitMenu, form, sid, LS }) {
  const t0 = Date.now();
  const SENT = /This observation was cancelled, so the form can no longer be submitted\./;
  const row = async () => (await LS.get(`coaching_sessions?id=eq.${sid}&select=status,updated_at,analysis_data->observer_edit_summary`))[0] || {};
  const before = await row();
  const steps = [];
  api.closeFlow(); await api.resetFlow();
  const m = await visitMenu();
  if (!m.op || !m.op.ok) { rb('OBS30', 'the visit Flow did not open'); return; }
  steps.push(['Complete the form', await api.flowClick('Complete the form', { settleMs: 2500 })]);
  const list = await api.flowProbe();
  steps.push(['the observation', await api.flowClick('', { id: sid, settleMs: 2500 })]);
  const act = await api.flowProbe();
  steps.push(['Cancel this observation', await api.flowClick('Cancel this observation', { settleMs: 2500 })]);
  steps.push(['Yes, cancel it', await api.flowClick('Yes, cancel it', { settleMs: 3000 })]);
  const done = await api.flowProbe();
  api.closeFlow(); await api.resetFlow();
  const cancelled = await row();
  const ev = { sessionId: sid, statusBefore: before.status, statusAfterCancel: cancelled.status, workFormList: short(list.text, 200), actionScreen: act.screen,
    cancelSteps: steps.map(([k, r]) => k + ': ' + (r && r.ok ? 'ok' : (r && r.err))), cancelOutcome: short(done.text, 160) };
  if (cancelled.status !== 'cancelled') { rb('OBS30', 'the Given is not met: the observation was not cancelled through the visit Flow', ev); return; }
  await api.freshReset();
  const o1 = await api.openFlow('.', { from: form });
  const p1 = o1.ok ? await api.flowProbe() : null;
  api.closeFlow();
  const c1 = await collect(30000, (x) => SENT.test(x.txt || ''));
  await api.freshReset();
  const o2 = await api.openFlow('.', { from: form });
  api.closeFlow(); await api.resetFlow();
  const c2 = await collect(20000, null);
  const after = await row();
  const firstSays = c1.seen.filter((x) => SENT.test(x.txt || '')).length;
  const secondSays = c2.seen.filter((x) => SENT.test(x.txt || '')).length;
  rr('OBS30', firstSays === 1 && secondSays === 0 && after.status === 'cancelled' && !after.observer_edit_summary && after.updated_at === cancelled.updated_at,
    { ...ev, firstOpen: { ok: o1.ok, err: o1.err, screen: p1 && p1.screen }, chatAfterFirstOpen: c1.seen.map((x) => short(x.txt, 120)),
      secondOpen: { ok: o2.ok, err: o2.err }, chatAfterSecondOpen: c2.seen.map((x) => short(x.txt, 120)),
      saved: { status: after.status, observer_edit_summary: after.observer_edit_summary || null, rowUnchanged: after.updated_at === cancelled.updated_at } }, Date.now() - t0);
}

module.exports = async function laneSeeded(ctx) {
  const { api, want, rr, rb, visitMenu, toBrief, uploadAll, collect, isGate, isForm, brief, stackEnv } = ctx;
  if (!want('OBS16', 'OBS17', 'OBS76', 'OBS95', 'OBS103', 'OBS104', 'OBS98', 'OBS30')) return;
  const LS = Seed.laneClient();
  if (LS.refused) {
    rb('OBS16', LS.refused); rb('OBS17', LS.refused); rb('OBS76', LS.refused);
    rb('OBS95', LS.refused); rb('OBS103', LS.refused); rb('OBS104', LS.refused); rb('OBS98', LS.refused); rb('OBS30', LS.refused);
    return;
  }
  const drv = String(process.env.E2E_DRIVER || (api.tenant && api.tenant.driver) || '');
  await api.setRole('coach');
  const ro = await api.setRoster({ langs: ['ur', 'en'] });
  const [coach] = await LS.get(`users?phone_number=eq.${drv}&select=id,preferences`);
  const [school] = await LS.get(`schools?emis=eq.E2EOBS${drv}&select=id,name`);
  if (!ro || !ro.ok || !coach || !school) {
    const why = 'the fixture roster could not be seeded: ' + short(JSON.stringify({ ro, coach: !!coach, school: !!school }), 200);
    for (const id of ['OBS16', 'OBS17', 'OBS76', 'OBS95', 'OBS103', 'OBS104', 'OBS98', 'OBS30']) rb(id, why);
    return;
  }
  const [T1, T2] = ro.teachers;
  const [ayesha] = await LS.get(`users?phone_number=eq.${T1.phone}&select=id,name`);
  const [bilal] = await LS.get(`users?phone_number=eq.${T2.phone}&select=id,name`);
  const stateKey = 'observe:state:' + coach.id;

  // ══ OBS16 · a bare observation, the coach's roster empty → "Send report" asks for the name and number ══
  if (want('OBS16')) {
    const t0 = Date.now();
    const [src] = await LS.get(`coaching_sessions?observer_user_id=eq.${coach.id}&observation_type=eq.leader_observation&analysis_data->teacher_delivery->>status=in.(sent,awaiting_teacher_tap)&select=*&order=created_at.desc&limit=1`);
    if (!src) rb('OBS16', 'needs a finished observation of this run to copy as the unbound one; the chain on Bilal makes it (OBS11 sends its report: sent, or an invite awaiting her tap) and none was found — run OBS16 with the chain');
    else {
      const prefs0 = coach.preferences || {};
      let copy = null;
      try {
        [copy] = await LS.insert('coaching_sessions', [Seed.bareObservationCopy(src, coach.id)]);
        await LS.patch(`users?id=eq.${coach.id}`, { preferences: { ...prefs0, observe_teachers: [] } });
        api.closeFlow(); await api.resetFlow(); await api.freshReset();
        await api.tapId('button', 'observe_send_start_' + copy.id, 'Send report');
        const ask = await collect(60000, (m) => /teacher's name and phone number|name AND a mobile number/i.test(m.txt || ''));
        const local = '0' + T2.phone.slice(2, 5) + ' ' + T2.phone.slice(5);
        await api.freshReset();
        await api.sendWait(`Bilal Ahmed, ${local}`, 120000);
        const isConfirm = (m) => (m.btns || []).some((b) => /send now/i.test(b));
        const after = await collect(240000, isConfirm);
        const seen = after.seen;
        // case-blind: the text handler hands the details on lower-cased (text-message.handler trimmedMessage), so the name comes back "bilal ahmed"
        const coming = seen.find((m) => /^Got it — Bilal Ahmed/i.test(plain(m.txt)));
        const reask = seen.find((m) => /didn't catch that/i.test(m.txt || ''));
        const preview = seen.find((m) => m.img);
        const confirm = after.hit;
        const row = (await LS.get(`coaching_sessions?id=eq.${copy.id}&select=analysis_data`))[0] || {};
        const td = (row.analysis_data || {}).teacher_delivery || {};
        rr('OBS16', !!ask.hit && !!coming && !reask && !!preview && !!confirm && new RegExp('To: Bilal Ahmed[^\\n]*\\(\\+?' + T2.phone + '\\)', 'i').test(plain(confirm.txt))
            && td.teacher_phone === T2.phone,
          { asked: ask.hit && short(ask.hit.txt, 160), typed: `Bilal Ahmed, ${local}`, accepted: coming && short(coming.txt, 160), reask: !!reask,
            previewImage: !!preview, confirm: confirm && { txt: short(plain(confirm.txt), 240), btns: confirm.btns }, delivery: { status: td.status, teacher_phone: td.teacher_phone },
            seed: { copyOf: src.id, unbound: true, rosterEmptied: true }, seen: seen.map(brief).slice(0, 8) }, Date.now() - t0);
        if (confirm) { const cx = btnId(confirm, /^Cancel$/); if (cx) { await api.tapId('button', cx, 'Cancel'); await collect(8000, null); } }
      } catch (e) {
        rb('OBS16', 'the seeded send threw: ' + short(e && e.message, 200));
      } finally {
        await LS.patch(`users?id=eq.${coach.id}`, { preferences: prefs0 }).catch(() => {});
        if (copy) await LS.patch(`coaching_sessions?id=eq.${copy.id}`, { status: 'abandoned' }).catch(() => {});
        await SC() && SC().redis(['DEL', stateKey]);
      }
    }
  }

  // ══ OBS76 · a retired twin of Ayesha at the school: she is listed once, and picking her binds her live account ══
  if (want('OBS76')) {
    const t0 = Date.now();
    const twin = Seed.mergedTwinRow({ name: ayesha.name, schoolId: school.id });
    try {
      await LS.insert('users', [twin]);
      const m = await visitMenu();
      await api.flowClick('Schedule new observation', { settleMs: 2500 });
      await api.flowPick(ro.schoolName); await api.flowClick('Continue', { settleMs: 2500 });
      const pT = await api.flowProbe();
      const opts = (pT.items || []).filter((x) => x.kind === 'option' || x.kind === 'nav');
      const hers = opts.filter((x) => /Ayesha Khan/.test(x.title || x.text));
      await api.flowPick('Ayesha Khan'); await api.flowClick('Continue', { settleMs: 3000 });
      const pB = await api.flowProbe();
      await api.flowClick('Record the lesson now', { settleMs: 2500 });
      await api.flowClick('Start observation', { settleMs: 3000 });
      const armed = await api.flowComplete(60000);
      const st = await SC().redis(['GET', stateKey]);
      let state = null; try { state = JSON.parse(st.out); } catch (_) { state = null; }
      const bound = state && state.boundTeacher ? state.boundTeacher.user_id : null;
      rr('OBS76', !!(m.op && m.op.ok) && pT.screen === 'SELECT_TEACHER' && hers.length === 1 && bound === ayesha.id,
        { twin: { id: twin.id, phone_number: twin.phone_number, deleted_at: twin.deleted_at }, liveAccount: ayesha.id,
          teacherList: opts.map((x) => x.title || x.text), ayeshaRows: hers.length, brief: short(pB.text, 200),
          armed: short(armed && armed.txt, 160), observeState: state && state.state, boundTo: bound }, Date.now() - t0);
    } catch (e) {
      rb('OBS76', 'the merged-account walk threw: ' + short(e && e.message, 200));
    } finally {
      await SC().redis(['DEL', stateKey]);
      api.closeFlow(); await api.resetFlow();
      await LS.del(`users?id=eq.${twin.id}`).catch(() => {});
    }
  }

  // ══ OBS17 · 20 teachers at the school: the spec's 18-per-page picker ══
  if (want('OBS17')) {
    const t0 = Date.now();
    const extra = Seed.extraTeacherRows({ driver: drv, schoolId: school.id, n: 18 });
    const phones = extra.map((r) => r.phone_number);
    try {
      await LS.del(`users?phone_number=in.(${phones.join(',')})`).catch(() => {});
      await LS.insert('users', extra);
      const m = await visitMenu();
      await api.flowClick('Schedule new observation', { settleMs: 2500 });
      await api.flowPick(ro.schoolName); await api.flowClick('Continue', { settleMs: 2500 });
      const pT = await api.flowProbe();
      const teachers = (pT.items || []).filter((x) => (x.kind === 'option' || x.kind === 'nav') && !/page/i.test(x.title || x.text));
      const pager = (pT.items || []).filter((x) => /Next page|Previous page|more teachers/i.test(x.hay || x.text || ''));
      const kinds = [...new Set((pT.items || []).map((x) => x.kind))];
      rr('OBS17', !!(m.op && m.op.ok) && pT.screen === 'SELECT_TEACHER' && teachers.length === 18 && pager.length > 0,
        { teachersAtSchool: 2 + extra.length, shownOnTheScreen: teachers.length, pageControls: pager.map((x) => x.text), itemKinds: kinds,
          note: 'observe-visit-flow.handler.js: the 18-per-page NavigationList (teachersScreen, PAGE_SIZE 18, bd-2431) is the LEGACY picker, '
            + 'served only with OBSERVE_SCHEDULING_UI off; with it on — as on the sandbox bot, and with the published visit Flow the lane plays '
            + '(.claude/qa/fixtures/flows/OBSERVE_VISIT_FLOW_ID.json) — SELECT_TEACHER is one Dropdown of every teacher (teachersScreenV2, up to 200), no pages' },
        Date.now() - t0);
    } catch (e) {
      rb('OBS17', 'the large-school walk threw: ' + short(e && e.message, 200));
    } finally {
      api.closeFlow(); await api.resetFlow();
      await SC() && SC().redis(['DEL', stateKey]);
      try { await LS.del(`users?phone_number=in.(${phones.join(',')})`); }
      catch (_) { await LS.patch(`users?phone_number=in.(${phones.join(',')})`, { school_id: null }).catch(() => {}); }
    }
  }

  // ══ OBS95 · OBS103 · OBS104 · the lesson-plan step with Bilal's plans listed ══
  if (want('OBS95', 'OBS103', 'OBS104', 'OBS98', 'OBS30')) {
    const sc = SC();
    if (!sc || !sc.runDir()) { for (const id of ['OBS95', 'OBS103', 'OBS104', 'OBS98', 'OBS30']) rb(id, 'needs the mock stack (RUN_DIR): LP_FIDELITY_ENABLED is switched on by restarting the bot and worker'); return; }
    const tB = api.as(T2.phone);
    const now = Date.now();
    const own = {
      today: Seed.ownPlanRow({ userId: bilal.id, lessonId: LESSON_A, createdAt: now - 30 * 60000 }),
      yesterday: Seed.ownPlanRow({ userId: bilal.id, lessonId: LESSON_A, createdAt: now - 26 * 3600000 }),
      failed: Seed.ownPlanRow({ userId: bilal.id, lessonId: LESSON_B, status: 'failed', createdAt: now - 10 * 60000 }),
      writing: Seed.ownPlanRow({ userId: bilal.id, lessonId: LESSON_B, status: 'authoring', createdAt: now - 5 * 60000 }),
      another: Seed.ownPlanRow({ userId: ayesha.id, lessonId: LESSON_A, createdAt: now - 60000 }),
    };
    const seeds = {};
    const t0 = Date.now();
    try {
      // LP_FIDELITY_ENABLED gates the downloads half of the list (bot, lp-step _recentLpsFor) and the grading (worker);
      // production sets it, the lane env does not
      seeds.worker = await sc.restart('worker', { LP_FIDELITY_ENABLED: 'true' });
      seeds.bot = await sc.restart('bot', { LP_FIDELITY_ENABLED: 'true' });
      seeds.dlA = lastJson(tB.db('seed-lp-download', ['--lesson-id', LESSON_A, '--created-at', iso(now - 3 * 3600000)]));
      seeds.dlB = lastJson(tB.db('seed-lp-download', ['--lesson-id', LESSON_B, '--created-at', iso(now - 2 * 3600000)]));
      await LS.insert('niete_lp612_own_plans', Object.values(own));
      const env = (stackEnv && stackEnv()) || {};
      seeds.pdf = [await putRunFile(own.today.r2_key, LP_PDF, env), await putRunFile(own.yesterday.r2_key, LP_PDF, env)];

      // one observation of Bilal, up to the lesson-plan list
      const toLpList = async () => {
        await api.resetObserve();
        const m = await visitMenu();
        if (!m.op || !m.op.ok) return { err: 'visit Flow did not open' };
        const b = await toBrief(ro.schoolName, 'Bilal Ahmed');
        if (b.errs.length) return { err: 'walk to the brief failed: ' + b.errs.join(', ') };
        await api.flowClick('Record the lesson now', { settleMs: 2500 });
        await api.flowClick('Start observation', { settleMs: 3000 });
        await api.flowComplete(60000);
        const U = await uploadAll(path.join(MEDIA, AUDIO));
        const seen = [...U.batch];
        let list = seen.find(isLpList) || null;
        const t1 = Date.now();
        while (!list && Date.now() - t1 < 240000) {
          const gate = seen.find((x) => isGate(x) && /photo/i.test(x.txt || '') && !x._answered);
          if (gate) { gate._answered = true; await api.freshReset(); await api.tapAndWait('No', 60000); }
          await sleep(2000);
          const more = await api.fresh(); seen.push(...more);
          list = more.find(isLpList) || null;
        }
        return { list, seen, refused: /already been analy/.test(U.txt) };
      };
      const tap = async (row, until, ms = 90000) => { await api.freshReset(); await api.tapId('list', row.id, row.title); return collect(ms, until); };
      const tapBtn = async (msg, re, until, ms = 90000) => { const id = btnId(msg, re); if (!id) return { hit: null, seen: [], err: 'no button ' + re }; await api.freshReset(); await api.tapId('button', id, (msg.btns || []).find((b) => re.test(b))); return collect(ms, until); };
      const isConfirm = (m) => (m.btns || []).includes('Change lesson plan');
      const LINKED = /Lesson plan linked/i;
      // The form can land in the same poll as "linked" (2 s apart on the lane): look there before waiting for it.
      const formAfter = async (y) => (y.seen || []).find(isForm) || (await collect(600000, isForm)).hit;
      const session = async (sid) => (await LS.get(`coaching_sessions?id=eq.${sid}&select=status,has_lesson_plan,lesson_plan_link_method,lesson_plan_r2_key,lesson_plan_extraction_status,lesson_plan_extraction_error,analysis_data->_fidelity_ref`))[0] || {};

      // ── OBS95 · her own plans on the list ──
      if (want('OBS95', 'OBS30')) {
        const L = await toLpList();
        if (!L.list) { if (want('OBS30')) rb('OBS30', 'needs the OBS95 observation (its form sent, not submitted); no lesson-plan list arrived for it'); rb('OBS95', 'no lesson-plan list arrived after the photo gate' + (L.refused ? ' (the recording was refused as already analysed)' : ''), { seen: (L.seen || []).map(brief).slice(-6), err: L.err, seeds }); }
        else {
          const rows = planRows(L.list); const sid = sessionOfRow(rows[0] && rows[0].id);
          const ownRow = (p) => rows.find((r) => r.id === `lp_own_${p.id}_${sid}`);
          const rT = ownRow(own.today), rY = ownRow(own.yesterday);
          const WHEN = /(today|yesterday|\d{1,2} [A-Z][a-z]{2},) \d{1,2}:\d{2} (am|pm)$/;
          const label = (r) => !!r && /^Made by the teacher · Grade 4 Math · Ch5 · /.test(r.description || '') && WHEN.test(r.description || '');
          const created = (r) => { const o = Object.values(own).find((p) => r.id === `lp_own_${p.id}_${sid}`); if (o) return o.created_at; const d = [seeds.dlA, seeds.dlB].find((x) => x && r.id.startsWith(`lp_select_${x.asset_id}_`)); return d === seeds.dlA ? iso(now - 3 * 3600000) : d === seeds.dlB ? iso(now - 2 * 3600000) : null; };
          const order = rows.map(created);
          const newestFirst = order.every((c, i) => c && (i === 0 || c <= order[i - 1]));
          const hidden = [own.failed, own.writing, own.another].filter((p) => ownRow(p)).map((p) => p.status + (p.user_id === ayesha.id ? ' (another teacher)' : ''));
          let confirm = null, after = null, sess = {}, form = null;
          if (rT) {
            const c = await tap(rT, isConfirm); confirm = c.hit;
            if (confirm) {
              const y = await tapBtn(confirm, /^Yes$/, (m) => LINKED.test(m.txt || '')); after = y.hit;
              form = await formAfter(y);
            }
            sess = await session(sid);
          }
          rr('OBS95', label(rT) && label(rY) && rT.description !== rY.description && rows.length <= 8 && newestFirst && hidden.length === 0
              && !!confirm && /Do you want to proceed\?/.test(plain(confirm.txt)) && !!after
              && sess.lesson_plan_r2_key === own.today.r2_key && sess.has_lesson_plan === true && sess.lesson_plan_extraction_status !== 'failed' && !!form,
            { list: rows.map((r) => ({ title: r.title, description: r.description, kind: r.id.startsWith('lp_own_') ? 'own' : 'download' })), newestFirst,
              listedThatMustNotBe: hidden, confirm: confirm && short(plain(confirm.txt), 240), afterYes: after && short(after.txt, 160),
              session: sess, formArrived: !!form, seeds: { own: Object.fromEntries(Object.entries(own).map(([k, p]) => [k, { id: p.id, status: p.status, created_at: p.created_at }])), pdf: seeds.pdf } },
            Date.now() - t0);
          // ── OBS30 · this observation's FICO form was sent and never submitted: cancel it, then open the old form ──
          if (want('OBS30')) {
            if (!form) rb('OBS30', 'no FICO form was sent for the OBS95 observation, so there is no "already sent" form to reopen', { session: sess });
            else await cancelThenReopen({ api, rr, rb, collect, visitMenu, form, sid, LS });
          }
        }
      }

      // ── OBS104 then OBS103 · pick A, change, pick B, Yes ──
      if (want('OBS103', 'OBS104', 'OBS98')) {
        const t1 = Date.now();
        const L = await toLpList();
        if (!L.list) { for (const id of ['OBS104', 'OBS103', 'OBS98']) rb(id, 'no lesson-plan list arrived after the photo gate' + (L.refused ? ' (the recording was refused as already analysed)' : ''), { seen: (L.seen || []).map(brief).slice(-6), err: L.err, seeds: { dlA: seeds.dlA, dlB: seeds.dlB } }); }
        else {
          const rows = planRows(L.list); const sid = sessionOfRow(rows[0] && rows[0].id);
          const rA = seeds.dlA && rows.find((r) => r.id === `lp_select_${seeds.dlA.asset_id}_${sid}`);
          const rB = seeds.dlB && rows.find((r) => r.id === `lp_select_${seeds.dlB.asset_id}_${sid}`);
          if (!rA || !rB) { for (const id of ['OBS104', 'OBS103', 'OBS98']) rb(id, 'the two seeded recent lesson plans were not both on the list', { rows: rows.map((r) => r.title + ' · ' + r.description), seeds: { dlA: seeds.dlA, dlB: seeds.dlB } }); }
          else {
            const confirmShape = (m, r) => !!m && plain(m.txt).startsWith(`You have selected ${r.title}.`) && plain(m.txt).includes(r.description)
              && /Do you want to proceed\?/.test(plain(m.txt)) && JSON.stringify(m.btns) === JSON.stringify(['Yes', 'Change lesson plan']);
            const cA = await tap(rA, isConfirm);
            const linkedEarly = cA.seen.some((m) => LINKED.test(m.txt || ''));
            const ch = cA.hit ? await tapBtn(cA.hit, /^Change lesson plan$/, isLpList) : { hit: null, seen: [] };
            await sleep(3000);
            const s1 = await session(sid);
            const cB = ch.hit ? await tap(rB, isConfirm) : { hit: null, seen: [] };
            rr('OBS104', !!cA.hit && !!ch.hit && planRows(ch.hit).length === rows.length && !ch.seen.some((m) => LINKED.test(m.txt || ''))
                && s1.has_lesson_plan !== true && !s1._fidelity_ref && s1.status === 'awaiting_lesson_plan' && confirmShape(cB.hit, rB),
              { pickedFirst: rA.title, confirmFirst: cA.hit && short(plain(cA.hit.txt), 200), listAgain: ch.hit ? planRows(ch.hit).map((r) => r.title) : null,
                sessionAfterChange: s1, pickedSecond: rB.title, confirmSecond: cB.hit && short(plain(cB.hit.txt), 200) }, Date.now() - t1);
            // OBS103 on the second pick: the confirm, nothing linked before Yes, then Yes links it and the analysis continues
            const t2 = Date.now();
            const noLinkYet = !cB.seen.some((m) => LINKED.test(m.txt || ''));
            const y = cB.hit ? await tapBtn(cB.hit, /^Yes$/, (m) => LINKED.test(m.txt || '')) : { hit: null };
            const f = { hit: y.hit ? await formAfter(y) : null };
            const s2 = await session(sid);
            rr('OBS103', confirmShape(cB.hit, rB) && noLinkYet && !linkedEarly && !!y.hit && s2.has_lesson_plan === true && s2.lesson_plan_link_method === 'selected_recent' && !!f.hit,
              { confirm: cB.hit && { txt: short(plain(cB.hit.txt), 240), btns: cB.hit.btns }, linkedBeforeYes: !noLinkYet || linkedEarly, afterYes: y.hit && short(y.hit.txt, 160),
                session: s2, formArrived: !!f.hit, note: 'judged on the second pick of the OBS104 walk (the first was changed); the confirm\'s grade/chapter/pages line is the tapped row\'s own description' }, Date.now() - t2);
            // ── OBS98 · the form of this graded observation: Section B's move lines carry the grader's reason; an untouched
            //    evidence box is not an edit (observe-draft.service composeEditableFidelity / rescoreFidelityFromEdits) ──
            if (want('OBS98')) {
              if (!f.hit) rb('OBS98', 'no FICO form arrived after the plan was linked', { session: s2 });
              else await sectionBWalk({ api, rr, rb, collect, form: f.hit, sid, LS });
            }
          }
        }
      }
    } catch (e) {
      for (const id of ['OBS95', 'OBS103', 'OBS104', 'OBS98', 'OBS30']) rb(id, 'the lesson-plan walk threw: ' + short(e && e.message, 200), { seeds });
    } finally {
      try { tB.db('seed-lp-download', ['--restore']); } catch (_) {}
      await LS.del(`niete_lp612_own_plans?correlation_id=eq.${Seed.MARK}&user_id=in.(${bilal.id},${ayesha.id})`).catch(() => {});
      await sc.restart('worker', {}); await sc.restart('bot', {});
      api.closeFlow(); await api.resetFlow(); await api.resetObserve();
    }
  }
};
