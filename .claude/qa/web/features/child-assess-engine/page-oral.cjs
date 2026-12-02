// page-oral — sa_r13_oral_rule on the child's page (bd-q8wt5e.41.2): CT173. The Whole battery cut to Urdu listening,
// the next Urdu part and English listening; each question is answered ("I've answered" pressed a second after it is
// asked) or left to run out, by the pattern of the Examples row.
'use strict';
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');

const ROWS = { sa_r13_oral_rule: 2, sa_incomplete_move_on: true, sa_r9_question_time: false, sa_r8_comp_wait_next: false, sa_r8_timeup_continue: false, sa_r13_whole_stop: null };
const served = (b) => (b.ui || {}).r13_oral_rule === 2 && (b.ui || {}).incomplete_move_on === true && !(b.ui || {}).r9_question_time && !(b.ui || {}).r8_comp_wait_next;

async function listening(page, ctx, pattern, { ID = 'ur.listening', only = [ID, 'ur.vocabulary', 'en.listening'] } = {}) {
  return L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
    await ph.open({ block: 'full', only });
    const asked = {};
    const policy = async (v) => {
      // the story (when it is in the run): read aloud (the fake microphone speaking) until its minute runs out, then
      // its last word
      if (v.phase === 'last_word') {
        const w = ph.page.locator('.sae-lastword .sa-word');
        const n = await w.count();
        if (n) { await w.nth(n - 1).click().catch(() => {}); return 'last-word'; }
      }
      if (v.phase !== 'running' || v.task.id !== ID || v.item_index == null) return false;
      const q = v.item_index;
      const a = asked[q] = asked[q] || { at: Date.now() };
      if (pattern[q] === 'U') return 'wait';
      if (v.item_wait_ms == null || Date.now() - a.at < 1500) return 'wait';
      const b = ph.page.locator('.sae-run-oral .sae-primary').first();
      if (await b.isVisible().catch(() => false) && !a.pressed) { a.pressed = true; await b.click({ timeout: 2000 }).catch(() => {}); return 'answered'; }
      return false;
    };
    await P.drive(ph, (v) => v.phase === 'battery_end' || (v.task && only.indexOf(v.task.id) > only.indexOf(ID) && (v.phase === 'instruction' || v.phase === 'ready' || v.phase === 'running')), { policy, what: 'the end of Urdu listening', ms: 300000 });
    const v = await ph.view();
    const ev = await ph.events();
    const res = await ph.results();
    const r = res.find((x) => x.task_id === ID) || {};
    return {
      next: v.task ? v.task.id : v.phase, stop: r.stop_reason, answers: (r.answers || []).map((a) => a.value),
      story: (res.find((x) => x.task_id === 'ur.story') || {}).stop_reason || null, items: (r.answers || []).length,
      vocabulary: (res.find((x) => x.task_id === 'ur.vocabulary') || {}).stop_reason || null,
      moves: ev.filter((e) => e.type === 'incomplete_move_on').map((e) => e.value),
    };
  });
}

const runs = {
  async CT173(page, ctx) {
    const rows = [
      { name: 'one unanswered, then answered', pattern: 'UAAAAA', want: (r) => r.next === 'ur.vocabulary' && !r.moves.length },
      { name: 'two unanswered in a row', pattern: 'UU', want: (r) => r.next === 'en.listening' && r.moves.length === 1 && r.moves[0].in_a_row === 2 && r.vocabulary === 'skipped_incomplete' },
      { name: 'unanswered, answered, unanswered', pattern: 'UAUAAA', want: (r) => r.next === 'ur.vocabulary' && !r.moves.length },
      { name: 'the last two unanswered', pattern: 'AAAAUU', want: (r) => r.next === 'en.listening' && r.vocabulary === 'skipped_incomplete' && r.stop !== 'skipped_incomplete' },
    ];
    const out = {};
    await P.withSwitches(ctx, ROWS, served, async () => {
      for (const row of rows) {
        const r = await listening(page, ctx, row.pattern.split(''));
        out[row.name] = r;
        L.expect(row.want(r), 'Urdu listening, "' + row.name + '": ' + JSON.stringify(r));
        const answered = row.pattern.split('').map((p, i) => [p, r.answers[i]]).filter(([p, a]) => p === 'A' && a !== undefined);
        L.expect(answered.every(([, a]) => a === 'spoken'), '"' + row.name + '": an answered question is stored as ' + JSON.stringify(answered.map(([, a]) => a)));
      }
    });
    // the story questions: the story's minute runs out, then two questions in a row run out → English starts
    await P.withSwitches(ctx, ROWS, served, async () => {
      const r = await listening(page, ctx, ['U', 'U'], { ID: 'ur.story_comp', only: ['ur.story', 'ur.story_comp', 'en.listening'] });
      out.story = r;
      L.expect(r.story === 'time_up', 'the story did not run out of time: ' + JSON.stringify(r));
      // the story questions are the last Urdu part of the Whole battery: the rest of Urdu is the questions after the two
      // that ran out (never asked), and English starts
      L.expect(r.next === 'en.listening' && r.answers.length === 2 && r.answers.every((a) => a === 'spoken'), 'the story questions, two unanswered after the story\'s time-up: ' + JSON.stringify(r));
    });
    return { blocked: 'checked (sa_r13_oral_rule 2, the Whole battery, Urdu listening\'s six questions): ' + rows.map((x) => '"' + x.name + '" → next ' + out[x.name].next + ', listening ' + out[x.name].stop + ', moves ' + JSON.stringify(out[x.name].moves) + ', answers ' + JSON.stringify(out[x.name].answers)).join('; ') + '; the story questions after the story ran out of time (' + out.story.story + '), two unanswered → the questions ended after ' + out.story.answers.length + ' (stored ' + JSON.stringify(out.story.answers) + '), next ' + out.story.next + '. Not driven: the one-question part row, because no served coach battery has a spoken part with one question (dashboard/tests/sa-r13-oral-rule.service.test.js cuts Urdu listening to one item to make one, a content change this lane does not make)' };
  },
};

const order = { CT173: 85 };
module.exports = { runs, order };
