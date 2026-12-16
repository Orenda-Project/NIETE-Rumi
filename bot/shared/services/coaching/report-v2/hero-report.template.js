/**
 * Coaching Report v2 — Hero template.
 *
 * The unified "celebration" report renderer: an A4 one-pager (photo hero + big header
 * score under the Rumi mark + a 2-column body: domain scorecard | one moment + strength +
 * horizon + an LTR journey trend + a next-step). Rendered as an image (a tall single card),
 * delivered as an inline PNG with a short caption (date + topic).
 *
 * Consumes a viewModel: score adapter + narrative pass + a next-step action + trend.
 * Language-aware: en/sw LTR (Lexend + Fraunces serif), ur/ar RTL (Nastaliq / Naskh). All
 * fonts + the Rumi mark are base64-embedded — NO network at render time.
 *
 * buildHeroReportHtml(vm) → HTML string for an image renderer (selector '.report', width 794).
 */

const { wrapLatinRuns } = require('../../../templates/latin-runs');
const fs = require('fs');
const path = require('path');

const ASSET = (p) => {
  try { return fs.readFileSync(path.join(__dirname, '..', '..', '..', p)).toString('base64'); }
  catch { return ''; }
};
const A = {
  logoWhite: ASSET('assets/niete-mark-ondark.png'),
  logoNavy: ASSET('assets/niete-mark-onlight.png'),
  lexR: ASSET('fonts/Lexend-Regular.ttf'),
  lexB: ASSET('fonts/Lexend-Bold.ttf'),
  frauR: ASSET('fonts/Fraunces-Regular.ttf'),
  frauB: ASSET('fonts/Fraunces-SemiBold.ttf'),
  nastR: ASSET('fonts/NotoNastaliqUrdu-Regular.ttf'),
  nastB: ASSET('fonts/NotoNastaliqUrdu-Bold.ttf'),
  naskR: ASSET('fonts/NotoNaskhArabic-Regular.ttf'),
  naskB: ASSET('fonts/NotoNaskhArabic-Bold.ttf'),
};

const { PALETTES, MARKS_WORD, NOT_ASSESSED_FALLBACK, CHROME } = require('./hero-report.style');

const EN_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function esc(s) { return String(s == null ? '' : s).replace(/[&<>]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[m])); }

/** Short caption that accompanies the report image (date + inferred topic). */
function buildReportCaption(vm) {
  const C = CHROME[vm.language] || CHROME.en;
  // bd-r2uzg1.23.12 (call 27A): whose report it is, on its own line under the caption ("DC observation · from your own
  // recording"). No source: the caption is as before.
  return [C.caption(vm.date || '', vm.topic || ''), vm.source].filter(Boolean).join('\n');
}

function fontFaces() {
  return `
  @font-face{font-family:'Lexend';font-weight:400;src:url(data:font/ttf;base64,${A.lexR})}
  @font-face{font-family:'Lexend';font-weight:700;src:url(data:font/ttf;base64,${A.lexB})}
  @font-face{font-family:'Fraunces';font-weight:400;src:url(data:font/ttf;base64,${A.frauR})}
  @font-face{font-family:'Fraunces';font-weight:600;src:url(data:font/ttf;base64,${A.frauB})}
  @font-face{font-family:'NastaliqUrdu';font-weight:400;src:url(data:font/ttf;base64,${A.nastR})}
  @font-face{font-family:'NastaliqUrdu';font-weight:700;src:url(data:font/ttf;base64,${A.nastB})}
  @font-face{font-family:'NaskhArabic';font-weight:400;src:url(data:font/ttf;base64,${A.naskR})}
  @font-face{font-family:'NaskhArabic';font-weight:700;src:url(data:font/ttf;base64,${A.naskB})}`;
}

