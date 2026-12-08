'use strict';
/**
 * FLN practice pack (TASK-399, bd-zf49au): a practice file (8 pieces, 2 per rung) as one oral-shaped examJson,
 * one task per piece, labelled by group colour only (a child or a printed page never sees a rung name).
 * Only reviewed pieces are served; none reviewed is null. Pure apart from the injectable loader.
 */
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', '..', 'data', 'fln-placement');
const LANG = { urdu: 'ur', english: 'en' };
const RUNG_ORDER = ['R1', 'R2', 'R3', 'R4'];
const KEY_RE = /^fln\/(ur|en)\/(g1-2|g3|g4-5)\.practice$/;

const copy = (v) => JSON.parse(JSON.stringify(v));
const signed = (r) => !!(r && typeof r.checked_by === 'string' && r.checked_by.trim());

function practiceKey({ grade, subject } = {}) {
  const lang = LANG[subject];
  if (!lang || typeof grade !== 'number' || !Number.isInteger(grade) || grade < 1 || grade > 5) return null;
  return `fln/${lang}/${grade <= 2 ? 'g1-2' : grade === 3 ? 'g3' : 'g4-5'}.practice`;
}

function loadPractice(key, { read = (rel) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, rel), 'utf8')) } = {}) {
  const m = typeof key === 'string' ? KEY_RE.exec(key) : null;
  if (!m) return null;
  try { return read(`${m[1]}/${m[2]}.practice.json`) || null; } catch (_e) { return null; }
}

function buildPracticePack({ file } = {}) {
  const pieces = file && Array.isArray(file.pieces) ? file.pieces : [];
  const ok = pieces
    .filter((p) => p && RUNG_ORDER.includes(p.rung) && signed(p.review || file.review))
    .sort((a, b) => RUNG_ORDER.indexOf(a.rung) - RUNG_ORDER.indexOf(b.rung));
  if (!ok.length) return null;
  const tasks = ok.map((p) => ({
    id: p.id, kind: 'read_aloud', label_en: `${p.group}: ${p.title}`, label_ur: `${p.group}: ${p.title}`,
    instruction_en: p.teacher_note, instruction_ur: p.teacher_note, marks: (p.questions || []).length || 1, scoring: 'each',
    rubric: [{ marks: 1, en: 'Correct', ur: 'درست' }],
  }));
  const content = ok.map((p) => ({ id: p.id, script: p.child_text, items: copy(p.questions || []) }));
  const ur = file.lang === 'ur';
  return {
    seen: {}, unseen: {},
    _oral: {
      title_en: 'Practice', title_ur: 'مشق', note_en: 'Practice pieces, one per group colour.', note_ur: 'مشق کے ٹکڑے، ہر رنگ کا ایک۔',
      marks: tasks.reduce((a, t) => a + t.marks, 0), cardClass: ur ? 'fln-ur' : 'fln-en', cardSize: file.band === 'g1-2' ? 'lg' : 'md',
      tasks, content,
    },
  };
}

module.exports = { practiceKey, loadPractice, buildPracticePack };
