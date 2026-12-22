// teacher-assessment-pagefit — TA30 (bd-nr8mrm.8, FEAT-209): Check and make says when her questions need more pages than
// she set, BEFORE the paper is made. A warning, never a block: Make still sends her page count.
//
// The local stack's demo data has no Grade 4 Science book, so the class reads (options, chapters, topics) are answered by
// page.route as TA18–TA29 do; generate is caught by page.route so nothing reaches the bot. GET /config is the real one with
// the generator and page-fit switches set in the answer only (as teacher-assessment-papers does), so switching it off is
// proved on the same page without touching this run's app_settings cache.
'use strict';
const { expect, asRole } = require('../lib.cjs');

const PICKS_KEY = 'teacher-v2-assessment-new:v1';
const NEW = '/portal/teacher/assessment/new/';
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const unisolate = (s) => String(s || '').replace(/[⁦-⁩‎‏]/g, '');
const NEED_EN = 'These questions need about 4 pages. Make it 4, or remove some questions.';
const PICKS = { grade: 4, subject: 'science', subjectName: 'Science', coverBy: 'chapters', chapters: [1], seen: 0,
  typeCounts: { 'Long Questions': 10 }, typesSeeded: true, marks: null };
const NEED_UR ='یہ سوالات تقریباً 4 صفحات لیں گے۔ صفحات 4 کر دیں، یا کچھ سوالات ہٹا دیں۔';

