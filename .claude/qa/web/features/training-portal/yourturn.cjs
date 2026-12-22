// training-portal/yourturn — "Your turn" in a teacher's "Try it as a student" preview (moved from training.feature @T997):
// the preview's storybook offers "Your turn" only with web_quiz_practice_your_turn, says nothing of the voice is kept, gives
// a speech key counted against the teacher (never a child) and writes nothing under any child. The set-up and the reads are
// web-quiz-child-page @WQ262's own (practice.cjs), here with the preview link the quiz home gives a registered teacher.
'use strict';
const { L, expect } = require('./lib.cjs');
const P = require('../web-quiz-child-page/practice.cjs');
const base = require('../../lib.cjs');
const runs = {};

runs.T997 = async (page, ctx) => {
  const me = await L.one(ctx, 'select id from users where phone_number = ' + L.q('92' + base.DEMO.teacher.slice(1)));
  const t = L.tokens(ctx).sign({ k: 'h', ids: [], pr: 1, g: 3, lang: 'en', tu: me, exp: Math.floor(Date.now() / 1000) + 3600 });
  const kept = await L.rows(ctx, "select key, value::text from app_settings where key in ('" + P.LIVE_SWITCHES.join("','") + "', 'web_quiz_practice_play')").catch(() => []);
  for (const k of [...P.LIVE_SWITCHES, 'web_quiz_practice_play']) await base.setSetting(ctx, k, 'true');
  await P.playing(ctx, page, 'true');
  try {
    await P.seedStorybook(ctx);
    const shelf = await P.api(ctx, 'GET', '/stories/shelf/h/' + encodeURIComponent(t) + '?l=en');
    const book = shelf.status === 200 ? (shelf.json.books || [])[0] : null;
    if (!book) return { blocked: 'no Grade 3 English storybook on this lane (shelf ' + shelf.status + ')' };
    const before = await P.counts(ctx);
    const keyRows = await L.one(ctx, 'select count(*) from web_quiz_live_read_keys').catch(() => 'absent');
    const key = () => P.api(ctx, 'POST', '/lr/key', { st: t, kid: null, book: book.id, page: 1, lang: 'en' });
    // off or absent: no "Your turn", the key refused
    await ctx.sql("delete from app_settings where key = 'web_quiz_practice_your_turn'");
    const offBook = await P.api(ctx, 'GET', '/stories/book/' + book.id + '/h/' + encodeURIComponent(t));
    const offKey = await key();
    expect(offBook.status === 200 && offBook.json.lr3 === false, 'absent: the book offers "Your turn" (lr3 ' + (offBook.json || {}).lr3 + ')');
    expect(offKey.status === 401, 'absent: the key answered ' + offKey.status);
    // on: "Your turn", the notice that nothing is kept, a key for the teacher
    await L.setFlag(ctx, page, 'web_quiz_practice_your_turn', 'true', null);
    const onBook = await P.api(ctx, 'GET', '/stories/book/' + book.id + '/h/' + encodeURIComponent(t));
    expect(onBook.status === 200 && onBook.json.lr3 === true && onBook.json.lr3_keep === false, 'on: the book → ' + JSON.stringify({ lr3: (onBook.json || {}).lr3, keep: (onBook.json || {}).lr3_keep }));
    const onKey = await key();
    const after = await P.counts(ctx);
    expect(JSON.stringify(after) === JSON.stringify(before), 'a child table changed: ' + JSON.stringify(before) + ' → ' + JSON.stringify(after));
    expect((await L.one(ctx, 'select count(*) from web_quiz_live_read_keys').catch(() => 'absent')) === keyRows, 'a child key row was written');
    const proved = { offBook: 'no Your turn', offKey: offKey.status, onBook: 'Your turn, nothing kept', childRows: 'none written' };
    if (onKey.status !== 200) {
      return { blocked: 'the page listening and lighting the words, the words-read count and the key counted against the teacher\'s day need a live speech key; this lane answers /lr/key ' + onKey.status + ' ' + JSON.stringify(onKey.json || {}).slice(0, 60) + ' (no live reading vendor). Proved: ' + JSON.stringify(proved) };
    }
    return { blocked: 'a speech key was given, but the page listening and lighting the words as a person reads needs the live speech vendor\'s stream, which this lane\'s fake microphone cannot feed. Proved: ' + JSON.stringify(proved) };
  } finally {
    await ctx.sql("delete from app_settings where key in ('web_quiz_practice_your_turn', 'web_quiz_practice_play', '" + P.LIVE_SWITCHES.join("','") + "')");
    for (const [k, v] of kept) await base.setSetting(ctx, k, v);
    await P.playing(ctx, page, null);
  }
};

module.exports = { runs };
