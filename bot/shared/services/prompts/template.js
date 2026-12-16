'use strict';
/**
 * q484 — the one place a stored prompt body is filled in. A body is text with {{slot}} placeholders; code computes every
 * slot's value (the if/else sentences stay in code), so a stored prompt can change the words around them and never the
 * logic. One pass: a value that itself looks like {{x}} is NOT expanded again, and `$&` in a value is plain text.
 * A slot with no value THROWS: the caller then uses the prompt in code, never a half-filled prompt.
 */

const SLOT = /\{\{([A-Za-z0-9_]+)\}\}/g;

function renderTemplate(body, slots = {}) {
  return String(body).replace(SLOT, (_m, name) => {
    if (!Object.prototype.hasOwnProperty.call(slots, name) || slots[name] === undefined || slots[name] === null) {
      throw new Error(`prompt template: no value for slot {{${name}}}`);
    }
    return String(slots[name]);
  });
}

/** The distinct slot names a body uses, in order of first use. */
function slotNames(body) {
  const seen = [];
  String(body).replace(SLOT, (_m, name) => { if (!seen.includes(name)) seen.push(name); return _m; });
  return seen;
}

module.exports = { renderTemplate, slotNames };
