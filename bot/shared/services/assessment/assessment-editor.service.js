'use strict';
/**
 * The paper editor, for a surface that is not WhatsApp (the portal).
 *
 * Holds no rule of its own: shapes and fields come from assessment-edit, ids and
 * removal from assessment-selection, the changes list from assessment-changes,
 * and the version from assessment-revision's buildVersion — which sends nothing.
 * Gated on its own switch, portal_assessment_editing_enabled (falls back to
 * WhatsApp's assessment_editing_enabled while that row is absent); fail-closed.
 */
const Revision = require('./assessment-revision.service');
const Edit = require('./assessment-edit');
const Selection = require('./assessment-selection');
const QuestionTypes = require('./question-types');
const {
  applyChanges, buildAdded, layoutOf, defaultsFor, isLegacyKind, PICTURE_TYPES,
} = require('./assessment-changes');
const { isRtl } = require('./assessment-paper.renderer');
const FdeRenderer = require('./assessment-paper-fde.renderer');
const { isAssessmentEditingEnabled } = require('../../config/feature-flags');
const supabase = require('../../config/supabase');
const Pictures = require('./teacher-picture.service');

const PORTAL_EDITING_KEY = 'portal_assessment_editing_enabled';
const PATTERN_NO_ADD = 'PATTERN_NO_ADD';

/**
 * The portal's own switch (bd-6faz8m). Row absent -> follow assessment_editing_enabled
 * (WhatsApp's switch), so nothing changes until someone writes the row. Row present
 * -> only true / "true" is on. A failed read is off. Same parsing as isFlagEnabled.
 */
async function isPortalEditingEnabled() {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', PORTAL_EDITING_KEY)
      .maybeSingle();
    if (error) return false;
    if (!data) return isAssessmentEditingEnabled();
    let value = data.value;
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch (_) { /* keep the raw string */ }
    }
    if (value === true) return true;
    if (typeof value === 'string') return value.trim().toLowerCase() === 'true';
    return false;
  } catch (_) {
    return false;
  }
}

async function _gate() {
  return (await isPortalEditingEnabled()) ? null : { code: 'EDITING_DISABLED' };
}

function _gradeOf(req) {
  const m = String(req?.grade_code || '').match(/(\d+)/);
  return m ? Number(m[1]) : null;
}

/** applyEdit's sub branch reads question, slots, answer, marks only: no radios, no lines picker. */
function _subFields(sub) {
  const f = Edit.fieldsFor(sub, { type: '' });
  return { ...f, show_correct: false, show_lines: false, ...(f.shape === 'options' ? { show_answer_text: true } : {}) };
}

function _item(q) {
  const section = q.id.split('.')[1] === 'subjective' ? 'subjective' : 'objective';
  const item = {
    id: q.id, number: q.number, removed: q.removed, type: q.type, section,
    marks: q.marks, text: q.text, fields: Edit.fieldsFor(q.question, { type: q.type }),
  };
  // Its Bloom's level, for the editor's tag and summary only (ICT sheet AG rows 6-7); never printed from here.
  if (q.question && typeof q.question.blooms === 'string' && q.question.blooms.trim()) item.blooms = q.question.blooms.trim();
  // Which board-pattern slot the item fills; only pattern papers carry one.
  if (q.question && q.question.slot) item.slot = q.question.slot;
  if (Array.isArray(q.question?.questions)) {
    item.subs = q.question.questions.map((sub, index) => ({
      index, fields: _subFields(typeof sub === 'string' ? { question: sub } : sub),
    }));
  }
  return item;
}

const _isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** True only when `changes` has the shape applyChanges expects; a malformed payload must not become a 500. */
function _readable(changes) {
  if (!_isObj(changes)) return false;
  for (const key of ['edits', 'removed', 'restored', 'added']) {
    if (changes[key] !== undefined && !Array.isArray(changes[key])) return false;
  }
  if ((changes.edits || []).some((e) => !_isObj(e) || typeof e.id !== 'string')) return false;
  if ((changes.added || []).some((a) => !_isObj(a))) return false;
  if ((changes.removed || []).some((id) => typeof id !== 'string')) return false;
  if ((changes.restored || []).some((id) => typeof id !== 'string')) return false;
  return true;
}

