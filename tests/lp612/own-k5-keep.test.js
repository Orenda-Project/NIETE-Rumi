'use strict';
/**
 * bd-lrxl1m (queue #431) — what a grades 1–5 own plan keeps from the plan it was written over, fixed in code after the
 * rewrite, never left to the model:
 *  - bd-snkn32.58.11: the title. A goal plan printed the book day's topic ("Survival Haiku" on a formal-letter goal);
 *    the title (meta.topic, the day) is the one handed to the writer, whatever the reply says.
 *  - bd-snkn32.71: the exit ticket. #171: own plans failed the reviewer's 5D on 22 of 60 scorings vs 8 of 60 ready;
 *    a plan made from a book day keeps the ready plan's exit ticket, unless it needs a board or slates she lacks.
 */
jest.mock('../../bot/shared/config/supabase', () => ({ from: () => ({}) }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({}));
jest.mock('../../bot/shared/services/lp-shelf.service', () => ({ pushToShelf: jest.fn() }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));

const { keepFromDay } = require('../../bot/shared/services/lp-k5-own-keep');
const { createOwnWorker } = require('../../bot/workers/lp612-own.worker');
const { renderK5Own } = require('../../bot/shared/services/lp-k5-own-render');

const READY_EXIT = [{ prompt: 'Ali has 3 mangoes and gets 2 more at the market. How many now?' }];
const DAY = {
  goal: 'Add numbers up to 10', meta: { day: 6, total: 9, topic: 'Survival Haiku', minutes: 35 },
  hook: { action: 'h' }, iDo: { steps: [{ say: 's' }] }, weDo: { action: 'w' }, youDo: { action: 'y' },
  wrap: { exitOptions: READY_EXIT, homework: ['x'] }, exitSuccessCriteria: 'Adds two numbers to 10',
};
const clone = (o) => JSON.parse(JSON.stringify(o));
const reply = (over = {}) => ({ ...clone(DAY), meta: { day: 6, topic: 'Survival Haiku', minutes: 35 }, wrap: { exitOptions: [{ prompt: 'What is 3 + 2?' }], homework: ['x'] }, exitSuccessCriteria: 'model text', ...over });

describe('keepFromDay (pure)', () => {
  it('the title and the day are the given plan\'s, whatever the reply says', () => {
    const given = { ...clone(DAY), meta: { ...DAY.meta, topic: 'Write a formal letter' } };
    const out = keepFromDay(given, reply({ meta: { day: 6, topic: 'Survival Haiku', minutes: 40 } }));
    expect(out.meta.topic).toBe('Write a formal letter');
    expect(out.meta.total).toBe(9);
    expect(out.meta.minutes).toBe(40); // her period, fitted after the reply, is not undone
  });

  it('keepExit: the ready plan\'s exit ticket and success criteria come back', () => {
    const out = keepFromDay(DAY, reply(), { keepExit: true, resources: ['textbook', 'board'] });
    expect(out.wrap.exitOptions).toEqual(READY_EXIT);
    expect(out.exitSuccessCriteria).toBe('Adds two numbers to 10');
    expect(out.wrap.homework).toEqual(['x']);
  });

  it('without keepExit, or with a ready ticket that needs a board or slates she lacks, the reply\'s ticket stays', () => {
    expect(keepFromDay(DAY, reply()).wrap.exitOptions[0].prompt).toBe('What is 3 + 2?');
    const board = { ...clone(DAY), wrap: { exitOptions: [{ prompt: 'Come to the board and write 3 + 2.' }] } };
    expect(keepFromDay(board, reply(), { keepExit: true, resources: ['textbook'] }).wrap.exitOptions[0].prompt).toBe('What is 3 + 2?');
    expect(keepFromDay(board, reply(), { keepExit: true, resources: ['textbook', 'board'] }).wrap.exitOptions[0].prompt).toMatch(/board/);
    const slate = { ...clone(DAY), wrap: { exitOptions: [{ prompt: 'Write 3 + 2 on your slate.' }] } };
    expect(keepFromDay(slate, reply(), { keepExit: true, resources: ['textbook', 'board'] }).wrap.exitOptions[0].prompt).toBe('What is 3 + 2?');
  });

  it('a ready plan with no exit ticket keeps the reply\'s; the given plan is never changed', () => {
    const bare = { ...clone(DAY), wrap: { homework: ['x'] } };
    delete bare.exitSuccessCriteria;
    const out = keepFromDay(bare, reply(), { keepExit: true, resources: ['board'] });
    expect(out.wrap.exitOptions[0].prompt).toBe('What is 3 + 2?');
    expect(out.exitSuccessCriteria).toBe('model text');
    const before = clone(DAY);
    keepFromDay(DAY, reply(), { keepExit: true, resources: ['board'] });
    expect(DAY).toEqual(before);
  });
});

function worker(row, rewritten) {
  const deps = {
    claimOwn: jest.fn(async () => clone(row)),
    loadK5: jest.fn(async () => ({ script: clone(DAY), lang: 'en', grade: 3, subject: 'math', subjectName: 'Mathematics', pages: { start: 3, end: 4 } })),
    rewriteK5: jest.fn(async () => ({ script: rewritten, model: 'm' })),
    renderK5: jest.fn(async () => Buffer.from('%PDF')),
    bookText: jest.fn(async () => null),
    keys: { assertKeyInPrefix: (k) => k },
    upload: jest.fn(async () => {}), patchOwn: jest.fn(async () => {}), sleep: jest.fn(), now: () => 0, log: jest.fn(),
  };
  return { w: createOwnWorker(deps), deps };
}
const ANSWERS = { size: 'over70', resources: ['textbook', 'board'], level: 'behind', way: 'tarl', note: '' };
const BOOK_ROW = { id: 'own-1', user_id: 'u1', lesson_id: 'grade_3_math_ch1_seg6', lang: 'en', template_version: 'k5_own_v1', status: 'authoring', answers: ANSWERS };

describe('the grades 1–5 job', () => {
  it('bd-snkn32.58.11: a goal plan prints HER goal as its title, even when the reply puts the book\'s topic back', async () => {
    const goal = { kind: 'topic', text: 'Write a formal letter' };
    const { w, deps } = worker({ ...BOOK_ROW, answers: { ...ANSWERS, goal } }, reply());
    await w.process({ ownId: 'own-1' });
    const printed = deps.renderK5.mock.calls[0][0].script;
    expect(printed.meta.topic).toBe('Write a formal letter');
    expect(renderK5Own(printed, { lang: 'en', grade: 3 })).toContain('<h1>Write a formal letter</h1>');
    // a goal plan writes its own exit ticket about her goal: the book day's is not put back
    expect(printed.wrap.exitOptions[0].prompt).toBe('What is 3 + 2?');
    expect(deps.patchOwn.mock.calls.at(-1)[1].status).toBe('ready');
  });

  it('bd-snkn32.71: a plan made from a book day keeps the ready plan\'s exit ticket', async () => {
    const { w, deps } = worker(BOOK_ROW, reply());
    await w.process({ ownId: 'own-1' });
    const printed = deps.renderK5.mock.calls[0][0].script;
    expect(printed.wrap.exitOptions).toEqual(READY_EXIT);
    expect(printed.exitSuccessCriteria).toBe('Adds two numbers to 10');
    expect(deps.patchOwn.mock.calls.at(-1)[1].status).toBe('ready');
  });

  it('a unit day that is not one plain book day (practice, two days, half a day) keeps the reply\'s exit ticket', async () => {
    for (const unit of [{ kind: 'practice', lessons: ['a'] }, { kind: 'lesson', lessons: ['a', 'b'] }, { kind: 'lesson', lessons: ['a'], part: 1 }]) {
      const { w, deps } = worker({ ...BOOK_ROW, answers: { ...ANSWERS, unit: { unit_id: 'u', day_no: 1, of: 3, period: 35, ...unit } } }, reply());
      await w.process({ ownId: 'own-1' });
      expect(deps.renderK5.mock.calls[0][0].script.wrap.exitOptions[0].prompt).toBe('What is 3 + 2?');
    }
  });
});