/** Always-LTR trend with English date labels, regardless of report language. */
function ltrTrend(points, peak, P, w = 700, h = 110) {
  if (!points || points.length < 2) return '';
  const pad = 24, lo = 35, hi = 95, base = h - 28;
  const xs = (i) => pad + (i * (w - pad * 2)) / (points.length - 1);
  const ys = (v) => 26 + (1 - (v - lo) / (hi - lo)) * (base - 26);
  const line = points.map((p, i) => `${xs(i)},${ys(p.pct)}`).join(' ');
  const area = `${xs(0)},${base} ${line} ${xs(points.length - 1)},${base}`;
  const peakI = points.findIndex((p) => p.pct === peak);
  const mon = (d) => { const x = new Date(String(d) + 'T00:00:00'); return Number.isNaN(x.getTime()) ? '' : `${x.getDate()} ${EN_MON[x.getMonth()]}`; };
  const dots = points.map((p, i) =>
    `<circle cx="${xs(i)}" cy="${ys(p.pct)}" r="${i === peakI ? 6 : 4}" fill="${i === peakI ? P.trendPeak : P.deep}"/>`
    + (i === peakI ? `<text x="${xs(i)}" y="${ys(p.pct) - 12}" text-anchor="middle" font-size="14" font-weight="700" fill="${P.deep}" font-family="Lexend">${p.pct}%</text>` : '')
    + `<text x="${xs(i)}" y="${base + 19}" text-anchor="middle" font-size="12" fill="${P.faint}" font-family="Lexend">${mon(p.date)}</text>`).join('');
  return `<div style="direction:ltr"><svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}"><polygon points="${area}" fill="${P.trendArea}"/><polyline points="${line}" fill="none" stroke="${P.deep}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${dots}</svg></div>`;
}

/**
 * @param {object} vm viewModel
 * @returns {string} HTML for an image renderer (selector '.report', width 794)
 */