async function ta30(page, ctx) {
  const state = { fit: true, lang: 'en' };
  await page.route('**/api/portal/me/language', (r) => (r.request().method() === 'GET'
    ? json(r, { success: true, language: state.lang, locked: false }) : r.continue()));
  await page.route('**/api/portal/config', async (route) => {
    try {
      const res = await route.fetch();
      const body = await res.json().catch(() => ({}));
      body.features = { ...(body.features || {}), assessmentGenerator: true, assessmentPageFit: state.fit };
      await json(route, body);
    } catch (_) { /* the page went on before the answer */ }
  });
  await page.route('**/api/portal/assessment/options**', (r) => {
    const q = new URL(r.request().url()).searchParams;
    return json(r, { success: true, grades: [4], maxQuestions: 50, defaultQuestions: 15,
      ...(q.get('subject') ? { types: [{ id: 'MCQs', category: 'objective' }, { id: 'Long Questions', category: 'subjective' }] }
        : q.get('grade') ? { subjects: [{ subject_key: 'science', subject: 'Science' }] } : {}) });
  });
  await page.route('**/api/portal/assessment/chapters**', (r) => json(r, { success: true,
    chapters: [{ chapter_number: 1, chapter_title: 'Living things', page_start: 1, page_end: 10, page_count: 10 }] }));
  await page.route('**/api/portal/assessment/topics**', (r) => json(r, { success: true, topics: [] }));
  const sent = [];
  await page.route('**/api/portal/assessment/generate', (r) => { sent.push(r.request().postDataJSON()); return json(r, { success: true, requestId: 'e2e-ta30' }, 202); });
  await page.route('**/api/portal/assessment/status/**', (r) => json(r, { success: true, status: 'queued' }));

  await asRole(page, ctx, 'teacher', 'teacherV2');
  // 10 long questions: about 4 pages at the tightest print step (pageEstimate.ts)
  await page.addInitScript(([k, v]) => {
    if (!sessionStorage.getItem(k + ':e2e')) { sessionStorage.setItem(k, v); sessionStorage.setItem(k + ':e2e', '1'); }
  }, [PICKS_KEY, JSON.stringify(PICKS)]);
  const open = async () => {
    await page.goto(ctx.baseUrl + NEW + 'check', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('step-next').waitFor({ timeout: 15000 });
    await page.waitForTimeout(state.lang === 'ur' ? 1600 : 300);
  };
  const pages = () => page.getByTestId('pages-limit');
  const note = async () => unisolate((await page.locator('#pages-limit-note').innerText()).trim());

  await open();
  await pages().waitFor({ timeout: 15000 });
  expect(await note() === 'Empty = no limit', 'an empty Pages box should give no warning, got ' + await note());
  await pages().fill('4');
  expect(await note() === 'Empty = no limit', '4 pages for about 4 pages of questions should give no warning, got ' + await note());
  await pages().fill('2');
  await page.getByText(NEED_EN).waitFor({ timeout: 5000 });
  await page.getByTestId('step-next').click();
  const deadline = Date.now() + 15000;
  while (!sent.length && Date.now() < deadline) await page.waitForTimeout(200);
  expect(sent.length === 1 && sent[0].pageCount === 2, 'Make should still send her page count 2, got ' + JSON.stringify(sent.map((s) => s.pageCount)));

  // Urdu: the same line, the number in Western digits
  state.lang = 'ur';
  await page.evaluate(([k, v]) => sessionStorage.setItem(k, v), [PICKS_KEY, JSON.stringify({ ...PICKS, pageCount: 2 })]);
  await open();
  await pages().waitFor({ timeout: 15000 });
  const ur = await note();
  expect(ur === NEED_UR, 'the Urdu warning should read ' + NEED_UR + ', got ' + ur);

  // the switch off: no Pages box, no warning
  state.fit = false; state.lang = 'en';
  await open();
  await page.waitForTimeout(1500);
  expect(await pages().count() === 0, 'with page-fit off Check should show no Pages box');
  expect(await page.getByText(NEED_EN).count() === 0, 'with page-fit off there should be no warning');
  return { pageCount: sent[0].pageCount, en: NEED_EN, ur };
}

// TA32 (bd-q8wt5e.6.7; the @sandbox @real-paper scenario had no id). Its Check-page half is driven here as TA30 is (reads
// and generate answered by page.route, GET /config with the page-fit switch in the answer): the empty box, the 1-5 range
// refusing 7 with nothing sent, 1 page sent as pageCount 1, and the switch off. The printed paper (one page, two columns for
// choices, one line fewer on short answers, every question kept) needs a real model-written paper: vendor calls are
// replay-only on this lane, so that half is BLOCKED once the Check half has passed.
async function ta32(page, ctx) {
  const state = { fit: true };
  await page.route('**/api/portal/me/language', (r) => (r.request().method() === 'GET'
    ? json(r, { success: true, language: 'en', locked: false }) : r.continue()));
  await page.route('**/api/portal/config', async (route) => {
    try {
      const res = await route.fetch();
      const body = await res.json().catch(() => ({}));
      body.features = { ...(body.features || {}), assessmentGenerator: true, assessmentPageFit: state.fit };
      await json(route, body);
    } catch (_) { /* the page went on before the answer */ }
  });
  await page.route('**/api/portal/assessment/options**', (r) => {
    const q = new URL(r.request().url()).searchParams;
    return json(r, { success: true, grades: [4], maxQuestions: 50, defaultQuestions: 15,
      ...(q.get('subject') ? { types: [{ id: 'MCQs', category: 'objective' }, { id: 'Short Questions', category: 'subjective' }] }
        : q.get('grade') ? { subjects: [{ subject_key: 'science', subject: 'Science' }] } : {}) });
  });
  await page.route('**/api/portal/assessment/chapters**', (r) => json(r, { success: true,
    chapters: [{ chapter_number: 1, chapter_title: 'Living things', page_start: 1, page_end: 10, page_count: 10 }] }));
  await page.route('**/api/portal/assessment/topics**', (r) => json(r, { success: true, topics: [] }));
  const sent = [];
  await page.route('**/api/portal/assessment/generate', (r) => { sent.push(r.request().postDataJSON()); return json(r, { success: true, requestId: 'e2e-ta32' }, 202); });
  await page.route('**/api/portal/assessment/status/**', (r) => json(r, { success: true, status: 'queued' }));

  await asRole(page, ctx, 'teacher', 'teacherV2');
  const picks = { ...PICKS, typeCounts: { MCQs: 15, 'Short Questions': 5 } };
  await page.addInitScript(([k, v]) => {
    if (!sessionStorage.getItem(k + ':e2e')) { sessionStorage.setItem(k, v); sessionStorage.setItem(k + ':e2e', '1'); }
  }, [PICKS_KEY, JSON.stringify(picks)]);
  const open = async () => {
    await page.goto(ctx.baseUrl + NEW + 'check', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('step-next').waitFor({ timeout: 15000 });
    await page.waitForTimeout(300);
  };
  const pages = () => page.getByTestId('pages-limit');
  const note = async () => unisolate((await page.locator('#pages-limit-note').innerText()).trim());
  const waitSent = async (n, ms = 8000) => { const d = Date.now() + ms; while (sent.length < n && Date.now() < d) await page.waitForTimeout(200); return sent.length; };

  await open();
  await pages().waitFor({ timeout: 15000 });
  const empty = { value: await pages().inputValue(), note: await note() };
  expect(empty.value === '' && empty.note === 'Empty = no limit', 'the Pages box should start empty reading "Empty = no limit", got ' + JSON.stringify(empty));
  await pages().fill('7');
  const seven = await note();
  expect(seven === '1 to 5 pages', '7 pages should read "1 to 5 pages", got ' + seven);
  await page.getByTestId('step-next').click().catch(() => {});
  expect(await waitSent(1, 4000) === 0, 'Make paper sent with 7 pages: ' + JSON.stringify(sent.map((x) => x.pageCount)));
  await pages().fill('1');
  await page.getByTestId('step-next').click();
  expect(await waitSent(1) === 1 && sent[0].pageCount === 1, 'Make should send pageCount 1, got ' + JSON.stringify(sent.map((x) => x.pageCount)));

  state.fit = false;
  await open();
  await page.waitForTimeout(1500);
  expect(await pages().count() === 0, 'with page-fit off Check should show no Pages box');
  return { blocked: 'Check half passes (empty box "Empty = no limit", 7 refused "1 to 5 pages" with nothing sent, 1 sent as pageCount 1, no box with the switch off). '
      + 'The printed paper (fitted to 1 page, every question kept) and "prints as before" need a real model-written paper; vendor calls are replay-only on this lane',
    empty, seven, sentPageCount: sent[0].pageCount };
}

module.exports = [
  { id: 'TA30', title: 'Check and make says when her questions need more pages than she set, and Make still sends', run: ta30 },
  { id: 'TA32', title: 'Teacher sets a page limit and the paper is tightened to fit it, never cutting a question', run: ta32 },
];
