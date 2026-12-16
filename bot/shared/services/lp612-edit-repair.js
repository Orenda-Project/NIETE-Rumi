'use strict';
/**
 * bd-ehz254.45 — a teacher's rewrite (the 6-12 edit lane, reviseLessonPlan) is repaired, not refused, when the
 * AI's reply has a MECHANICAL break. Live 1-15 Dec 2026, niete-logs: the reply left out lesson_id /
 * schema_version / provenance (it sent part of the document), carried a picture block with `src` that matched
 * no block type, or sent page2.next_period as a list. Each refusal cost her the lesson.
 *
 * THE RULE: only what can be fixed without inventing anything, read from the schema her lesson is validated by,
 * and only on a reply that carries the lesson body (sections + page2):
 *   - a REQUIRED top-level part she has and the reply left out is copied back from her lesson (unchanged part);
 *   - a block carrying a string `src`: if it is a complete block of its own type, the stray keys are dropped;
 *     otherwise it becomes a textbook_figure keeping only that type's fields (`alt`/`text` → caption);
 *   - page2.next_period that is a list of strings is joined into one line; anything else unusable → hers.
 * The candidate is repaired in place; her lesson is never touched. The gates still decide afterwards.
 */

const fs = require('fs');
const { schemaFor } = require('../../vendor/lp-v9/lib/validate');

const _schemas = new Map();
function schemaOf(doc) {
  const file = schemaFor(doc);
  if (!_schemas.has(file)) _schemas.set(file, JSON.parse(fs.readFileSync(file, 'utf8')));
  return _schemas.get(file);
}

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const copy = (x) => JSON.parse(JSON.stringify(x));

/** { type → { allowed: string[], required: string[] } } from the schema's block union. */
function blockTypes(schema) {
  const defs = schema.$defs || schema.definitions || {};
  const out = {};
  for (const b of (defs.block && defs.block.oneOf) || []) {
    const t = b.properties && b.properties.type && b.properties.type.const;
    if (t) out[t] = { allowed: Object.keys(b.properties), required: b.required || [] };
  }
  return out;
}

function pick(block, allowed) {
  const out = {};
  for (const k of allowed) if (block[k] !== undefined) out[k] = block[k];
  return out;
}

function repairBlock(block, types) {
  if (!isObj(block) || typeof block.src !== 'string' || !block.src) return null;
  const own = types[block.type];
  if (own && own.required.every((k) => block[k] !== undefined)) {
    const kept = pick(block, own.allowed);
    return Object.keys(kept).length === Object.keys(block).length ? null : { block: kept, note: `dropped stray keys on a ${block.type}` };
  }
  const fig = types.textbook_figure;
  if (!fig) return null;
  const caption = block.caption || block.alt || block.text;
  const next = pick({ ...block, type: 'textbook_figure', caption }, fig.allowed);
  return { block: next, note: `${block.type || 'untyped'} block with a picture → textbook_figure` };
}

/** @returns {string[]} what was repaired (empty when nothing was). */
function repairEditCandidate(candidate, original) {
  const notes = [];
  if (!isObj(candidate) || !isObj(original)) return notes;
  // Only a reply that carries the lesson body is repaired. A skeleton completed from hers would pass the gates
  // as "her change, made" with her change never applied.
  if (!Array.isArray(candidate.sections) || !candidate.sections.length || !isObj(candidate.page2)) return notes;
  const schema = schemaOf(original);

  for (const k of schema.required || []) {
    if (candidate[k] === undefined && original[k] !== undefined) {
      candidate[k] = copy(original[k]);
      notes.push(`restored ${k} from her lesson`);
    }
  }

  const types = blockTypes(schema);
  for (const [si, s] of (Array.isArray(candidate.sections) ? candidate.sections : []).entries()) {
    if (!isObj(s) || !Array.isArray(s.blocks)) continue;
    s.blocks.forEach((b, bi) => {
      const fixed = repairBlock(b, types);
      if (fixed) { s.blocks[bi] = fixed.block; notes.push(`/sections/${si}/blocks/${bi}: ${fixed.note}`); }
    });
  }

  const p2 = candidate.page2;
  if (isObj(p2) && p2.next_period !== undefined && typeof p2.next_period !== 'string') {
    const v = p2.next_period;
    const theirs = original.page2 && original.page2.next_period;
    if (Array.isArray(v) && v.length && v.every((x) => typeof x === 'string')) p2.next_period = v.join(' ').trim();
    else if (typeof theirs === 'string') p2.next_period = theirs;
    notes.push('page2.next_period made one line');
  }
  return notes;
}

module.exports = { repairEditCandidate };
