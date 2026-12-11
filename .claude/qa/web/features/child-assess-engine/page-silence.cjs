// page-silence — the silence stop on the child's page (bd-q8wt5e.41.2): CT180 CT184 CT302 (round 20, the recorder's
// ear). The Urdu letter and word parts in RDF auto, one cell at a time, each waiting for Next (sa_cell_next_only).
// CT180 / CT184 use the probe's microphone (_probe412.cjs synthMic): a tone the page makes, at a level the driver sets
// per part, so one run can have a silent part, then a voiced one. CT302 uses lib.cjs' quiet WAV (≈ -40 dBFS).
'use strict';
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');

const VOICE = 0.3; // the probe's tone at about -15 dBFS rms: a child answering out loud
const LIVE = { sa_rdf_w3_forms: true, sa_one_at_a_time: true, sa_cell_next_only: true, sa_silence_repeat: true, sa_incomplete_move_on: true,
  sa_r8_counts: false, sa_r28_ceiling: false, sa_r28_letter_pick: false, sa_r28_mcq: false };  // the run's seed has sa_r28_mcq on: its story tasks are round 28's
const servedFor = (n) => (b) => (b.ui || {}).silence_repeat === true && (b.ui || {}).incomplete_move_on === true && (b.ui || {}).cell_next_only === true
  && (n == null ? !('r20_silence_stop' in (b.ui || {})) : (b.ui || {}).r20_silence_stop === n) && !b.tasks.some((t) => t.r28 || 'base_n' in t);

// modes per part: 'silent' (no voice, no Next: the ear's 20 s decide), 'voice' (speaks, Next on each cell after 1.2 s),
// 'voice-timeup' (speaks 3 s on the first cell, then silent with no Next until the minute ends)
async function runParts(page, ctx, { only, modes, block = 'rdf_auto', mic = 'synth', micRms = 0.1, until }) {
  const synth = mic === 'synth';
  return L.phone(page, ctx, { mic: synth ? 'speech' : mic, init: P.probeInit({ synthMic: synth, micRms }) }, async (ph) => {
    await ph.open({ block, only });
    const seen = {};
    const policy = async (v) => {
      if (v.phase !== 'running' || !v.task) { if (synth) await P.setMic(ph.page, 0); return false; }
      const m = modes[v.task.id] || 'voice';
      const s = seen[v.task.id] = seen[v.task.id] || { at: Date.now(), cells: 0 };
      if (v.cell == null) return false;
      if (m === 'silent') { if (synth) await P.setMic(ph.page, 0); return 'silent'; }
      if (m === 'voice-timeup') {
        if (synth) await P.setMic(ph.page, Date.now() - s.at < 3000 ? VOICE : 0);
        return 'hold';
      }
      if (synth) await P.setMic(ph.page, VOICE);
      // 'voice-slow': the first word is held 22 s (past the 20 s watch) while the child keeps answering
      const hold = m === 'voice-slow' && v.cell_index === 0 ? 22000 : 1200;
      if (s.lastCell === v.cell_index) { if (Date.now() - s.cellAt < hold) return 'speak'; } else { s.lastCell = v.cell_index; s.cellAt = Date.now(); return 'speak'; }
      const b = ph.page.locator('.sae-run-cell .sa-next').first();
      if (await b.isVisible().catch(() => false)) { await b.click({ timeout: 2000 }).catch(() => {}); s.cells++; return 'next'; }
      return false;
    };
    await P.drive(ph, until || ((v) => v.phase === 'battery_end' || (v.task && /^en\./.test(v.task.id) && v.phase !== 'battery_intro')), { policy, what: 'the end of the Urdu parts', ms: 480000 });
    const ev = await ph.events();
    const res = await ph.results();
    const v = await ph.view();
    return {
      at: v.task ? v.task.id + ' ' + v.phase : v.phase,
      results: res.map((r) => ({ task: r.task_id, stop: r.stop_reason, silent: r.silent || false })),
      moves: ev.filter((e) => e.type === 'incomplete_move_on').map((e) => ({ task: e.task_id, ...(e.value || {}) })),
      repeats: ev.filter((e) => e.type === 'silence_repeat').map((e) => e.task_id),
      ear: ev.filter((e) => e.type === 'ear_unavailable').map((e) => e.task_id),
      mercy: ev.filter((e) => e.type === 'mercy_offered').map((e) => e.task_id),
      raw: ev,
    };
  });
}
const stopOf = (r, id) => (r.results.find((x) => x.task === id) || {}).stop;
const brief = (r) => ({ at: r.at, results: r.results, moves: r.moves, repeats: r.repeats, ear_unavailable: r.ear });

