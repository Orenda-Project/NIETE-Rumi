// page-r7b-screens — round 7b, the child's screens (bd-kbo9h0.31.25; moved here from child-test.feature, ids unchanged):
// CT103 (say then Next / Done), CT104 (the story's down arrow), CT105 (type then the tick), CT106 (T is "ta"),
// CT108 (Back on the item screens), CT110 (Next waits for Jugnu). The page is opened standalone (lib.cjs phone/open),
// cut to the part under test; the probe (_probe412.cjs) records every clip the page plays. A line Jugnu "says" is a
// clip of the served battery's own line (lines.<key>.audio) seen playing on the page; "shows" is its text on the screen.
'use strict';
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');
const S = require('./page-story.cjs');

const base = (k) => String(k || '').split('/').pop();
// clips played (play() calls) whose file is key's, in order, with their times
async function plays(ph, key) { const b = base(key); return (await P.probeLog(ph.target || ph.page)).audio.filter((a) => a.ev === 'play()' && base(a.src) === b); }
async function ended(ph, key) { const b = base(key); return (await P.probeLog(ph.target || ph.page)).audio.filter((a) => a.ev === 'ended' && base(a.src) === b); }
async function heard(ph, key, what, ms = 20000) {
  for (const end = Date.now() + ms; Date.now() < end; await L.sleep(250)) { const p = await plays(ph, key); if (p.length) return p[0]; }
  throw new Error(what + ': the page never played ' + base(key) + ' in ' + Math.round(ms / 1000) + ' s');
}
const txt = (ph, sel) => (ph.target || ph.page).locator(sel).first().innerText({ timeout: 5000 }).catch(() => null);
const norm = (s) => String(s || '').replace(/[\s⁦-⁩‎‏]+/g, ' ').trim();
const toInstruction = (ph, id, opts) => P.drive(ph, (v) => v.phase === 'instruction' && v.task && v.task.id === id, { what: 'the instruction of ' + id, ms: 120000, ...(opts || {}) });

// the instruction screen of task id: its instruction text, the round-7b line under it, and the clips played up to now
async function instructionOf(ph, id) {
  await toInstruction(ph, id);
  const instr = norm(await txt(ph, '.sae-instr .sae-say'));
  const hint = norm(await txt(ph, '.sae-instr .sae-r7-hint'));
  const order = await (ph.target || ph.page).evaluate(() => {
    const a = document.querySelector('.sae-instr .sae-say'), b = document.querySelector('.sae-instr .sae-r7-hint');
    return a && b ? !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) : null;
  });
  return { instr, hint, hintAfterInstruction: order };
}

// CT108: a one-at-a-time part, Next on each card (lib's step presses it)
const cardIndex = (v) => (v.cell_index != null ? v.cell_index : null);

