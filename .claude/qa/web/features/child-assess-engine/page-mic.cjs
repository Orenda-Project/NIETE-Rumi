// page-mic — the microphone and Jugnu's voice on the child's page (bd-q8wt5e.41.2): CT150 CT151 (sa_r9_audio).
// The probe (_probe412.cjs) records every getUserMedia and every audio track's stop, and every clip Jugnu plays, with
// the number of microphone tracks open at that moment. The microphone is the browser's fake capture device (speech).
'use strict';
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');

// RDF auto, two recorded parts in a row (the Urdu letter names, then the familiar words): Jugnu speaks the second
// part's instruction between the two recordings. Each recorded cell is passed with Next once the child has spoken.
async function twoRecordings(page, ctx) {
  return L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
    await ph.open({ block: 'rdf_auto', only: ['ur.letter_names5', 'ur.words4'] });
    // the engine's own record_start / record_stop hooks, on the probe's clock
    await ph.page.evaluate(() => {
      const pr = window.__probe; pr.rec = [];
      window.__sae.on('record_start', (t) => pr.rec.push({ t: Math.round(performance.now()), kind: 'start', task: t && t.id }));
      window.__sae.on('record_stop', (t) => pr.rec.push({ t: Math.round(performance.now()), kind: 'stop', task: t && t.id }));
    });
    const policy = async (v) => {
      if (v.phase === 'running' && v.cell != null) {
        await L.sleep(1500); // the child says it (the fake microphone is speaking)
        const b = ph.page.locator('.sae-run-cell .sa-next').first();
        if (await b.isVisible().catch(() => false)) { await b.click().catch(() => {}); return 'cell-next'; }
      }
      return false;
    };
    const trail = await P.drive(ph, (v) => v.phase === 'battery_end', { policy, ms: 420000, what: 'the end of two recorded parts' });
    await L.sleep(1500);
    const log = await P.probeLog(ph.page);
    const ev = await ph.events();
    return { log, ev, trail };
  });
}

// the times (page clock) of each recording, from the probe's opens matched to record_start / record_stop order
function summary(log) {
  const plays = log.audio.filter((a) => a.ev === 'playing');
  return { opens: log.mic.filter((m) => m.kind === 'open').length, closes: log.mic.filter((m) => m.kind === 'close').length, jugnu_lines: plays.length };
}

