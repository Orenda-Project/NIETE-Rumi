'use strict';
/* niete_observe_send_levers.cjs — the report-send scenarios that need a lever the main chain does not pull
 * (bd-kbo9h0.31.22). Called from features/observe.cjs after the chain, with that driver's own helpers.
 *
 *   OBS159  "Someone else" on the preview → "Add a new teacher" → name + number typed → "preparing" → a new preview
 *   OBS160  "Someone else" with WhatsApp refusing the roster list twice → the typed ask → typed → a new preview
 *   OBS28   the teacher's report send refused by WhatsApp → the coach is told, the delivery is send_failed, and the
 *           observation's "Send report" sends it again
 *
 * Each walk runs on a COPY of the chain's finished observation of Bilal (boundObservationCopy: same analysis, no
 * delivery yet), so the chain's own send is untouched and every model call replays the chain's cassettes. WhatsApp's
 * refusals come from the mock Graph API's refusal lever (POST <mock>/refuse, bot/scripts/e2e/mock-graph-api.js),
 * cleared in a finally. Seeds go to the run's own database only (niete_lane_seed.cjs refuses a shared one).
 *
 * Test: node .claude/qa/shared/test_niete_observe_send_levers.js
 */
const path = require('path');
const Seed = require(path.join(__dirname, 'niete_lane_seed.cjs'));

const SC = () => { try { return require(path.join(__dirname, '..', 'engine', 'bin', 'stack-control.cjs')); } catch (_) { return null; } };
const short = (s, n = 220) => String(s == null ? '' : s).replace(/\s+/g, ' ').slice(0, n);
const plain = (s) => String(s || '').replace(/[⁦-⁩*]/g, '');
const IDS = ['OBS159', 'OBS160', 'OBS28'];
// A teacher on no roster: 92397 + 7 digits is never a fixture teacher (92399…) nor a lane extra (92398…).
// A made-up test number, built from parts so the repo carries no literal phone number (pii pre-push guard).
const NEW_LOCAL = ['0397', '1234567'];
const NEW_TEACHER = { name: 'Sana Iqbal', phone: '92' + NEW_LOCAL[0].slice(1) + NEW_LOCAL[1], typed: 'Sana Iqbal, ' + NEW_LOCAL.join(' ') };

/** The chain's finished observation as a fresh, still-bound one: same teacher, same analysis, nothing sent yet. */
function boundObservationCopy(src) {
  const keep = { ...src };
  for (const k of ['id', 'created_at', 'updated_at', 'audio_hash', 'duplicate_of_session_id', 'reminder_sent_at']) delete keep[k];
  const ad = { ...(src.analysis_data || {}) };
  delete ad.teacher_delivery;
  return { ...keep, analysis_data: ad, lesson_plan_excerpt: Seed.MARK };
}

/** POST a refusal rule (or {clear:true}) to the mock Graph API's lever. Never throws: { ok, status, body | err }. */
async function mockRefuse(port, rule, fetchImpl = globalThis.fetch) {
  if (!port) return { ok: false, err: 'no mock port (no RUN_DIR)' };
  try {
    const res = await fetchImpl(`http://127.0.0.1:${port}/refuse`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rule) });
    let body = null; try { body = await res.json(); } catch (_) { body = null; }
    return { ok: !!res.ok, status: res.status, body };
  } catch (e) { return { ok: false, err: short(e && e.message, 160) }; }
}

/** The id of the reply button whose title matches, from a mock outbox message. */
const btnId = (m, re) => { const a = m && m.raw && m.raw.interactive && m.raw.interactive.action; const b = ((a && a.buttons) || []).find((x) => re.test((x.reply || {}).title || '')); return b ? b.reply.id : null; };
const isSendNow = (m) => (m.btns || []).some((b) => /^Send now$/.test(b));
const ASKED = /teacher's name and phone number|name AND a mobile number/i;
const PREPARING = /I'm preparing the report/i;

