'use strict';
/**
 * Switch sa_voice_stream (app_settings, OFF by default → battery.ui.voice_stream): the "stream" voice verdict.
 *
 * WhatsApp's browser on an iPhone (user agent "… Safari/604.1 [WAiOS/x]") gives the child's page no service worker, so no
 * clip is kept on the phone, and an iPhone has no Urdu voice: SAE.prepare answered 'none' and the page refused every
 * Urdu start ("the voice is not ready"). sa-voice.js plays a clip by its URL with or without a worker, so:
 *   ON, the clips not all on the phone, the phone online and one clip that really loads (200, an audio type, some bytes,
 *   a type the phone's <audio> can play) → 'stream': the child starts and the clips play from the network.
 *   ON, offline or that clip does not load → today's verdict ('tts' when the phone has a voice, else 'none').
 *   OFF → today's verdict, nothing fetched, the same answer object.
 * device_ready (sa-page.js) carries the preparation's why (no_service_worker …) while the switch is ON.
 */
// (sandbox requires ./fixtures/binds-loopback here; staging has no such fixture yet. The one server below binds 127.0.0.1.)
const express = require('express');
const { VOICE_STREAM_KEY, withVoiceStream, createSaEngineRouter } = require('../routes/sa-engine.routes');
const MINI = require('./fixtures/sa-battery.g3-ur.mini.json');

const IPHONE_WA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_3_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.3.1 Mobile/15E148 Safari/604.1 [WAiOS/2.26.47]';

const ON = { ...MINI, ui: { voice_stream: true } };

function ls() { const m = {}; return { m, getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; }

function audioRes(o = {}) {
  const bytes = o.bytes == null ? 2048 : o.bytes;
  return {
    ok: o.status == null || o.status === 200,
    status: o.status || 200,
    headers: { get: (h) => (String(h).toLowerCase() === 'content-type' ? (o.type || 'audio/mpeg') : null) },
    arrayBuffer: async () => new ArrayBuffer(bytes),
  };
}

/**
 * The page's world on an iPhone inside WhatsApp: no navigator.serviceWorker, English phone voices only, an <audio> that
 * plays mp3. fetch answers each clip as `answer(url)` says.
 */
function iphone({ online = true, answer = () => audioRes(), voices = ['en-US', 'en-GB'] } = {}) {
  const fetched = [];
  const self = {
    navigator: { userAgent: IPHONE_WA, onLine: online, storage: { persist: async () => false } },
    speechSynthesis: { getVoices: () => voices.map((lang) => ({ lang })) },
    fetch: (u, init) => { fetched.push([u, init]); return Promise.resolve().then(() => answer(u)); },
    Audio: class { canPlayType(t) { return /^audio\/(mpeg|mp4)$/.test(t) ? 'maybe' : ''; } },
    localStorage: ls(),
  };
  let mod;
  jest.isolateModules(() => {
    global.self = self;
    mod = require('../sa/sa-offline');
  });
  delete global.self;
  return { off: mod, fetched, self };
}

describe('the switch (sa-engine.routes.js)', () => {
  test('sa_voice_stream: named; ON adds battery.ui.voice_stream and keeps the other ui flags; the input is untouched', () => {
    expect(VOICE_STREAM_KEY).toBe('sa_voice_stream');
    const plain = { battery_id: 'b', tasks: [{ id: 'ur.letters', items: [] }], ui: { voice_gate_v2: true } };
    const copy = JSON.parse(JSON.stringify(plain));
    expect(withVoiceStream(plain).ui).toEqual({ voice_gate_v2: true, voice_stream: true });
    expect(plain).toEqual(copy);
  });

  async function served(stream) {
    const fs = require('fs');
    const path = require('path');
    const on = () => true;
    const off = () => false;
    const app = express();
    app.use(createSaEngineRouter({ on, practiceAllMaths: off, passageRotation: off, voiceV2: off, voiceStream: stream, switchHold: off }));
    const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const name = fs.readdirSync(path.join(__dirname, '..', '..', 'bot', 'shared', 'data', 'child-test', 'sa')).find((n) => /^sa\.coach\.G3\.A\.ur\.json$/.test(n));
      return await (await fetch(`http://127.0.0.1:${srv.address().port}/sa/batteries/${name}`)).text();
    } finally { srv.close(); }
  }

  test('the battery route: ON the served battery says ui.voice_stream; OFF (or a failed read) exactly as before', async () => {
    const onText = await served(() => true);
    const offText = await served(() => false);
    const failed = await served(() => { throw new Error('db down'); });
    expect(JSON.parse(onText).ui.voice_stream).toBe(true);
    expect(JSON.parse(offText).ui && JSON.parse(offText).ui.voice_stream).toBeFalsy();
    expect(failed).toBe(offText);
    expect(JSON.stringify(withVoiceStream(JSON.parse(offText)))).toBe(onText);
  });
});

