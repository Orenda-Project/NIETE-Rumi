// teacher-training-flashcards — TT08 (queue #203): a GB teacher's training part opens on its no-sound cards, with the
// video behind one button, and every part starts on its own first card. Joined to the generated teacher-training driver
// by .claude/qa/web/gen_page_features.py (EXTRA).
//
// app_settings.training_flashcards has no row anywhere until the pilot is switched on, so the run writes one in THIS
// run's own database: region GB, the demo teacher only, part 16 with its real committed deck and every other part of
// that course with a second real deck (so whichever part Up next opens has cards). The demo teacher is made a GB teacher
// the way the app stores it (users.region, the registry's spelling). A level opens one part at a time, so the parts
// before 16 are marked passed first, and 16 itself later, as a passed quick check leaves them; that is what opens the
// part Up next goes to. The route, the lock, the region registry, the page and the pictures are the real ones. Last, the
// same row with the teacher back in ICT: the part answers what it answers with no row at all. Everything the run changed
// is put back.
'use strict';
const fs = require('fs');
const path = require('path');
const { DEMO, expect, asRole, setSetting, visit } = require('../lib.cjs');

const ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const KEY = 'training_flashcards';
const PART = '16';
const GB_REGION = 'Gilgit-Baltistan';
const q = (s) => (s === null || s === undefined || s === '' ? 'null' : "'" + String(s).replace(/'/g, "''") + "'");
const lines = (out) => String(out || '').split('\n').filter(Boolean);

// The parts of a level that come before `id`, in the order the server opens them (teacher-training-endpoint.js,
// loadModulesWithProgress).
const partsBefore = (id) => 'with t as (select c.level_id, c.order_index co, c.id ci, coalesce(m.order_index, 0) mo, m.id mi'
  + ' from training_modules m join training_courses c on c.id = m.course_id where m.id = ' + id + ')'
  + ' select m.id from training_modules m join training_courses c on c.id = m.course_id join t on t.level_id = c.level_id'
  + ' where m.is_active and c.is_active and (c.order_index, c.id, coalesce(m.order_index, 0), m.id) < (t.co, t.ci, t.mo, t.mi)';

// a committed deck, as the switch row lists it
const deck = (id) => fs.readdirSync(path.join(ROOT, 'portal/public/training-cards', id)).filter((f) => f.endsWith('.webp')).sort()
  .map((f, i) => ({ src: '/training-cards/' + id + '/' + f, alt: 'Deck ' + id + ' card ' + (i + 1) }));

const at = (id) => '[data-testid="' + id + '"]';
const shown = (page, id) => page.locator(at(id)).count().then((n) => n > 0);
// what the deck shows once it has come to rest (the counter follows the scroll while a card slides in)
async function position(page, want) {
  const read = () => page.locator(at('training-flashcards-position')).innerText().then((t) => t.trim()).catch(() => '');
  const deadline = Date.now() + 10000;
  let got = await read();
  for (;;) {
    if (got === want) { await page.waitForTimeout(700); if ((got = await read()) === want) return got; }
    expect(Date.now() < deadline, 'the deck shows "' + got + '", not "' + want + '"');
    await page.waitForTimeout(100);
    got = await read();
  }
}
// the first card's picture has really loaded, and it is the card on screen
async function firstCard(page, src) {
  await page.waitForFunction(([sel, s]) => {
    const img = document.querySelector(sel);
    return img && img.getAttribute('src') === s && img.complete && img.naturalWidth > 0;
  }, [at('training-flashcard'), src], { timeout: 15000 });
  const left = await page.$eval(at('training-flashcards') + ' > div', (el) => el.scrollLeft);
  expect(left === 0, 'the deck is scrolled to ' + left + ', not to its first card');
}
// GET the part exactly as the page does, as the signed-in teacher
const part = (page, id) => page.evaluate(async (m) => {
  const r = await fetch('/api/portal/training/module/' + m, { credentials: 'include' });
  return { status: r.status, module: (await r.json().catch(() => ({}))).module || {} };
}, id);

module.exports = [{
  id: 'TT08',
  title: "A GB teacher sees a part's flashcards first and the video only on request; an ICT teacher's part is unchanged",
  run: async (page, ctx) => {
    const [teacher, region] = lines(await ctx.sql('select id, region from users where phone_number = ' + q('92' + DEMO.teacher.slice(1))))[0].split('|');
    const course = lines(await ctx.sql('select id, title from training_modules where is_active and course_id = '
      + '(select course_id from training_modules where id = ' + PART + ' and is_active) order by order_index')).map((l) => l.split('|'));
    const here = course.find(([id]) => id === PART);
    if (!here || course.length < 2) return { blocked: 'part ' + PART + ' and a part after it are not in this run\'s database' };
    const first = deck(PART);
    const second = deck('2');
    expect(first.length > 1 && second.length > 1 && first.length !== second.length, 'the committed decks 16 and 2 are missing or the same size');
    const before = lines(await ctx.sql("select value from app_settings where key = '" + KEY + "'"))[0];
    const putRowBack = () => (before ? setSetting(ctx, KEY, before.replace(/'/g, "''")) : ctx.sql("delete from app_settings where key = '" + KEY + "'"));
    const added = []; // the progress rows this run writes
    const markPassed = async (parts) => { added.push(...lines(await ctx.sql('insert into teacher_training_progress (user_id, module_id) '
      + 'select ' + q(teacher) + '::uuid, p.id from (' + parts + ') p on conflict do nothing returning id'))); };
    try {
      await setSetting(ctx, KEY, JSON.stringify({ regions: ['gb'], teachers: [teacher],
        modules: Object.fromEntries(course.map(([id]) => [id, id === PART ? first : second])) }));
      await ctx.sql('update users set region = ' + q(GB_REGION) + ' where id = ' + q(teacher));
      await markPassed(partsBefore(PART));
      await asRole(page, ctx, 'teacher', 'teacherV2');

      // part 16: the cards first, the video only behind its button, the quick check still there
      const url = '/portal/teacher/training/unit/' + PART;
      await visit(page, ctx, url);
      await page.waitForSelector(at('training-flashcards'), { timeout: 15000 });
      await firstCard(page, first[0].src);
      expect(await page.locator(at('training-flashcard')).count() === first.length, 'not every card of the deck is on the page');
      await position(page, '1 / ' + first.length);
      expect(!(await shown(page, 'training-video')), 'the video is on the page before she asks for it');
      expect(await shown(page, 'training-flashcards-watch-video'), 'no "Watch the full video" button');
      expect(await shown(page, 'training-start-quiz'), 'the quick check is gone from a part with cards');
      expect(!(await part(page, PART)).module.completed_at, 'seeing the cards marked the part done');

      // a passed quick check brings Up next; she is on the last card with the video open when she takes it
      await markPassed('select ' + PART + '::bigint id');
      await visit(page, ctx, url);
      await page.waitForSelector(at('training-flashcards-next'), { timeout: 15000 });
      for (let i = 2; i <= first.length; i++) { await page.click(at('training-flashcards-next')); await position(page, i + ' / ' + first.length); }
      expect(await page.locator(at('training-flashcards-next')).isDisabled(), 'Next still works on the last card');
      await page.click(at('training-flashcards-watch-video'));
      await page.waitForSelector(at('training-video'), { state: 'attached', timeout: 10000 });

      // Up next: the page stays, the part changes; her place and the open video must not come along
      const nextLink = page.locator('a[href*="/training/unit/"]:not([href$="/quiz"])').last();
      const nextId = ((await nextLink.getAttribute('href')) || '').split('/').pop();
      expect(course.some(([id]) => id === nextId && id !== PART), 'Up next does not open another part of the course: ' + nextId);
      await nextLink.click();
      await firstCard(page, second[0].src);
      await position(page, '1 / ' + second.length);
      expect(!(await shown(page, 'training-video')), 'the video she opened on the part before is open on this one');
      expect(await shown(page, 'training-flashcards-watch-video'), 'no "Watch the full video" button on the next part');

      // the same row, the teacher in ICT: the part as it is with no row
      await ctx.sql('update users set region = ' + q(region) + ' where id = ' + q(teacher));
      await visit(page, ctx, url);
      await page.waitForSelector(at('training-video'), { state: 'attached', timeout: 15000 });
      expect(!(await shown(page, 'training-flashcards')) && !(await shown(page, 'training-flashcards-watch-video')), 'an ICT teacher sees the cards');
      const withRow = await part(page, PART);
      await putRowBack();
      const without = await part(page, PART);
      const fields = (r) => Object.keys(r.module).sort().join(',');
      expect(withRow.status === 200 && fields(withRow) === fields(without) && !('flashcards' in withRow.module),
        'the row changes an ICT teacher\'s part: ' + fields(withRow) + ' against ' + fields(without));
      return { part: here[1], cards: first.length, next: (course.find(([id]) => id === nextId) || [])[1], nextCards: second.length };
    } finally {
      await putRowBack().catch(() => {});
      await ctx.sql('update users set region = ' + q(region) + ' where id = ' + q(teacher)).catch(() => {});
      if (added.length) await ctx.sql('delete from teacher_training_progress where id in (' + added.map(q).join(', ') + ')').catch(() => {});
    }
  },
}];
