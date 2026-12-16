'use strict';
/**
 * q484 — the Digital Coach's prompts as versioned rows (prompt_versions, prompt_labels, prompt_label_changes; migration
 * V1.10.21). This moves STORAGE only: the seed rows are byte-for-byte copies of the code prompts, and the code prompt stays
 * the fallback for good.
 *
 * Who is served what: app_settings.dc_prompt_source, 'code' | 'candidate' | 'production', default 'code', in the same
 * map shape as every other switch (a bare value, or {"*": ..., "user:<uuid>": ..., "role:coach@ict": ...}; see
 * coaching/fico-rubric-switch.js). 'code' (no row, an unknown value, a failed read) means this module changes nothing and
 * reads no prompt table.
 *
 * When it is ON for the caller, a prompt is read from the label's version through a 60 s cache that keeps the last good
 * value. The code prompt is used instead (and a warning logged) when: there is no label or version, the stored text does not
 * match its sha256, the rubric data the text was rendered from is not the code's (rubric_sha8), a slot has no value, or
 * anything throws. A prompt that is the same text as the code's keeps the code's stamp; a different text stamps
 * `db:<key>@v<N>`, so a score always says which words produced it.
 *
 * Putting a version on 'candidate' or 'production' is a person's act (setLabel refuses an agent's name); an agent only ever
 * writes versions and the 'draft' label.
 */

const crypto = require('crypto');
const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const { cachedSwitch } = require('../settings/switch-cache');
const rubricSwitch = require('../coaching/fico-rubric-switch');

const SOURCE_KEY = 'dc_prompt_source';
const SOURCES = ['code', 'candidate', 'production'];
const LABELS = ['production', 'candidate', 'draft'];
const SOURCE_TTL_MS = 30 * 1000;
const LABEL_TTL_MS = 60 * 1000;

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

// ─── Which prompt source this caller is on ───────────────────────────────────────────────────────────────────

const sourceCache = cachedSwitch({
  ttlMs: SOURCE_TTL_MS,
  off: () => ({}),
  read: async () => {
    const { data, error } = await supabase.from('app_settings').select('key,value').eq('key', SOURCE_KEY);
    if (error) throw new Error(error.message || 'app_settings read failed');
    const row = (data || [])[0];
    return rubricSwitch.asMap(row ? row.value : undefined);
  },
  log: (err) => logToFile('prompt-store: dc_prompt_source lookup failed — using the code prompts', { error: err.message }, 'error'),
});

/** @returns {Promise<'code'|'candidate'|'production'>} never throws; 'code' on any failure */
async function sourceFor(who = {}, now = Date.now()) {
  try {
    const map = await sourceCache.get(now);
    if (!Object.keys(map).length) return 'code'; // default off: no region lookup, no prompt read
    const w = { ...(who || {}) };
    if (w.region === undefined) w.region = await rubricSwitch.regionOfUser(w.userId);
    return await rubricSwitch.pickFor(map, w, SOURCES, 'code');
  } catch (_) {
    return 'code';
  }
}

// ─── Reading a label ─────────────────────────────────────────────────────────────────────────────────────────

const labelCaches = {};
function labelCache(label) {
  if (!labelCaches[label]) {
    labelCaches[label] = cachedSwitch({
      ttlMs: LABEL_TTL_MS,
      off: () => ({}),
      read: async () => {
        const { data: labels, error } = await supabase.from('prompt_labels').select('key,version,label').eq('label', label);
        if (error) throw new Error(error.message || 'prompt_labels read failed');
        const out = {};
        await Promise.all((labels || []).map(async (l) => {
          const { data: v, error: e } = await supabase.from('prompt_versions').select('*').eq('key', l.key).eq('version', l.version).maybeSingle();
          if (e) throw new Error(e.message || 'prompt_versions read failed');
          if (v) out[l.key] = { ...v, label };
        }));
        return out;
      },
      log: (err) => logToFile(`prompt-store: ${label} label read failed — keeping the last good prompts, else the code prompts`, { error: err.message }, 'warn'),
    });
  }
  return labelCaches[label];
}

/** The stored row for a key on a label, checked against the code. Null (with a logged reason when it was refused) for the code prompt. */
async function pickRow(key, source, expectedRubric, now) {
  const rows = await labelCache(source).get(now);
  const row = rows[key];
  if (!row) return null;
  const refuse = (reason) => {
    logToFile('prompt-store: refused the stored prompt — using the code prompt', { key, version: row.version, label: source, reason }, 'warn');
    return null;
  };
  if (typeof row.body !== 'string' || !row.body) return refuse('empty_body');
  if (sha256(row.body) !== row.sha256) return refuse('sha_mismatch');
  if (expectedRubric && row.rubric_sha8 !== expectedRubric) return refuse('rubric_changed');
  return row;
}