describe('SAE.prepare on an iPhone inside WhatsApp (no service worker, no Urdu voice)', () => {
  test('switch ON, online, a clip loads → stream; the start is not refused', async () => {
    const { off, fetched, self } = iphone();
    const r = await off.prepareSession(ON, { lang: 'ur', battery_url: '/sa/batteries/sa.coach.G3.A.ur.json', base: '/' });
    expect(r).toMatchObject({ voice: 'stream', clips_cached: 0, ready: false, why: 'no_service_worker' });
    expect(self.localStorage.m['sa:voice']).toBe('stream');
    // one probe: the opening's first clip (the first line Jugnu says), nothing else
    expect(fetched.map((f) => f[0])).toEqual([off.openingUrls(MINI, 'ur', '/')[0]]);
  });

  test('switch ON, offline → none (nothing fetched)', async () => {
    const { off, fetched } = iphone({ online: false });
    const r = await off.prepareSession(ON, { lang: 'ur', base: '/' });
    expect(r.voice).toBe('none');
    expect(fetched).toEqual([]);
  });

  test.each([
    ['a 404', () => audioRes({ status: 404 })],
    ['the portal page answering 200 (text/html)', () => audioRes({ type: 'text/html; charset=utf-8' })],
    ['an empty body', () => audioRes({ bytes: 0 })],
    ['a type the phone cannot play', () => audioRes({ type: 'audio/x-unknown' })],
    ['a network error', () => { throw new TypeError('Load failed'); }],
  ])('switch ON, online, but the probe clip fails (%s) → none', async (_n, answer) => {
    const { off, fetched } = iphone({ answer });
    const r = await off.prepareSession(ON, { lang: 'ur', base: '/' });
    expect(r.voice).toBe('none');
    expect(fetched).toHaveLength(1);
  });

  test('switch ON, a probe that never answers gives up (probe_ms) → none', async () => {
    const { off } = iphone({ answer: () => new Promise(() => {}) });
    const r = await off.prepareSession(ON, { lang: 'ur', base: '/', probe_ms: 30 });
    expect(r.voice).toBe('none');
  });

  test('switch OFF: today\'s verdict, nothing fetched, the same answer as before', async () => {
    const { off, fetched, self } = iphone();
    const r = await off.prepareSession(MINI, { lang: 'ur', base: '/' });
    expect(r.voice).toBe('none');
    expect(fetched).toEqual([]);
    expect(self.localStorage.m['sa:voice']).toBe('none');
    expect(Object.keys(r).sort()).toEqual(['battery', 'clips_cached', 'clips_total', 'held', 'persisted', 'prep_bytes', 'prep_gaveup_stage',
      'prep_missing', 'prep_ms', 'ready', 'sw', 'voice', 'why'].sort());
  });

  test('switch ON, an English battery on the iPhone (an English phone voice): stream (clips first), offline still tts', async () => {
    const en = { ...ON };
    const a = iphone();
    expect((await a.off.prepareSession(en, { lang: 'en', base: '/' })).voice).toBe('stream');
    const b = iphone({ online: false });
    expect((await b.off.prepareSession(en, { lang: 'en', base: '/' })).voice).toBe('tts');
  });

  test('switch ON, every clip on the phone → clips, no probe', async () => {
    const { off, fetched } = iphone();
    const n = off.urls(MINI, 'ur', '/').length;
    const r = await off.prepareSession(ON, { lang: 'ur', base: '/', offline: async () => ({ ready: true, battery: true, clips: n }) });
    expect(r.voice).toBe('clips');
    expect(fetched).toEqual([]);
  });

  test('switch ON, a worker that kept some clips: the probe asks for a clip NOT on the phone (it tests the network)', async () => {
    const { off, fetched } = iphone();
    const n = off.urls(MINI, 'ur', '/').length;
    const seen = [];
    const missing = off.urls(MINI, 'ur', '/')[5];
    const r = await off.prepareSession(ON, { lang: 'ur', base: '/', offline: async (o) => { seen.push(o); return { ready: true, battery: true, clips: n - 1, missing_url: missing }; } });
    expect(seen[0].stream).toBe(true);
    expect(r.voice).toBe('stream');
    expect(fetched.map((f) => f[0])).toEqual([missing]);
  });
});

