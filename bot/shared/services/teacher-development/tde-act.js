'use strict';
/**
 * tde-act.js — the tde_act switch (queue #489), read the same way by the nightly tick (what a decision does) and by the focus gate
 * (queue #491: whose tde_focus row is served). One reading, one definition.
 *   app_settings tde_act = {"on": true, "teachers": ["<users.id>", ...]}   default OFF; only a real `true` turns it on.
 *   No `teachers` key = every enrolled teacher; `[]` = nobody.
 */
const norm = (id) => String(id || '').trim().toLowerCase();
const parse = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch (_) { return v; } };

/** { on, teachers: Set|null, actsFor(id) } from the tde_act value. */
function parseAct(value) {
  const v = parse(value);
  const on = !!v && typeof v === 'object' && !Array.isArray(v) && v.on === true;
  const list = on && Array.isArray(v.teachers) ? new Set(v.teachers.map(norm)) : null;
  return { on, teachers: list, actsFor: (id) => on && (list === null || list.has(norm(id))) };
}

module.exports = { ACT_KEY: 'tde_act', parseAct };
