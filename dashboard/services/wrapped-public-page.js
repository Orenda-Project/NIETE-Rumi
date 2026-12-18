'use strict';
/**
 * The public Teacher Wrapped page /w/<token> (pure HTML) — queue #499. What a teacher's shared card opens: her first
 * name, her three biggest counts and a "Try Rumi" button. Nothing else about her (no family name, school, score, phone).
 * Both languages are on the page (a language switch, no script), the link preview says the same in the page's own
 * language. The Urdu is MACHINE-DRAFTED and needs a human read before the page goes live (it is behind a switch, off).
 * Every value is escaped; the only link out is the try link the route passes in (its own /w/<token>/try).
 */
const { esc } = require('./coaching-report-style');

const COPY = {
  en: {
    title: (n) => (n ? `${n}'s 2026 on Rumi` : 'A teacher\'s 2026 on Rumi'),
    lead: 'This year, in numbers',
    kinds: {
      plans: (n) => `${n} lesson ${n === 1 ? 'plan' : 'plans'} used`,
      taught: (n) => `${n} ${n === 1 ? 'class' : 'classes'} taught from a plan`,
      coached: (n) => `${n} ${n === 1 ? 'lesson' : 'lessons'} coached`,
      quizzes: (n) => `${n} ${n === 1 ? 'quiz' : 'quizzes'} for the class`,
      papers: (n) => `${n} question ${n === 1 ? 'paper' : 'papers'} made`,
    },
    cta: 'Try Rumi',
    ctaSub: 'Your teaching companion on WhatsApp',
    other: 'اردو',
  },
  ur: {
    title: (n) => (n ? `${n} کا 2026 رومی کے ساتھ` : 'ایک ٹیچر کا 2026 رومی کے ساتھ'),
    lead: 'اس سال، اعداد میں',
    kinds: {
      plans: (n) => `${n} لیسن پلان استعمال کیے`,
      taught: (n) => `${n} کلاسیں پلان سے پڑھائیں`,
      coached: (n) => `${n} لیسن کی کوچنگ ہوئی`,
      quizzes: (n) => `${n} کوئز کلاس کے لیے`,
      papers: (n) => `${n} پرچے بنائے`,
    },
    cta: 'رومی آزمائیں',
    ctaSub: 'واٹس ایپ پر آپ کا تدریسی ساتھی',
    other: 'English',
  },
};

const CSS = `
:root{--bg:#f4f8f6;--card:#fff;--fg:#1f2a37;--muted:#5b6575;--line:#dfe7e3;--accent:#47BA7D;--ink:#333748}
@media (prefers-color-scheme:dark){:root{--bg:#12161b;--card:#1b2128;--fg:#eef2f5;--muted:#a3adb8;--line:#2a323b}}
*{box-sizing:border-box}body{margin:0;padding:20px 16px 32px;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Nastaliq Urdu",sans-serif}
main{max-width:440px;margin:0 auto}
.card{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:22px;margin:0 0 14px}
.lead{color:var(--muted);font-size:14px;margin:0 0 4px}h1{font-size:26px;line-height:1.25;margin:0 0 14px}
.count{display:flex;align-items:baseline;gap:10px;padding:10px 0;border-top:1px solid var(--line)}
.count:first-of-type{border-top:0}.num{font-size:34px;font-weight:700;color:var(--accent);min-width:2ch}
.cta{display:block;text-align:center;background:var(--accent);color:#0b2a1a;font-weight:700;font-size:18px;text-decoration:none;border-radius:14px;padding:14px}
.sub{color:var(--muted);font-size:14px;text-align:center;margin:8px 0 0}[dir=rtl] h1{line-height:1.8}[dir=rtl] .count,[dir=rtl] .sub,[dir=rtl] .lead{line-height:1.8}.lang{display:block;text-align:center;color:var(--muted);font-size:14px;margin:6px 0 0}
`;

/** The count line without its number ("lesson plans used"), so the number can be drawn large beside it. */
function lineOf(c, kind, n) {
  const full = c.kinds[kind](n);
  return full.replace(String(n), '').replace(/\s+/g, ' ').trim();
}

function renderWrappedPage({ name, counts, year, lang = 'en', tryHref, selfHref, origin }) {
  const l = lang === 'ur' ? 'ur' : 'en';
  const c = COPY[l];
  const title = c.title(name);
  const items = counts.map(({ kind, n }) => `<div class="count"><span class="num">${esc(n)}</span><span>${esc(lineOf(c, kind, n))}</span></div>`).join('');
  const desc = counts.map(({ kind, n }) => c.kinds[kind](n)).join(' · ');
  return `<!doctype html>
<html lang="${l}" dir="${l === 'ur' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta name="description" content="${esc(desc)}"><meta name="robots" content="noindex, nofollow">
<style>${CSS}</style></head><body><main>
<section class="card"><p class="lead">${esc(c.lead)} · ${esc(year)}</p><h1>${esc(title)}</h1>${items}</section>
<a class="cta" href="${esc(tryHref)}">${esc(c.cta)}</a><p class="sub">${esc(c.ctaSub)}</p>
<a class="lang" href="${esc(selfHref)}?lang=${l === 'ur' ? 'en' : 'ur'}" hreflang="${l === 'ur' ? 'en' : 'ur'}">${esc(c.other)}</a>
</main></body></html>`;
}

function renderNotFoundPage() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Rumi</title><style>${CSS}</style></head><body><main><section class="card"><h1>This link is not available</h1><p class="lead" dir="rtl" lang="ur">یہ لنک دستیاب نہیں</p></section></main></body></html>`;
}

module.exports = { renderWrappedPage, renderNotFoundPage, COPY };
