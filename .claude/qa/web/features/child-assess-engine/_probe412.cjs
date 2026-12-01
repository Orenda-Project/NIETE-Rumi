// _probe412 — helpers for page-*.cjs of bd-q8wt5e.41.2 (no runs here; the folder loader skips nothing that has none).
//
// PROBE (an init script, before the page's own code): a record of what the phone's browser did, read back with
// probeLog(page):
//   mic    every getUserMedia for audio (open, with its track ids) and every audio track's stop (close); live() = the
//          audio tracks open now. With window.__probeSynthMic (set by the opts below) the microphone is a tone made in the
//          page (an oscillator at the level window.__micLevel, 0 = silence) so a scenario can make the child speak or go
//          quiet mid-run; otherwise the browser's own fake capture device (lib.cjs' WAV) is used, untouched.
//   audio  every HTMLMediaElement play() (src, the element's own id), playing, pause, ended and error, with times
//   tts    every speechSynthesis.speak (the phone's own voice), with its text
// and the coach's pre-flight mic check stored as the coach page stores it (micRms; null: none)
'use strict';
const L = require('./lib.cjs');

function probeInit({ synthMic = false, level = 0, micRms = 0.1 } = {}) {
  return `(() => {
  // the coach's pre-flight mic check on this phone (the coach page stores it before Start: sa-mic.js sa:mic_ok / sa:mic_rms);
  // a standalone page has none, and a proctored run without it skips every recorded part as mic_unavailable
  try { if (${micRms == null ? 'false' : 'true'} && localStorage.getItem('sa:mic_ok') == null) { localStorage.setItem('sa:mic_ok', '1'); localStorage.setItem('sa:mic_rms', '${micRms}'); } } catch (e) {}
  const T0 = performance.timeOrigin;
  const log = window.__probe = { mic: [], audio: [], tts: [], taps: [] };
  const now = () => Math.round(performance.now());
  window.addEventListener('pointerdown', () => log.taps.push(now()), true);
  window.__micLevel = ${Number(level) || 0};
  const synth = ${synthMic ? 'true' : 'false'};
  let ctx = null, gain = null;
  function synthStream() {
    if (!ctx) {
      ctx = new AudioContext();
      const o = new OscillatorNode(ctx, { type: 'sawtooth', frequency: 170 });
      const lfo = new OscillatorNode(ctx, { type: 'sine', frequency: 0.7 });
      const lg = new GainNode(ctx, { gain: 40 });
      lfo.connect(lg).connect(o.frequency);
      gain = new GainNode(ctx, { gain: 0 });
      o.connect(gain);
      o.start(); lfo.start();
      setInterval(() => { if (gain) gain.gain.value = Number(window.__micLevel) || 0; if (ctx.state !== 'running') ctx.resume().catch(() => {}); }, 50);
    }
    const dest = new MediaStreamAudioDestinationNode(ctx);
    gain.connect(dest);
    return dest.stream;
  }
  const md = navigator.mediaDevices;
  if (md && md.getUserMedia) {
    const real = md.getUserMedia.bind(md);
    md.getUserMedia = async function (c) {
      const s = (synth && c && c.audio) ? synthStream() : await real(c);
      if (c && c.audio) log.mic.push({ t: now(), kind: 'open', tracks: s.getAudioTracks().map((x) => x.id), constraints: JSON.stringify(c) });
      return s;
    };
  }
  const stop = MediaStreamTrack.prototype.stop;
  MediaStreamTrack.prototype.stop = function () {
    if (this.kind === 'audio' && this.readyState === 'live') log.mic.push({ t: now(), kind: 'close', track: this.id });
    return stop.call(this);
  };
  window.__probeLive = () => {
    const open = new Set();
    for (const e of log.mic) { if (e.kind === 'open') e.tracks.forEach((x) => open.add(x)); else open.delete(e.track); }
    return open.size;
  };
  let n = 0;
  // every clip handed to an element (src set), with the element's id (given here if play() has not given one yet)
  const srcDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
  Object.defineProperty(HTMLMediaElement.prototype, 'src', { configurable: true, enumerable: srcDesc.enumerable, get() { return srcDesc.get.call(this); },
    set(v) { srcDesc.set.call(this, v); if (!this.__pid) this.__pid = ++n; log.audio.push({ t: now(), ev: 'src=', el: this.__pid, src: String(v || '').replace(location.origin, '') }); } });
  const load = HTMLMediaElement.prototype.load;
  HTMLMediaElement.prototype.load = function () { if (!this.__pid) this.__pid = ++n; log.audio.push({ t: now(), ev: 'load()', el: this.__pid, src: String(this.src || '').replace(location.origin, '') }); return load.call(this); };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    if (!this.__pid) this.__pid = ++n;
    if (!this.__heard) {
      this.__heard = true;
      const id = this.__pid;
      for (const k of ['playing', 'pause', 'ended', 'error', 'waiting', 'stalled']) this.addEventListener(k, () => log.audio.push({ t: now(), ev: k, el: id, src: String(this.currentSrc || this.src || '').replace(location.origin, ''), live: window.__probeLive() }));
    }
    log.audio.push({ t: now(), ev: 'play()', el: this.__pid, src: String(this.src || '').replace(location.origin, ''), ready: this.readyState, live: window.__probeLive() });
    const p = play.call(this);
    if (p && p.catch) p.catch((e) => log.audio.push({ t: now(), ev: 'refused', el: this.__pid, src: String(this.src || '').replace(location.origin, ''), name: e && e.name }));
    return p;
  };
  if (window.speechSynthesis) {
    const speak = window.speechSynthesis.speak.bind(window.speechSynthesis);
    window.speechSynthesis.speak = function (u) { log.tts.push({ t: now(), text: u && u.text }); return speak(u); };
  }
})();`;
}

