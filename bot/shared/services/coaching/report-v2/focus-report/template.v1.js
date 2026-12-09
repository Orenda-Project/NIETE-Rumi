'use strict';
/**
 * Queue #444 (bd-edo026) — the focused report page, design v1: ONE skill. A phone-width card (480 px, like the slim
 * card) in the NIETE palette: the skill's name, a four-step ladder with where she is today (no number, no percentage),
 * what was heard, one or two real lines, the one thing to try, and a line that says it is one skill at a time.
 *
 * vm = { language, brand, teacherName, date, view (view.js), content ({topic, heard, quotes[], try_this, encouragement}) }
 * buildFocusReportHtml(vm) → HTML for htmlToImage (selector '.report', width 480).
 */

const { wrapLatinRuns } = require('../../../../templates/latin-runs');
const { fontFaces, esc } = require('../hero-report.template');
const { PALETTES } = require('../hero-report.style');

const W = {
  en: {
    eyebrow: 'YOUR FOCUS SKILL', where: 'Where you are today', heard: 'What I heard', tryh: '★ Try this next lesson',
    notCovered: "The recording didn't cover this part of the lesson.", next: 'The next step up',
    foot: 'One skill at a time. We will listen for it again in your next recording.', made: (n) => `Made for you, ${n}`,
    caption: (d, t) => `📋 Your focus report${t ? ` · ${t}` : ''}${d ? ` · ${d}` : ''}`,
  },
  ur: {
    eyebrow: 'آپ کی توجہ کی مہارت', where: 'آج آپ کہاں ہیں', heard: 'میں نے کیا سنا', tryh: '★ اگلے سبق میں آزمائیں',
    notCovered: 'ریکارڈنگ میں سبق کا یہ حصہ نہیں آیا۔', next: 'اگلا قدم',
    foot: 'ایک وقت میں ایک مہارت۔ اگلی ریکارڈنگ میں ہم اسے دوبارہ سنیں گے۔', made: (n) => `خاص آپ کے لیے، ${n}`,
    caption: (d, t) => `📋 آپ کی توجہ کی رپورٹ${t ? ` · ${t}` : ''}${d ? ` · ${d}` : ''}`,
  },
};

function buildFocusReportHtml(vm) {
  const ur = vm.language === 'ur';
  const S = ur ? W.ur : W.en;
  const P = PALETTES[vm.brand] || PALETTES.niete;
  const T = (s) => (ur ? wrapLatinRuns(esc(s), { token: "[A-Za-z0-9'’.\\-]", requireLetter: true }) : esc(s));
  const v = vm.view || {};
  const c = vm.content || {};
  const body = ur ? `'NastaliqUrdu','Lexend',serif` : `'Lexend','NastaliqUrdu',sans-serif`;
  const lh = ur ? '1.95' : '1.45';
  const covered = v.status === 'levelled';
  const ladder = (v.ladder || []).map((s) => `<div class="step${s.here ? ' here' : ''}"><i></i><span>${T(s.name || '')}</span></div>`.replace('class="step here"', 'class="here step"')).join('');
  const meta = [T([vm.teacherName, c.topic].filter(Boolean).join(' · ')), vm.date ? `<bdi class="ltr">${esc(vm.date)}</bdi>` : ''].filter(Boolean).join(' · ');
  const quotes = (Array.isArray(c.quotes) ? c.quotes : []).filter((q) => q && q.quote).slice(0, 2)
    .map((q) => `<div class="q"><bdi class="ltr">“${esc(q.quote)}”</bdi>${q.note ? `<p>${T(q.note)}</p>` : ''}</div>`).join('');

  return `<!doctype html><html lang="${ur ? 'ur' : 'en'}" dir="${ur ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>
  ${fontFaces()}
  *{box-sizing:border-box;margin:0}
  body{background:${P.pageBg};font-family:${body};color:${P.text}}
  .report{width:480px;padding:14px;display:grid;gap:12px;background:${P.pageBg}}
  .ltr,bdi{direction:ltr;unicode-bidi:isolate;font-family:'Lexend',sans-serif}
  .hd{background:${P.deep};color:#fff;border-radius:16px;padding:18px 20px}
  .eb{font-size:11px;letter-spacing:${ur ? '0' : '.12em'};color:${P.eyebrow};font-weight:700}
  .sk{font-size:21px;font-weight:700;line-height:${ur ? '1.8' : '1.3'};margin-top:6px}
  .mt{font-size:12px;color:${P.who};margin-top:8px;line-height:${lh}}
  .card{background:#fff;border-radius:16px;padding:16px 18px}
  .lb{font-size:12px;font-weight:700;color:${P.mid};letter-spacing:${ur ? '0' : '.06em'};margin-bottom:10px}
  .lad{display:flex;gap:6px}
  .step{flex:1;text-align:center;font-size:10.5px;color:${P.quiet};line-height:1.35}
  .step i{display:block;height:8px;border-radius:4px;background:${P.barBg};margin-bottom:6px}
  .here i{background:${P.barHigh}}
  .here{color:${P.inkHead};font-weight:700}
  .tx{font-size:14px;line-height:${lh};color:${P.ink}}
  .nx{font-size:12.5px;line-height:${lh};color:${P.note};margin-top:10px}
  .q{margin-top:10px;background:${P.momentBg};border-radius:12px;padding:10px 12px;font-size:13px;color:${P.inkHead}}
  .q p{font-size:12px;color:${P.note};margin-top:4px;line-height:${lh}}
  .try{background:${P.tryGrad};color:#fff;border-radius:16px;padding:16px 18px}
  .try .lb{color:${P.tryLabel}}
  .try .tx{color:#fff;font-weight:700;font-size:15px}
  .ft{font-size:11.5px;color:${P.faint};text-align:center;line-height:${lh};padding:2px 8px}
  .nc{font-size:13px;color:${P.note};line-height:${lh}}
  </style></head><body><div class="report">
  <div class="hd"><div class="eb">${T(S.eyebrow)}</div><div class="sk">${T(v.name || '')}</div><div class="mt">${meta}</div></div>
  <div class="card"><div class="lb">${T(S.where)}</div>
    ${covered ? `<div class="lad">${ladder}</div>` : `<div class="tx">${T(S.notCovered)}</div>`}
    ${covered && v.nextLevel ? `<div class="nx"><b>${T(S.next)}:</b> ${T(v.nextLevel)}</div>` : ''}
  </div>
  ${c.heard ? `<div class="card"><div class="lb">${T(S.heard)}</div><div class="tx">${T(c.heard)}</div>${quotes}</div>` : ''}
  ${c.try_this ? `<div class="try"><div class="lb">${T(S.tryh)}</div><div class="tx">${T(c.try_this)}</div></div>` : ''}
  ${c.encouragement ? `<div class="nc" style="text-align:center">${T(c.encouragement)}</div>` : ''}
  <div class="ft">${T(S.foot)}<br>${T(S.made(vm.teacherName || ''))}</div>
  </div></body></html>`;
}

const buildFocusCaption = (vm) => (vm.language === 'ur' ? W.ur : W.en).caption(vm.date, (vm.content || {}).topic);

module.exports = { buildFocusReportHtml, buildFocusCaption };
