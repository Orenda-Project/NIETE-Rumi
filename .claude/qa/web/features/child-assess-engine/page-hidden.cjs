// page-hidden — the child's page hidden mid-instruction and shown again (bd-q8wt5e.41.2): CT107.
// Hidden for real: another tab of the same browser is brought to the front (the child's page gets a real
// visibilitychange to hidden), then the child's tab is brought back. The probe (_probe412.cjs) records Jugnu's clips
// and every speechSynthesis.speak (the phone's own voice).
'use strict';
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');

const vis = (pg) => pg.evaluate(() => document.visibilityState);

async function hideFor(ph, ms) {
  const other = await ph.context.newPage();
  await other.goto('about:blank');
  await other.bringToFront();
  let hidden = false;
  for (let i = 0; i < 20 && !hidden; i++) { hidden = (await vis(ph.page)) === 'hidden'; if (!hidden) await L.sleep(100); }
  await L.sleep(ms);
  await ph.page.bringToFront();
  await other.close();
  let back = false;
  for (let i = 0; i < 20 && !back; i++) { back = (await vis(ph.page)) === 'visible'; if (!back) await L.sleep(100); }
  return { hidden, back };
}

const instrSrc = (b, id) => { const t = (b.tasks || []).find((x) => x.id === id); const s = (t && t.script) || {}; return [s.intro, s.instruction].filter(Boolean).map((l) => l.audio).filter(Boolean); };

const runs = {
  async CT107(page, ctx) {
    return P.withSwitches(ctx, { sa_rdf_w3_forms: true }, (b) => Array.isArray(b.rdf_auto), () => ct107(page, ctx));
  },
};

