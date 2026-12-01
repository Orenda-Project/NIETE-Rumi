'use strict';
/**
 * Editing a paper from the portal. Five routes, all behind the shared secret, all
 * thin: the editor service owns the behaviour, these only map its answers onto
 * HTTP. Kept out of internal-api.routes.js, which is already very long and whose
 * test counts its generator routes exactly.
 */
const express = require('express');
const { logToFile } = require('../utils/logger');
const { requireInternalKey } = require('../middleware/require-internal-key');

const router = express.Router();

const STATUS = {
  EDITING_DISABLED: 403, NOT_FOUND: 404, NOT_READY: 409,
  INVALID_CHANGES: 400, EMPTY_SELECTION: 400, NO_CHANGES: 400, EDIT_REJECTED: 400,
  PATTERN_NO_ADD: 400, PATTERN_EMPTY_SLOT: 400, PATTERN_FIXED_MARKS: 400, PATTERN_NO_EDIT: 400,
};

// A board-pattern paper is edited like any other, but nothing is added to it: the pattern fixes
// how many questions each slot holds. An edit refusal like the rest; the app reads `errorCode`.
const PATTERN_NO_ADD = 'PATTERN_NO_ADD';
// Nor is a part of it emptied: a slot with no question left would print "attempt zero".
const PATTERN_EMPTY_SLOT = 'PATTERN_EMPTY_SLOT';
// Nor is a question's mark changed: the pattern prints one count per part.
const PATTERN_FIXED_MARKS = 'PATTERN_FIXED_MARKS';
// Nor is anything about a question changed: a board-pattern question is only removed or put back.
const PATTERN_NO_EDIT = 'PATTERN_NO_EDIT';
const PATTERN_REFUSALS = {
  [PATTERN_NO_ADD]: { code: 'EDIT_REJECTED', errorCode: PATTERN_NO_ADD, error: 'Board-pattern papers keep their shape.' },
  [PATTERN_EMPTY_SLOT]: {
    code: 'EDIT_REJECTED', errorCode: PATTERN_EMPTY_SLOT,
    error: 'Keep at least one question in every part of a board-pattern paper.',
  },
  [PATTERN_FIXED_MARKS]: {
    code: 'EDIT_REJECTED', errorCode: PATTERN_FIXED_MARKS, error: "Board-pattern papers fix each question's marks.",
  },
  [PATTERN_NO_EDIT]: {
    code: 'EDIT_REJECTED', errorCode: PATTERN_NO_EDIT, error: 'Board-pattern papers can only have questions removed.',
  },
};

function refuse(res, code, extra = {}) {
  const more = PATTERN_REFUSALS[code] || {};
  return res.status(STATUS[code] || 502).json({ success: false, code, ...more, ...extra });
}

function editRoute(name, handler) {
  return async (req, res) => {
    const body = req.body || {};
    const userId = String(body.userId || '').trim();
    if (!userId) return res.status(400).json({ success: false, error: 'userId is required' });
    try {
      const Editor = require('../services/assessment/assessment-editor.service');
      return await handler(Editor, { ...body, userId }, res);
    } catch (error) {
      logToFile('❌ Internal assessment edit API failed', { route: name, error: error?.message }, 'error');
      return res.status(500).json({ success: false, error: 'Assessment edit failed' });
    }
  };
}

router.post('/assessment/edit/versions', requireInternalKey, editRoute('versions', async (Editor, b, res) => {
  const out = await Editor.versions({ userId: b.userId, paperId: b.paperId });
  return out.code ? refuse(res, out.code) : res.json({ success: true, ...out });
}));

router.post('/assessment/edit/questions', requireInternalKey, editRoute('questions', async (Editor, b, res) => {
  const out = await Editor.questions({ userId: b.userId, paperId: b.paperId });
  return out.code ? refuse(res, out.code) : res.json({ success: true, ...out });
}));

router.post('/assessment/edit/add-kinds', requireInternalKey, editRoute('add-kinds', async (Editor, b, res) => {
  const out = await Editor.addKinds({ userId: b.userId, paperId: b.paperId });
  return out.code ? refuse(res, out.code) : res.json({ success: true, ...out });
}));

router.post('/assessment/edit/validate', requireInternalKey, editRoute('validate', async (Editor, b, res) => {
  if (!b.edit || typeof b.edit !== 'object' || Array.isArray(b.edit)) {
    return refuse(res, 'EDIT_REJECTED', { error: 'That change could not be read.' });
  }
  const out = await Editor.validateEdit({ userId: b.userId, paperId: b.paperId, id: b.id, kind: b.kind, edit: b.edit });
  if (out.code) return refuse(res, out.code);
  if (!out.ok) return refuse(res, 'EDIT_REJECTED', { error: out.message });
  return res.json({ success: true, ...out });
}));

router.post('/assessment/edit/save', requireInternalKey, editRoute('save', async (Editor, b, res) => {
  const out = await Editor.saveVersion({ userId: b.userId, parentId: b.parentId, changes: b.changes || {} });
  if (out.status !== 'ready') {
    return refuse(res, out.code, { ...(out.errors ? { errors: out.errors } : {}), ...(out.slot ? { slot: out.slot } : {}) });
  }
  return res.json({ success: true, ...out });
}));

// bd-ylyr8f: a teacher's own picture for a question. The body is the photo's bytes (image/*), not
// JSON: the JSON parser stops at 100 KB and a phone photo is bigger even after the app shrinks it.
const PICTURE_STATUS = { PICTURES_DISABLED: 403, NOT_A_PICTURE: 400, PICTURE_TOO_BIG: 400 };
const PICTURE_WORDS = {
  PICTURES_DISABLED: 'Adding pictures is not available right now.',
  NOT_A_PICTURE: 'That file is not a picture. Please choose a photo.',
  PICTURE_TOO_BIG: 'That picture is too big. Please choose a smaller one.',
};
const _raw = express.raw({ type: 'image/*', limit: '2mb' });
function rawParser(req, res, next) { return _raw(req, res, next); }

router.post('/assessment/edit/picture', requireInternalKey, rawParser, async (req, res) => {
  const q = req.query || {};
  const userId = String(q.userId || '').trim();
  const paperId = String(q.paperId || '').trim();
  const buffer = req.body;
  if (!userId || !paperId) return res.status(400).json({ success: false, error: 'userId and paperId are required' });
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    return res.status(400).json({ success: false, code: 'NOT_A_PICTURE', error: PICTURE_WORDS.NOT_A_PICTURE });
  }
  try {
    const Editor = require('../services/assessment/assessment-editor.service');
    const out = await Editor.savePicture({ userId, paperId, buffer });
    if (out.code) {
      if (PICTURE_STATUS[out.code]) {
        return res.status(PICTURE_STATUS[out.code]).json({ success: false, code: out.code, error: PICTURE_WORDS[out.code] });
      }
      return refuse(res, out.code);
    }
    return res.json({ success: true, key: out.key, url: out.url });
  } catch (error) {
    logToFile('❌ Internal assessment edit API failed', { route: 'picture', error: error?.message }, 'error');
    return res.status(500).json({ success: false, error: 'Assessment edit failed' });
  }
});

module.exports = router;
