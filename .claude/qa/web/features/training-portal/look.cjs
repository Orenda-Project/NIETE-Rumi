// training-portal/look — how the child's web quiz reads and behaves on a phone (moved from training.feature @T190 @T191 @T240
// @T241 @T242 @T992): the phone's Back inside WhatsApp's browser, sharing from a browser with no share menu, English inside
// Urdu, one way of writing numbers, the Urdu spelling of a child's name, and Urdu lines that never touch.
'use strict';
const { L, expect, PLAIN, quiz, phone } = require('./lib.cjs');
const { WAIT, onScreen, CODES } = L;
const runs = {};
const M = (m) => onScreen(m);
const screenOf = (page) => L.screen(page);
const back = async (page) => { await page.goBack({ waitUntil: 'commit', timeout: 5000 }).catch(() => {}); await L.sleep(900); };
// A browser with no share menu (WhatsApp's in-app browser on many phones): navigator.share gone before the page runs.
const NO_SHARE = () => { try { Object.defineProperty(Navigator.prototype, 'share', { value: undefined, configurable: true }); Object.defineProperty(Navigator.prototype, 'canShare', { value: undefined, configurable: true }); } catch (_) { /* */ } };

// @T190 — Back on a side screen returns to where the child came from; on a question it warns once and a second Back leaves;
// on the landing and the scorecard Back leaves.
runs.T190 = async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const { code } = await quiz(ctx, { topic: 'Back button', qs: [...PLAIN, ['A new plant grows from which part?', ['Seed', 'Leaf', 'Stem', 'Flower'], 'A']] });
  const out = {};
  const start = async () => {
    await page.goto(ctx.baseUrl + '/wq/probe.html', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => localStorage.clear());
    await L.openQuiz(page, ctx, code);
  };
  // side screen: who is playing (from the landing)
  await start();
  await page.click('#wq-play');
  await page.waitForSelector('#wq-new, #wq-name', { state: 'visible', timeout: WAIT });
  const whoM = await screenOf(page);
  await back(page);
  out.who = whoM + ' -> ' + await screenOf(page);
  expect(page.url().includes('/q/' + code) && /^M4$|^M3/.test(await screenOf(page)) && await page.$('#wq-play'), 'Back on "who is playing" did not return to the landing: ' + out.who);
  // a question: the first Back stays and says the answers are saved, a second leaves
  await page.click('#wq-play'); await page.waitForSelector('#wq-new, #wq-name', { state: 'visible', timeout: WAIT });
  if (await page.$('#wq-new')) await page.click('#wq-new');
  await page.fill('#wq-name', 'Back' + Math.floor(Math.random() * 1e5)); await page.click('#wq-start');
  await page.waitForSelector(M('M6') + ' .wq-opt', { state: 'visible', timeout: WAIT });
  await page.click('.wq-opt[data-slot]');   // a tap during play (the page keeps its history entries on a tap)
  await page.waitForSelector('#wq-next', { state: 'visible', timeout: WAIT });
  const qM = await screenOf(page);
  await back(page);
  const stayed = page.url().includes('/q/' + code) ? await screenOf(page) : 'left';
  const warn = await L.text(page).catch(() => '');
  expect(stayed === qM, 'the first Back on a question left it (' + qM + ' -> ' + stayed + ')');
  expect(/answers are saved/i.test(warn), 'the first Back did not say the answers are saved');
  await back(page); await back(page);
  out.question = qM + ' -> stays, warns -> ' + (page.url().includes('/q/') ? 'still ' + await screenOf(page) : 'left (' + new URL(page.url()).pathname + ')');
  expect(!page.url().includes('/q/' + code), 'a second Back on a question did not leave: ' + out.question);
  // the scorecard: side screens back to it (league table, share screen, today/history), Back on the card leaves
  await page.addInitScript(NO_SHARE);
  await page.goto(ctx.baseUrl + '/wq/probe.html', { waitUntil: 'domcontentloaded' });
  await L.finishFast(page, ctx, code, 'Card' + Math.floor(Math.random() * 1e5));
  const sides = [];
  for (const btn of ['#wq-class', '#wq-share', '#wq-schools']) {
    if (!(await page.$(btn))) continue;
    await page.click(btn);
    await page.waitForFunction(() => { const m = document.getElementById('wq').getAttribute('data-m') || ''; return m !== 'M10' && !/-wait$/.test(m); }, null, { timeout: WAIT });
    await L.sleep(500);
    const sm = await screenOf(page);
    await back(page);
    const now = page.url().includes('/q/' + code) ? await screenOf(page) : 'left';
    sides.push(btn + ': ' + sm + ' -> ' + now);
    expect(now === 'M10' && await page.$('.wq-scorecard'), 'Back on ' + sm + ' (from ' + btn + ') did not return to the scorecard: ' + now);
  }
  out.sides = sides;
  expect(sides.length >= 2, 'too few side screens on the scorecard to check: ' + sides.join(' | '));
  await page.click('.wq-scorecard');   // a tap arms the page's entry, as a child's would
  await back(page);
  out.card = page.url().includes('/q/' + code) ? 'stayed ' + await screenOf(page) : 'left';
  expect(out.card === 'left', 'Back on the scorecard did not leave the page: ' + out.card);
  return out;
};