function logServing(row, sameAsCode) {
  logToFile('prompt-store: serving the stored prompt', {
    key: row.key, version: row.version, label: row.label, sha8: sha256(row.body).slice(0, 8), sameAsCode,
  });
}

const stampOf = (row) => `db:${row.key}@v${row.version}`;
const rubricOfStamp = (stamp) => (String(stamp || '').includes('+') ? String(stamp).split('+').pop() : null);
const source = (row) => ({ key: row.key, version: row.version, label: row.label, sha256: sha256(row.body) });

// ─── A scorer (fixed system prompt, optional per-lesson template) ────────────────────────────────────────────

/** The store keys a scorer's prompts live under. */
function scorerKeys(fw) {
  if (!fw) return {};
  if (fw.informed) return { system: KEYS.V6_NOTES };
  if (fw.dc11) return { system: KEYS.V6_DC11, user: KEYS.V6_USER };
  if (fw.starredMode) return { system: KEYS.V6_STARRED, user: KEYS.V6_USER };
  if (fw.name === 'fico17_v6') return { system: KEYS.V6_FULL, user: KEYS.V6_USER };
  if (typeof fw.name === 'string' && fw.name.startsWith('fico_s')) return { system: KEYS.FICO_S };
  return {};
}

/**
 * The scorer to run for this caller: `fw` itself unless the caller is on a stored prompt source AND a valid stored row
 * exists, then a copy whose prompt (and stamp, when the words differ) come from it. Never throws: `fw` on any problem.
 */
async function applyToScorer(fw, who = {}, now = Date.now()) {
  try {
    const keys = scorerKeys(fw);
    if (!keys.system) return fw;
    const src = await sourceFor(who, now);
    if (src === 'code') return fw;
    const codeStamp = fw.promptVersion;
    const sys = await pickRow(keys.system, src, rubricOfStamp(codeStamp), now);
    const usr = keys.user && typeof fw.renderUserPrompt === 'function' ? await pickRow(keys.user, src, null, now) : null;
    if (!sys && !usr) return fw;

    const out = { ...fw };
    const parts = [];
    if (sys) {
      const same = sys.body === fw.getSystemPrompt();
      logServing(sys, same);
      out.getSystemPrompt = () => sys.body;
      if (!same) parts.push(stampOf(sys));
    }
    if (usr) {
      const same = usr.body === fw.USER_TEMPLATE;
      logServing(usr, same);
      out.buildAnalysisPrompt = (transcript, metadata) => fw.renderUserPrompt(usr.body, transcript, metadata, { dc11: Boolean(fw.dc11) });
      if (!same) parts.push(stampOf(usr));
    }
    out.promptSource = source(sys || usr);
    out.promptSources = [sys, usr].filter(Boolean).map(source);
    if (parts.length) {
      // A different text: its stamp replaces the code's (a different system prompt) or follows it (only the lesson template differs).
      const stamp = sys && sys.body !== fw.getSystemPrompt() ? parts.join('+') : [codeStamp, ...parts].join('+');
      out.promptVersion = stamp;
      const base = fw.computeScores;
      if (typeof base === 'function') {
        out.computeScores = (...args) => {
          const scored = base(...args);
          if (scored && typeof scored === 'object' && scored.prompt_version === codeStamp) scored.prompt_version = stamp;
          return scored;
        };
      }
    }
    return out;
  } catch (err) {
    logToFile('prompt-store: failed — using the code prompt', { error: err.message }, 'warn');
    return fw;
  }
}

/**
 * A stored template body for the focused report, the voice note or the debrief: { key, version, label, body, sha256 }, or
 * null for the code template. The caller renders it with its own slot values (code/prompts/template.renderTemplate).
 */
async function resolveTemplate(key, who = {}, now = Date.now()) {
  try {
    const src = await sourceFor(who, now);
    if (src === 'code') return null;
    const row = await pickRow(key, src, null, now);
    if (!row) return null;
    logServing(row, null);
    return { key, version: row.version, label: src, body: row.body, sha256: sha256(row.body), stamp: stampOf(row) };
  } catch (err) {
    logToFile('prompt-store: failed — using the code prompt', { key, error: err.message }, 'warn');
    return null;
  }
}

