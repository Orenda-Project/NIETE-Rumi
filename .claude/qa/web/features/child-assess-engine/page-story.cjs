// page-story — the story's questions on the child's page (bd-q8wt5e.41.2): CT141 (sa_r8_counts' 15 s per question).
'use strict';
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');

// the story read (the child taps "I'm done" after a few seconds, then the passage's last word), then the questions
function storyPolicy(ph) {
  let readFrom = null;
  return async (v) => {
    if (v.phase === 'running' && v.task.passage && v.task.mode === 'record') {
      if (readFrom == null) readFrom = Date.now();
      if (Date.now() - readFrom < 3000) return false;
      const s = ph.page.locator('.sae-star').first();
      if (await s.isVisible().catch(() => false)) { await s.click().catch(() => {}); return 'story-done'; }
      return false;
    }
    if (v.phase === 'last_word') {
      const w = ph.page.locator('.sae-lastword .sa-word');
      const n = await w.count();
      if (n) { await w.nth(n - 1).click().catch(() => {}); return 'last-word'; }
    }
    return false;
  };
}

const runs = {
  async CT141(page, ctx) {
    const rows = { sa_rdf_w3_forms: true, sa_r8_counts: true, sa_r9_question_time: false, sa_r8_comp_wait_next: false, sa_r28_mcq: false };
    return P.withSwitches(ctx, rows, (b) => { const t = b.tasks.find((x) => x.id === 'ur.story_comp_w3'); return (b.ui || {}).r8_counts === true && t && t.question_timeout_s === 15 && !(b.ui || {}).r9_question_time && !(b.ui || {}).r28_mcq; }, () =>
      L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
        let qs = null;
        await ph.open({ block: 'rdf_auto', only: ['ur.story_w3', 'ur.story_comp_w3'], reshape: (b) => { const t = b.tasks.find((x) => x.id === 'ur.story_comp_w3'); qs = { timeout: t.question_timeout_s, replay_max: t.replay_max, q2: t.items[1] && t.items[1].prompt }; return b; } });
        L.expect(qs.timeout === 15, 'the served story questions wait ' + qs.timeout + ' s');
        // "one replay as today" (bot/shared/services/child-test/sa/counts.js): the task keeps today's replay_max 1
        L.expect(qs.replay_max === 1, 'the served story questions allow ' + qs.replay_max + ' replays (today: 1)');
        const pol = storyPolicy(ph);
        await P.drive(ph, (v) => v.phase === 'running' && v.task.id === 'ur.story_comp_w3', { policy: pol, what: 'the story questions', ms: 180000 });
        // question 1: nobody answers; it moves on by itself. Times from the page: the item's own wait (item_wait_ms)
        const first = await ph.view();
        const q1 = first.item_index;
        const n = first.items_n;
        L.expect(n >= 2, 'only ' + n + ' story question(s) were asked (the reach)');
        let last = first, t0 = Date.now();
        for (const end = Date.now() + 60000; ; await L.sleep(200)) {
          const v = await ph.view();
          if (v.phase !== 'running' || v.item_index !== q1) break;
          last = v;
          if (Date.now() > end) throw new Error('question 1 never moved on by itself in 60 s');
        }
        const waited = last.item_wait_ms;
        const wall = Date.now() - t0;
        // its prompt played twice at most: the question and one replay
        const log = await P.probeLog(ph.page);
        // question 2: the child presses the answer button after 3 s
        await ph.until((v) => v.phase === 'running' && v.item_index === q1 + 1 && v.item_wait_ms != null, 'question 2', 20000);
        // the replay: one press says question 2 again
        await L.sleep(800);
        const k2 = qs.q2 && qs.q2.audio ? String(qs.q2.audio).split('/').pop() : null;
        const playsOf = async () => (await P.probeLog(ph.page)).audio.filter((a) => a.ev === 'playing' && k2 && a.src.endsWith(k2)).length;
        const p0 = await playsOf();
        await ph.page.locator('.sae-run-oral .sae-replay').first().click({ timeout: 5000 });
        let p1 = p0;
        for (const end = Date.now() + 5000; p1 === p0 && Date.now() < end; await L.sleep(200)) p1 = await playsOf();
        L.expect(p1 > p0, 'the replay did not say question 2 again (' + k2 + ')');
        await L.sleep(1500);
        const before = await ph.view();
        const btn = ph.page.locator('.sae-run-oral .sae-primary').first();
        await btn.click({ timeout: 5000 });
        const after = await ph.until((v) => v.phase !== 'running' || v.item_index !== q1 + 1, 'question 2 to move on after the button', 5000);
        const ev = await ph.events();
        const res = ev.filter((e) => e.type === 'item_timeout' || e.type === 'tap' || e.type === 'replay' || /oral|answer|spoken/.test(e.type)).map((e) => e.type + ':' + (e.item_id || '')).slice(0, 20);
        const replays = ev.filter((e) => e.type === 'replay' && /\.q1$/.test(String(e.item_id || ''))).length;
        L.expect(waited >= 14000 && waited <= 17500, 'question 1 moved on after ' + waited + ' ms of its wait (want 15 s)');
        L.expect(before.item_wait_ms < 15000 && after, 'question 2 did not move on at once when the button was pressed at ' + before.item_wait_ms + ' ms');
        return { questions: n, q1_wait_ms: waited, q1_wall_ms: wall, q1_replays_logged: replays, q2_replayed_once: p1 - p0 === 1, replay_max: qs.replay_max, q2_pressed_at_ms: before.item_wait_ms, q2_moved: after.phase + ' ' + (after.item_index != null ? 'item ' + after.item_index : ''), events: res, prompt_plays: log.audio.filter((a) => a.ev === 'playing').length };
      }));
  },
};

const order = { CT141: 13 };
module.exports = { runs, order, storyPolicy };
