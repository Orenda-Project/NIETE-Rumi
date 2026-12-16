'use strict';
/**
 * visit-switch.js — the two app_settings switches of the HITL visit recommendations (queue #490). Pure. Both default OFF; only a real `true` turns one on.
 *
 *   tde_visits        {"on": true, "teachers": [users.id], "coaches": [users.id]}
 *                     teachers: whose ledger rows the nightly tick writes (absent = every enrolled teacher; [] = nobody).
 *                     coaches:  which leaders (coach or principal, by users.id) see the list and the order (absent = every leader; [] = nobody).
 *   tde_visit_notice  {"on": true, "template": "<approved template name>", "coaches": [users.id]}
 *                     the WhatsApp notice to the coach. Built dark: nothing is sent until the switch is on AND a template name is set; no template is
 *                     submitted to Meta by this code.
 * The in-app list (tde_visits) is separate from the WhatsApp notice (tde_visit_notice): turning one on never turns on the other.
 */
const norm = (id) => String(id || '').trim().toLowerCase();
const parse = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch (_) { return null; } };
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const setOf = (v) => (Array.isArray(v) ? new Set(v.map(norm)) : null);

function parseVisits(value) {
  const v = parse(value);
  const on = isObj(v) && v.on === true;
  const teachers = on ? setOf(v.teachers) : null;
  const coaches = on ? setOf(v.coaches) : null;
  return {
    on,
    teachers,
    coaches,
    coversTeacher: (id) => on && (teachers === null || teachers.has(norm(id))),
    showsTo: (id) => on && (coaches === null || coaches.has(norm(id))),
  };
}

function parseNotice(value) {
  const v = parse(value);
  const on = isObj(v) && v.on === true;
  const template = isObj(v) && typeof v.template === 'string' && v.template.trim() ? v.template.trim() : null;
  const coaches = on ? setOf(v.coaches) : null;
  return {
    on,
    template,
    coaches,
    canSend: on && !!template,
    allows: (id) => on && (coaches === null || coaches.has(norm(id))),
  };
}

module.exports = { parseVisits, parseNotice, VISITS_KEY: 'tde_visits', NOTICE_KEY: 'tde_visit_notice' };
