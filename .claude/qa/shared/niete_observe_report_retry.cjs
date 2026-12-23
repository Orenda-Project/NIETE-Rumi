'use strict';
/* niete_observe_report_retry.cjs — OBS166 (bd-ehz254.42, 7c941979): a coach report link WhatsApp could not take during an
 * outage is given back for a later try; a plain refusal is not. Called from features/observe.cjs.
 *
 * The coach-report sweep (coach-report-whatsapp.service.js runSweep, in the worker: first tick 90 s after start, then
 * every 20 s) sends a link for each debrief recorded in the app that the coach has not opened 10 minutes after it was
 * done. It CLAIMS a report by stamping coaching_sessions.coach_report_whatsapp_at before the send. Two such debriefs are
 * seeded on the run's own database (niete_lane_seed.cjs), and the mock Graph API's refusal lever answers the first link
 * with Meta's 14 Dec outage (HTTP 500, #131000) and the second with a plain refusal (HTTP 400). The sweep must give the
 * first claim back (stamp null: it will be tried 10/30/90 minutes on) and keep the second (stamp set: never retried).
 * The later tries themselves wait on a clock this lane cannot move; they are unit-tested in
 * bot/tests/observe/bd-ehz254-42-outage-retry.test.js.
 */
const path = require('path');
const crypto = require('crypto');
const Seed = require(path.join(__dirname, 'niete_lane_seed.cjs'));
const { mockRefuse } = require(path.join(__dirname, 'niete_observe_send_levers.cjs'));

const SC = () => { try { return require(path.join(__dirname, '..', 'engine', 'bin', 'stack-control.cjs')); } catch (_) { return null; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ID = 'OBS166';

/** A debrief recorded in the app, coached `doneMinAgo` minutes ago, its report never opened or messaged. */
function debriefRow({ coachId, teacherId, doneMinAgo, now = Date.now() }) {
  const done = new Date(now - doneMinAgo * 60000).toISOString();
  return {
    id: crypto.randomUUID(), user_id: teacherId, observer_user_id: coachId, observation_type: 'leader_observation',
    status: 'completed', debrief_status: 'done', created_at: new Date(now - (doneMinAgo + 30) * 60000).toISOString(),
    lesson_plan_excerpt: Seed.MARK,
    analysis_data: { observer_debrief: { completed_at: done, audio_r2_key: 'classroom_audio/e2e/obs166/talk.m4a' } },
  };
}

module.exports = async function reportRetry(ctx) {
  const { api, want, rr, rb } = ctx;
  if (!want(ID)) return;
  const LS = Seed.laneClient();
  if (LS.refused) return rb('OBS166', LS.refused);
  const sc = SC(); const ports = sc && sc.ports();
  if (!ports || !ports.mock) return rb('OBS166', 'needs the mock stack (RUN_DIR): the outage is the mock Graph API\'s refusal lever');
  const drv = String(process.env.E2E_DRIVER || (api.tenant && api.tenant.driver) || '');
  await api.setRole('coach');
  const ro = await api.setRoster({ langs: ['en'] });
  const [coach] = await LS.get(`users?phone_number=eq.${drv}&select=id`);
  const T1 = ro && ro.teachers && ro.teachers[0];
  const [teacher] = T1 ? await LS.get(`users?phone_number=eq.${T1.phone}&select=id`) : [];
  if (!coach || !teacher) return rb('OBS166', 'no coach or roster teacher on the run\'s database', { coach: !!coach, teacher: !!teacher });
  const made = [];
  try {
    await api.setAppSetting('coach_reports_app', [coach.id]);
    await api.setAppSetting('coach_report_template_enabled', false);
    await api.sendWait('hi');   // her 24-hour window is open: the sweep sends the link button, not the template
    await mockRefuse(ports.mock, { clear: true });
    const before = await fetch(`http://127.0.0.1:${ports.mock}/refuse`).then((r) => r.json()).catch(() => ({ refused: 0 }));
    // only what reaches the chat from here on counts: earlier observe scenarios of a full run sent report links too
    const out0 = await fetch(`http://127.0.0.1:${ports.mock}/outbox`).then((x) => x.json()).catch(() => null);
    const seq0 = Math.max(0, ...(((out0 && (out0.items || out0.outbox)) || []).map((m) => m.seq || 0)));
    // the sweep reads oldest first: the outage answers the older debrief, the refusal the newer one
    const outage = debriefRow({ coachId: coach.id, teacherId: teacher.id, doneMinAgo: 14 });
    const refusal = debriefRow({ coachId: coach.id, teacherId: teacher.id, doneMinAgo: 12 });
    await mockRefuse(ports.mock, { kind: 'message', to: drv, times: 1, status: 500, code: 131000, message: '(#131000) Something went wrong' });
    await mockRefuse(ports.mock, { kind: 'message', to: drv, times: 1, status: 400, code: 131026, message: '(#131026) Message undeliverable' });
    await LS.insert('coaching_sessions', [outage, refusal]);
    made.push(outage.id, refusal.id);
    // wait for the sweep to try both (the lever counts what it refused), then one more tick
    let seen = before.refused || 0;
    for (const end = Date.now() + 150000; Date.now() < end; await sleep(3000)) {
      const r = await fetch(`http://127.0.0.1:${ports.mock}/refuse`).then((x) => x.json()).catch(() => null);
      seen = r ? r.refused : seen;
      if (seen - (before.refused || 0) >= 2) break;
    }
    const tried = seen - (before.refused || 0);
    if (tried < 2) return rr('OBS166', false, { reason: 'the sweep did not try both report links within 150 s', tried });
    await sleep(25000);   // one more sweep tick: the given-back claim must not be taken again before its 10-minute try
    const rows = await LS.get(`coaching_sessions?id=in.(${made.join(',')})&select=id,coach_report_whatsapp_at`);
    const at = Object.fromEntries(rows.map((r) => [r.id, r.coach_report_whatsapp_at]));
    const out = await fetch(`http://127.0.0.1:${ports.mock}/outbox`).then((x) => x.json()).catch(() => null);
    const links = ((out && (out.items || out.outbox)) || []).filter((m) => (m.seq || 0) > seq0 && m.to === drv && (m.raw && m.raw.interactive && m.raw.interactive.type) === 'cta_url');
    const ok = at[outage.id] === null && !!at[refusal.id] && links.length === 0;
    rr('OBS166', ok, {
      outage: { answered: 'HTTP 500 #131000', claimAfter: at[outage.id] === null ? 'given back' : at[outage.id] },
      refusal: { answered: 'HTTP 400 #131026', claimAfter: at[refusal.id] ? 'kept' : 'given back' },
      linksDelivered: links.length, sweepsTried: tried,
      data: { checked: 2, table: 'coaching_sessions.coach_report_whatsapp_at' },
      note: 'the 10/30/90-minute tries wait on a clock this lane cannot move: bot/tests/observe/bd-ehz254-42-outage-retry.test.js',
    });
  } catch (e) {
    rr('OBS166', false, { reason: 'threw: ' + String((e && e.message) || e).slice(0, 200) });
  } finally {
    await mockRefuse(ports.mock, { clear: true });
    if (made.length) await LS.del(`coaching_sessions?id=in.(${made.join(',')})`).catch(() => {});
  }
};