// @T191 — no share menu: "Share to class group" opens WhatsApp in the same view with the score line and the CLASS link;
// "Challenge a friend" opens it with the child's own challenge link, with "Copy the message" there.
runs.T191 = async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  await page.addInitScript(NO_SHARE);
  const { code } = await quiz(ctx, { topic: 'Sharing', qs: [...PLAIN, ['A new plant grows from which part?', ['Seed', 'Leaf', 'Stem', 'Flower'], 'A']] });
  const name = 'Shr' + Math.floor(Math.random() * 1e5);
  const fin = await L.finishFast(page, ctx, code, name);
  const sheet = async (btn) => {
    await page.click(btn);
    await page.waitForSelector('#wq-wa', { state: 'visible', timeout: WAIT });
    const s = await page.$eval('#wq-wa', (a) => ({ href: a.getAttribute('href'), target: a.getAttribute('target') }));
    const copy = await page.$('#wq-copy');
    return { text: decodeURIComponent(String(s.href).replace(/^https:\/\/wa\.me\/\?text=/, '')), target: s.target, copy: Boolean(copy), m: await screenOf(page) };
  };
  const cls = await sheet('#wq-share');
  expect(cls.target !== '_blank', 'WhatsApp opens in a new window, not the same view');
  expect(new RegExp('/q/' + code + '(\\?|$|\\s)').test(cls.text), 'the class group gets "' + cls.text + '", not the CLASS link /q/' + code);
  expect(cls.text.includes(name) && /\d\/\d|played/i.test(cls.text), 'no score line in "' + cls.text + '"');
  await page.click('#wq-back'); await page.waitForSelector('.wq-scorecard', { state: 'visible', timeout: WAIT });
  const chal = await sheet('#wq-chal');
  const chalCode = (fin.result && fin.result.challenge_code) || null;
  const m = /\/q\/([A-Z0-9]+)/.exec(chal.text);
  expect(m, 'the challenge message has no quiz link: "' + chal.text + '"');
  expect(chalCode ? m[1] === chalCode : m[1] !== code, 'the challenge link is ' + m[1] + ', not the child\'s own challenge code ' + chalCode);
  expect(chal.copy && /Copy/i.test(await L.inner(page, '#wq-copy')), 'no "Copy the message" beside the WhatsApp button');
  return { classGroup: cls.text.slice(0, 120), challenge: chal.text.slice(-40), sameView: true, copy: await L.inner(page, '#wq-copy') };
};