async function versions({ userId, paperId }) {
  return (await _gate()) || Revision.listFamily({ paperId, userId });
}

/**
 * What the editor needs to say what a removal will print ("Q2 will then say:
 * any eight of eleven"): every slot of the paper's OWN layout — the copy frozen
 * when it was made, so it cannot disagree with the printed paper — and how many
 * of its items are still on this version.
 */
function _patternFields(examJson, items) {
  const L = examJson._layout;
  const live = new Map();
  for (const q of items) {
    const slot = q.question && q.question.slot;
    if (slot && !q.removed) live.set(slot, (live.get(slot) || 0) + 1);
  }
  return {
    pattern: L.preset_id,
    subjectKey: L.subject,
    choices: L.sections.flatMap((sec) => sec.slots.map((slot) => ({
      slot: slot.slot, label: slot.label_en, generate: slot.generate, attempt: slot.attempt,
      marks_each: slot.marks_each, live: live.get(slot.slot) || 0,
    }))),
    // The pattern's total, recomputed only when a removal takes a slot below its count.
    marks: FdeRenderer.totalMarks(examJson),
  };
}

async function questions({ userId, paperId }) {
  const gate = await _gate(); if (gate) return gate;
  const out = await Revision.listVersionItems({ paperId, userId });
  if (!out.paper) return { code: out.code };
  const req = out.paper.assessment_requests || {};
  const active = out.items.filter((q) => !q.removed);
  const pattern = Revision.isPatternPaper(out.paper);
  return {
    paper: {
      paperId, version: out.version, grade: _gradeOf(req), subject: req.subject_code,
      chapterNumber: req.chapter_number ?? null, rtl: isRtl(req.subject_code),
      questionCount: active.length, marks: active.reduce((s, q) => s + q.marks, 0),
      // bd-ylyr8f: whether she may add her own pictures (never on a board pattern, which has its own).
      pictures: !pattern && await Pictures.isEnabled(),
      ...(pattern ? _patternFields(out.paper.exam_json, out.items) : {}),
    },
    items: await Pictures.withLinks(out.items.map(_item)),
  };
}

async function addKinds({ userId, paperId }) {
  const gate = await _gate(); if (gate) return gate;
  const loaded = await Revision.loadVersion({ paperId, userId });
  if (!loaded.paper) return { code: loaded.code };
  // A board pattern fixes how many questions each slot holds: nothing to add.
  if (Revision.isPatternPaper(loaded.paper)) return { code: PATTERN_NO_ADD };
  const req = loaded.paper.assessment_requests || {};
  const subject = req.subject_code;
  const grade = _gradeOf(req);
  // bd-ylyr8f: with pictures on, the drawing types come back, each needing her picture.
  const pictures = await Pictures.isEnabled();
  const kinds = QuestionTypes.forSubject(subject, grade)
    .filter((t) => pictures || !PICTURE_TYPES.has(t.id))
    .map((t) => {
      const layout = layoutOf(t.id);
      const d = defaultsFor(t.id, subject, grade);
      const kind = {
        kind: t.id, label: t.id, layout, section: QuestionTypes.categoryOf(t.id, subject, grade),
        marks: d.marks, lines: d.lines,
      };
      if (t.id === 'MSQs') kind.msq = true;
      if (t.id === 'Word Meanings') kind.meanings = true;
      if (t.id === 'True/False') kind.presetOptions = ['True', 'False'];
      if (PICTURE_TYPES.has(t.id)) kind.needsPicture = true;
      return kind;
    });
  return { kinds, slotCap: Edit.SLOT_CAP, pictures };
}

