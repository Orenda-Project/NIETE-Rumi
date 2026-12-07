'use strict';
/**
 * The web lane can build the class evening round and a Grade 3 storybook from real sandbox rows.
 *
 * The child-quiz driver's evening part (.claude/qa/web/features/web-quiz-child-page/evening.cjs, WQ263-WQ284) builds
 * tonight's round from .claude/qa/fixtures/web/evening-round-g3-english.json, and practice.cjs (WQ261/WQ262) inserts
 * the storybook in .claude/qa/fixtures/web/storybook-g3-english.json. Both are read-only copies of sandbox rows.
 * Pinned here, statically (no database, so CI runs it):
 *   1. every column of every fixture row is a column of its table in the baseline dump, and every NOT NULL column with
 *      no default is filled (the driver inserts them with jsonb_populate_recordset, which would leave one null);
 *   2. the round, with the ids the driver gives it, is what the bot's own selector serves: 5 lesson items then 2 recall
 *      items, the child's own misses first; the item the key review dropped is never a round item; without its recall
 *      items the round can leave a child nothing (the "Done for tonight!" scenarios rest on that);
 *   3. the storybook is a ready Grade 3 English book whose pages each have one current voice;
 *   4. no fixture carries a person's id or name beyond the content itself (teacher, class, author, codes are dropped).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

jest.mock('../../bot/shared/config/supabase', () => ({ from: () => { throw new Error('no database in this test'); } }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

const REPO = path.resolve(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');
const ROUND = '.claude/qa/fixtures/web/evening-round-g3-english.json';
const STORY = '.claude/qa/fixtures/web/storybook-g3-english.json';
const BASELINE = 'supabase/baseline/schema.sql';

function baseline(table) {
  const m = new RegExp(`CREATE TABLE public\\.${table} \\(\\n([\\s\\S]*?)\\n\\);`).exec(read(BASELINE));
  if (!m) throw new Error(`${BASELINE} has no CREATE TABLE public.${table}`);
  const cols = {};
  for (const line of m[1].split('\n')) {
    const c = /^\s+(\w+) (.+?),?$/.exec(line);
    if (!c || c[1] === 'CONSTRAINT') continue;
    cols[c[1]] = { notNull: / NOT NULL/.test(c[2]), hasDefault: / DEFAULT /.test(c[2]) };
  }
  return cols;
}
function fits(table, rows, filled = []) {
  const cols = baseline(table);
  const required = Object.entries(cols).filter(([, c]) => c.notNull && !c.hasDefault).map(([n]) => n).filter((n) => !filled.includes(n));
  rows.forEach((r, i) => {
    expect([table, i, Object.keys(r).filter((k) => !cols[k])]).toEqual([table, i, []]);
    expect([table, i, required.filter((k) => r[k] == null)]).toEqual([table, i, []]);
  });
}

describe('the evening round fixture', () => {
  const fx = () => JSON.parse(read(ROUND));

  test('its rows fit quizzes and quiz_questions as the baseline dump creates them', () => {
    const { questions } = fx();
    // the driver adds id, quiz_id and external_id (from external_tail) for its own round
    fits('quiz_questions', questions.map(({ external_tail: _t, ...r }) => r), ['id', 'quiz_id']);
    expect(Object.keys(baseline('quizzes'))).toEqual(expect.arrayContaining(Object.keys(fx().quiz)));
  });

  test('the bot serves it as 5 lesson items then the child\'s 2 missed recall items; the dropped item never', () => {
    const Round = require('../../bot/shared/services/quiz/web-quiz-evening-round');
    const Recall = require('../../bot/shared/services/quiz/web-quiz-evening-round-recall');
    const roundKey = 'class-1|2026-12-07';
    const zara = 'kid-zara', ali = 'kid-ali';
    const missed = { 1: [ali], 2: [zara], 3: [zara] };
    const rows = fx().questions.map((r, i) => {
      const media = JSON.parse(JSON.stringify(r.media));
      media.round_key = roundKey;
      if (media.recall) media.recall.kids = (missed[media.recall.rank] || []).map((id) => crypto.createHash('sha256').update(`er|${roundKey}|${id}`).digest('hex').slice(0, 16));
      return { ...r, id: `q${i}`, media };
    });
    // the driver's kid key is the bot's
    expect(rows.find((r) => r.media.recall && r.media.recall.rank === 2).media.recall.kids).toEqual([Recall.kidKey(roundKey, zara)]);
    const set = Round.selectRoundItems(rows, { studentId: zara });
    expect(set.map((r) => r.media.round)).toEqual(['lesson', 'lesson', 'lesson', 'lesson', 'lesson', 'recall', 'recall']);
    expect(set.slice(5).map((r) => r.media.recall.rank).sort()).toEqual([2, 3]);
    expect(set.some((r) => r.media.round === 'held')).toBe(false);
    expect(rows.filter((r) => r.media.round === 'held')).toHaveLength(1);
    expect(Round.roundCanEmpty(rows)).toBe(false);
    const noRecall = rows.filter((r) => r.media.round !== 'recall');
    expect(Round.roundCanEmpty(noRecall)).toBe(true);
    const lessonIds = new Set(noRecall.filter((r) => r.media.round === 'lesson').map((r) => r.id));
    expect(Round.roundSetEmpty(noRecall, { skip: lessonIds })).toBe(true);
  });

  test('it carries no teacher, class, code or child of the sandbox', () => {
    const text = read(ROUND);
    expect(fx()._provenance.sandbox_quiz_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(/teacher_id|class_id|round_code|class_link_code|"kids"|"chips"|round_key|round_ref|quiz-audio\//.test(text.replace(/"_provenance"[\s\S]*?\n },/, ''))).toBe(false);
  });
});

describe('the storybook fixture', () => {
  const fx = () => JSON.parse(read(STORY));

  test('its rows fit story_books, story_pages and story_page_voices', () => {
    const { book, pages, voices } = fx();
    fits('story_books', [book]);
    fits('story_pages', pages);
    fits('story_page_voices', voices);
  });

  test('a ready Grade 3 English book, one current voice per page, no credits', () => {
    const { book, pages, voices } = fx();
    expect([String(book.grade), book.lang, book.status]).toEqual(['3', 'en', 'ready']);
    expect(pages.every((p) => p.book_id === book.id)).toBe(true);
    for (const p of pages) expect(voices.filter((v) => v.page_id === p.id && v.is_current)).toHaveLength(1);
    expect([book.author, book.illustrator, book.source_id, book.pdf_r2_key]).toEqual([null, null, null, null]);
  });
});