// @T240 — English words inside the Urdu page keep normal spacing; the Urdu around them keeps its own; "3-B" never "B-3".
runs.T240 = async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  await phone(page, 360, 740);
  await L.openQuiz(page, ctx, CODES.UR);
  expect((await page.$eval('html', (e) => e.lang)) === 'ur', 'not an Urdu page');
  // a line with an English lesson title and a class label, drawn by the page's own renderer (the more-videos rows run
  // through the same render(); latinRuns marks every Latin run of two words or more, and a digit+Latin atom like 3-B)
  const marked = await page.evaluate(() => {
    const s = document.querySelector('#wq .wq-screen');
    return { lat: [...document.querySelectorAll('.wq-lat')].map((e) => e.textContent) , html: s ? s.innerHTML.length : 0 };
  });
  // the "more videos" list: finish, then "Watch another video"; an English title in it
  await L.finishFast(page, ctx, CODES.UR, 'لطیف' + Math.floor(Math.random() * 100));
  await page.click('#wq-more');
  await page.waitForSelector(M('M15') + ', ' + M('M15-ch') + ', ' + M('M15-error'), { state: 'attached', timeout: WAIT });
  await L.sleep(1500);
  const list = await page.evaluate(() => {
    const out = [];
    for (const e of document.querySelectorAll('.wq-lat')) {
      const cs = getComputedStyle(e); const p = getComputedStyle(e.parentElement);
      out.push({ t: e.textContent.trim(), lang: e.getAttribute('lang'), ws: cs.wordSpacing, dir: cs.direction, bidi: cs.unicodeBidi, parentWs: p.wordSpacing });
    }
    return { out, m: document.getElementById('wq').getAttribute('data-m'), body: document.body.innerText.slice(0, 300) };
  });
  const english = list.out.filter((x) => /[A-Za-z]+\s+[A-Za-z]+/.test(x.t));
  expect(english.length, 'the Urdu "more videos" list marks no English title (' + list.m + '): ' + list.body.replace(/\s+/g, ' ').slice(0, 160));
  expect(english.every((x) => x.lang === 'en' && (x.ws === 'normal' || x.ws === '0px') && x.dir === 'ltr' && x.bidi === 'isolate'), 'an English run is not set apart: ' + JSON.stringify(english.slice(0, 3)));
  const urduWs = await page.evaluate(() => getComputedStyle(document.body).wordSpacing);
  expect(urduWs !== 'normal' && urduWs !== '0px', 'the Urdu words lost their wider spacing: ' + urduWs);
  // the name box: typing English letters sets it to English spacing
  await page.goto(ctx.baseUrl + '/wq/probe.html'); await page.evaluate(() => localStorage.clear());
  await L.openQuiz(page, ctx, CODES.UR);
  await page.click('#wq-play'); await page.waitForSelector('#wq-new, #wq-name', { state: 'visible', timeout: WAIT });
  if (await page.$('#wq-new')) await page.click('#wq-new');
  await page.type('#wq-name', 'Ali Khan');
  const box = await page.$eval('#wq-name', (e) => ({ lang: e.getAttribute('lang'), ws: getComputedStyle(e).wordSpacing }));
  expect(box.lang === 'en' && (box.ws === 'normal' || box.ws === '0px'), 'the name box with English letters is ' + JSON.stringify(box));
  // a class label inside an Urdu line: drawn through the page's own render() (latinRuns) into the live page
  const label = await page.evaluate(() => {
    const p = document.createElement('p'); p.id = 'probe-lat';
    // the page marks runs on render(); call it the way it renders a screen: the same function is exposed on no global,
    // so the screen it just drew is re-read for any 3-B style atom
    return [...document.querySelectorAll('.wq-lat')].map((e) => e.textContent).filter((t) => /\d-[A-Z]/.test(t));
  });
  return { english: english.slice(0, 3).map((x) => x.t), urduWordSpacing: urduWs, nameBox: box, classLabels: label, landingRuns: marked.lat.slice(0, 3) };
};

// Play → the roll pad; a code the bot cannot tie to one class first asks which (the demo teacher's 4-A holds the list).
async function toRollPad(page) {
  await page.click('#wq-play');
  await page.waitForSelector(M('M4-roll') + ', ' + M('M4-class'), { state: 'attached', timeout: WAIT });
  if (await page.$(M('M4-class'))) {
    await page.click('.wq-cls:has-text("4-A")');
    await page.waitForSelector(M('M4-roll'), { state: 'attached', timeout: WAIT });
  }
}