const runs = {
  async CT180(page, ctx) {
    const out = {};
    const UR3 = ['ur.letter_names5', 'ur.letter_sounds5', 'ur.words4'];
    // n 2: silent, silent → the rest of Urdu skipped, English starts, one incomplete_move_on (silence, in a row 2)
    out.n2_silent_silent = await P.withSwitches(ctx, { ...LIVE, sa_r20_silence_stop: 2 }, servedFor(2), () => runParts(page, ctx,
      { only: [...UR3, 'ur.story_w3', 'en.letter_names5'], modes: { 'ur.letter_names5': 'silent', 'ur.letter_sounds5': 'silent' } }));
    {
      const r = out.n2_silent_silent;
      L.expect(stopOf(r, 'ur.words4') === 'skipped_incomplete' && stopOf(r, 'ur.story_w3') === 'skipped_incomplete', 'n 2, silent, silent: the rest of Urdu was not skipped: ' + JSON.stringify(brief(r)));
      L.expect(/^en\.letter_names5/.test(r.at), 'n 2, silent, silent: English did not start: ' + r.at);
      L.expect(r.moves.length === 1 && r.moves[0].reason === 'silence' && r.moves[0].in_a_row === 2, 'n 2, silent, silent: the incomplete_move_on events: ' + JSON.stringify(r.moves));
      L.expect(r.repeats.includes('ur.letter_names5') && r.repeats.includes('ur.letter_sounds5'), 'each silent part did not get its one reminder and repeat: ' + JSON.stringify(r.repeats));
    }
    // n 2: silent, voice, silent → every Urdu part runs, no incomplete_move_on
    out.n2_silent_voice_silent = await P.withSwitches(ctx, { ...LIVE, sa_r20_silence_stop: 2 }, servedFor(2), () => runParts(page, ctx,
      { only: [...UR3, 'en.letter_names5'], modes: { 'ur.letter_names5': 'silent', 'ur.letter_sounds5': 'voice', 'ur.words4': 'silent' } }));
    {
      const r = out.n2_silent_voice_silent;
      L.expect(UR3.every((id) => stopOf(r, id) && !/^skipped/.test(stopOf(r, id))), 'n 2, silent, voice, silent: an Urdu part did not run: ' + JSON.stringify(brief(r)));
      L.expect(!r.moves.length, 'n 2, silent, voice, silent: incomplete_move_on kept: ' + JSON.stringify(r.moves));
    }
    // n 1: silent → the rest of Urdu skipped after that one part, in a row 1
    out.n1_silent = await P.withSwitches(ctx, { ...LIVE, sa_r20_silence_stop: 1 }, servedFor(1), () => runParts(page, ctx,
      { only: [...UR3, 'en.letter_names5'], modes: { 'ur.letter_names5': 'silent' } }));
    {
      const r = out.n1_silent;
      L.expect(stopOf(r, 'ur.letter_sounds5') === 'skipped_incomplete' && stopOf(r, 'ur.words4') === 'skipped_incomplete', 'n 1, silent: the rest of Urdu was not skipped: ' + JSON.stringify(brief(r)));
      L.expect(r.moves.length === 1 && r.moves[0].reason === 'silence' && r.moves[0].in_a_row === 1, 'n 1: the incomplete_move_on events: ' + JSON.stringify(r.moves));
    }
    // n 2: voice heard, then the minute ends with no Next → finished as time up, the subject goes on
    out.n2_voice_timeup = await P.withSwitches(ctx, { ...LIVE, sa_r20_silence_stop: 2, sa_r8_timeup_continue: true }, (b) => servedFor(2)(b) && (b.ui || {}).r8_timeup_continue === true, () => runParts(page, ctx,
      { only: ['ur.letter_names5', 'ur.letter_sounds5', 'en.letter_names5'], modes: { 'ur.letter_names5': 'voice-timeup' } }));
    {
      const r = out.n2_voice_timeup;
      L.expect(stopOf(r, 'ur.letter_names5') === 'time_up', 'voice then time up: the part ended as ' + stopOf(r, 'ur.letter_names5'));
      L.expect(stopOf(r, 'ur.letter_sounds5') && !/^skipped/.test(stopOf(r, 'ur.letter_sounds5')), 'voice then time up: the next Urdu part did not run: ' + JSON.stringify(brief(r)));
      L.expect(!r.moves.length, 'voice then time up: incomplete_move_on kept: ' + JSON.stringify(r.moves));
    }
    return Object.fromEntries(Object.entries(out).map(([k, r]) => [k, brief(r)]));
  },

  async CT184(page, ctx) {
    const out = {};
    const only = ['ur.letter_names5', 'ur.letter_sounds5', 'en.letter_names5'];
    const silentBoth = { 'ur.letter_names5': 'silent', 'ur.letter_sounds5': 'silent' };
    // the switch with no row: two silent parts run as today (the reminder and repeat of round 7b, then finished)
    const pressLate = { 'ur.letter_names5': 'silent', 'ur.letter_sounds5': 'silent' };
    out.no_row = await P.withSwitches(ctx, { ...LIVE, sa_r20_silence_stop: null }, servedFor(null), () => runPartsLate(page, ctx, only, pressLate));
    {
      const r = out.no_row;
      L.expect(!r.moves.some((m) => m.reason === 'silence') && !r.results.some((x) => x.silent || /^skipped/.test(x.stop)), 'no row: a part was counted silent or skipped: ' + JSON.stringify(brief(r)));
    }
    // coach-led (RDF manual) with the switch at 1: nothing counted silent
    out.rdf_manual = await P.withSwitches(ctx, { ...LIVE, sa_rdf_manual: true, sa_r20_silence_stop: 1 }, (b) => servedFor(1)(b) && (b.ui || {}).rdf_manual === true, () => runPartsLate(page, ctx, only, pressLate, 'rdf_manual'));
    {
      const r = out.rdf_manual;
      L.expect(!r.moves.length && !r.results.some((x) => x.silent || /^skipped/.test(x.stop)), 'RDF manual: a part was counted silent or skipped: ' + JSON.stringify(brief(r)));
    }
    void silentBoth;
    return { blocked: 'checked: with sa_r20_silence_stop having no row, and coach-led (RDF manual) with it at 1, two silent Urdu letter parts in a row were never counted silent, no incomplete_move_on was kept and every part ran (' + JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, r]) => [k, r.results]))) + '). Not driven: "the phone\'s ear could not listen" (ear_unavailable), because Chromium runs the recorder\'s AudioContext whenever the page has a microphone: the asleep audio engine of an Android phone (a context made outside a tap that stays suspended) cannot be made without faking the browser; covered by dashboard/tests/sa-r20-auto-stop.service.test.js' };
  },

  async CT302(page, ctx) {
    // a quiet child (lib.cjs quiet.wav, about -40 dBFS peaks) answering every word: never stopped as no answer, the
    // subject never ended by the silence stop; the coach's pre-flight on that phone measured the same quiet level
    const quiet = await P.withSwitches(ctx, { ...LIVE, sa_r20_silence_stop: 2 }, servedFor(2), () => runParts(page, ctx,
      { only: ['ur.letter_names5', 'ur.letter_sounds5', 'en.letter_names5'], modes: { 'ur.letter_names5': 'voice-slow', 'ur.letter_sounds5': 'voice-slow' }, mic: 'quiet', micRms: 0.01 }));
    L.expect(!quiet.results.some((x) => x.silent || x.stop === 'early_stop_silence' || /^skipped/.test(x.stop)) && !quiet.moves.length, 'a quiet child was stopped as silent: ' + JSON.stringify(brief(quiet)));
    L.expect(!quiet.repeats.length, 'a quiet child was reminded to speak: ' + JSON.stringify(quiet.repeats));
    // a recording with no voice: the story (one recording): the star at 12 s, stopped at 20 s, as before
    const silent = await P.withSwitches(ctx, { ...LIVE, sa_r20_silence_stop: 2, sa_silence_repeat: false }, (b) => (b.ui || {}).r20_silence_stop === 2 && !(b.ui || {}).silence_repeat, () => L.phone(page, ctx, { mic: 'silence', init: P.probeInit() }, async (ph) => {
      await ph.open({ block: 'rdf_auto', only: ['ur.story_w3', 'en.letter_names5'] });
      await P.drive(ph, (v) => v.phase === 'running' && v.task.id === 'ur.story_w3', { what: 'the story', ms: 90000 });
      const t0 = Date.now();
      let mercyAt = null;
      for (const end = Date.now() + 40000; Date.now() < end; await L.sleep(250)) {
        const ev = await ph.events();
        if (mercyAt == null && ev.some((e) => e.type === 'mercy_offered')) mercyAt = Date.now() - t0;
        const v = await ph.view();
        if (v.phase !== 'running') break;
      }
      const stopAt = Date.now() - t0;
      const res = (await ph.results()).find((r) => r.task_id === 'ur.story_w3');
      return { mercy_s: mercyAt / 1000, stop_s: stopAt / 1000, stop: res && res.stop_reason, phase: (await ph.view()).phase };
    }));
    L.expect(silent.mercy_s >= 11 && silent.mercy_s <= 14, 'the silent story offered the reminder at ' + silent.mercy_s + ' s (want 12)');
    L.expect(silent.stop === 'early_stop_silence' && silent.stop_s >= 19 && silent.stop_s <= 23, 'the silent story stopped as ' + silent.stop + ' at ' + silent.stop_s + ' s (want early_stop_silence at 20 s)');
    return { blocked: 'checked: a quiet child (lib.cjs quiet.wav, about -40 dBFS, the coach\'s pre-flight level 0.01) answering the Urdu letter names and letter sounds in RDF auto with sa_r20_silence_stop 2 (each part\'s first word held 22 s, past the 20 s watch) was never stopped as silent, never reminded, and the subject was not ended (' + JSON.stringify(quiet.results) + '); a story with no voice got the reminder at ' + silent.mercy_s + ' s and stopped as ' + silent.stop + ' at ' + silent.stop_s + ' s. Not driven: "the story\'s reading position and the one-at-a-time pacing hear a voice exactly as before", because "as before" is the recorder before the hotfix (onVoice keeps its FLOOR), which this stack does not serve to compare against; asserted in dashboard/tests/sa-rec-stop-floor.service.test.js' };
  },
};

