'use strict';
/**
 * q377 / bd-vsel51 — the dispute page (pure HTML), English and Urdu (Nastaliq, right to left): "Tell us what is not
 * right in this report". One card per indicator the DC gave a level to (what the DC gave, the level she thinks is right,
 * a reason, her words, the moment in the lesson), "the whole report", and one voice note. Nothing is sent before
 * "Send". Works without script (the cards are open, noscript); with script a card opens when its box is ticked.
 * Urdu words are a draft until a native check. Every value is escaped; the draft keeps what she typed after an error.
 * Rendered by dashboard/routes/coaching-report.routes.js at /cr/:token/dispute.
 */
const { esc, shell } = require('./coaching-report-style');
const { PING, voiceBlock, VOICE_JS } = require('./coach-ping-page');
const { REASONS, CODES } = require('./report-dispute-reasons');

const COPY = {
  en: {
    title: 'Tell us what is not right',
    intro: 'Choose what you disagree with, and tell us what you think is right. Your note goes to the Digital Coach team. It does not change your score.',
    dcGave: 'The Digital Coach gave',
    thinkQ: 'What level do you think is right?',
    whyQ: 'Why?',
    pickReason: 'Choose a reason',
    more: 'Say more (optional)',
    when: 'Where in the lesson? (optional, like 12:30)',
    whole: 'The whole report is not right',
    wholeWords: 'Tell us in your own words',
    voiceHead: 'Or tell us by voice',
    send: 'Send',
    back: '‹ Back to my report',
    errEmpty: 'Choose at least one thing, or “The whole report”.',
    errDetail: 'For each thing you choose, pick the level you think is right and a reason. For “Something else”, write a few words. For the whole report, write or record a note.',
    errFailed: 'We could not save this just now. Please try again in a few minutes.',
    thanks: 'We have your note. Thank you.',
    already: 'You have already told us about this report. Thank you.',
    doneTitle: 'Thank you',
    quote: 'It heard',
    link: 'Something not right in this report? Tell us',
  },
  ur: {
    title: 'ہمیں بتائیں کیا ٹھیک نہیں',
    intro: 'جس سے آپ متفق نہیں وہ چنیں، اور بتائیں کہ آپ کے خیال میں درست کیا ہے۔ آپ کا پیغام ڈیجیٹل کوچ ٹیم کو جاتا ہے۔ اس سے آپ کا اسکور نہیں بدلتا۔',
    dcGave: 'ڈیجیٹل کوچ نے دیا',
    thinkQ: 'آپ کے خیال میں درست لیول کیا ہے؟',
    whyQ: 'کیوں؟',
    pickReason: 'وجہ چنیں',
    more: 'مزید بتائیں (اختیاری)',
    when: 'سبق میں کہاں؟ (اختیاری، جیسے 12:30)',
    whole: 'پوری رپورٹ ٹھیک نہیں',
    wholeWords: 'اپنے الفاظ میں بتائیں',
    voiceHead: 'یا آواز میں بتائیں',
    send: 'بھیجیں',
    back: 'اپنی رپورٹ پر واپس',
    errEmpty: 'کم از کم ایک چیز چنیں، یا «پوری رپورٹ»۔',
    errDetail: 'جو چیز چنیں، اس کے لیے درست لیول اور وجہ چنیں۔ «کچھ اور» کے لیے چند الفاظ لکھیں۔ پوری رپورٹ کے لیے لکھیں یا ریکارڈ کریں۔',
    errFailed: 'ہم ابھی یہ محفوظ نہیں کر سکے۔ براہ کرم چند منٹ بعد دوبارہ کوشش کریں۔',
    thanks: 'ہمیں آپ کا پیغام مل گیا۔ شکریہ۔',
    already: 'آپ اس رپورٹ کے بارے میں پہلے ہی بتا چکی ہیں۔ شکریہ۔',
    doneTitle: 'شکریہ',
    quote: 'جو سنائی دیا',
    link: 'رپورٹ میں کچھ ٹھیک نہیں؟ ہمیں بتائیں',
  },
};

const langOf = (v) => (v && v.language === 'ur' ? 'ur' : 'en');
const listOf = (raw) => (Array.isArray(raw) ? raw : raw == null ? [] : [raw]).map(String);

// With script: a card's fields open when its box is ticked and the level and reason become required. Without it
// (noscript below) every card is open and the server checks the same things.
const TOGGLE_JS = `(function(){var f=document.querySelector('form.dispute');if(!f)return;
function sync(c){var on=c.querySelector('input[name=pick]').checked;c.classList.toggle('on',on);
c.querySelectorAll('input[type=radio],select[name^=reason_]').forEach(function(x){x.required=on;});}
f.querySelectorAll('.ind').forEach(function(c){var b=c.querySelector('input[name=pick]');b.addEventListener('change',function(){sync(c);});sync(c);});})();`;