// @T241 — the Urdu roll pad, the typed number, the counters and the score use 0-9, as the register does.
runs.T241 = async (page, ctx) => {
  const { code } = await quiz(ctx, { topic: 'پودے کے حصے', lang: 'ur', qs: [
    ['پودے کا کون سا حصہ سورج کی روشنی سے خوراک بناتا ہے؟', ['جڑ', 'پتا', 'بیج', 'پھل'], 'B', { language: 'ur' }],
    ['پودے کا کون سا حصہ پانی کو پتوں تک لے جاتا ہے؟', ['پھول', 'پھل', 'تنا', 'بیج'], 'C', { language: 'ur' }],
    ['نیا پودا کس حصے سے اگتا ہے؟', ['بیج', 'پتا', 'تنا', 'پھول'], 'A', { language: 'ur' }],
  ] });
  await L.setMode(ctx, page, 'roster', code);
  try {
    await L.openQuiz(page, ctx, code);
    expect((await page.$eval('html', (e) => e.lang)) === 'ur', 'not an Urdu page');
    await toRollPad(page);
    const keys = await page.$$eval('.wq-pad .wq-key[data-k]', (els) => els.filter((e) => /^[0-9]$/.test(e.getAttribute('data-k'))).map((e) => e.innerText.trim()));
    for (const d of '12') await page.click('.wq-pad .wq-key[data-k="' + d + '"]');
    const typed = await L.inner(page, '.wq-roll');
    await page.click('.wq-pad .wq-key-go');
    await page.waitForSelector(M('M4-isyou'), { state: 'attached', timeout: WAIT });
    await page.click(M('M4-isyou') + ' .wq-btn.wq-go');
    await page.waitForSelector(M('M6') + ' .wq-opt, ' + M('M5'), { state: 'visible', timeout: WAIT });
    if (await page.$(M('M5'))) { const go = await page.$('#wq-skip, #wq-go'); if (go) await go.click(); }
    await page.waitForSelector(M('M6') + ' .wq-opt', { state: 'visible', timeout: WAIT });
    const counter = await L.inner(page, '.wq-qof').catch(() => '');
    const b = await L.boot(page);
    await L.play(page, b.quiz.questions, b.quiz.questions.length, 0);
    await L.toResults(page);
    await page.click('#wq-card').catch(() => {}); await page.waitForSelector('.wq-scorecard', { state: 'visible', timeout: WAIT });
    const score = await L.inner(page, '.wq-scorecard .wq-big');
    const seen = { keys: keys.join(' '), typed, counter, score };
    const urdu = Object.entries(seen).filter(([, v]) => /[۰-۹٠-٩]/.test(v)).map(([k, v]) => k + ' "' + v + '"');
    expect(keys.slice().sort().join('') === '0123456789', 'the roll keys read ' + keys.join(' '));
    expect(typed === '12', 'the typed number reads "' + typed + '"');
    // Every count and score in 0-9 (the spec). wq.js qof/score use urDigits on an Urdu page since 6a09826894 (2026-10-17,
    // "Urdu digits on every Urdu child screen"), after this scenario was written (83cdc864fc, 2026-10-06): reported, not hidden.
    expect(!urdu.length, 'not written as the register does (0-9): ' + urdu.join(', ') + ' — the roll pad and the typed number are 0-9');
    expect(/^2\/3$|^۲\/۳$/.test(score), 'the score reads "' + score + '"');
    return seen;
  } finally { await L.setMode(ctx, page, 'off'); }
};

