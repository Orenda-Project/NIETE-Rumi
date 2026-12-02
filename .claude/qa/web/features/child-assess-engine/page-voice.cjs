// page-voice — Jugnu's own elements and warmed clips on the child's page (bd-q8wt5e.41.2): CT171 CT172 (round 10).
// The probe (_probe412.cjs) records every play() with the element's own id and its readyState, and its playing / ended.
'use strict';
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');

const audioOf = (b, id) => { const t = b.tasks.find((x) => x.id === id); return t; };
const key = (a) => (a && typeof a === 'object' ? (a.audio || '') : String(a || '')).replace(/^\//, '');

const runs = {
  // CT172: the practice answer ("17") is loaded before "The answer is:" ends and starts as it ends
  async CT172(page, ctx) {
    return P.withSwitches(ctx, { sa_rdf_w3_forms: true, sa_r10_practice_gap: true }, (b) => (b.ui || {}).r10_practice_gap === true, () =>
      L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
        let model = null;
        await ph.open({ block: 'rdf_auto', only: ['ma.add2i'], reshape: (b) => { const t = audioOf(b, 'ma.add2i'); model = t.practice[0].model; return b; } });
        L.expect(Array.isArray(model) && model.length === 2, 'ma.add2i\'s practice models no "The answer is:" then the answer');
        const [lead, ans] = model.map(key);
        const done = (v) => v.phase === 'ready' || v.phase === 'running';
        const trail = await P.drive(ph, done, { what: 'the end of the add2i practice', ms: 150000 });
        await L.sleep(1500);
        const log = await P.probeLog(ph.page);
        const ok = (src, k) => src.replace(/^\//, '').endsWith(k.replace(/^sa\/v\d\//, '').replace(/^/, '')) || src.includes(k.split('/').pop());
        const leadPlay = log.audio.filter((a) => a.ev === 'playing' && ok(a.src, lead)).pop();
        L.expect(leadPlay, '"The answer is:" (' + lead + ') never played; trail ' + trail.join(' '));
        const leadEnd = log.audio.find((a) => a.el === leadPlay.el && a.t >= leadPlay.t && a.ev === 'ended');
        const ansCall = log.audio.find((a) => a.ev === 'play()' && ok(a.src, ans) && a.t >= leadPlay.t);
        const ansPlay = ansCall && log.audio.find((a) => a.el === ansCall.el && a.ev === 'playing' && a.t >= ansCall.t);
        L.expect(leadEnd && ansCall && ansPlay, 'the answer ' + ans + ' did not follow "The answer is:": ' + JSON.stringify({ leadEnd, ansCall, ansPlay }));
        // loaded before: the answer's element was given its clip before "The answer is:" ended, and could play through
        // loaded before: the answer's clip was handed to its element (src set, loading) before "The answer is:" ended
        const handed = log.audio.filter((a) => a.el === ansCall.el && (a.ev === 'src=' || a.ev === 'load()') && ok(a.src, ans) && a.t < leadEnd.t);
        const loaded = handed.length > 0;
        const warmedEarlier = log.audio.some((a) => a.el === ansCall.el && a.t < leadEnd.t);
        const gap = ansPlay.t - leadEnd.t;
        const hist = log.audio.filter((a) => a.el === ansCall.el).map((a) => a.t + ' ' + a.ev + ' ' + a.src.slice(-18) + (a.ready != null ? ' rs' + a.ready : ''));
        L.expect(loaded, 'the answer clip was not handed to its element before "The answer is:" ended (readyState at play ' + ansCall.ready + '); "The answer is:" ended at ' + leadEnd.t + '; the answer element: ' + hist.join(' | '));
        L.expect(gap <= 150, 'the answer started ' + gap + ' ms after "The answer is:" ended');
        return { lead, answer: ans, answer_loaded_ms_before_lead_ended: leadEnd.t - handed[0].t, answer_ready_state_at_play: ansCall.ready, gap_ms: gap, element_reused: warmedEarlier, note: 'headless Chromium, muted output: the gap is the page\'s clock between the ended and playing events, not what the ear hears' };
      }));
  },

  // CT171: an in-app browser's rule is not Chromium's; what Chromium can show is driven
  async CT171(page, ctx) {
    return P.withSwitches(ctx, { sa_rdf_w3_forms: true, sa_r10_bigger_audio: true }, (b) => (b.ui || {}).r10_bigger_audio === true, () =>
      L.phone(page, ctx, { mic: 'speech', gesture: true, init: P.probeInit() }, async (ph) => {
        let instr = [];
        await ph.open({ block: 'rdf_auto', only: ['ma.missing4', 'ma.discrimination2'], reshape: (b) => { const t = audioOf(b, 'ma.discrimination2'); instr = [t.script && t.script.intro, t.instruction].filter(Boolean).map(key); return b; } });
        // the child taps through the first part; its last answer ends it and the screen moves on by itself
        const policy = async (v) => {
          if (v.phase === 'running' && v.task.id === 'ma.missing4') {
            const t = ph.page.locator('.sae-screen button.sa-tile:not([disabled])').first();
            if (await t.isVisible().catch(() => false)) { await t.click().catch(() => {}); return 'tap'; }
          }
          return false;
        };
        await P.drive(ph, (v) => v.task && v.task.id === 'ma.discrimination2' && v.phase === 'instruction', { policy, what: 'Which is bigger\'s instruction', ms: 180000 });
        await L.sleep(8000);
        const log = await P.probeLog(ph.page);
        const ev = await ph.events();
        const said = log.audio.filter((a) => a.ev === 'playing' && instr.some((k) => k && a.src.includes(k.split('/').pop())));
        const refused = log.audio.filter((a) => a.ev === 'refused');
        L.expect(said.length, 'Jugnu did not say the "Which is bigger" instruction (' + instr.join(', ') + ')');
        const held = ev.filter((e) => e.type === 'voice_held').map((e) => e.value);
        const firstTap = log.taps[0];
        const refusedAfterTap = refused.filter((a) => firstTap != null && a.t > firstTap);
        const lastTapBefore = Math.max(...log.taps.filter((t) => t <= said[0].t));
        const quiet = said[0].t - lastTapBefore;
        return { blocked: 'checked: with sa_r10_bigger_audio on and a gesture-required browser, the first part (missing number) was tapped through, its end moved the screen on by itself, and Jugnu said the "Which is bigger" instruction ' + quiet + ' ms after the last tap (' + said.map((a) => a.src).join(', ') + ' played). Plays the browser refused: ' + refused.length + ' (' + refused.map((a) => (a.src.startsWith('data:') ? 'silent-unlock' : a.src.slice(-16)) + '@' + a.t + (firstTap != null && a.t > firstTap ? ' after-first-tap' : ' before-any-tap')).join(', ') + '; first tap @' + firstTap + '); kept as voice_held: ' + JSON.stringify(held) + '. Not driven: the Android in-app browser\'s rule (a NEW media element plays only inside a tap) and so a clip it still refuses kept as voice_held "refused", because Chromium\'s user-gesture-required policy is the page\'s sticky activation, not a rule per element: after the child\'s first tap a new element may play with no tap behind it, so the in-app browser\'s refusal of the instruction (the case the switch fixes) cannot be made here; modelled in dashboard/tests/sa-r10-audio.service.test.js' };
      }));
  },
};

const order = { CT172: 50, CT171: 51 };
module.exports = { runs, order };