function buildHeroReportHtml(vm) {
  const lang = vm.language || 'en';
  const P = PALETTES[vm.brand] || PALETTES.default;
  const RTL = lang === 'ur' || lang === 'ar';
  // The fixed CHROME (celebration eyebrow, section labels, "one thing to try next
  // class") always renders in English, even for ur/ar/sw reports. Only the
  // LLM-generated BODY (affirmation, moment, strength copy) stays in `lang`, and
  // layout stays RTL for ur/ar. The card heading is chrome, so it is English too.
  const C = CHROME.en;
  // bd-osmk0 — the Urdu/Arabic faces are a PERMANENT FALLBACK in EVERY branch,
  // never gated on `lang`. `lang` here is only as trustworthy as its source, and
  // its source includes `session.transcript_language` — an STT label. Since
  // 2026-08-11 Soniox has labelled Urdu classroom audio `en`/`hindi`/`javanese`,
  // which drove Urdu-bodied reports down the Latin arm, where nothing in the
  // stack covered Urdu. Railway's Chromium has no system fonts, so those glyphs
  // painted as tofu boxes (44 reports); macOS substitutes a system Nastaliq,
  // which is exactly why it always looked right locally. Latin still resolves to
  // Lexend/Fraunces first — the fallbacks only catch what those cannot draw.
  // Same fix bd-2644 applied to the coach card.
  const NON_LATIN = `'NastaliqUrdu','NaskhArabic'`;
  const headFam = RTL ? (lang === 'ar' ? `'NaskhArabic','NastaliqUrdu',serif` : `'NastaliqUrdu','NaskhArabic',serif`) : `'Fraunces',${NON_LATIN},serif`;
  const bodyFam = RTL ? (lang === 'ar' ? `'NaskhArabic','NastaliqUrdu',serif` : `'NastaliqUrdu','NaskhArabic',serif`) : `'Lexend',${NON_LATIN},sans-serif`;
  const dir = RTL ? 'rtl' : 'ltr';

  // Latin runs in RTL text, one isolate per English phrase. The run, its
  // joiners ("&", "·", spaces between two English words) and its entity
  // handling are templates/latin-runs.js, shared with the quiz documents: this
  // copy used to cut entities out before matching, so "Think & Share" became
  // two isolates and read back to front ("Share & Think").
  // The word rule is this document's own, unchanged:
  //  - digits are part of a run ("3 plus 7 makes 10" once matched as two
  //    letter-only runs and the RTL line repainted it "10 makes 7 plus 3");
  //  - a run with NO Latin letter (a bare score "31", "75", a marks fraction)
  //    is left untouched (requireLetter), so numeric chrome renders as before.
  const wrapLatin = (html) => (!RTL ? html
    : wrapLatinRuns(html, { token: "[A-Za-z0-9'’.\\-]", requireLetter: true }));
  const T = (s) => wrapLatin(esc(s));

  const n = vm.narrative || {};
  // overall null (a v6 record with no numeric level, or a broken recording): no percentage is drawn anywhere. The footnote
  // box (vm.partialNote, FDE only) adds its rule and its block only when there is a note, so a FICO page's HTML is byte for
  // byte as before (bd-ra8xu.51).
  const score = vm.score || {};
  const peak = (vm.trend && vm.trend.length) ? Math.max(...vm.trend.map((t) => t.pct)) : score.overall;
  const marksLine = (score.marks != null && score.max != null) ? `${score.marks}/${score.max}${MARKS_WORD[lang] || ''}` : '';
  const moment = (n.moments || [])[0];
  const logo = (b64, cls) => b64 ? `<img class="${cls}" src="data:image/png;base64,${b64}" alt="NIETE">` : '';
  // Queue #230: with a title (report-title.js buildReportTitle) the hero is a title block; without one, as before.
  const TB = vm.title && vm.title.text ? vm.title : null;
  const scoreHtml = score.overall == null ? '' : `<div class="hscore"><div class="p">${score.overall}%</div>${marksLine ? `<div class="s">${marksLine}</div>` : ''}</div>`;

  // Domain-altitude scorecard (e.g. MEWAKA: 6 rows w/ proportional bar). Indicator-altitude
  // frameworks render rows the same way (score/max + bar).
  // bd-1t1wz (ports the main bot's bd-43483): each scored domain carries a
  // one-line "Why:" past-tense diagnosis under its bar. The LABEL localises
  // with the report language (matches the Sindh/RWP reference design); the
  // diagnosis text arrives already in the report language from the narrative.
  const whyLabel = lang === 'ur' ? 'کیوں' : (lang === 'ar' ? 'لماذا' : 'Why');
  const whyLine = (cls, text) => text ? `<div class="${cls}"><span class="why-l">${T(whyLabel)}:</span> ${T(text)}</div>` : '';
  // A section that was not assessed has no fraction and no bar: there is one row
  // renderer, and left to itself it prints the literal string "null/null" over a
  // zero-width bar, which reads as a section she scored nothing on. The words go
  // where the fraction would be, and the row keeps its why line explaining why
  // there is no number.
  // bd-r2uzg1.23.11 (queue #274, call 23A; ICT sheet DC 128; the operator 26 Nov: "Make these percentages, but do show a
  // small fraction too, greyed out"): each section reads as its percentage, its points a small grey fraction under it, as
  // #293's observer score card. Readers stopped adding up fractions out of different totals. The headline is unchanged.
  // Only on a scored report: a report with no overall (FDE's Maths & Science and General forms, levels and yes/no by
  // design, "no total") keeps its plain "x/n" and shows no percentage anywhere, as before.
  const scored = score.overall != null;
  const sectionPct = (g) => (Number.isFinite(Number(g.pct)) && g.pct !== null
    ? Math.round(Number(g.pct)) : (g.max ? Math.round((100 * g.score) / g.max) : 0));
  const scorecard = (vm.groups || []).map((g) => (g.notAssessed
    ? `
    <div class="sc-row">
      <div class="sc-h"><span class="sc-n">${T(g.name)}</span><span class="sc-s sc-na">${T(g.notAssessedWords || NOT_ASSESSED_FALLBACK)}</span></div>
      ${whyLine('sc-why', g.why)}
    </div>`
    : `
    <div class="sc-row">
      <div class="sc-h"><span class="sc-n">${T(g.name)}</span>${scored
        ? `<span class="sc-s"><span class="sc-p">${sectionPct(g)}%</span><span class="sc-f">${g.score}/${g.max}</span></span>`
        : `<span class="sc-s">${g.score}/${g.max}</span>`}</div>
      <div class="pbar"><div class="pfill" style="width:${g.pct}%;background:${g.pct >= 80 ? P.barHigh : g.pct >= 50 ? '#e0a52e' : '#dd7a5c'}"></div></div>
      ${whyLine('sc-why', g.why)}
    </div>`)).join('');

  // Queue #184: only a FICO 6-12 view model carries `evidence`; every other report draws nothing here.
  const ev = vm.evidence;
  const evidenceBlock = ev && Array.isArray(ev.sections) && ev.sections.some((s) => s.items && s.items.length) ? `<div class="evi"><div class="label">${T(ev.title || '')}</div>${ev.sections.filter((s) => s.items && s.items.length).map((s) => `<div class="ev-s"><div class="ev-sn">${T(s.name)}</div>${s.items.map((it) => `<div class="ev-i"><div class="ev-h"><span class="ev-n">${T(it.name)}</span><span class="ev-l">${T(it.level)}</span></div>${it.note ? `<div class="ev-t" dir="auto">${esc(it.note)}</div>` : ''}</div>`).join('')}</div>`).join('')}</div>` : '';

  return `<!doctype html><html dir="${dir}" lang="${lang}"><head><meta charset="utf-8"><style>${fontFaces()}
  *{margin:0;padding:0;box-sizing:border-box}
  body{background:${P.pageBg}}
  .report{width:794px;background:#fff;font-family:${bodyFam};color:${P.text}}
  /* bd-d26qh: BOTH properties are required. direction:ltr is inert on an inline
     box unless unicode-bidi opens a level, and without direction:ltr the run
     inherits rtl from the rtl document root and reorders internally.

     It must be embed, NOT isolate. Verified by rendering the real report:
     isolate swaps the run out for a neutral object in the OUTER algorithm, so any
     line carrying several sibling .ltr spans (the scores eyebrow, the journey
     label, the footer sign-off) had the SPANS reordered right-to-left by the RTL
     parent - a regression caught on the first render pass. embed keeps the run
     strong-L to the outside so sibling spans still coalesce into one L run, while
     still forcing the run's own content LTR. */
  .ltr{font-family:'Lexend',sans-serif;font-weight:600;unicode-bidi:embed;direction:ltr}
  /* hero grows with the affirmation (2-4 lines) — never clipped */
  .hero{position:relative;min-height:210px;overflow:hidden;background:${P.deep};padding:26px 42px 30px}
  .hero>.bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.4}
  .hero::after{content:'';position:absolute;inset:0;background:linear-gradient(180deg,${P.overlayA},${P.overlayB} 45%,${P.overlayC})}
  .hero-in{position:relative;z-index:2;color:#fff}
  .hrow{display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:16px;gap:18px}
  .eyebrow{font-size:12px;letter-spacing:${RTL ? '0' : '.2em'};${RTL ? '' : 'text-transform:uppercase;'}color:${P.eyebrow};font-weight:700;margin-top:6px}
  .logo{width:62px;opacity:.95;display:block}
  /* headline + score share ONE row, top-aligned — the cap of the score sits on the same
     line as the cap of the affirmation's first line. */
  .headline{display:flex;align-items:flex-start;justify-content:space-between;gap:30px}
  .hero h1{font-family:${headFam};font-size:${RTL ? '26px' : '31px'};line-height:${RTL ? '1.6' : '1.15'};font-weight:600;flex:1;max-width:560px;margin:0}
  .hscore{flex-shrink:0;text-align:${RTL ? 'left' : 'right'};line-height:1}
  .hscore .p{font-family:'Lexend';font-weight:700;font-size:44px;letter-spacing:-.02em;margin-top:4px}
  .hscore .s{font-family:'Lexend',${NON_LATIN},sans-serif;font-size:12.5px;color:${P.scoreSub};margin-top:6px;letter-spacing:.05em}
  .who{margin-top:14px;font-size:14px;color:${P.who}}.who b{color:#fff}.who.src{margin-top:6px}
  /* Queue #230: the title block (report-title.js) — a title, then the facts one to a line; no sentence. The chip is
     Latin and owned whole, so it is isolated LTR (playwrite-reports §3: isolate for an element you own). */
  .tb{flex:1;max-width:560px}
  .hero h1.tt{font-family:${headFam};font-size:${RTL ? '29px' : '32px'};line-height:${RTL ? '1.75' : '1.15'};font-weight:600;margin:0}
  /* A name or a school is data in either script: each line takes its own direction from its first letter (plaintext),
     so "Imran Baig (Test)" is not painted "(Imran Baig (Test" on an Urdu page; the side it sits on stays the page's. */
  .tn,.tm{unicode-bidi:plaintext;text-align:${RTL ? 'right' : 'left'}}
  .tn{font-family:${bodyFam};font-size:${RTL ? '19px' : '20px'};font-weight:700;color:#fff;margin-top:${RTL ? '4px' : '12px'};line-height:${RTL ? '1.9' : '1.3'}}
  .tm{font-family:${bodyFam};font-size:14px;color:${P.who};margin-top:${RTL ? '0' : '3px'};line-height:${RTL ? '1.95' : '1.45'}}
  .rchip{display:inline-block;direction:ltr;unicode-bidi:isolate;font-family:'Lexend',sans-serif;font-size:12px;font-weight:700;letter-spacing:.04em;padding:4px 12px;border-radius:14px;background:rgba(255,255,255,.16);color:#fff;margin-top:4px}
  .lead{font-weight:600}
  .pad{padding:${RTL ? '14px' : '13px'} 42px}
  .identity{font-family:${headFam};font-size:${RTL ? '17px' : '18px'};line-height:${RTL ? '1.6' : '1.45'};color:${P.ink};font-weight:400}
  .cols{display:flex;align-items:flex-start;gap:28px;padding:${RTL ? '8px' : '14px'} 42px 0}
  .col-l{flex:1.25}.col-r{flex:1}
  .label{font-size:11px;letter-spacing:${RTL ? '0' : '.14em'};${RTL ? '' : 'text-transform:uppercase;'}color:${P.deep};opacity:.55;font-weight:700;margin-bottom:13px}
  .ov{color:${P.deep};opacity:1}
  .sc-row{margin-bottom:12px}
  .sc-h{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:5px}
  .sc-n{font-size:13px;font-weight:700;color:${P.mid}}.sc-s{font-family:'Lexend';font-size:13px;font-weight:700;color:${P.deep}}
  .sc-s:not(.sc-na){display:flex;flex-direction:column;align-items:flex-end;line-height:1.15}
  .sc-p{direction:ltr;unicode-bidi:isolate}
  .sc-f{direction:ltr;unicode-bidi:isolate;font-size:10px;font-weight:600;color:#9ca3af}
  /* A not-assessed section: words, not a number, and lighter than a score so it
     never reads as one. No bar is emitted for the row at all. */
  .sc-s.sc-na{font-family:inherit;font-weight:600;color:${P.mid};opacity:.8}
  .pbar{height:8px;border-radius:5px;background:${P.barBg};overflow:hidden}.pfill{height:100%;border-radius:5px}
  /* bd-1t1wz: per-domain "why" diagnosis line */
  .sc-why{margin-top:5px;font-size:11.5px;color:${P.quiet};line-height:${RTL ? '1.8' : '1.45'}}
  .why-l{font-weight:700;color:${P.mid}}
  .moment{background:${P.momentBg};border-radius:14px;padding:16px 18px;margin-bottom:14px}
  .m-q{font-family:${headFam};font-size:16px;line-height:${RTL ? '1.7' : '1.4'};color:${P.ink}}
  .m-w{font-size:12.5px;color:${P.quiet};margin-top:6px;line-height:${RTL ? '1.7' : '1.45'}}
  .sh{margin-bottom:16px}.sh .pill{display:inline-block;font-size:11px;font-weight:700;padding:3px 11px;border-radius:14px;margin-bottom:7px;background:${P.pillStrengthBg};color:${P.pillStrengthText}}
  .sh.h .pill{background:${P.pillHorizonBg};color:${P.pillHorizonText}}
  .sh h3{font-family:${headFam};font-size:15px;color:${P.inkHead};font-weight:600;margin-bottom:5px;line-height:${RTL ? '1.6' : '1.3'}}
  .sh .nt{font-size:12.5px;color:${P.note};line-height:${RTL ? '1.7' : '1.45'}}
  /* bd-flx1r: "From your classroom" — up to 2 photos the teacher shared, in neat frames.
     Full-width strip under the two columns so the photos read as a deliberate section. */
  .photos{padding:16px 42px 0}
  .pgrid{display:flex;gap:14px}
  .pframe{flex:1;max-width:342px;border-radius:14px;overflow:hidden;border:1px solid ${P.barBg};background:#fff;box-shadow:0 3px 13px rgba(51,55,72,.10)}
  .pframe img{width:100%;height:158px;object-fit:cover;display:block;background:${P.barBg}}
  /* bd-osmk0 — the photo caption is LLM-generated prose, so it can be Urdu even
     on a correctly-labelled ur report; it was pinned to Latin-only Lexend in
     every branch. This is the bd-2362 class: the small-print element nobody
     re-checks after the main stacks are fixed. */
  /* bd-8s2xb — the caption is an English sentence ("From your photo: …") that may embed an Urdu
     quote. Under the page's RTL base direction the UBA reorders the mixed runs (the quote painted
     at the far left of the line on the first sample render). direction:ltr + unicode-bidi:isolate
     — both, never isolate alone (playwrite-reports §3) — keeps the sentence in reading order
     while the Nastaliq fallback still shapes the quote. The caption is therefore esc()'d but NOT
     wrapLatin()'d: the embed spans wrapLatin injects reorder the runs even inside an LTR block
     (verified with a 4-variant Playwright render, 2026-09-14). */
  .pframe .pcap{font-size:11px;color:${P.quiet};padding:8px 12px;font-family:'Lexend',${NON_LATIN},sans-serif;letter-spacing:.01em;direction:ltr;unicode-bidi:isolate;text-align:left;line-height:1.45}${vm.focusBanner ? `
  /* Queue #472 (the focused DC report lock): the focus banner, drawn only when the report has one. Amber, the same strip the operator picked on 11 Dec. */
  .fstrip{background:#fff1c2;color:#3a2f00;border-top:3px solid #e0a400;border-bottom:3px solid #e0a400;padding:12px 42px;font-size:17px;line-height:${RTL ? '1.9' : '1.7'};display:flex;gap:10px;align-items:baseline;flex-wrap:wrap}
  .fstrip .fk{font-size:${RTL ? '13px' : '12px'};font-weight:800;letter-spacing:${RTL ? '0' : '.12em'};text-transform:${RTL ? 'none' : 'uppercase'};background:#3a2f00;color:#fff1c2;border-radius:99px;padding:2px 11px}
  .fstrip b{font-size:19px}.fstrip .fs{opacity:.75;font-size:14px}` : ''}
  .journey{padding:14px 42px 0}.j-cap{font-size:12.5px;color:${P.note};line-height:${RTL ? '1.7' : '1.5'};margin-top:2px}
  /* feedback-uptake loop: "last time we asked" — the ask, a status pill, the tally in words. Never a score. */
  .uptake{margin:16px 42px 0;border:1px solid ${P.barBg};border-radius:16px;padding:14px 20px;background:#fff}
  .uptake .label{margin-bottom:6px}
  .uptake .u-asked{font-family:${headFam};font-size:14.5px;line-height:${RTL ? '1.7' : '1.4'};color:${P.ink};font-style:italic;margin-bottom:8px}
  .uptake .u-line{font-size:12.5px;color:${P.note};line-height:${RTL ? '1.8' : '1.5'}}
  .upill{display:inline-block;font-size:11px;font-weight:700;padding:3px 11px;border-radius:14px;margin-${RTL ? 'left' : 'right'}:6px;font-family:'Lexend',${NON_LATIN},sans-serif;background:${P.barBg};color:${P.deep}}
  .upill.achieved{background:${P.barHigh};color:#fff}
  .upill.partial{background:#e0a52e;color:#fff}
  .upill.not_seen{background:#dd7a5c;color:#fff}
  .try{margin:16px 42px 0;background:${P.tryGrad};color:#fff;border-radius:16px;padding:18px 24px}
  .try .label{color:${P.tryLabel};opacity:1;margin-bottom:6px}
  .try-text{font-family:${headFam};font-size:17px;line-height:${RTL ? '1.7' : '1.4'}}
${evidenceBlock ? `
  /* Queue #184 (FICO 6-12 only): indicator by indicator, the level and the observer's evidence as submitted. The note
     is the observer's own words in whatever language they wrote: first-strong, with both faces, and a long hand-typed
     run breaks inside its box. */
  .evi{padding:14px 42px 0}
  .ev-s{margin-top:10px}
  .ev-sn{font-family:${headFam};font-weight:600;font-size:15px;color:${P.deep};line-height:${RTL ? '1.9' : '1.35'}}
  .ev-i{padding:7px 0;border-bottom:1px solid ${P.footBorder}}
  .ev-h{display:flex;justify-content:space-between;align-items:baseline;gap:12px;font-size:13px;font-weight:700;line-height:${RTL ? '1.8' : '1.4'}}
  .ev-n{min-width:0;overflow-wrap:anywhere}
  .ev-l{flex-shrink:0;font-weight:600;color:${P.mid}}
  .ev-t{margin-top:3px;font-family:'Lexend',${NON_LATIN},sans-serif;font-size:12.5px;color:${P.note};line-height:${RTL ? '1.85' : '1.45'};unicode-bidi:plaintext;overflow-wrap:anywhere;word-break:break-word}` : ''}${vm.partialNote ? `
  .pnote{margin:12px 42px 0;padding:10px 14px;border-radius:8px;background:${P.footBorder};color:${P.note};font-size:12.5px;line-height:${RTL ? '1.7' : '1.5'}}` : ''}
  .foot{display:flex;align-items:center;justify-content:space-between;padding:16px 42px 24px;margin-top:14px;border-top:1px solid ${P.footBorder};color:${P.faint};font-size:12px}
  .brand{display:flex;align-items:center;gap:8px;font-weight:700;color:${P.deep};font-size:15px;font-family:'Lexend'}.brand img{width:30px}${vm.breakLongWords ? `
  /* bd-ra8xu.51 (FDE report only): a coach's note is typed by hand and can be one long run with no space (a held-down
     key); Nastaliq draws such a run as a slanting cascade that leaves its box. Let it break, and keep it inside. */
  .hero h1,.identity,.sh h3,.sh .nt,.try-text,.sc-n{overflow-wrap:anywhere;word-break:break-word}
  .sh,.try,.identity{overflow:hidden}` : ''}
  </style></head><body>
  <div class="report">
    <div class="hero">${vm.photoB64 ? `<img class="bg" src="data:image/jpeg;base64,${vm.photoB64}">` : ''}
      <div class="hero-in">${TB ? `
        <div class="hrow">${TB.rubric ? `<span class="rchip">${esc(TB.rubric)}</span>` : '<span></span>'}${logo(A.logoWhite, 'logo')}</div>
        <div class="headline">
          <div class="tb">
            <h1 class="tt">${T(TB.text)}</h1>
            ${TB.teacher ? `<div class="tn">${T(TB.teacher)}</div>` : ''}${TB.school ? `<div class="tm">${T(TB.school)}</div>` : ''}${TB.line ? `<div class="tm">${T(TB.line)}</div>` : ''}${TB.observer ? `<div class="tm">${T(TB.observer)}</div>` : ''}
          </div>
          ${scoreHtml}
        </div>` : `
        <div class="hrow"><div class="eyebrow">${T(C.celebrate)}</div>${logo(A.logoWhite, 'logo')}</div>
        <div class="headline">
          <h1>${T(n.affirmation || '')}</h1>
          ${scoreHtml}
        </div>
        <div class="who"><b>${esc(vm.teacherName || '')}</b>${vm.topic ? ` &nbsp;·&nbsp; ${T(vm.topic)}` : ''}${vm.date ? ` &nbsp;·&nbsp; ${esc(vm.date)}` : ''}</div>${vm.source ? `
        <div class="who src">${T(vm.source)}</div>` : ''}`}
      </div>
    </div>
    ${vm.focusBanner ? `<div class="fstrip${RTL ? ' rtl' : ''}"><span class="fk">${T(vm.focusBanner.label)}</span><b>${T(vm.focusBanner.skill)}</b>${vm.focusBanner.since ? `<span class="fs">· ${T(vm.focusBanner.since)}</span>` : ''}</div>` : ''}${TB && !TB.noLead && n.affirmation ? `<div class="pad" style="padding-bottom:0"><div class="identity lead">${T(n.affirmation)}</div></div>` : ''}
    ${n.identity ? `<div class="pad" style="padding-bottom:0"><div class="identity">${T(n.identity)}</div></div>` : ''}
    <div class="cols">
      <div class="col-l">
        <div class="label">${T(C.scores)}${score.overall == null ? '' : ` &nbsp; <span class="ov">${score.overall}%</span>`}</div>
        ${scorecard}
      </div>
      <div class="col-r">
        ${moment ? `<div class="label">${T(C.moments)}</div><div class="moment"><div class="m-q">“${T(moment.quote)}”</div><div class="m-w">${T(moment.why)}</div></div>` : ''}
        <div class="sh"><span class="pill">${T(C.strength)}</span><h3>${T(n.strength_name || '')}</h3><div class="nt">${T(n.strength_note || '')}</div></div>
        <div class="sh h"><span class="pill">${T(C.horizon)}</span><h3>${T(n.horizon_title || '')}</h3><div class="nt">${T(n.horizon_note || '')}</div></div>
      </div>
    </div>
    ${evidenceBlock}
    ${(vm.classroomPhotos && vm.classroomPhotos.length) ? `<div class="photos"><div class="label">${T(C.classroom)}</div><div class="pgrid">${vm.classroomPhotos.slice(0, 2).map((p) => `<div class="pframe"><img src="${p.src}" alt="classroom photo">${p.caption ? `<div class="pcap">${esc(p.caption)}</div>` : ''}</div>`).join('')}</div></div>` : ''}
    ${(vm.trend && vm.trend.length >= 2) ? `<div class="journey"><div class="label">${T(C.journey(vm.trend.length))}</div>${ltrTrend(vm.trend, peak, P)}<div class="j-cap">${T(n.journey_note || '')}</div></div>` : ''}
    ${(vm.uptake && vm.uptake.asked) ? `<div class="uptake"><div class="label">${T(C.uptake_asked)}</div><div class="u-asked">${T(vm.uptake.asked)}</div><div class="u-line">${vm.uptake.check ? '' : `<span class="upill ${esc(vm.uptake.status || 'unknown')}">${T(C['uptake_' + (vm.uptake.status || 'unknown')] || C.uptake_unknown)}</span>`}${T(vm.uptake.line || '')}</div></div>` : ''}
    ${vm.tryNext ? `<div class="try"><div class="label">${T(C.trynext)}</div><div class="try-text">${T(vm.tryNext)}</div></div>` : ''}${vm.videoStrip ? require('../video-reco/strip').stripHtml(vm.videoStrip, { language: vm.language, T, width: 794 }) : ''}
    ${vm.partialNote ? `<div class="pnote">${T(vm.partialNote)}</div>
    ` : ''}<div class="foot"><div class="brand">${logo(A.logoNavy, '')}NIETE</div><div>${T(C.made(vm.teacherName || ''))}</div></div>
  </div>
  </body></html>`;
}

// fontFaces + esc are shared with the slim C/D card (slim-card.template.js, bd-v0toag.57).
module.exports = { buildHeroReportHtml, buildReportCaption, fontFaces, esc };