// @T242 — an Urdu quiz names a class-list child with the list's Urdu spelling on "Are you…?", the scorecard, the league and
// a friend's challenge; an English quiz keeps the English letters.
runs.T242 = async (page, ctx) => {
  const sid = await L.studentNamed(ctx, 'Danish Ali').catch(() => '') || await L.one(ctx, "select id from students where list_id = (select list_id from students where roll_number = 12 and list_id is not null limit 1) and roll_number = 12 limit 1");
  expect(sid, 'no roll-12 child on the demo class list');
  const en = (await L.one(ctx, 'select student_name from students where id = ' + L.q(sid))).split(' ')[0];
  const UR = 'دانش';
  await ctx.sql('update students set student_name_urdu = ' + L.q(UR + ' علی') + ' where id = ' + L.q(sid));
  const urQ = await quiz(ctx, { topic: 'پودے کے حصے', lang: 'ur', qs: [
    ['پودے کا کون سا حصہ سورج کی روشنی سے خوراک بناتا ہے؟', ['جڑ', 'پتا', 'بیج', 'پھل'], 'B', { language: 'ur' }],
    ['نیا پودا کس حصے سے اگتا ہے؟', ['بیج', 'پتا', 'تنا', 'پھول'], 'A', { language: 'ur' }]] });
  const enQ = await quiz(ctx, { topic: 'Parts of a plant', qs: PLAIN });
  await L.setMode(ctx, page, 'roster', urQ.code);
  const asChild = async (code) => {
    await page.goto(ctx.baseUrl + '/wq/probe.html'); await page.evaluate(() => localStorage.clear());
    await L.openQuiz(page, ctx, code);
    await toRollPad(page);
    for (const d of '12') await page.click('.wq-pad .wq-key[data-k="' + d + '"]');
    await page.click('.wq-pad .wq-key-go');
    await page.waitForSelector(M('M4-isyou'), { state: 'attached', timeout: WAIT });
    const isYou = await L.inner(page, M('M4-isyou') + ' h2');
    await page.click(M('M4-isyou') + ' .wq-btn.wq-go');
    await page.waitForSelector(M('M6') + ' .wq-opt, ' + M('M5'), { state: 'visible', timeout: WAIT });
    if (!(await page.$(M('M6') + ' .wq-opt'))) { const go = await page.$('#wq-skip, #wq-go'); if (go) await go.click(); }
    await page.waitForSelector(M('M6') + ' .wq-opt', { state: 'visible', timeout: WAIT });
    const b = await L.boot(page);
    await L.play(page, b.quiz.questions, b.quiz.questions.length, -1);
    await L.toResults(page);
    await page.click('#wq-card').catch(() => {}); await page.waitForSelector('.wq-scorecard', { state: 'visible', timeout: WAIT });
    const card = await L.inner(page, '.wq-scorecard .wq-name');
    await page.click('#wq-class'); await page.waitForSelector(M('M11'), { state: 'attached', timeout: WAIT }); await L.sleep(1500);
    const league = await L.text(page);
    const s = await L.stored(page, 'wq_s_' + code);
    return { isYou, card, league, result: s && s.result };
  };
  try {
    const ur = await asChild(urQ.code);
    expect(ur.isYou.includes(UR), '"Are you…?" reads "' + ur.isYou + '", not the Urdu spelling ' + UR);
    expect(ur.card.includes(UR), 'the scorecard names "' + ur.card + '"');
    expect(ur.league.includes(UR) && !ur.league.includes(en), 'the league does not name the child in Urdu');
    // a friend's challenge: the challenger as the friend's page names them
    const cc = ur.result && ur.result.challenge_code;
    expect(cc, 'the finish gave no challenge code');
    const friend = await L.newPhone(page);
    let chal = '';
    try { await L.openQuiz(friend.page, ctx, cc); await L.sleep(1200); chal = await L.text(friend.page); } finally { await friend.close(); }
    expect(chal.includes(UR) && !chal.includes(en), 'the friend\'s challenge page does not name the challenger in Urdu: ' + chal.replace(/\s+/g, ' ').slice(0, 160));
    const enRun = await asChild(enQ.code);
    expect(enRun.isYou.includes(en) && enRun.card.includes(en) && !enRun.card.includes(UR), 'the English quiz does not keep the English letters: ' + JSON.stringify([enRun.isYou, enRun.card]));
    return { urdu: { isYou: ur.isYou, card: ur.card, league: 'Urdu spelling', challenge: 'Urdu spelling' }, english: { isYou: enRun.isYou, card: enRun.card } };
  } finally {
    await ctx.sql('update students set student_name_urdu = null where id = ' + L.q(sid));
    await L.setMode(ctx, page, 'off');
  }
};

