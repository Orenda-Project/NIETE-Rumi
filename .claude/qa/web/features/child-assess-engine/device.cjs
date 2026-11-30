// device — the phone's readiness and its network on the child's page (CT120). lib.cjs opens the page.
'use strict';
const L = require('./lib.cjs');

const runs = {
  // device_ready (and any voice_not_ready / voice_retry) are kept on the session's events with their values; the
  // browser's own offline / online are not (device.offline already says it). Driven through the coach page, so the
  // phone's sync reaches the server and "kept" is read from child_test_sessions.device.events.
  async CT120(page, ctx) {
    return L.phone(page, ctx, {}, async (ph) => {
      await ph.viaCoach();
      let ready = null;
      for (const end = Date.now() + 60000; !ready && Date.now() < end; await L.sleep(1000)) {
        ready = (await ph.events()).concat(await ph.serverEvents()).find((e) => e.type === 'device_ready') || null;
      }
      L.expect(ready, 'no device_ready on the phone or the session 60 s after Start');
      const val = ready.data || ready.value || {};
      for (const k of ['ready', 'voice', 'clips_total', 'clips_cached', 'persisted']) {
        L.expect(k in val, 'device_ready carries no ' + k + ': ' + JSON.stringify(ready).slice(0, 300));
      }
      // the network drops and comes back (the phone logs offline / online), then the sync sends the batch: the server
      // keeps device_ready with its values and never the browser's offline / online
      await ph.context.setOffline(true); await L.sleep(1500); await ph.context.setOffline(false);
      const onPhone = (await ph.events()).map((e) => e.type);
      let kept = [];
      for (const end = Date.now() + 60000; Date.now() < end; await L.sleep(2000)) {
        kept = await ph.serverEvents();
        if (kept.some((e) => e.type === 'device_ready') && !(await ph.events()).length) break;
      }
      const sr = kept.find((e) => e.type === 'device_ready');
      L.expect(sr, 'the server kept no device_ready for session ' + ph.session + '; kept: ' + kept.map((e) => e.type).join(' '));
      L.expect(JSON.stringify(sr.data || sr.value || {}) === JSON.stringify(val), 'the kept device_ready differs from the phone\'s: ' + JSON.stringify(sr.data || sr.value) + ' vs ' + JSON.stringify(val));
      const left = await ph.events();
      L.expect(!left.length, left.length + ' event(s) still unsent on the phone a minute after the network came back: ' + left.map((e) => e.type).join(' '));
      const net = kept.filter((e) => e.type === 'offline' || e.type === 'online');
      L.expect(!net.length, 'the server kept the browser\'s ' + net.map((e) => e.type).join(', ') + ' on the session');
      const voice = kept.filter((e) => /^voice_(not_ready|retry)$/.test(e.type)).map((e) => ({ type: e.type, value: e.data || e.value }));
      return { session: ph.session, device_ready: sr.data || sr.value, voice_events: voice, logged_on_phone: onPhone.filter((t) => /offline|online/.test(t)), kept: kept.map((e) => e.type) };
    });
  },
};

module.exports = { runs };