const runs = {
  // ── CT106: the English letter sound of T ───────────────────────────────────────────────────────────────────────
  async CT106(page, ctx) {
    const TA = 'd8be0cdacead.mp3'; // sa-r7a-content.js keyOf('en', 'ta'): the clip recorded for the text "ta"
    const crypto = require('crypto');
    L.expect(crypto.createHash('sha1').update('en|ta').digest('hex').slice(0, 12) + '.mp3' === TA, 'the "ta" clip key is not sha1(en|ta)');
    return P.withSwitches(ctx, { sa_t_sound_ta: true }, (b) => (b.ui || {}).t_sound_ta === true, async () => {
      const out = {};
      for (const lang of ['en', 'ur']) {
        out[lang] = await L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
          await ph.open({ lang, block: 'full', only: ['en.letter_sounds'] });
          const t = ph.served.tasks[0];
          const ts = t.items.filter((it) => String(it.target).toLowerCase() === 't');
          L.expect(ts.length > 0, 'the served English letter sounds (' + lang + ' page) ask no T');
          L.expect(ts.every((it) => it.say === 'ta' && base(it.prompt_audio) === TA), lang + ' page: T is served as ' + JSON.stringify(ts.map((it) => [it.say, base(it.prompt_audio)])));
          L.expect(!JSON.stringify(t).includes('"tuh"') && !JSON.stringify(t).includes('a6fe1df9b4aa'), lang + ' page: the letter sounds still carry "tuh"');
          // the child taps the letter Jugnu says on each item until T is asked; T's sound must be the "ta" clip
          const firstT = t.items.findIndex((it) => String(it.target).toLowerCase() === 't');
          await P.drive(ph, (v) => v.phase === 'running' && v.task.id === 'en.letter_sounds', { what: 'the letter sounds', ms: 120000 });
          let at = null;
          for (let guard = 0; guard < firstT + 3; guard++) {
            const v = await ph.view();
            if (v.phase !== 'running') break;
            if (v.item_index === firstT) { at = v.item; break; }
            await ph.page.locator('.sae-screen button.sa-tile').filter({ hasText: new RegExp('^\\s*' + v.item.target + '\\s*$') }).first().click({ timeout: 5000 });
            await ph.until((x) => x.phase !== 'running' || x.item_index !== v.item_index, 'the next item', 15000);
          }
          L.expect(at && String(at.target).toLowerCase() === 't', 'T was never asked on the ' + lang + ' page (item ' + firstT + ')');
          const p = await heard(ph, TA, lang + ' page, item ' + at.id);
          return { item: at.id, say: at.say, clip: base(p.src) };
        });
      }
      return out;
    });
  },

  // ── CT105: the typed missing number ─────────────────────────────────────────────────────────────────────────────
  async CT105(page, ctx) {
    return P.withSwitches(ctx, { sa_tick_prompt: true }, (b) => (b.ui || {}).tick_prompt === true && b.lines && b.lines.r7_type_tick, async () => {
      const out = {};
      for (const [grade, lang] of [['G4', 'ur'], ['G5', 'en']]) {
        out[grade + '.' + lang] = await L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
          await ph.open({ lang, form: 'sa.coach.' + grade + '.A.' + lang, block: 'rdf_auto', only: ['ma.missing4'] });
          const t = ph.served.tasks[0];
          L.expect(t.kind === 'keypad', grade + ': the missing number is ' + t.kind + ', not typed');
          const line = ph.served.lines.r7_type_tick;
          const s = await instructionOf(ph, 'ma.missing4');
          // shown: the line, then the tick itself (sa-ui.js hintEl: ' ✓' after a typed number's line) — the spec's "… press the tick ✓"
          L.expect(s.hint === norm(line.text + ' ✓'), grade + ' ' + lang + ': the instruction shows ' + JSON.stringify(s.hint) + ', not ' + JSON.stringify(line.text + ' ✓'));
          L.expect(s.hintAfterInstruction === true, grade + ': the tick line is not after the instruction');
          const intro = await heard(ph, line.audio, grade + ' ' + lang + ' the tick line', 30000);
          return { shown: s.hint, said: base(intro.src), want: line.text };
        });
      }
      return out;
    });
  },

  // ── CT104: the story's down arrow ───────────────────────────────────────────────────────────────────────────────
  async CT104(page, ctx) {
    return P.withSwitches(ctx, { sa_story_scroll: true }, (b) => (b.ui || {}).story_scroll === true && b.lines && b.lines.r7_scroll, () =>
      L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
        await ph.open({ lang: 'ur', block: 'rdf_auto', only: ['ur.story_w3'] });
        const line = ph.served.lines.r7_scroll;
        const s = await instructionOf(ph, 'ur.story_w3');
        L.expect(s.hint === norm(line.text), 'the story\'s instruction shows ' + JSON.stringify(s.hint) + ', not ' + JSON.stringify(line.text));
        await heard(ph, line.audio, 'the scroll line', 30000);
        await P.drive(ph, (v) => v.phase === 'running' && v.task.id === 'ur.story_w3', { what: 'the story', ms: 60000 });
        await L.sleep(1500);
        // the story is longer than the phone's screen: the arrow shows; scrolled to its end it goes
        const st = () => ph.page.evaluate(() => {
          const m = document.querySelector('.sae-more');
          const box = document.querySelector('.sae-passage.is-snap');
          const body = document.querySelector('.sae-run-rec .sae-body');
          const sc = box || (body && body.scrollHeight > body.clientHeight + 4 ? body : document.scrollingElement);
          return { arrow: !!m, shown: !!m && !m.hidden, more: sc ? sc.scrollHeight - sc.clientHeight - sc.scrollTop : null, longer: sc ? sc.scrollHeight > sc.clientHeight + 8 : null, snap: !!box };
        });
        const before = await st();
        L.expect(before.longer, 'the story fits the 360x640 screen, so there is nothing below: ' + JSON.stringify(before));
        L.expect(before.arrow && before.shown, 'no arrow under the story while more is below: ' + JSON.stringify(before));
        // the child slides the story up to its end (the arrow's own taps, then the page's scroll at the end)
        for (let i = 0; i < 20 && (await st()).shown; i++) {
          await ph.page.locator('.sae-more').click({ timeout: 2000 }).catch(() => {});
          await L.sleep(600);
        }
        await ph.page.evaluate(() => { const box = document.querySelector('.sae-passage.is-snap'); const sc = box || document.scrollingElement; sc.scrollTop = sc.scrollHeight; window.dispatchEvent(new Event('scroll')); });
        await L.sleep(800);
        const after = await st();
        L.expect(!after.shown, 'the arrow is still shown at the end of the story: ' + JSON.stringify(after));
        return { instruction_line: s.hint, before, after };
      }));
  },

  // ── CT103: say it, then press Next (or Done) ────────────────────────────────────────────────────────────────────
  // The scenario is round 7b's: sa_say_then_next on. Two later switches change these words on purpose and are set OFF
  // here so the line is the one this scenario names: sa_r10_hint_once (the hint is then shown, not said a second time)
  // and sa_r8_comp_wait_next (a story question's button reads Next, and its hint names Next). sa_r28_mcq is off so the
  // story questions are spoken (the round-28 MCQ is tapped).
  async CT103(page, ctx) {
    const rows = { sa_say_then_next: true, sa_r10_hint_once: false, sa_r8_comp_wait_next: false, sa_r28_mcq: false };
    const until = (b) => { const u = b.ui || {}; return u.say_then_next === true && !u.r10_hint_once && !u.r8_comp_wait_next && !u.r28_mcq && b.lines && b.lines.r7_say_next && b.lines.r7_say_done; };
    return P.withSwitches(ctx, rows, until, async () => {
      const out = {};
      const problems = [];
      for (const lang of ['en', 'ur']) {
        // a part read one at a time
        out[lang] = await L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
          await ph.open({ lang, block: 'rdf_auto', only: [lang + '.letter_names5'] });
          const next = ph.served.lines.r7_say_next;
          const s = await instructionOf(ph, lang + '.letter_names5');
          L.expect(s.hint === norm(next.text), lang + ': the one-at-a-time part shows ' + JSON.stringify(s.hint) + ', not ' + JSON.stringify(next.text));
          L.expect(s.hintAfterInstruction === true, lang + ': the line is not after the part\'s own instruction');
          const said = await heard(ph, next.audio, lang + ' say-then-Next', 30000);
          // after its own instruction: the line's clip plays after the instruction's first clip
          const log = (await P.probeLog(ph.page)).audio.filter((a) => a.ev === 'play()');
          const firstClip = log[0];
          L.expect(firstClip && said.t >= firstClip.t && base(firstClip.src) !== base(next.audio), lang + ': the line was said before the instruction');
          // while the child answers: the words under the card
          await P.drive(ph, (v) => v.phase === 'running' && v.cell != null, { what: 'the first card', ms: 90000 });
          const under = norm(await txt(ph, '.sae-run-cell .sae-r7-hint'));
          if (under !== norm(next.text)) problems.push(lang + ' one-at-a-time card: under the card the page shows ' + JSON.stringify(under) + ', not the same words ' + JSON.stringify(next.text));
          return { instruction: s.hint, said: base(said.src), under_card: under };
        });
        // the story questions
        out[lang + '.questions'] = await L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
          await ph.open({ lang, block: 'rdf_auto', only: [lang + '.story_w3', lang + '.story_comp_w3'] });
          const done = ph.served.lines.r7_say_done;
          const pol = S.storyPolicy(ph);
          await P.drive(ph, (v) => v.phase === 'instruction' && v.task.id === lang + '.story_comp_w3', { policy: pol, what: 'the story questions\' instruction', ms: 180000 });
          const hint = norm(await txt(ph, '.sae-instr .sae-r7-hint'));
          L.expect(hint === norm(done.text), lang + ': the story questions show ' + JSON.stringify(hint) + ', not ' + JSON.stringify(done.text));
          const said = await heard(ph, done.audio, lang + ' say-then-Done', 30000);
          await P.drive(ph, (v) => v.phase === 'running' && v.task.id === lang + '.story_comp_w3', { policy: pol, what: 'the first story question', ms: 60000 });
          const under = norm(await txt(ph, '.sae-run-oral .sae-r7-hint'));
          L.expect(under === norm(done.text), lang + ': under the story question the page shows ' + JSON.stringify(under) + ', not ' + JSON.stringify(done.text));
          return { instruction: hint, said: base(said.src), under_question: under };
        });
      }
      if (problems.length) {
        const e = new Error('the words under a one-at-a-time card are not the instruction\'s: ' + problems.join(' · ')
          + ' — the engine shows a short chip there on purpose (dashboard/sa/sa-ui.js sRunCell: "the whole line is in the instruction"), so the spec and the page disagree on "the same words stay under the item"');
        e.evidence = out;
        throw e;
      }
      return out;
    });
  },

  // ── CT108: Back on the item screens ─────────────────────────────────────────────────────────────────────────────
  async CT108(page, ctx) {
    return P.withSwitches(ctx, { sa_back_button: true }, (b) => (b.ui || {}).back_button === true, async () => {
      const auto = await L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
        await ph.open({ lang: 'ur', block: 'rdf_auto', only: ['ur.letter_names5', 'ur.words4', 'ur.story_w3'] });
        await P.drive(ph, (v) => v.phase === 'running' && v.task.id === 'ur.letter_names5' && v.cell != null, { what: 'the first letter', ms: 120000 });
        const backOn = () => ph.page.locator('.sae-back-item:visible').count();
        L.expect((await backOn()) === 0, 'Back is shown on the first letter');
        await L.sleep(1200);
        await ph.page.locator('.sae-run-cell .sa-next').first().click();
        const v2 = await ph.until((v) => cardIndex(v) === 1, 'the second letter', 10000);
        const clock2 = v2.time_left_ms;
        L.expect((await backOn()) === 1, 'no Back on the second letter');
        await L.sleep(1500);
        await ph.page.locator('.sae-back-item').first().click();
        const v1 = await ph.until((v) => cardIndex(v) === 0, 'the letter before', 5000);
        L.expect(v1.task.id === 'ur.letter_names5', 'Back left the part: ' + v1.task.id);
        await L.sleep(1500);
        const v1b = await ph.view();
        L.expect(v1b.time_left_ms < clock2 - 2500, 'the part\'s clock did not keep running across Back: ' + clock2 + ' ms then ' + v1b.time_left_ms + ' ms');
        // the new pass of the first letter, then on through the part
        await ph.page.locator('.sae-run-cell .sa-next').first().click();
        await ph.until((v) => cardIndex(v) === 1, 'the second letter again', 10000);
        const back = (await ph.events()).filter((e) => e.type === 'back');
        L.expect(back.length === 1, back.length + ' back events kept: ' + JSON.stringify(back));
        const e = back[0];
        L.expect(e.task_id === 'ur.letter_names5' && e.value && e.value.by === 'child' && e.value.from === 1 && e.value.to === 0 && e.at, 'the back event reads ' + JSON.stringify(e));
        // on to the end of the part: one pass per card (the first letter's new pass replaced the old one)
        await P.drive(ph, (v) => v.phase === 'task_end' || (v.task && v.task.id !== 'ur.letter_names5'), { what: 'the end of the letter names', ms: 120000,
          policy: async (v) => { if (v.phase === 'running' && v.cell != null) { await L.sleep(700); await ph.page.locator('.sae-run-cell .sa-next').first().click().catch(() => {}); return 'next-card'; } return false; } });
        const r = (await ph.results()).find((x) => x.task_id === 'ur.letter_names5');
        const cells = (r && (r.cells || (r.detail && r.detail.cells))) || null;
        let passes = null;
        if (Array.isArray(cells)) {
          const firsts = cells.filter((c) => c.i === 0);
          passes = { first_letter_passes: firsts.length, cells: cells.length };
          L.expect(firsts.length === 1, 'the first letter has ' + firsts.length + ' passes in the result (the new pass did not replace the old)');
        }
        // the next part's first card: no Back into the letter names
        await P.drive(ph, (v) => v.phase === 'running' && v.task.id === 'ur.words4' && v.cell != null, { what: 'the familiar words', ms: 90000 });
        L.expect((await backOn()) === 0, 'Back on the first word of the next part (into another part)');
        // the story: no Back
        await P.drive(ph, (v) => v.phase === 'running' && v.task.id === 'ur.story_w3', { what: 'the story', ms: 180000,
          policy: async (v) => { if (v.phase === 'running' && v.cell != null) { await L.sleep(500); await ph.page.locator('.sae-run-cell .sa-next').first().click().catch(() => {}); return 'next-card'; } return false; } });
        await L.sleep(1000);
        L.expect((await backOn()) === 0, 'Back on the story');
        return { back_event: e.value, clock_ms: { second_letter: clock2, after_back: v1b.time_left_ms }, result: passes || 'the result carries no per-card list (the replaced pass is checked through the back event and the card shown)' };
      });
      // RDF manual (coach-led): Back by the coach
      const manual = await L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
        await ph.open({ lang: 'ur', block: 'rdf_manual', only: ['ur.letter_names5'], qs: { proctored: '1' } });
        await P.drive(ph, (v) => v.phase === 'running' && v.cell != null, { what: 'the first letter (coach-led)', ms: 120000 });
        await ph.page.locator('.sae-run-cell .sa-next').first().click();
        await ph.until((v) => cardIndex(v) === 1, 'the second letter (coach-led)', 10000);
        await ph.page.locator('.sae-back-item').first().click({ timeout: 5000 });
        await ph.until((v) => cardIndex(v) === 0, 'the letter before (coach-led)', 5000);
        const back = (await ph.events()).filter((e) => e.type === 'back');
        L.expect(back.length === 1 && back[0].value.by === 'coach', 'coach-led back events: ' + JSON.stringify(back));
        return { back_event: back[0].value };
      });
      return { auto, manual };
    });
  },

  // ── CT110: Next waits until Jugnu has finished ──────────────────────────────────────────────────────────────────
  async CT110(page, ctx) {
    return P.withSwitches(ctx, { sa_audio_gated_next: true }, (b) => (b.ui || {}).audio_gated_next === true, async () => {
      const played = await L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
        await ph.open({ lang: 'ur', block: 'rdf_auto', only: ['ur.letter_names5'] });
        await toInstruction(ph, 'ur.letter_names5', { policy: async (v) => (v.phase === 'instruction' ? 'wait' : false) });
        const btn = ph.page.locator('.sae-instr .sae-primary').first();
        const t0 = Date.now();
        L.expect(await btn.isDisabled(), 'Next is pressable while Jugnu says the instruction');
        // when it opens, Jugnu's last instruction clip has ended
        for (const end = Date.now() + 40000; await btn.isDisabled() && Date.now() < end;) await L.sleep(100);
        const openedAt = Date.now() - t0;
        const log = (await P.probeLog(ph.page)).audio;
        const lastEnd = log.filter((a) => a.ev === 'ended').pop();
        const lastPlay = log.filter((a) => a.ev === 'play()').pop();
        L.expect(lastEnd && lastPlay && lastEnd.el === lastPlay.el, 'Next opened before Jugnu\'s last clip ended: ' + JSON.stringify({ lastPlay, lastEnd }));
        // Ready's Go waits too
        await btn.click();
        await P.drive(ph, (v) => v.phase === 'ready', { what: 'the Ready screen', ms: 60000, policy: async (v) => (v.phase === 'ready' ? 'wait' : false) });
        const go = ph.page.locator('.sae-ready .sae-primary, .sae-go').first();
        const goWait = await go.isDisabled().catch(() => null);
        L.expect(goWait === true, 'Go on the Ready screen is pressable while Jugnu says the ready line');
        return { next_opened_ms: openedAt, last_clip: base(lastPlay.src), go_disabled_while_speaking: goWait };
      });
      // a voice that never ends: every clip's play() hangs (no playing, no ended) — Next opens after 30 s
      const HANG = `(() => { const P = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { if (window.__hang && /\\/sa\\/v\\d\\//.test(this.src || '')) return new Promise(() => {}); return P.call(this); }; })();`;
      const stuck = await L.phone(page, ctx, { mic: 'speech', init: P.probeInit() + '\n' + HANG }, async (ph) => {
        await ph.open({ lang: 'ur', block: 'rdf_auto', only: ['ur.letter_names5'] });
        await P.drive(ph, (v) => v.phase === 'practice' || v.phase === 'instruction', { what: 'the part', ms: 90000, policy: async (v) => { if (v.phase === 'battery_intro' || v.phase === 'audio_check' || v.phase === 'warmup') return false; return false; } }).catch(() => {});
        await ph.page.evaluate(() => { window.__hang = true; });
        // back to the instruction afresh: its replay starts the words again, with the voice now hanging
        await toInstruction(ph, 'ur.letter_names5', { policy: async (v) => (v.phase === 'instruction' ? 'wait' : false) });
        await ph.page.locator('.sae-instr .sae-replay').first().click({ timeout: 5000 });
        const t0 = Date.now();
        const btn = ph.page.locator('.sae-instr .sae-primary').first();
        await L.sleep(500);
        L.expect(await btn.isDisabled(), 'Next is pressable at once while the voice hangs');
        for (const end = Date.now() + 40000; await btn.isDisabled() && Date.now() < end;) await L.sleep(200);
        const openedAt = Date.now() - t0;
        L.expect(!(await btn.isDisabled()), 'Next never opened in 40 s with the voice hanging');
        // "Next works after 30 seconds": the child is never held longer than the gate's cap (sa-ui.js GATE_CAP_MS 30 s). The
        // voice engine gives up on a clip that never plays on its own (sa-voice.js), which opens Next before the cap.
        L.expect(openedAt >= 3000, 'with the voice hanging Next opened after only ' + openedAt + ' ms: it did not wait for Jugnu');
        L.expect(openedAt <= 31000, 'with the voice hanging Next opened after ' + openedAt + ' ms, past the 30 s cap');
        return { next_opened_ms: openedAt, note: 'Next waited, then opened within the 30 s cap (the voice engine\'s own stall watchdog ended the hung clip first)' };
      });
      return { played, stuck };
    });
  },
};

const order = { CT106: 20, CT105: 20, CT104: 20, CT108: 20, CT110: 20, CT103: 95 };
module.exports = { runs, order };