async function ct107(page, ctx) {
  {
    const ID = 'ur.letter_names5';
    // (1) the clip plays on: hidden while Jugnu says the instruction, shown again; the line ends and Next works
    const one = await L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
      await ph.open({ block: 'rdf_auto', only: [ID] });
      await P.drive(ph, (v) => v.phase === 'instruction', { what: 'the instruction', ms: 90000 });
      // Jugnu's instruction clip is playing
      let cur = null;
      for (const end = Date.now() + 20000; !cur && Date.now() < end; await L.sleep(200)) {
        const log = await P.probeLog(ph.page);
        const p = log.audio.filter((a) => a.ev === 'playing').pop();
        if (p && !log.audio.some((a) => a.el === p.el && a.t > p.t && (a.ev === 'ended' || a.ev === 'pause'))) cur = p;
      }
      L.expect(cur, 'no instruction clip playing on the instruction screen');
      const hid = await hideFor(ph, 3000);
      // headless Chromium keeps every tab 'visible' (another tab brought to the front, the window minimized over CDP
      // Browser.setWindowBounds, Page.setWebLifecycleState frozen/active: none fires a visibilitychange; tried on
      // chrome-headless-shell and channel chromium, 2026-11-30). Only a headed run (ctx.headed) can hide the page.
      if (!hid.hidden) return { notHidden: true, clip: cur.src };
      L.expect(hid.back, 'the page did not come back to visible: ' + JSON.stringify(hid));
      // the same line plays to its end in Jugnu's clip, then Next works
      let ended = null;
      for (const end = Date.now() + 60000; !ended && Date.now() < end; await L.sleep(300)) ended = (await P.probeLog(ph.page)).audio.find((a) => a.el === cur.el && a.ev === 'ended') || null;
      L.expect(ended, 'the instruction clip ' + cur.src + ' never ended after the page came back');
      const next = ph.page.locator('.sae-instr .sae-primary').first();
      for (const end = Date.now() + 15000; Date.now() < end && (await next.isDisabled().catch(() => true)); ) await L.sleep(200);
      await next.click({ timeout: 5000 });
      await ph.until((v) => v.phase !== 'instruction', 'Next to leave the instruction', 10000);
      const log = await P.probeLog(ph.page);
      const ev = await ph.events();
      return { clip: cur.src, hidden: hid, ended_ms_after_play: ended.t - cur.t, tts: log.tts, held: ev.filter((e) => e.type === 'voice_held').map((e) => e.value), vis: ev.filter((e) => e.type === 'visibility_lost').length, phase: (await ph.view()).phase };
    });
    if (one.notHidden) {
      return { blocked: 'checked: the instruction screen of ur.letter_names5 (RDF auto) with Jugnu\'s clip ' + one.clip + ' playing. Not driven: '
        + 'hiding the page, because headless Chromium never makes a tab hidden (another tab brought to the front, the window minimized '
        + 'over CDP Browser.setWindowBounds and Page.setWebLifecycleState frozen/active were each tried: document.visibilityState stays "visible" '
        + 'and no visibilitychange fires), and a dispatched visibilitychange is not a real one. The driver hides it for real when the lane runs headed '
        + '(--headed); covered at unit level by dashboard/tests/sa-voice-tabswitch.service.test.js' };
    }
    L.expect(!one.tts.length, 'the phone\'s own voice spoke: ' + JSON.stringify(one.tts).slice(0, 300));
    L.expect(one.vis >= 1, 'the run logged no visibility_lost: the hide did not reach the page');

    // (2) the clip will not play again: the instruction clip's request is held while the page is hidden and then fails,
    // and fails again when the page is back. The words stay on screen and Next works within a few seconds.
    const two = await L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
      let srcs = [];
      let release = null;
      const held = new Promise((r) => { release = r; });
      let hits = 0;
      await ph.context.route('**/sa/**/*.mp3', async (route) => {
        const u = new URL(route.request().url()).pathname.replace(/^\//, '');
        if (!srcs.includes(u)) return route.continue();
        hits++;
        if (hits === 1) await held;
        return route.abort('failed');
      });
      await ph.open({ block: 'rdf_auto', only: [ID], reshape: (b) => { srcs = instrSrc(b, ID); return b; } });
      L.expect(srcs.length, 'the served task has no instruction clip');
      // the instruction screen: its clip's first request is held (Jugnu has not started); hide the page, then fail it
      for (const end = Date.now() + 90000; ; ) {
        const v = await ph.view();
        if (v.phase === 'instruction' && hits >= 1) break;
        if (Date.now() > end) throw new Error('never reached the instruction with its clip asked for (hits ' + hits + ', phase ' + v.phase + ')');
        if (v.phase !== 'instruction') await P.step(ph);
        await L.sleep(300);
      }
      const other = await ph.context.newPage();
      await other.bringToFront();
      for (let i = 0; i < 20 && (await vis(ph.page)) !== 'hidden'; i++) await L.sleep(100);
      const wasHidden = (await vis(ph.page)) === 'hidden';
      release();
      await L.sleep(2500);
      await ph.page.bringToFront();
      await other.close();
      const backAt = Date.now();
      const next = ph.page.locator('.sae-instr .sae-primary').first();
      let enabledAfter = null;
      for (const end = Date.now() + 20000; Date.now() < end; await L.sleep(200)) if (!(await next.isDisabled().catch(() => true))) { enabledAfter = Date.now() - backAt; break; }
      const words = await ph.page.locator('.sae-instr .sae-say').innerText().catch(() => '');
      L.expect(enabledAfter != null, 'Next never worked within 20 s of the page coming back with a clip that will not play');
      await next.click();
      await ph.until((v) => v.phase !== 'instruction', 'Next to leave the instruction', 10000);
      const log = await P.probeLog(ph.page);
      const ev = await ph.events();
      return { was_hidden: wasHidden, next_after_ms: enabledAfter, words_on_screen: words.slice(0, 80), clip_requests: hits, tts: log.tts, held: ev.filter((e) => e.type === 'voice_held').map((e) => e.value) };
    });
    L.expect(two.was_hidden, 'the page was not hidden in the second run');
    L.expect(two.words_on_screen.trim().length > 5, 'the instruction words are not on screen');
    L.expect(two.next_after_ms <= 12000, 'Next took ' + two.next_after_ms + ' ms after the page came back (want a few seconds)');
    L.expect(!two.tts.length, 'the phone\'s own voice spoke the line that would not play: ' + JSON.stringify(two.tts).slice(0, 300));
    return { plays_on: one, will_not_play: two };
  }
}

const order = { CT107: 40 };
module.exports = { runs, order };
