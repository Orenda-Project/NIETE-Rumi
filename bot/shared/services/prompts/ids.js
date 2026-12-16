'use strict';
/** q484 — the prompt store's keys and hash: pure, so the seed check can run with no database configured. */

const crypto = require('crypto');

const KEYS = {
  V6_FULL: 'dc.v6.dc2',
  V6_STARRED: 'dc.v6.dc2s',
  V6_DC11: 'dc.v6.dc11',
  V6_NOTES: 'dc.v6.notes',
  FICO_S: 'dc.fico_s.dc4',
  V6_USER: 'dc.v6.user',
  FOCUS_REPORT: 'dc.focus.report',
  FOCUS_VOICE: 'dc.focus.voice',
  FOCUS_DEBRIEF: 'dc.focus.debrief',
};

const sha256 = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');

module.exports = { KEYS, sha256 };
