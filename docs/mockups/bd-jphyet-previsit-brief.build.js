'use strict';
// bd-jphyet (queue #474) — builds the placement mockup of the pre-visit brief on the coach app's visit page.
// The words are the REAL builder's output (observe-brief-card.js), not typed by hand.
//   node docs/mockups/bd-jphyet-previsit-brief.build.js  →  docs/mockups/bd-jphyet-previsit-brief.html
const fs = require('fs');
const path = require('path');
const { buildBriefViewModel } = require('../../bot/shared/services/observe/observe-brief-card');
const { openingTips } = require('../../bot/shared/services/observe/observe-support-moves');

const moves = [{ text: 'Watch who answers: is it the same three children?' }, { text: 'Count how long she waits after a question.' }, { text: 'Ask for one worked example on the board.' }];
const base = { teacher: { teacher_name: 'Lubna Arif', school_name: 'IMSG G-7/3', preferred_language: 'en', grade: 2 }, strength: 'Student engagement', growth: 'Questioning', moves,
  trend: [{ pct: 20 }, { pct: 45 }, { pct: 70 }] };
const focus = { skillName: 'Ask, listen and respond', since: '2026-12-09T13:30:14Z' };
const A = buildBriefViewModel({ ...base, focus });
const B = buildBriefViewModel({ ...base });
const C = buildBriefViewModel({ teacher: base.teacher, trend: [], moves: openingTips('en'), noData: true });
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

const card = (vm, extra = []) => `
  <section class="brief">
    <div class="label">Before you go in</div>
    <div class="card">
      ${vm.focus_text ? `<p class="focus">${esc(vm.focus_text)}</p>` : ''}
      <p>${esc(vm.strength_text)}</p><p>${esc(vm.growth_text)}</p>
      <div><p class="sub">${esc(vm.moves_intro)}</p><ol>${vm.moves_text.split('\n').map((l) => `<li>${esc(l.replace(/^\d+\.\s*/, ''))}</li>`).join('')}</ol></div>
      <p class="sub">${esc(vm.trend_text)}</p><p class="sub">${esc(vm.debrief_reminder)}</p><p class="fine">${esc(vm.guidance_text)}</p>
    </div></section>`;
const phone = (title, note, vm) => `
  <figure><div class="phone"><div class="bar"><span>‹ Back</span></div>
    <div class="crumb">My schedule · Fri 11 Dec</div><h1>Lubna Arif</h1>
    ${card(vm)}
    <div class="obs"><div class="two"><b>Start recording</b><b>Upload recording</b></div><div class="acts">Reschedule · Cancel visit</div></div>
    <div class="label">Teacher</div><div class="card small"><b>Lubna Arif</b><br>IMSG G-7/3 · 09:00 · In 2 h</div></div>
    <figcaption><b>${title}</b><br>${note}</figcaption></figure>`;

const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pre-visit brief, coach app: placement</title>
<style>
body{font:16px/1.4 system-ui,sans-serif;background:#eef0f4;margin:0;padding:24px;color:#1f2430}
h2{margin:0 0 4px}.lead{max-width:760px;margin:0 0 20px;color:#4b5563}
.row{display:flex;gap:28px;flex-wrap:wrap;align-items:flex-start}
figure{margin:0;width:340px}figcaption{margin-top:10px;font-size:14px;color:#4b5563}
.phone{width:340px;background:#f7f8fa;border:8px solid #1f2430;border-radius:34px;padding:14px;box-sizing:border-box}
.bar{font-size:14px;color:#33374a;margin-bottom:6px}.crumb{font-size:13px;color:#6b7280}h1{font-size:24px;margin:2px 0 8px}
.label{font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#6b7280;margin:10px 0 6px}
.card{background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:12px;display:flex;flex-direction:column;gap:9px}
.card p{margin:0;font-size:15px}.card .sub{font-size:14px;color:#4b5563}.card .fine{font-size:12px;color:#6b7280}
.card ol{margin:2px 0 0;padding-left:20px;font-size:15px}.focus{background:#eaf6ef;color:#1b6b43;font-weight:600;border-radius:12px;padding:8px 10px}
.obs{margin-top:10px}.two{display:flex;gap:8px}.two b{flex:1;background:#33374a;color:#fff;border-radius:14px;padding:16px 6px;text-align:center;font-size:14px}
.acts{text-align:center;font-size:13px;color:#4b5563;margin-top:8px}.small{font-size:14px}
</style>
<h2>Pre-visit brief on the coach app's visit page</h2>
<p class="lead">Placement: the brief sits at the top of the visit page, the moment she opens the teacher (a booked visit, or a teacher picked from her list), above Start / Upload recording. Same content as the WhatsApp /observe Flow's BRIEF screen, same builder. Bands, never a number. If the brief can't load, the card simply isn't drawn. Words below are the real builder's output.</p>
<div class="row">
${phone('1. A teacher on the Skills Development focus', 'First line: <i>Working on &lt;Skill&gt; since &lt;Date&gt;</i>. The skill is the Skill Engine’s focus skill; the date is its start date. While the engine is a dry run (nothing in tde_focus on production), the skill comes from the sd_focus indicator via the engine’s indicator map, and the date is when the sd_focus row was set.', A)}
${phone('2. Everyone else', 'Exactly the Flow’s brief. No focus line.', B)}
${phone('3. A teacher with no coaching data yet', 'The Flow’s honest opening tips. No invented strength or area.', C)}
</div>`;
fs.writeFileSync(path.join(__dirname, 'bd-jphyet-previsit-brief.html'), html);
console.log('wrote bd-jphyet-previsit-brief.html');