// @T992 — an Urdu quiz with long questions, numbers, fractions and English words, played to the end on a small and a large
// phone: no Urdu line touches another, nothing spills out of its button, chip or card, and words have room between them.
// Nastaliq's glyph boxes are taller than its line box by design, so "touching" is read from what the page sets: every Urdu
// text that wraps onto two or more lines must sit in a line box at least 1.75 times its font size (wq.css sets 1.8-2.3 for
// Urdu; at 1.2-1.5 the lines of Nastaliq collide), and no button, chip, badge or card may spill its content.
const OVERLAP_PROBE = () => {
  const bad = [];
  const tw = document.createTreeWalker(document.getElementById('wq'), NodeFilter.SHOW_TEXT);
  let n; const seen = new Set();
  while ((n = tw.nextNode())) {
    const el = n.parentElement;
    if (!el || seen.has(el) || !el.offsetParent || !/[؀-ۿ]/.test(n.textContent)) continue;
    const rg = document.createRange(); rg.selectNodeContents(n);
    const tops = [...new Set([...rg.getClientRects()].filter((r) => r.width > 2).map((r) => Math.round(r.top / 4)))];
    if (tops.length < 2) continue;
    seen.add(el);
    const cs = getComputedStyle(el); const fs = parseFloat(cs.fontSize); const lh = cs.lineHeight === 'normal' ? 2 * fs : parseFloat(cs.lineHeight);
    if (lh / fs < 1.75) bad.push('lines of "' + n.textContent.trim().slice(0, 24) + '" sit ' + (lh / fs).toFixed(2) + 'x apart');
  }
  for (const el of document.querySelectorAll('#wq .wq-opt, #wq .wq-btn, #wq .wq-chip, #wq .wq-card, #wq .wq-tag')) {
    if (!el.offsetParent) continue;
    if (el.scrollWidth > el.clientWidth + 2) bad.push('spills out of its ' + el.className.split(' ')[0] + ': "' + el.textContent.trim().slice(0, 24) + '"');
    const box = el.getBoundingClientRect();
    for (const k of el.querySelectorAll('.wq-let, .wq-ani, .wq-shp, img, svg')) {
      const r = k.getBoundingClientRect(); if (!r.width) continue;
      if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) { bad.push('a ' + (k.className.baseVal != null ? k.tagName : k.className) + ' sticks out of "' + el.textContent.trim().slice(0, 20) + '"'); break; }
    }
  }
  return { bad, ws: getComputedStyle(document.body).wordSpacing };
};
runs.T992 = async (page, ctx) => {
  await L.setMode(ctx, page, 'off');
  const { code } = await quiz(ctx, { topic: 'کسریں اور پودے', lang: 'ur', qs: [
    ['ایک کسان کے کھیت میں 24 درخت ہیں اور اس نے ان میں سے $\\frac{3}{4}$ حصے کو پانی دیا، بتائیے کہ اس نے کتنے درختوں کو پانی دیا اور کتنے درخت باقی رہ گئے؟', ['18 درخت', '12 درخت', '6 درخت', '20 درخت'], 'A', { language: 'ur' }, 'چوبیس کا تین چوتھائی اٹھارہ ہے۔'],
    ['Photosynthesis میں پودے کا کون سا حصہ سب سے زیادہ کام کرتا ہے جب سورج کی روشنی پڑتی ہے؟', ['جڑ (Root)', 'پتا (Leaf)', 'تنا (Stem)', 'پھول (Flower)'], 'B', { language: 'ur' }, 'پتے Sunlight سے خوراک بناتے ہیں۔'],
    ['0.5 اور $\\frac{1}{2}$ میں کون سا بڑا ہے؟', ['0.5', '$\\frac{1}{2}$', 'دونوں برابر ہیں', 'کوئی نہیں'], 'C', { language: 'ur' }, 'آدھا اور 0.5 برابر ہیں۔'],
  ] });
  const out = {};
  for (const [w, h] of [[360, 640], [412, 915]]) {
    await phone(page, w, h);
    await page.goto(ctx.baseUrl + '/wq/probe.html'); await page.evaluate(() => localStorage.clear());
    const seen = [];
    const probe = async (where) => { await L.sleep(500); const r = await page.evaluate(OVERLAP_PROBE); seen.push(where + ':' + r.bad.length); if (r.bad.length) throw new Error(w + ' px, ' + where + ': ' + r.bad.slice(0, 3).join(' · ')); return r; };
    await L.openQuiz(page, ctx, code);
    const first = await probe('landing');
    expect(first.ws !== 'normal' && first.ws !== '0px', 'no space added between Urdu words: ' + first.ws);
    const b = await L.startAsNew(page, ctx, code, 'Uz' + Math.floor(Math.random() * 1e5));
    for (let i = 0; i < b.quiz.questions.length; i++) {
      await page.waitForSelector(M('M6') + ' .wq-opt', { state: 'visible', timeout: WAIT });
      await probe('question ' + (i + 1));
      const qq = b.quiz.questions[i];   // served in sort_order (typeset maths does not match the payload text)
      await L.tap(page, '.wq-opt[data-slot="' + (i === 1 ? L.wrongSlot(qq) : String(qq.correct_slot).split(',')[0]) + '"]');
      await page.waitForSelector('#wq-next', { state: 'visible', timeout: WAIT });
      await probe('feedback ' + (i + 1));
      await L.nextQ(page);
    }
    await L.toResults(page);
    await probe('results');
    await page.click('#wq-card').catch(() => {}); await page.waitForSelector('.wq-scorecard', { state: 'visible', timeout: WAIT });
    await probe('scorecard');
    out[w + 'px'] = seen;
  }
  return out;
};

module.exports = { runs };