/**
 * Builds a prompt from the stored template when the caller is on a stored source and the template renders, else from the code's.
 * `build(promptBody)` gets the stored body, or null for the code template, and returns the prompt text. Never throws on the
 * store's account: a stored body that will not render (a slot with no value) is logged and the code template is used.
 * @returns {Promise<{ prompt: string, source: null | { key, version, label, sha8 } }>}
 */
async function buildWithStore(key, who, build) {
  const stored = await resolveTemplate(key, who);
  if (stored) {
    try {
      return { prompt: build(stored.body), source: { key, version: stored.version, label: stored.label, sha8: stored.sha256.slice(0, 8) } };
    } catch (err) {
      logToFile('prompt-store: the stored template would not render — using the code template', { key, version: stored.version, error: err.message }, 'warn');
    }
  }
  return { prompt: build(null), source: null };
}

// ─── Writing (the seed script and the Workbench) ─────────────────────────────────────────────────────────────

const AGENT_NAME = /^(agent|claude|bot|worker|godfather|queue|ai)\b/i;

/** Adds the next version of a key. Versions are immutable (a trigger refuses UPDATE and DELETE). */
async function insertVersion({ key, body, slots = [], codeStamp = null, rubricSha8 = null, note = null, createdBy } = {}) {
  if (!key || typeof body !== 'string' || !body) throw new Error('insertVersion: key and body are required');
  if (!createdBy || !String(createdBy).trim()) throw new Error('insertVersion: created_by is required');
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { data: last, error: e1 } = await supabase.from('prompt_versions').select('version').eq('key', key).order('version', { ascending: false }).limit(1);
    if (e1) throw new Error(`insertVersion: ${e1.message}`);
    const version = ((last && last[0] && last[0].version) || 0) + 1;
    const { data, error } = await supabase.from('prompt_versions').insert({
      key, version, body, slots, sha256: sha256(body), code_stamp: codeStamp, rubric_sha8: rubricSha8, note, created_by: String(createdBy).trim(),
    }).select().single();
    if (!error) return data;
    if (attempt === 1 || !/duplicate|unique/i.test(error.message || '')) throw new Error(`insertVersion: ${error.message}`);
  }
  return null;
}

/** Points a label at a stored version. candidate and production are a person's act: an agent's name is refused. */
async function setLabel({ key, label, version, updatedBy } = {}) {
  if (!LABELS.includes(label)) throw new Error(`setLabel: label must be one of ${LABELS.join(', ')}`);
  const by = String(updatedBy || '').trim();
  if (!by) throw new Error('setLabel: updated_by is required');
  if (label !== 'draft' && AGENT_NAME.test(by)) throw new Error(`setLabel: ${label} is moved by a person, not "${by}"`);
  const { data: existing, error: e1 } = await supabase.from('prompt_labels').select('id,version').eq('key', key).eq('label', label).maybeSingle();
  if (e1) throw new Error(`setLabel: ${e1.message}`);
  const now = new Date().toISOString();
  const q = existing
    ? supabase.from('prompt_labels').update({ version, updated_by: by, updated_at: now }).eq('id', existing.id)
    : supabase.from('prompt_labels').insert({ key, label, version, updated_by: by, updated_at: now });
  const { error } = await q;
  if (error) throw new Error(`setLabel: ${error.message}`);
  return { key, label, version, updated_by: by };
}

/** The versions of a key, newest first. */
async function listVersions(key) {
  const { data, error } = await supabase.from('prompt_versions').select('*').eq('key', key).order('version', { ascending: false });
  if (error) throw new Error(`listVersions: ${error.message}`);
  return data || [];
}

/** Who moved which label of a key, newest first (written by trigger). */
async function history(key, { limit = 50 } = {}) {
  const { data, error } = await supabase.from('prompt_label_changes').select('*').eq('key', key).order('changed_at', { ascending: false }).limit(limit);
  if (error) throw new Error(`history: ${error.message}`);
  return data || [];
}

function _resetCache() {
  sourceCache.reset();
  for (const c of Object.values(labelCaches)) c.reset();
}

module.exports = {
  KEYS, SOURCES, LABELS, SOURCE_KEY, sha256, sourceFor, applyToScorer, resolveTemplate, buildWithStore, scorerKeys,
  insertVersion, setLabel, listVersions, history, _resetCache,
};