const runs = {
  async CT150(page, ctx) {
    const r = await P.withSwitches(ctx, { sa_rdf_w3_forms: true, sa_r9_audio: true }, (b) => (b.ui || {}).r9_audio === true, () => twoRecordings(page, ctx));
    const starts = r.ev.filter((e) => e.type === 'record_start'), stops = r.ev.filter((e) => e.type === 'record_stop');
    L.expect(starts.length >= 2, 'fewer than two recordings ran: ' + starts.length + '; trail ' + r.trail.slice(-10).join(' '));
    const plays = r.log.audio.filter((a) => a.ev === 'playing');
    L.expect(plays.length, 'Jugnu played no clip');
    // every clip Jugnu played started with no microphone open, and none was open while it played on (an open before its end)
    const opens = r.log.mic.filter((m) => m.kind === 'open');
    const closes = r.log.mic.filter((m) => m.kind === 'close');
    const ends = r.log.audio.filter((a) => a.ev === 'ended' || a.ev === 'pause');
    // the recordings, on the page's clock: [start, stop]
    const win = [];
    for (const e of r.log.rec || []) { if (e.kind === 'start') win.push({ start: e.t, stop: null, task: e.task }); else { const w = win.find((x) => x.stop == null); if (w) w.stop = e.t; } }
    L.expect(win.length >= 2 && win.every((w) => w.stop != null), 'the engine did not start and stop two recordings: ' + JSON.stringify(win));
    // the permission: ready() asks once before the first recording and closes the stream at once
    const perm = opens[0];
    const permClose = perm && closes.find((c) => perm.tracks.includes(c.track));
    L.expect(perm && perm.t < win[0].start && permClose && permClose.t - perm.t <= 100, 'the first microphone ask is not the permission closed at once: ' + JSON.stringify({ perm, permClose }));
    // each recording: its own microphone opens after it starts and closes when it ends; no other open
    const recOpens = opens.slice(1);
    L.expect(recOpens.length === win.length, recOpens.length + ' microphone opens after the permission for ' + win.length + ' recordings');
    const per = win.map((w, i) => {
      const o = recOpens[i];
      const c = closes.find((x) => o.tracks.includes(x.track));
      L.expect(o.t >= w.start && o.t - w.start <= 3000, 'recording ' + w.task + ': its microphone opened at ' + o.t + ', the recording started at ' + w.start);
      // the recorder closes its microphone inside stop(), a moment before the engine's record_stop hook runs
      L.expect(c && c.t >= w.stop - 50 && c.t - w.stop <= 1000, 'recording ' + w.task + ': its microphone closed at ' + (c && c.t) + ', the recording ended at ' + w.stop);
      return { task: w.task, open_after_start_ms: o.t - w.start, close_after_stop_ms: c.t - w.stop, open_ms: c.t - o.t };
    });
    // Jugnu's lines between two recordings (started after one recording ended and ended before the next started): no
    // microphone open at any moment of them
    const inRec = (t) => win.some((w) => t >= w.start && t <= w.stop);
    const between = [];
    const during = [];
    for (const p of plays) {
      const end = ends.find((e) => e.el === p.el && e.t >= p.t);
      const stopT = end ? end.t : Infinity;
      if (inRec(p.t) || win.some((w) => w.start > p.t && w.start < stopT)) { during.push(p.src.slice(-16)); continue; }
      if (p.t < win[0].start && perm && p.t <= perm.t) { if (permClose.t - perm.t > 100) between.push(p.src + ' had the permission stream open'); continue; }
      const opened = opens.slice(1).find((o) => o.t > p.t && o.t < stopT);
      if (p.live > 0 || opened) between.push(p.src + ' (live ' + p.live + (opened ? ', opened at ' + opened.t : '') + ')');
      else between.push(null);
    }
    const bad = between.filter(Boolean);
    L.expect(!bad.length, 'a microphone was open while Jugnu said a line between recordings: ' + bad.slice(0, 4).join('; '));
    const nBetween = between.length;
    L.expect(nBetween > 0, 'Jugnu said no line between the two recordings');
    return { recordings: per, lines_between_recordings_with_no_mic: nBetween, lines_overlapping_a_recording: during, permission_open_ms: permClose.t - perm.t, mic: r.log.mic.map((m) => m.kind + '@' + m.t) };
  },

  async CT151(page, ctx) {
    const r = await P.withSwitches(ctx, { sa_rdf_w3_forms: true, sa_r9_audio: false }, (b) => (b.ui || {}).r9_audio !== true && Array.isArray(b.rdf_auto), () => twoRecordings(page, ctx));
    const starts = r.ev.filter((e) => e.type === 'record_start');
    L.expect(starts.length >= 2, 'fewer than two recordings ran: ' + starts.length);
    const opens = r.log.mic.filter((m) => m.kind === 'open');
    const closes = r.log.mic.filter((m) => m.kind === 'close');
    L.expect(opens.length === 1, 'the microphone was asked for ' + opens.length + ' times (want once): ' + r.log.mic.map((m) => m.kind + '@' + m.t).join(' '));
    // kept open to the end of the battery: no track closed before battery_end
    const endAt = (r.log.audio.length ? Math.max(...r.log.audio.map((a) => a.t)) : 0);
    L.expect(!closes.length || closes.every((c) => c.t >= endAt), 'the microphone closed mid-battery: ' + closes.map((c) => c.t).join(' '));
    const plays = r.log.audio.filter((a) => a.ev === 'playing' && a.t > opens[0].t);
    L.expect(plays.every((p) => p.live === 1), 'a Jugnu clip after the first open played with the microphone closed: ' + plays.filter((p) => p.live !== 1).map((p) => p.src).join(' '));
    return { recordings: starts.length, mic: r.log.mic.map((m) => m.kind + '@' + m.t), jugnu_clips_with_mic_open: plays.length, summary: summary(r.log) };
  },
};

const order = { CT150: 30, CT151: 93 };
module.exports = { runs, order };
