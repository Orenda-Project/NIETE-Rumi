'use strict';
/**
 * Queue #498 — the coach's WhatsApp card for a ten-behaviour debrief: ONE view of the rubric (view), drawn two ways, as
 * the text card (textMessages) and as the picture (observe-coach-card.js). Marks come from the verdicts through
 * observe-coach-rubric-v10, never from model words. Words: observe-strings coach_v10_* (names are the mockup's
 * placeholders; the operator owns the final wording). No raw rubric key ever reaches a coach.
 *
 * Shape (the mockup's text card): the four parts, each behaviour ✓ / ○ / – with a "New" tag where it does not count yet,
 * "– name: First visit | Not applicable | Not shown" for a box that is not counted, Respect on its own line, what was
 * missed (counted behaviours only) with why it matters, then the one next focus. No talk time anywhere.
 */
const R = require('./observe-coach-rubric-v10');

function stars(done, total) { return '★'.repeat(done) + '☆'.repeat(Math.max(0, total - done)); }

/**
 * @param {object} fb stored v10 feedback
 * @param {object} S  observeStrings(lang)
 */
function view(fb, S) {
  const L = S.coach_v10_labels;
  const m = R.marks(fb);
  const byKey = Object.fromEntries(m.marks.map((x) => [x.key, x]));
  const groups = R.GROUPS.map((g) => ({
    key: g.key,
    name: S.coach_v10_groups[g.key],
    rows: g.keys.filter((k) => byKey[k]).map((k) => {
      const x = byKey[k];
      const state = x.done === true ? 'done' : x.done === false ? 'missed' : 'na';
      const naText = x.na === 'not_shown' ? L.notShown : (k === 'reviewed_last_step' ? L.firstVisit : L.notApplicable);
      return { key: k, name: S.coach_v10_names[k], state, tag: x.isNew ? L.isNew : null, naText: state === 'na' ? naText : null };
    }),
  })).filter((g) => g.rows.length);
  const missed = m.marks.filter((x) => x.counted && x.done === false).map((x) => ({ key: x.key, name: S.coach_v10_names[x.key], why: S.coach_v10_why[x.key] }));
  const focusKey = R.nextFocusKey(fb);
  return {
    title: L.yourBehaviours,
    stars: stars(m.done, m.total), done: m.done, total: m.total,
    groups, missed,
    respect: m.respectHeld ? S.coach_card_respect_line : null,
    hasNew: groups.some((g) => g.rows.some((r) => r.tag)),
    newNote: L.newNote,
    focus: focusKey ? { key: focusKey, name: S.coach_v10_names[focusKey], tryLine: (S.coach_v10_try && S.coach_v10_try[focusKey]) || null } : null,
  };
}

const MARK = { done: '✓', missed: '○', na: '–' };

function rowText(r) {
  return `${MARK[r.state]} ${r.name}${r.tag ? ` (${r.tag})` : ''}${r.naText ? `: ${r.naText}` : ''}`;
}

/** The two WhatsApp messages: [praise or the concern opener, the card]. */
function textMessages(fb, S) {
  if (R.isHarmful(fb)) {
    const c = fb.concern || {};
    let hard = [
      `💬 *${S.coach_concern_title}*`, '',
      c.what_happened || '', '',
      c.why_it_matters || '', '',
      c.instead || '', '',
      S.coach_concern_closing,
    ].filter((line, i, arr) => !(line === '' && arr[i - 1] === '')).join('\n').trim();
    if (hard.length > 4096) hard = `${Array.from(hard).slice(0, 4000).join('')}…`;
    return [S.coach_concern_opener, hard];
  }
  const v = view(fb, S);
  const lines = [`🌟 *${S.coach_card_title}*`, ''];
  if (v.total) lines.push(`*${v.title}*`, `${v.stars}  ${v.done}/${v.total}`);
  for (const g of v.groups) {
    lines.push('', `*${g.name}*`);
    for (const r of g.rows) lines.push(rowText(r));
  }
  if (v.respect) lines.push('', v.respect);
  if (v.hasNew) lines.push('', `_${v.newNote}_`);
  if (v.missed.length) {
    lines.push('', `⚠️ *${S.coach_card_missed_label}*`);
    for (const x of v.missed) lines.push(`○ *${x.name}*`, `${S.coach_card_why_label} ${x.why}`);
  }
  if (v.focus) {
    lines.push('', `🌱 *${S.coach_card_try_label}: ${v.focus.name}*`);
    if (v.focus.tryLine) lines.push(v.focus.tryLine);
  }
  lines.push('', S.coach_card_closing);
  let card = lines.filter((line, i, arr) => !(line === '' && arr[i - 1] === '')).join('\n').trim();
  if (card.length > 4096) {
    const closing = `\n…\n${S.coach_card_closing}`;
    let kept = '';
    for (const ch of Array.from(card)) { if (kept.length + ch.length > 4096 - closing.length) break; kept += ch; }
    card = kept + closing;
  }
  return [fb.praise_line || '', card];
}

module.exports = { view, textMessages, rowText };
