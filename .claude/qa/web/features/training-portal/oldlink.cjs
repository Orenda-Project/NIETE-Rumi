// training-portal/oldlink — an old wa.me class quiz link with the redirect on (moved from training.feature @T596). The
// WhatsApp half goes through this run's mock WhatsApp: a child's never-seen phone sends the link's "QUIZ-<code>" text and the
// outbox must hold ONE message, a "Start quiz" button to the code's web page. The page half opens that button's address in
// the browser, the child plays it as a new web link would, and the teacher's class report (the scheduled quiz_video_report,
// enqueued as the scheduler would, its PDF read off the mock) lists the child.
'use strict';
const F = require('../teacher-report/fixture.cjs');   // teacher(): a teacher, class list and quiz of its own; classReport()
const base = require('../../lib.cjs');
const { L, expect } = require('./lib.cjs');
const { WAIT, onScreen } = L;
const runs = {};
const START = /^(Start quiz|کوئز شروع کریں)$/;

runs.T596 = async (page, ctx) => {
  // a class quiz whose code was written straight into the database: no web quiz anywhere, exactly an old wa.me link's code
  const T = await F.teacher(ctx, { lists: [{ grade: 5, section: 'A', kids: ['Sana Ali', 'Bilal Khan'] }], quiz: { grade: 5 } });
  // a wa.me link's code is six letters and digits (video-quiz-share CODE_RX): the fixture's own code is renamed to one
  const six = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '7');
  await ctx.sql('update quiz_share_codes set code = ' + L.q(six) + ' where id = ' + L.q(T.shareCodeId));
  T.code = six;
  const prev = {};
  const KEYS = ['web_quiz_enabled', 'web_quiz_teachers', 'web_quiz_old_link_redirect'];
  for (const k of KEYS) prev[k] = await L.one(ctx, 'select value::text from app_settings where key = ' + L.q(k));
  try {
    await F.switches(ctx, { web_quiz_enabled: true, web_quiz_teachers: 'all', web_quiz_old_link_redirect: true });   // waits out the bot's 30 s cache
    const kid = '9230066' + String(Math.floor(Math.random() * 1e5)).padStart(5, '0');
    const { last } = await base.mock(ctx, 'GET', '/outbox?to=' + kid);
    await base.mock(ctx, 'POST', '/inject', { kind: 'text', from: kid, text: 'QUIZ-' + T.code });
    await L.sleep(12000);   // everything the bot sends for that text, and nothing after it
    const items = (await base.mock(ctx, 'GET', '/outbox?to=' + kid + '&after=' + (last || 0))).items || [];
    const shape = items.map((x) => ({ type: x.type, txt: String(x.txt || '').slice(0, 160), btns: x.btns || [], url: x.cta && x.cta.url }));
    expect(items.length === 1, 'the old link got ' + items.length + ' messages, not one: ' + JSON.stringify(shape));
    const m = items[0];
    expect(m.type === 'interactive.cta_url' && (m.btns || []).some((b) => START.test(b)), 'the one message is not a "Start quiz" button: ' + JSON.stringify(shape));
    expect(/Report Teacher|Teacher/.test(m.txt) && String(m.txt).includes(T.topic), 'the greeting does not name the teacher and the topic: ' + m.txt);
    const url = m.cta && m.cta.url;
    expect(url && new RegExp('/q/' + T.code + '(\\?|$)').test(url), 'the button does not open the code\'s web page: ' + url);
    // the button's page, on the child's phone: it asks who is playing, as a new web link does
    await page.goto(L.local(ctx, url), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#wq-play', { state: 'visible', timeout: WAIT });
    await page.click('#wq-play');
    await page.waitForSelector('#wq-new, #wq-name, ' + onScreen('M4-roll') + ', ' + onScreen('M4-name') + ', ' + onScreen('M4-class'), { state: 'attached', timeout: WAIT });
    const asks = await L.screen(page);
    // the child finishes on that page, as a new child of today's path
    const name = 'Zoya' + Math.floor(Math.random() * 1e4);
    expect(await page.$('#wq-new, #wq-name'), 'the page asks ' + asks + ', not who is playing by name');
    if (await page.$('#wq-new')) await page.click('#wq-new');
    await page.fill('#wq-name', name); await page.click('#wq-start');
    // a typed name the class list does not know may be asked about once ("Is that how your name is written?"), and a code
    // two lists could be for asks the class: answered as a new child would, then question 1
    for (let i = 0; i < 4 && !(await page.$(onScreen('M6') + ' .wq-item')); i++) {
      await page.waitForSelector(onScreen('M6') + ' .wq-item, ' + onScreen('M4-class') + ', #wq button.wq-go', { state: 'visible', timeout: WAIT });
      if (await page.$(onScreen('M6') + ' .wq-item')) break;
      if (await page.$(onScreen('M4-class'))) await page.click('.wq-cls');
      else await page.click('#wq button.wq-go');
      await L.sleep(800);
    }
    await page.waitForSelector(onScreen('M6') + ' .wq-item', { state: 'visible', timeout: WAIT });
    const b = await L.boot(page);
    await L.play(page, b.quiz.questions, b.quiz.questions.length, -1);
    await L.toResults(page);
    // the teacher's class report
    const rep = await F.classReport(ctx, T, { ms: 180000 });   // the worker may still be busy with the run's read-aloud jobs
    expect(!rep.none, 'no class report reached the teacher: ' + JSON.stringify((rep.items || []).map((x) => x.type)));
    expect(name && rep.pdf.text.includes(name), 'the class report does not list ' + name + ': ' + rep.pdf.text.replace(/\s+/g, ' ').slice(0, 240));
    return { whatsapp: { messages: 1, button: m.btns, url: url.replace(T.code, '<code>') }, page: 'asks who is playing (' + asks + ')', report: name + ' listed, ' + rep.pdf.pages + ' page(s)' };
  } finally {
    for (const k of KEYS) { if (prev[k]) await base.setSetting(ctx, k, prev[k]); else await ctx.sql('delete from app_settings where key = ' + L.q(k)); }
  }
};

module.exports = { runs };