describe('device_ready (sa-page.js voiceGate)', () => {
  const page = require('../sa/sa-page');
  function fakeEngine() {
    const calls = { refuse: [], logs: [] };
    return { calls, session_id: 's-1', runner: { log: (type, x) => calls.logs.push([type, x && x.value]) }, view: { refuse: (k) => calls.refuse.push(k) } };
  }
  const flush = () => new Promise((r) => setTimeout(r, 5));
  const win = { location: { origin: 'https://p.test' }, parent: { postMessage: () => {} } };

  test('ON: a stream verdict starts the child (no refusal) and device_ready says stream and why', async () => {
    const e = fakeEngine();
    page.voiceGate(e, Promise.resolve({ voice: 'stream', ready: false, why: 'no_service_worker', clips_total: 59, clips_cached: 0 }), { win, embed: true, battery: { tasks: [], ui: { voice_stream: true } } });
    await flush();
    expect(e.calls.refuse).toEqual([]);
    const ready = e.calls.logs.find((l) => l[0] === 'device_ready')[1];
    expect(ready).toMatchObject({ voice: 'stream', why: 'no_service_worker' });
    expect(e.calls.logs.map((l) => l[0])).toEqual(['device_ready']);
  });

  test('ON: a none verdict still refuses, and its device_ready says why', async () => {
    const e = fakeEngine();
    page.voiceGate(e, Promise.resolve({ voice: 'none', ready: false, why: 'no_service_worker' }), { win, embed: true, battery: { tasks: [], ui: { voice_stream: true } } });
    await flush();
    expect(e.calls.refuse).toEqual(['voice']);
    expect(e.calls.logs.find((l) => l[0] === 'device_ready')[1].why).toBe('no_service_worker');
  });

  test('OFF: device_ready as before (no why key)', async () => {
    const e = fakeEngine();
    page.voiceGate(e, Promise.resolve({ voice: 'none', ready: false, why: 'no_service_worker' }), { win, embed: true, battery: { tasks: [] } });
    await flush();
    expect('why' in e.calls.logs.find((l) => l[0] === 'device_ready')[1]).toBe(false);
  });

  test('ON: a long why never pushes device_ready over the server\'s 300 characters', async () => {
    const e = fakeEngine();
    const why = `Failed to register a ServiceWorker for scope ('https://p.test/sa/') with script ('https://p.test/sa/sw.js'): ${'x'.repeat(200)}`;
    page.voiceGate(e, Promise.resolve({ voice: 'stream', ready: false, why, sw: 'sa-55', clips_total: 120, clips_cached: 0, prep_ms: 1500, prep_missing: 120 }), { win, embed: true, battery: { tasks: [], ui: { voice_stream: true } } });
    await flush();
    const v = e.calls.logs.find((l) => l[0] === 'device_ready')[1];
    expect(JSON.stringify(v).length).toBeLessThanOrEqual(300);
    expect(typeof v.why).toBe('string');
  });
});
