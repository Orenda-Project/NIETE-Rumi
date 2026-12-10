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

  // CT171: the Android in-app browser's rule, put on Chromium (inAppRule below): a media element plays only once a tap has
  // unlocked it (navigator.userActivation.isActive at its play()); an unlocked element keeps playing later clips with no tap.
  async CT171(page, ctx) {
    return P.withSwitches(ctx, { sa_rdf_w3_forms: true, sa_r10_bigger_audio: true }, (b) => (b.ui || {}).r10_bigger_audio === true, () =>
      L.phone(page, ctx, { mic: 'speech', gesture: true, init: inAppRule() + '\n' + P.probeInit() }, async (ph) => {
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
        const rule = await ph.page.evaluate(() => window.__inApp || null);
        const said = log.audio.filter((a) => a.ev === 'playing' && instr.some((k) => k && a.src.includes(k.split('/').pop())));
        const refused = log.audio.filter((a) => a.ev === 'refused');
        L.expect(rule && rule.on, 'the in-app rule was not on the page');
        L.expect(said.length, 'Jugnu did not say the "Which is bigger" instruction (' + instr.join(', ') + ') under the in-app rule; refused: ' + refused.map((a) => a.src.slice(-16) + '@' + a.t).join(', '));
        const lastTapBefore = Math.max(...log.taps.filter((t) => t <= said[0].t));
        const quiet = said[0].t - lastTapBefore;
        // the instruction really had no tap behind it: the activation had lapsed when it played (the rule's own record)
        const saidPlay = rule.plays.filter((x) => instr.some((k) => k && x.src.includes(k.split('/').pop())));
        if (!saidPlay.length || saidPlay.some((x) => x.active)) {
          return { blocked: 'checked: under the in-app rule Jugnu said the "Which is bigger" instruction ' + quiet + ' ms after the last tap. Not made: "no tap behind it" — the page was still inside that tap\'s activation (Chromium\'s transient activation lasts about 5 s) when the instruction played, so the rule let it through; the lane cannot hold the child\'s last answer and the next part\'s instruction more than 5 s apart', evidence: { plays: saidPlay, refused: rule.refused.length } };
        }
        const held = ev.filter((e) => e.type === 'voice_held').map((e) => e.value);
        const ruleRefused = rule.refused;
        // a clip the browser still refuses is kept as voice_held "refused" (one per refusal the page could not recover)
        const keptRefused = held.filter((h) => h && (h.kind === 'refused' || h === 'refused'));
        L.expect(ruleRefused.length > 0, 'no clip was refused under the in-app rule, so the "kept as voice_held refused" leg was not made');
        L.expect(keptRefused.length > 0, 'clips were refused (' + ruleRefused.length + ') but no voice_held "refused" is on the session: ' + JSON.stringify(held));
        return { instruction: said.map((a) => a.src), quiet_ms_after_last_tap: quiet, instruction_played_with_activation: saidPlay.map((x) => x.active),
          refused_by_rule: ruleRefused.map((x) => (x.src.startsWith('data:') ? 'silent-unlock' : x.src.slice(-16)) + '@' + x.t), voice_held: held,
          rule: 'an element plays only once a tap unlocked it (navigator.userActivation.isActive at its play()), as dashboard/tests/sa-r10-audio.service.test.js webview() models the Android in-app browser' };
      }));
  },
};

/**
 * The Android in-app browser's media rule (mediaPlaybackRequiresUserGesture), on Chromium: an element whose play() is called
 * with no transient user activation, and that no tap has unlocked before, is refused with NotAllowedError; one tap unlocks
 * it for good. Installed BEFORE the probe, so the probe logs these refusals like the browser's own. Its record: window.__inApp.
 */
function inAppRule() {
  return `(() => {
  const rec = window.__inApp = { on: true, plays: [], refused: [] };
  const unlocked = new WeakSet();
  const now = () => Math.round(performance.now());
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    const active = !!(navigator.userActivation && navigator.userActivation.isActive);
    const src = String(this.src || '').replace(location.origin, '');
    if (!unlocked.has(this)) {
      if (!active) {
        rec.refused.push({ t: now(), src });
        return Promise.reject(new DOMException('play() can only be initiated by a user gesture.', 'NotAllowedError'));
      }
      unlocked.add(this);
    }
    rec.plays.push({ t: now(), src, active });
    return play.apply(this, arguments);
  };
})();`;
}

const order = { CT172: 50, CT171: 51 };
module.exports = { runs, order, inAppRule };