async function validateEdit({ userId, paperId, id, kind, edit }) {
  const gate = await _gate(); if (gate) return gate;
  const loaded = await Revision.loadVersion({ paperId, userId });
  if (!loaded.paper) return { code: loaded.code };
  if (kind && Revision.isPatternPaper(loaded.paper)) return { code: PATTERN_NO_ADD };
  const pictures = await Pictures.isEnabled();
  const refused = Pictures.refusal(edit, userId, pictures);
  if (refused) return { ok: false, message: refused };
  try {
    let question;
    if (kind) {
      const req = loaded.paper.assessment_requests || {};
      question = isLegacyKind(kind)
        ? Edit.newQuestion(kind, edit)
        : buildAdded(kind, edit, { subject: req.subject_code, grade: _gradeOf(req), pictures });
    } else {
      const hit = Selection.indexQuestions(loaded.paper.exam_json).find((q) => q.id === id);
      if (!hit) return { ok: false, message: 'That question is no longer on this paper.' };
      question = Edit.applyEdit(hit.question, edit);
    }
    return {
      ok: true, question, marks: Selection.marksOf(question),
      text: String(question.question || question.main_question || '').trim(),
    };
  } catch (err) {
    if (err.code !== 'EDIT_REJECTED') throw err;
    if (PATTERN_EDIT_CODES.has(err.errorCode)) return { code: err.errorCode };
    return { ok: false, message: err.message };
  }
}

/** The board-pattern refusals the app tells apart by their code. */
const PATTERN_EDIT_CODES = new Set([Edit.PATTERN_FIXED_MARKS, Edit.PATTERN_NO_EDIT]);

/**
 * A board-pattern refusal (a changed mark, or any change but removal), found before
 * the edits are applied: applyChanges files every refusal as INVALID_CHANGES, and
 * the app tells these apart by their code. The first code found answers the save.
 */
function _patternErrors(tree, edits) {
  const index = Selection.indexQuestions(tree);
  const errors = [];
  let code = null;
  for (const { id, edit } of edits || []) {
    const hit = index.find((q) => q.id === id);
    if (!hit) continue;
    try { Edit.applyEdit(hit.question, edit); } catch (err) {
      if (PATTERN_EDIT_CODES.has(err.errorCode)) {
        code = code || err.errorCode;
        errors.push({ id, message: err.message });
      }
    }
  }
  return { code, errors };
}

async function saveVersion({ userId, parentId, changes }) {
  const gate = await _gate(); if (gate) return { status: 'failed', ...gate };
  if (!_readable(changes)) {
    return { status: 'failed', code: 'INVALID_CHANGES', errors: [{ message: 'That change could not be read.' }] };
  }
  const loaded = await Revision.loadVersion({ paperId: parentId, userId });
  if (!loaded.paper) return { status: 'failed', code: loaded.code };
  if ((changes.added || []).length && Revision.isPatternPaper(loaded.paper)) {
    return { status: 'failed', code: PATTERN_NO_ADD };
  }
  if (Revision.isPatternPaper(loaded.paper)) {
    const { code, errors } = _patternErrors(loaded.paper.exam_json, changes.edits);
    if (code) return { status: 'failed', code, errors };
  }
  const pictures = await Pictures.isEnabled();
  const pictureErrors = Pictures.changeErrors(changes, userId, pictures);
  if (pictureErrors.length) return { status: 'failed', code: 'INVALID_CHANGES', errors: pictureErrors };
  const req = loaded.paper.assessment_requests || {};
  const applied = applyChanges(loaded.paper.exam_json, changes, { subject: req.subject_code, grade: _gradeOf(req), pictures });
  if (!applied.ok) return { status: 'failed', code: applied.code, errors: applied.errors };
  const built = await Revision.buildVersion({ parentId, userId, tree: applied.tree });
  if (built.status !== 'ready') return { status: 'failed', code: built.code, ...(built.slot ? { slot: built.slot } : {}) };
  return { status: 'ready', paperId: built.paperId, version: built.version, questionCount: built.questionCount, marks: built.marks };
}

/** bd-ylyr8f: store a picture she took or chose, for a question on a paper of hers. */
async function savePicture({ userId, paperId, buffer }) {
  const gate = await _gate(); if (gate) return gate;
  return Pictures.save({
    userId, paperId, buffer, loadVersion: Revision.loadVersion, isPattern: Revision.isPatternPaper,
  });
}

module.exports = {
  versions, questions, addKinds, validateEdit, saveVersion, savePicture,
  PICTURE_MAX_BYTES: Pictures.PICTURE_MAX_BYTES,
};
