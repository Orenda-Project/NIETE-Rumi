'use strict';
/**
 * compose.js — the facts of one message -> the template call whatsapp.service.sendTemplate makes (queue #492, TDE v2 part 4). Pure.
 *
 * Language is the teacher's preferred_language clamped to the NIETE offer (en/ur, English floor), the same as the weekly usage report.
 * The words are in templates/tde-messages.template.js; this file only chooses and fills. A message that cannot be filled whole is a
 * skip with a reason, never a half message: no journey text, a parameter over 600 characters, a quiet week.
 * Never a band, level or score: the week's progress is one of five words (up, steady, flat, none, maintenance).
 */
const { clampLanguage } = require('../../../config/ux-strings');
const { templateCodeFor } = require('../../../config/languages');
const { TEMPLATES, PHRASES } = require('../../../templates/tde-messages.template');
const { weekLabel } = require('../../coaching/weekly-report/message');

const MAX_PARAM = 600;

const oneLine = (v) => String(v === null || v === undefined ? '' : v).replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
const digits = (n, lang) => (PHRASES[lang] || PHRASES.en).digits(n);

function firstName(name, p) {
  const first = String(name || '').trim().split(/\s+/)[0];
  return first || p.teacher;
}

const skillName = (skill, lang) => oneLine((PHRASES[lang] || PHRASES.en).skillName(skill));
const text = (v) => ({ type: 'text', text: v });

function paramsOk(msg) {
  const ps = (msg && msg.components && msg.components[0] && msg.components[0].parameters) || [];
  return ps.length > 0 && ps.every((p) => typeof p.text === 'string' && p.text.length > 0 && !/[\r\n\t]| {4}/.test(p.text));
}

function build(kind, lang, values) {
  const t = TEMPLATES[kind];
  const flat = values.map(oneLine);
  if (flat.some((v) => !v)) return { skip: 'missing_text' };
  if (flat.some((v) => [...v].length > MAX_PARAM)) return { skip: 'text_too_long' };
  return {
    template: t.name, languageCode: templateCodeFor(lang), language: lang, kind,
    components: [{ type: 'body', parameters: flat.map(text) }],
  };
}

/** What happened this week, only the parts that did: "Classroom coaching reports: 2. Coach visits: 1." */
function activity(counts, lang, p) {
  const parts = [];
  if (counts.dc > 0) parts.push(p.dc(digits(counts.dc, lang)));
  if (counts.hitl > 0) parts.push(p.hitl(digits(counts.hitl, lang)));
  if (counts.training > 0) parts.push(p.training(digits(counts.training, lang)));
  return parts.join(p.join) + p.end;
}

/**
 * @param {{kind:'focus_start'|'week_end'|'focus_close', teacher:{name?,preferred_language?}, facts:object, skipQuiet?:boolean}} a
 * @returns {{template,languageCode,language,kind,components}|{skip:string}}
 */
function compose({ kind, teacher = {}, facts = {}, skipQuiet = false }) {
  const lang = clampLanguage(teacher.preferred_language);
  const p = PHRASES[lang] || PHRASES.en;
  const name = firstName(teacher.name, p);

  if (kind === 'focus_start') {
    const j = facts.journey && typeof facts.journey === 'object' ? oneLine(facts.journey[lang]) : '';
    if (!j) return { skip: 'no_journey_text' };
    return build(kind, lang, [name, skillName(facts.skill, lang), j]);
  }

  if (kind === 'focus_close') {
    const result = facts.outcome === 'rested'
      ? p.closeResult.rested(digits(facts.days || 0, lang))
      : p.closeResult.cleared(digits(facts.days || 0, lang), digits(facts.reports || 0, lang));
    const next = facts.next ? p.next(skillName(facts.next, lang)) : p.nextNone;
    return build(kind, lang, [name, skillName(facts.skill, lang), result, next]);
  }

  if (kind === 'week_end') {
    const c = { dc: 0, hitl: 0, training: 0, ...(facts.counts || {}) };
    if (skipQuiet && !c.dc && !c.hitl && !c.training) return { skip: 'quiet_week' };
    const word = facts.skill ? facts.progress : 'maintenance';
    const line = (p.progress[word] || p.progress.none)(skillName(facts.skill, lang));
    const what = activity(c, lang, p);
    return build(kind, lang, [name, weekLabel(facts.week, lang), c.dc || c.hitl || c.training ? what : p.progress.maintenance(), line]);
  }
  return { skip: 'unknown_kind' };
}

/**
 * The week in counts and one progress word, from raw reads. Pure.
 * sessions: this week's genuine reports (observer set = coach visit, else AI coaching). now/then: the tick snapshots at the week's end and a week before.
 */
function weekFacts({ sessions = [], trainingDone = 0, now = null, then = null }) {
  const counts = {
    dc: sessions.filter((s) => !s.observer_user_id).length,
    hitl: sessions.filter((s) => s.observer_user_id).length,
    training: Number(trainingDone) || 0,
  };
  const skill = now ? now.skill_code || null : null;
  const levelOf = (snap) => {
    const s = snap && (snap.standings || []).find((x) => x.skill_code === skill);
    return s && Number.isFinite(Number(s.level)) ? Number(s.level) : null;
  };
  let progress = 'none';
  if (now && !skill) progress = 'maintenance';
  else if (now) {
    const a = levelOf(now);
    const b = levelOf(then);
    if (a !== null && b !== null) progress = a > b ? 'up' : a === b ? 'steady' : 'flat';
  }
  return { counts, skill_code: skill, progress };
}

module.exports = { compose, weekFacts, paramsOk, oneLine, MAX_PARAM };