const CSS = '<style>.ind .fields{display:none;margin-top:10px}.ind.on .fields{display:block}'
  + '.ind .given{font-size:15px;margin:4px 0 8px}.ind .quote{color:var(--muted);font-size:14px;margin:0 0 8px}'
  + '.dispute .pick{display:flex;gap:8px;align-items:center;min-height:44px;padding:4px 6px}'
  + '.dispute textarea{width:100%;font:inherit;padding:8px;border-radius:8px;border:1px solid currentColor;background:transparent;color:inherit;margin:0 0 8px}'
  + '.dispute select,.dispute input[type=text]{width:100%;font:inherit;padding:8px;border-radius:8px;border:1px solid currentColor;'
  + 'background:transparent;color:inherit;margin:0 0 8px}.dispute .lbl{display:block;font-weight:600;margin:10px 0 4px}'
  + '.err{background:var(--try);border:1px solid var(--amber);border-radius:12px;padding:10px 14px;margin:0 0 14px}</style>'
  + '<noscript><style>.ind .fields{display:block}</style></noscript>';

function indicatorCard(row, l, draft) {
  const c = COPY[l];
  const picked = listOf(draft.pick).includes(row.code);
  const val = (k) => (draft[k] == null ? '' : String(draft[k]));
  const given = row.scale === 'level4'
    ? `${esc(c.dcGave)}: <b>${esc(row.given)}</b>${row.givenLabel ? ` · ${esc(row.givenLabel)}` : ''}`
    : `${esc(c.dcGave)}: <b><bdi>${esc(row.given)}</bdi></b>`;
  const quote = row.evidence ? `<p class="quote">${esc(c.quote)}: ${esc(row.evidence)}</p>` : '';
  const radios = row.options.map((o) => `<label class="pick"><input type="radio" name="thinks_${esc(row.code)}" value="${esc(o.value)}"`
    + `${val(`thinks_${row.code}`) === String(o.value) ? ' checked' : ''}><span>${row.scale === 'level4' ? `${esc(o.value)} · ` : ''}${esc(o.label)}</span></label>`).join('');
  const chosen = val(`reason_${row.code}`);
  const reasons = `<option value="">${esc(c.pickReason)}</option>${CODES.map((k) => `<option value="${esc(k)}"${chosen === k ? ' selected' : ''}>${esc(REASONS[k][l])}</option>`).join('')}`;
  return `<section class="ind${picked ? ' on' : ''}"><label class="pick"><input type="checkbox" name="pick" value="${esc(row.code)}"${picked ? ' checked' : ''}>`
    + `<span><b>${esc(row.name)}</b></span></label><p class="given">${given}</p>${quote}`
    + `<div class="fields"><span class="lbl">${esc(c.thinkQ)}</span>${radios}`
    + `<label class="lbl" for="reason_${esc(row.code)}">${esc(c.whyQ)}</label><select id="reason_${esc(row.code)}" name="reason_${esc(row.code)}">${reasons}</select>`
    + `<label class="lbl" for="note_${esc(row.code)}">${esc(c.more)}</label><textarea id="note_${esc(row.code)}" name="note_${esc(row.code)}" rows="2" maxlength="500">${esc(val(`note_${row.code}`))}</textarea>`
    + `<label class="lbl" for="at_${esc(row.code)}">${esc(c.when)}</label><input type="text" id="at_${esc(row.code)}" name="at_${esc(row.code)}" inputmode="numeric" maxlength="8" dir="ltr" value="${esc(val(`at_${row.code}`))}">`
    + '</div></section>';
}

/**
 * The page. rows = indicatorsFor(...).items; opts = { action, back, error ('empty' | 'detail' | 'failed'), draft }.
 */
function renderDisputePage(view, rows, opts = {}) {
  const l = langOf(view);
  const c = COPY[l];
  const draft = opts.draft && typeof opts.draft === 'object' ? opts.draft : {};
  const offered = Array.isArray(rows) ? rows : [];
  const err = { empty: c.errEmpty, detail: c.errDetail, failed: c.errFailed }[opts.error];
  const wholeOn = draft.whole === '1' || draft.whole === 'on';
  const body = (opts.back ? `<a class="more" href="${esc(opts.back)}">${esc(c.back)}</a>` : '')
    + `<section><h1>${esc(c.title)}</h1><p class="muted">${esc(c.intro)}</p></section>`
    + (err ? `<div class="err" role="alert">${esc(err)}</div>` : '')
    + `<form class="dispute" method="post" action="${esc(opts.action || '')}">`
    + offered.map((r) => indicatorCard(r, l, draft)).join('')
    + `<section class="useful"><label class="pick"><input type="checkbox" name="whole" value="1"${wholeOn ? ' checked' : ''}><span><b>${esc(c.whole)}</b></span></label>`
    + `<label class="lbl" for="reason_text">${esc(c.wholeWords)}</label><textarea id="reason_text" name="reason_text" rows="3" maxlength="1000">${esc(draft.reason_text || '')}</textarea></section>`
    + `<section class="useful"><h2>${esc(c.voiceHead)}</h2>${voiceBlock(PING[l])}</section>`
    + `<button class="btn" type="submit">${esc(c.send)}</button></form>`
    + `${CSS}<script>${VOICE_JS}</script><script>${TOGGLE_JS}</script>`;
  return shell(l, c.title, body);
}

/** After a send: thanks (or "already"), with the way back to her card. */
function renderDisputeDone(view, opts = {}) {
  const l = langOf(view);
  const c = COPY[l];
  const body = `<section><h1>${esc(c.doneTitle)}</h1><p>${esc(opts.already ? c.already : c.thanks)}</p></section>`
    + (opts.back ? `<a class="more" href="${esc(opts.back)}">${esc(c.back)}</a>` : '');
  return shell(l, c.doneTitle, body);
}

module.exports = { renderDisputePage, renderDisputeDone, COPY };
