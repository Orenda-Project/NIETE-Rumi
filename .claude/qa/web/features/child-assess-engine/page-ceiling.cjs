// page-ceiling — sa_r28_ceiling on the child's page (bd-q8wt5e.41.2): CT199 CT200. The Urdu familiar words (ur.words4,
// RDF auto, one word at a time): the child (the fake microphone speaking) presses Next on each word, on a schedule.
'use strict';
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');

const ID = 'ur.words4';
const ROWS = (on) => ({ sa_rdf_w3_forms: true, sa_r8_counts: false, sa_r28_ceiling: on });
const until = (on) => (b) => { const t = b.tasks.find((x) => x.id === ID); return !!t && !(b.ui || {}).r8_counts && (on ? (b.ui || {}).r28_ceiling === true && t.base_n === 4 && t.items.length > 4 : !(b.ui || {}).r28_ceiling && t.items.length === 4 && !('base_n' in t)); };

// run the words; press(v) → true when Next is to be pressed now on the word on show
async function words(page, ctx, press) {
  return L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
    let served = null;
    await ph.open({ block: 'rdf_auto', only: [ID], reshape: (b) => { served = b.tasks.find((x) => x.id === ID); return b; } });
    const shown = [];
    const policy = async (v) => {
      if (v.phase === 'running' && v.task.id === ID && v.cell != null) {
        if (!shown.length || shown[shown.length - 1].i !== v.cell_index) shown.push({ i: v.cell_index, word: v.cell, ext: !!(v.cell_item && v.cell_item.ext), left: v.time_left_ms });
        const go = press(v);
        if (!go) return 'wait';
        const b = ph.page.locator('.sae-run-cell .sa-next').first();
        if (typeof go === 'number') { await b.waitFor({ state: 'visible', timeout: 2000 }).catch(() => {}); await L.sleep(go); }
        if (await b.isVisible().catch(() => false)) { await b.click({ timeout: 2000 }).catch(() => {}); return 'next'; }
      }
      return false;
    };
    await P.drive(ph, (v) => v.phase === 'task_end' || v.phase === 'battery_end' || v.phase === 'silence_reminder', { policy, what: 'the end of the words', ms: 150000 });
    const res = (await ph.results()).find((r) => r.task_id === ID);
    return { served_items: served.items.length, base_n: served.base_n, shown, res };
  });
}

const runs = {
  // a fast child: every word passed at once
  async CT199(page, ctx) {
    const on = await P.withSwitches(ctx, ROWS(true), until(true), () => words(page, ctx, () => true));
    L.expect(on.res, 'no result for ' + ID);
    const past = on.shown.filter((s) => s.i >= on.base_n);
    L.expect(past.length && past[0].i === on.base_n && past[0].ext, 'after today\'s ' + on.base_n + ' words the next word shown was not the longer list\'s: ' + JSON.stringify(on.shown.slice(0, 7)));
    const endedRight = (on.res.stop_reason === 'time_up' && on.res.time_left_ms === 0) || (on.res.stop_reason === 'complete' && on.res.cells.length === on.served_items);
    L.expect(endedRight, 'the words ended as ' + on.res.stop_reason + ' after ' + on.res.cells.length + ' of ' + on.served_items + ' words, ' + on.res.time_left_ms + ' ms left');
    // a child who reads at a word a second runs into the minute: the task ends on the clock, not on today's last word
    const slow = await P.withSwitches(ctx, ROWS(true), until(true), () => words(page, ctx, (v) => (v.cell_index == null ? true : (Date.now() % 1000) < 200)));
    L.expect(slow.res.stop_reason === 'time_up' && slow.res.cells.length > slow.base_n, 'a word-a-second child ended as ' + slow.res.stop_reason + ' after ' + slow.res.cells.length + ' words');
    const off = await P.withSwitches(ctx, ROWS(false), until(false), () => words(page, ctx, () => true));
    L.expect(off.served_items === 4 && off.res.cells.length === 4 && off.res.stop_reason === 'complete', 'switch off: ' + off.res.cells.length + ' words, ' + off.res.stop_reason + ' (want today\'s 4, complete)');
    return { on: { base_n: on.base_n, served: on.served_items, words_read: on.res.cells.length, stop: on.res.stop_reason, time_used_ms: on.res.time_used_ms, fifth: past[0] },
      on_word_a_second: { words_read: slow.res.cells.length, stop: slow.res.stop_reason }, off: { served: off.served_items, words_read: off.res.cells.length, stop: off.res.stop_reason } };
  },

  // the minute ends just after a word came up (< 0.5 s on show), and again with the last word on show for longer
  async CT200(page, ctx) {
    // a word about every second; in the last 4 s nothing, but (lastAt) one press timed to land lastAt ms before the end
    const steady = (lastAt) => {
      let pressed = 0, done = false;
      return (v) => {
        const left = v.time_left_ms;
        if (left == null) return false;
        if (left > 4000) { if (Date.now() - pressed > 900) { pressed = Date.now(); return true; } return false; }
        if (lastAt && !done && left > lastAt) { done = true; return Math.max(0, left - lastAt - 60); }
        return false;
      };
    };
    const short = await P.withSwitches(ctx, ROWS(true), until(true), () => words(page, ctx, steady(350)));
    const sc = short.res.cells || [];
    const last = sc[sc.length - 1];
    L.expect(short.res.stop_reason === 'time_up' && last && last.how === 'time_up', 'the minute did not end on a word on show: ' + JSON.stringify(short.res).slice(0, 300));
    L.expect(last.ms < 500, 'the last word was on show ' + last.ms + ' ms at the end of the minute (the driver aims for under 500)');
    L.expect(short.res.last_item_index === sc[sc.length - 2].i, 'the word on show ' + last.ms + ' ms is counted as tried: last_item_index ' + short.res.last_item_index + ', last cell ' + last.i);
    const long = await P.withSwitches(ctx, ROWS(true), until(true), () => words(page, ctx, steady(null)));
    const lc = long.res.cells || [];
    const l2 = lc[lc.length - 1];
    L.expect(long.res.stop_reason === 'time_up' && l2 && l2.ms >= 500, 'the long-shown last word: ' + JSON.stringify(l2));
    L.expect(long.res.last_item_index === l2.i, 'a last word on show ' + l2.ms + ' ms is not counted as tried (last_item_index ' + long.res.last_item_index + ', last cell ' + l2.i + ')');
    return { short: { last_cell: last, last_item_index: short.res.last_item_index, cells: sc.length }, long: { last_cell: l2, last_item_index: long.res.last_item_index, cells: lc.length },
      note: 'tried = the result\'s last_item_index (the scorer marks items up to it from the recording); the listed cells keep every word shown with its ms' };
  },
};

const order = { CT199: 70, CT200: 71 };
module.exports = { runs, order };
