'use strict';
/**
 * Queue #472 (16 Dec) — the focused DC report LOCK. For a teacher the Teacher Development Engine has a focus for, the DC report is
 * the full report plus a focus banner and the last action item checked against THIS recording. This file builds those two pieces
 * and the record that is stored beside the narrative for the app's report page (analysis_data.tde_report).
 *
 *   banner  { label, skill, since }   "Your focus · <Skill> · since <Date>", in her language. Skill name and day are the brief's
 *                                     (observe-brief-focus: the TDE enrolment, the skill's Urdu name when one is set).
 *   last    { asked, line, from_session, indicator } | null
 *           the last action item the report gave her ON THIS SKILL (the previous session's stored card, only when it was about
 *           the focus indicator), and one line checking it against this recording: what the Digital Coach heard on the focus
 *           skill (its own evidence quote), or that it did not show yet. NO done / not-done verdict: re-scoring the same
 *           transcript returns the stored level only 47% of the time, and a judge is a prompt (the operator's).
 *
 * Pure of prompts: no model call, no new wording the model writes. Fails soft: a piece that cannot be built is null and the full
 * report is still sent.
 */
const { CHROME } = require('./hero-report.style');
const { shortDay } = require('../../observe/observe-brief-card');
const { buildFocusView } = require('./focus-report/view');
const { logToFile } = require('../../../utils/logger');

// NIETE offers en and ur; the other chrome languages (a shared file) fall back to English for these keys.
const chromeFor = (lang) => ({ ...CHROME.en, ...(CHROME[lang] || {}) });
const FSI = '⁨';
const PDI = '⁩';
// A transcript quote is a Latin or Urdu atom of unknowable direction: first-strong isolate (language-protocol §9.2).
const atom = (s, lang) => (lang === 'ur' ? `${FSI}${s}${PDI}` : s);

async function bannerFor(supabase, userId, lang) {
  const { readBriefFocus } = require('../../observe/observe-brief-focus');
  const f = await readBriefFocus(supabase, userId);
  if (!f || !f.skillName) return null;
  const C = chromeFor(lang);
  const skill = (lang === 'ur' && f.skillNameUr) || f.skillName;
  const day = shortDay(f.since, lang);
  return { label: C.focus, skill, since: day ? C.focus_since(day) : '' };
}

async function lastFor(supabase, session, analysis, focus, lang, skill) {
  const { data, error } = await supabase.from('coaching_sessions')
    .select('id,created_at,prioritized_action')
    .eq('user_id', session.user_id).neq('id', session.id).lt('created_at', session.created_at)
    .not('prioritized_action', 'is', null).order('created_at', { ascending: false }).limit(1);
  if (error) throw new Error(error.message || 'prior session read failed');
  const prior = (data || [])[0];
  const card = prior && prior.prioritized_action;
  if (!card || !card.action || String(card.indicator) !== String(focus.indicator)) return null;
  const C = chromeFor(lang);
  const view = buildFocusView(analysis, focus.indicator, lang);
  const quote = view.evidence && view.evidence[0] && view.evidence[0].quote;
  const line = quote ? `${C.focus_heard(skill)} “${atom(quote, lang)}”` : C.focus_none(skill);
  return { asked: String(card.action), line, from_session: prior.id, indicator: String(focus.indicator) };
}

/** @returns {Promise<{v:1, banner: object|null, last: object|null}>} never throws */
async function buildLock({ supabase, session, analysis, focus, lang }) {
  const db = supabase || require('../../../config/supabase');
  let banner = null;
  let last = null;
  try { banner = await bannerFor(db, session.user_id, lang); } catch (e) {
    logToFile('tde lock: banner not built (the report goes without it)', { error: e.message }, 'warn');
  }
  try {
    const skill = banner ? banner.skill : (buildFocusView(analysis, focus.indicator, lang).name || focus.indicator);
    last = await lastFor(db, session, analysis, focus, lang, skill);
  } catch (e) {
    logToFile('tde lock: last action not built (the report goes without it)', { error: e.message }, 'warn');
  }
  return { v: 1, banner, last };
}

module.exports = { buildLock };