// CT184's runs: a silent part's first word held 25 s with no voice (past the 20 s watch), then Next on each word
async function runPartsLate(page, ctx, only, modes, block = 'rdf_auto') {
  return L.phone(page, ctx, { mic: 'speech', init: P.probeInit({ synthMic: true }) }, async (ph) => {
    await ph.open({ block, only });
    const cellAt = {};
    const seenRepeat = {};
    const policy = async (v) => {
      if (v.phase === 'silence_reminder' && v.task) seenRepeat[v.task.id] = 1;
      if (v.phase !== 'running' || !v.task || v.cell == null) return false;
      await P.setMic(ph.page, modes[v.task.id] === 'silent' ? 0 : VOICE);
      const k = v.task.id + '#' + v.cell_index + '#' + (seenRepeat[v.task.id] || 0);
      if (!cellAt[k]) { cellAt[k] = Date.now(); return 'wait'; }
      // the first word of a silent part is held 25 s with no voice (past the 20 s watch), the rest passed at once
      if (Date.now() - cellAt[k] < (modes[v.task.id] === 'silent' && v.cell_index === 0 ? 25000 : 1200)) return false;
      const b = ph.page.locator('.sae-run-cell .sa-next').first();
      if (await b.isVisible().catch(() => false)) { await b.click({ timeout: 2000 }).catch(() => {}); return 'next'; }
      return false;
    };
    await P.drive(ph, (v) => v.phase === 'battery_end' || (v.task && /^en\./.test(v.task.id)), { policy, what: 'the end of the Urdu parts', ms: 600000 });
    const ev = await ph.events();
    return {
      at: (await ph.view()).phase,
      results: (await ph.results()).map((r) => ({ task: r.task_id, stop: r.stop_reason, silent: r.silent || false })),
      moves: ev.filter((e) => e.type === 'incomplete_move_on').map((e) => ({ task: e.task_id, ...(e.value || {}) })),
      repeats: ev.filter((e) => e.type === 'silence_repeat').map((e) => e.task_id),
      ear: ev.filter((e) => e.type === 'ear_unavailable').map((e) => e.task_id),
    };
  });
}

const order = { CT180: 80, CT302: 81, CT184: 95 };
module.exports = { runs, order };