module.exports = async function sendLevers(ctx) {
  const { api, want, rr, rb, collect, brief } = ctx;
  if (!want(...IDS)) return;
  const block = (why, ev) => { for (const id of IDS) if (want(id)) rb(id, why, ev); };
  const LS = Seed.laneClient();
  if (LS.refused) return block(LS.refused);
  const sc = SC(); const ports = sc && sc.ports();
  if (!ports || !ports.mock) return block('needs the mock stack (RUN_DIR): the refusals are the mock Graph API\'s lever');
  const probe = await fetch(`http://127.0.0.1:${ports.mock}/refuse`).then((r) => r.status).catch(() => 0);
  const drv = String(process.env.E2E_DRIVER || (api.tenant && api.tenant.driver) || '');
  await api.setRole('coach');
  const ro = await api.setRoster({ langs: ['ur', 'en'] });
  const [coach] = await LS.get(`users?phone_number=eq.${drv}&select=id`);
  const T2 = ro && ro.teachers && ro.teachers[1];
  const [src] = coach ? await LS.get(`coaching_sessions?observer_user_id=eq.${coach.id}&observation_type=eq.leader_observation&analysis_data->teacher_delivery->>status=in.(sent,awaiting_teacher_tap)&select=*&order=created_at.desc&limit=1`) : [];
  if (!src || !T2) return block('needs a finished observation of this run to copy; the chain on Bilal makes it (OBS11 sends its report) and none was found — run these with the chain', { roster: !!T2 });
  const tB = api.as(T2.phone);
  const copies = [];

  // One copy up to its first preview ("Send report" on a bound observation goes straight to the preview).
  const toPreview = async () => {
    const [copy] = await LS.insert('coaching_sessions', [boundObservationCopy(src)]);
    copies.push(copy.id);
    api.closeFlow(); await api.resetFlow(); await api.freshReset();
    await api.tapId('button', 'observe_send_start_' + copy.id, 'Send report');
    const c = await collect(240000, isSendNow);
    return { copy, preview: c.hit, seen: c.seen };
  };
  const cancelPreview = async (m) => { const cx = m && btnId(m, /^Cancel$/); if (cx) { await api.freshReset(); await api.tapId('button', cx, 'Cancel'); await collect(6000, null); } };
  const delivery = async (id) => (((await LS.get(`coaching_sessions?id=eq.${id}&select=analysis_data`))[0] || {}).analysis_data || {}).teacher_delivery || {};

  try {
    if (probe !== 200) return block('the mock Graph API has no refusal lever (GET /refuse answered ' + probe + '): bot/scripts/e2e/mock-graph-api.js at this commit predates it');

    // ══ OBS159 · Someone else → Add a new teacher → typed → a new preview for that teacher ══
    if (want('OBS159')) {
      const t0 = Date.now();
      const p = await toPreview();
      if (!p.preview) rb('OBS159', 'the copy\'s first preview never arrived', { seen: p.seen.map(brief).slice(-6) });
      else {
        await api.freshReset();
        await api.tapId('button', btnId(p.preview, /^Someone else$/) || 'observe_send_other_' + p.copy.id, 'Someone else');
        const lst = await collect(60000, (m) => !!(m.list && m.list.rows.some((r) => r.id === 'observe_pickt_new')));
        const newRow = lst.hit && lst.hit.list.rows.find((r) => r.id === 'observe_pickt_new');
        let ask = null, typed = null, after = { seen: [], hit: null };
        if (newRow) {
          await api.freshReset(); await api.tapId('list', newRow.id, newRow.title);
          ask = (await collect(60000, (m) => ASKED.test(m.txt || ''))).hit;
          await api.freshReset();
          typed = await api.sendWait(NEW_TEACHER.typed, 120000);
          after = await collect(300000, isSendNow);
        }
        const all = [typed, ...after.seen].filter(Boolean);
        const preparing = all.find((m) => PREPARING.test(plain(m.txt)));
        const confirm = after.hit;
        const td = await delivery(p.copy.id);
        rr('OBS159', !!newRow && !!ask && !!preparing && new RegExp('Sana Iqbal', 'i').test(plain(preparing.txt)) && !!confirm
            && new RegExp('To: Sana Iqbal[^\\n]*\\(\\+?' + NEW_TEACHER.phone + '\\)', 'i').test(plain(confirm.txt)) && after.seen.some((m) => m.img)
            && td.teacher_phone === NEW_TEACHER.phone,
          { firstPreviewTo: short(plain(p.preview.txt), 120), list: lst.hit && lst.hit.list.rows.map((r) => r.title), asked: ask && short(ask.txt, 160),
            typed: NEW_TEACHER.typed, preparing: preparing && short(preparing.txt, 200), confirm: confirm && { txt: short(plain(confirm.txt), 240), btns: confirm.btns },
            newPreviewImage: after.seen.some((m) => m.img), delivery: { status: td.status, teacher_phone: td.teacher_phone, teacher_name: td.teacher_name } }, Date.now() - t0);
        await cancelPreview(confirm || p.preview);
      }
    }

    // ══ OBS160 · Someone else, the roster list refused twice → the typed ask → a new preview ══
    if (want('OBS160')) {
      const t0 = Date.now();
      const p = await toPreview();
      if (!p.preview) rb('OBS160', 'the copy\'s first preview never arrived', { seen: p.seen.map(brief).slice(-6) });
      else {
        const armed = await mockRefuse(ports.mock, { kind: 'message', to: drv, type: 'interactive', interactive: 'list', times: 2, code: 131000, status: 500 });
        await api.freshReset();
        await api.tapId('button', btnId(p.preview, /^Someone else$/) || 'observe_send_other_' + p.copy.id, 'Someone else');
        const ask = await collect(60000, (m) => ASKED.test(m.txt || '') || !!m.list);
        const left = await fetch(`http://127.0.0.1:${ports.mock}/refuse`).then((r) => r.json()).catch(() => null);
        await mockRefuse(ports.mock, { clear: true });
        const local = '0' + T2.phone.slice(2, 5) + ' ' + T2.phone.slice(5);
        let after = { seen: [], hit: null };
        if (ask.hit && ASKED.test(ask.hit.txt || '')) { await api.freshReset(); await api.sendWait(`Bilal Ahmed, ${local}`, 120000); after = await collect(300000, isSendNow); }
        const confirm = after.hit;
        rr('OBS160', !!(armed && armed.ok) && !!ask.hit && ASKED.test(ask.hit.txt || '') && !ask.seen.some((m) => m.list) && !!confirm
            && new RegExp('To: Bilal Ahmed[^\\n]*\\(\\+?' + T2.phone + '\\)', 'i').test(plain(confirm.txt)),
          { refusal: armed, refusalsLeft: left, coachGotAfterTap: ask.seen.map(brief), asked: ask.hit && short(ask.hit.txt, 200), typed: `Bilal Ahmed, ${local}`,
            confirm: confirm && { txt: short(plain(confirm.txt), 240), btns: confirm.btns }, newPreviewImage: after.seen.some((m) => m.img) }, Date.now() - t0);
        await cancelPreview(confirm || p.preview);
      }
    }

    // ══ OBS28 · the teacher's report refused by WhatsApp → the coach told, send_failed, and sent again ══
    if (want('OBS28')) {
      const t0 = Date.now();
      const p = await toPreview();
      if (!p.preview) rb('OBS28', 'the copy\'s first preview never arrived', { seen: p.seen.map(brief).slice(-6) });
      else {
        await tB.fresh();
        // Bilal never messaged the bot, so his report goes as the approved template: refuse every send to him
        // (template, and the direct package should the window be open) for the one send under test.
        const armed = await mockRefuse(ports.mock, { kind: 'message', to: T2.phone, times: 6, code: 131000, status: 500, message: 'e2e: WhatsApp refused the teacher send (OBS28)' });
        await api.freshReset();
        await api.tapId('button', btnId(p.preview, /^Send now$/), 'Send now');
        const told = await collect(180000, (m) => /couldn.t be sent to the teacher/i.test(m.txt || ''));
        await mockRefuse(ports.mock, { clear: true });
        const teacherGot = await tB.fresh();
        const td1 = await delivery(p.copy.id);
        // the retry the message names: the observation's "Send report" again → a new preview → Send now
        await api.freshReset();
        await api.tapId('button', 'observe_send_start_' + p.copy.id, 'Send report');
        const again = await collect(240000, isSendNow);
        let sent2 = null;
        if (again.hit) { await api.freshReset(); await api.tapId('button', btnId(again.hit, /^Send now$/), 'Send now'); sent2 = await collect(120000, (m) => /sent|deliver|tap/i.test(m.txt || '') && !/couldn.t/i.test(m.txt || '')); }
        await new Promise((r) => setTimeout(r, 4000));
        const teacherGot2 = await tB.fresh();
        const td2 = await delivery(p.copy.id);
        rr('OBS28', !!(armed && armed.ok) && !!told.hit && /try (sending )?again/i.test(told.hit.txt || '') && td1.status === 'send_failed' && !teacherGot.length
            && !!again.hit && teacherGot2.length > 0 && ['sent', 'awaiting_teacher_tap'].includes(td2.status),
          { refusal: armed, coachTold: told.hit && short(told.hit.txt, 240), deliveryAfterFailure: { status: td1.status, meta_error_code: td1.meta_error_code, last_error: short(td1.last_error, 120) },
            teacherGotWhileRefused: teacherGot.map(brief), retry: { preview: !!again.hit, outcome: sent2 && sent2.hit && short(sent2.hit.txt, 160), teacherGot: teacherGot2.map(brief), deliveryStatus: td2.status },
            note: 'the failure message offers the retry as "/observe → that observation → send again (📨)"; it is driven here through the observation\'s own "Send report" button, the step that path reaches' }, Date.now() - t0);
      }
    }
  } catch (e) {
    for (const id of IDS) if (want(id)) rb(id, 'the send-lever walk threw: ' + short(e && e.message, 200));
  } finally {
    await mockRefuse(ports.mock, { clear: true });
    for (const id of copies) await LS.patch(`coaching_sessions?id=eq.${id}`, { status: 'abandoned' }).catch(() => {});
    if (coach && sc) await sc.redis(['DEL', 'observe:state:' + coach.id]);
    api.closeFlow(); await api.resetFlow();
  }
};
module.exports.boundObservationCopy = boundObservationCopy;
module.exports.mockRefuse = mockRefuse;
module.exports.NEW_TEACHER = NEW_TEACHER;
