'use strict';
/* niete_observe_names_out.cjs: OBS171, a child the coach or the teacher names in their talk after the lesson is not named
 * in the text we keep, once app_settings `lesson_text_names_out` is on. Called from features/observe.cjs.
 *
 * Two observations are seeded on the run's own database, each waiting for its talk (niete_lane_seed.cjs). The coach taps
 * "Debrief now" and sends a recording; what the speech service answers is a recorded answer of the respectful debrief
 * with one made-up name said in it (stack-control.faults). The run reads the saved talk with the switch off, then on.
 * The feedback itself is scripted to fail: OBS10 is the scenario for the feedback. That no model is sent the name either
 * is in tests/coaching/lesson-names/saved-without-names.test.js (a scripted rule sees only the start of a request).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const Seed = require(path.join(__dirname, 'niete_lane_seed.cjs'));

const SC = () => { try { return require(path.join(__dirname, '..', 'engine', 'bin', 'stack-control.cjs')); } catch (_) { return null; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = 'lesson_text_names_out';
const CHILD = 'Zohaib';
const SAID = ', yes, he answered first today. ';
const MEDIA = path.resolve(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'media', 'debrief', 'debrief_respectful.ogg');

/** An observation whose form is done and whose talk is not. The notes are already written, so no model is asked for them. */
function waitingForTalk({ coachId, teacherId, now = Date.now() }) {
  return {
    id: crypto.randomUUID(), user_id: teacherId, observer_user_id: coachId, observation_type: 'leader_observation',
    status: 'completed', debrief_status: 'pending', created_at: new Date(now - 30 * 60000).toISOString(), lesson_plan_excerpt: Seed.MARK,
    analysis_data: { observe2: { brief: 'Start with what went well, then agree on one thing to try.' } },
  };
}

/** The recorded answer of the respectful debrief, with the child's name said at the start of it. */
function spokenWithName() {
  const dir = path.resolve(__dirname, '..', 'fixtures', 'cassettes');
  const spoken = fs.readdirSync(dir).filter((f) => f.startsWith('asr-'))
    .map((f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).value; } catch (_) { return null; } })
    .find((v) => v && /think,? pair,? share/i.test(v.text || '') && Array.isArray(v.tokens) && v.tokens.length && v.tokens[0].speaker);
  if (!spoken) throw new Error('no recorded speech answer of the respectful debrief to put a name into');
  const first = (text, i) => ({ ...spoken.tokens[0], text, start_ms: i * 20, end_ms: i * 20 + 15 });
  return { ...spoken, text: spoken.text.replace(/^(?:\[\d\d:\d\d\] [^:\n]+: )?/, (head) => head + CHILD + SAID), tokens: [...[CHILD, SAID].map(first), ...spoken.tokens] };
}

module.exports = async function namesOut(ctx) {
  const { api, want, rr, rb } = ctx;
  if (!want('OBS171')) return;
  const LS = Seed.laneClient();
  if (LS.refused) return rb('OBS171', `GLOBAL_SWITCH: ${KEY} is one app_settings row for everybody: ${LS.refused}`);
  const sc = SC();
  if (!sc || !sc.runDir()) return rb('OBS171', 'needs stack-control.faults (RUN_DIR) to put a name into the recorded speech answer');
  await api.setRole('coach');
  const ro = await api.setRoster({ langs: ['en'] });
  const phone = String(process.env.E2E_DRIVER || (api.tenant && api.tenant.driver) || '');
  const [coach] = await LS.get(`users?phone_number=eq.${phone}&select=id`);
  const T1 = ro && ro.teachers && ro.teachers[0];
  const [teacher] = T1 ? await LS.get(`users?phone_number=eq.${T1.phone}&select=id`) : [];
  if (!coach || !teacher) return rb('OBS171', 'no coach or roster teacher on the run\'s database', { coach: !!coach, teacher: !!teacher });
  const made = []; const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'obs171-'));

  const keptTalk = async () => {
    const row = waitingForTalk({ coachId: coach.id, teacherId: teacher.id });
    await LS.insert('coaching_sessions', [row]); made.push(row.id);
    await api.freshReset(); await api.tapId('button', `observe_debrief_now_${row.id}`, 'Debrief now');
    for (const end = Date.now() + 60000; ; await sleep(1000)) {   // the notes arrive, then the bot waits for the recording
      if ((await api.fresh()).some((m) => /one thing to try/.test(m.txt || ''))) break;
      if (Date.now() > end) throw new Error('"Debrief now" sent no notes within a minute');
    }
    sc.faults([{ kind: 'asr', match: '/./', times: 1, value: spokenWithName() },
      { kind: 'llm', match: '/./', times: 50, throw: 'e2e: no feedback in this scenario (observe OBS171)' }]);
    const file = path.join(tmp, `${row.id}.ogg`);   // its own bytes: the same recording twice is refused (OBS40)
    fs.writeFileSync(file, Buffer.concat([fs.readFileSync(MEDIA), crypto.randomBytes(16)]));
    await api.upload(file, 'Audio', 120000);
    for (const end = Date.now() + 120000; Date.now() < end; await sleep(1000)) {
      const [saved] = await LS.get(`coaching_sessions?id=eq.${row.id}&select=analysis_data`);
      const talk = (saved && saved.analysis_data && saved.analysis_data.observer_debrief) || {};
      // saved, and its feedback asked for and refused: nothing of this talk is still running
      if (talk.transcript && sc.faultsLeft().some((r) => r.kind === 'llm' && r.times < 50)) { await sleep(2000); sc.clearFaults(); return talk; }
    }
    throw new Error('the talk was not written out within two minutes');
  };

  try {
    const off = await keptTalk();
    const flipped = await api.setAppSetting(KEY, true);
    if (flipped && flipped.ok === false) return rb('OBS171', 'GLOBAL_SWITCH: ' + flipped.err);
    const on = await keptTalk();
    const named = (talk) => new RegExp(CHILD, 'i').test(JSON.stringify(talk));
    const ev = { namedWithTheSwitchOff: named(off), namedWithTheSwitchOn: named(on), opens: on.transcript.slice(0, 90), counts: on.names_out,
      countsWithTheSwitchOff: off.names_out || null, restIsTheSame: on.transcript.replace('[name 1]', CHILD) === off.transcript };
    if (!ev.namedWithTheSwitchOff) return rb('OBS171', 'with the switch off the name was not in the talk, so this proves nothing', ev);
    rr('OBS171', !ev.namedWithTheSwitchOn && on.transcript.includes('[name 1]' + SAID.trimEnd()) && ev.restIsTheSame && !ev.countsWithTheSwitchOff, ev);
  } catch (e) {
    rr('OBS171', false, { reason: 'threw: ' + String((e && e.message) || e).slice(0, 200) });
  } finally {
    sc.clearFaults();
    await LS.del(`app_settings?key=eq.${KEY}`).catch(() => {});
    if (made.length) await LS.patch(`coaching_sessions?id=in.(${made.join(',')})`, { status: 'abandoned', debrief_status: 'done' }).catch(() => {});
    fs.rmSync(tmp, { recursive: true, force: true });
  }
};