const probeLog = (target) => target.evaluate(() => JSON.parse(JSON.stringify(window.__probe || { mic: [], audio: [], tts: [] })));
const setMic = (target, level) => target.evaluate((l) => { window.__micLevel = l; }, level);

// ── driving the child's screens through the page's own buttons ───────────────────────────────────────────────────────
// One step on the screen on show; returns what it did ('' when it waited). policy(v, ph) may act first on a running task
// (return true when it did). The defaults: the handover's Start, the welcome's Start, the sound check (a picture is
// tapped; a wrong one is retried), the warm-up bubbles, Next / Go / the task end's button when enabled, a practice
// tile (the target), a spoken practice by voice (the mic) and Next.
async function step(ph, policy) {
  const tg = ph.target || ph.page;
  const v = await ph.view();
  if (policy) { const did = await policy(v, ph); if (did) return typeof did === 'string' ? did : 'policy'; }
  const click = async (sel, what) => {
    const loc = tg.locator(sel).first();
    if (!(await loc.count())) return '';
    if (!(await loc.isVisible().catch(() => false)) || (await loc.isDisabled().catch(() => true))) return '';
    await loc.click({ timeout: 3000 }).catch(() => {});
    return what;
  };
  const any = async (sels, what) => { for (const s of sels) { const r = await click(s, what); if (r) return r; } return ''; };
  // the coach's handover (proctored): Start
  const ho = await click('.sae-handover .sae-primary', 'handover');
  if (ho) return ho;
  switch (v.phase) {
    case 'battery_intro': return click('.sae-intro .sae-primary', 'intro');
    case 'audio_check': {
      const bad = await click('.sae-check.is-bad .sae-primary', 'check-retry');
      if (bad) return bad;
      return click('.sae-check .sae-pic', 'check-pick');
    }
    case 'warmup': {
      const b = tg.locator('.sae-bubble:not(.is-popped)');
      const k = await b.count();
      for (let i = 0; i < k; i++) await b.nth(0).dispatchEvent('pointerdown').catch(() => {});
      return k ? 'warmup' : '';
    }
    case 'instruction': return any(['.sae-coach-brief .sae-primary', '.sae-instr .sae-primary', '.sae-screen .sae-foot .sae-primary'], 'instruction-next');
    case 'ready': return click('.sae-ready .sae-primary, .sae-go', 'go');
    case 'task_end': return click('.sae-screen .sae-primary', 'task-end-next');
    case 'practice': {
      const p = v.practice || {};
      if (v.task.mode === 'record') return any(['.sae-screen .sae-primary'], 'practice-spoken-next');
      if (p.role === 'example') return ''; // a tapped task's example is modelled by Jugnu on its own
      const tiles = tg.locator('.sae-screen button.sa-tile:not([disabled]), .sae-screen .sae-tile:not([disabled])');
      const k = await tiles.count();
      for (let i = 0; i < k; i++) {
        const t = tiles.nth(i);
        const txt = ((await t.getAttribute('aria-label').catch(() => null)) || (await t.innerText().catch(() => ''))).trim();
        if (String(txt) === String(p.target) || String(txt) === String(p.show)) { await t.click({ timeout: 3000 }).catch(() => {}); return 'practice-tap'; }
      }
      return any(['.sae-screen .sae-primary'], 'practice-next');
    }
    case 'oral_practice': return click('.sae-oralp .sae-primary', 'oral-practice');
    case 'keypad_warmup': return any(['.sae-screen .sae-primary', '.sae-screen .sae-done'], 'keypad-warmup');
    case 'silence_reminder': return click('.sae-silence .sae-primary', 'silence-again');
    case 'battery_end': return '';
    default: return '';
  }
}

// step until done(v) holds (polled every 300 ms); returns the trail of what was done
async function drive(ph, done, { policy, ms = 120000, what = 'the run' } = {}) {
  const trail = [];
  const end = Date.now() + ms;
  for (;;) {
    const v = await ph.view();
    if (done(v)) return trail;
    if (Date.now() > end || v.phase === 'battery_end') {
      const res = await ph.results().catch(() => []);
      throw new Error((v.phase === 'battery_end' ? 'the battery ended' : 'timed out (' + Math.round(ms / 1000) + ' s)') + ' driving to ' + what + '; phase ' + v.phase + (v.task ? ' task ' + v.task.id : '') + '; results ' + res.map((r) => r.task_id + ':' + r.stop_reason).join(' ') + '; trail ' + trail.slice(-12).join(' '));
    }
    const did = await step(ph, policy);
    if (did) trail.push(did + (v.task ? '@' + v.task.id : ''));
    await L.sleep(did ? 400 : 300);
  }
}

// lib.cjs withSwitches with room for the server's hold: an OFF lands within the 60 s hold plus the reader's 30 s cache,
// and two switches going OFF a few seconds apart can each take that long (lib's 100 s default was met on a fresh stack)
const withSwitches = (ctx, rows, until, fn, opts) => L.withSwitches(ctx, rows, until, fn, { ms: 200000, ...(opts || {}) });

module.exports = { probeInit, probeLog, setMic, step, drive, withSwitches };
