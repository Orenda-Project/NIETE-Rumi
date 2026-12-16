'use strict';

/**
 * bd-ra8xu.38 — FICO17 v6, the Digital Coach's scorer (deploy spec §5). Registered as 'fico17_v6' beside V3 'fico'.
 *
 * The rubric text is data (fico17-v6/fico17_v6.rubric.json, from spec Appendix A); this module renders it into the
 * prompt, checks what the model returns, and adds it up. It speaks the standard framework interface, so
 * GPT5MiniService.analyzePedagogy can run it like any other framework (same model, same settings as V3).
 *
 * What the DC returns:
 *   levels            the 11 DC indicators (C1 C2 C4 C6 C8 D1 D5 F1 F2 F3 F4): 1-4, 'IE' ("couldn't tell"), and 'NA'
 *                     on C2 only (19 Nov: N/A only where the thing scored could not happen; fico17_v6.na.json).
 *   combined_evidence the 5 combined ones the transcript can show something of (C3 C5 C7 D3 D4): evidence only,
 *                     result null | 'IE' (| 'NA' on C5 only), NEVER a number (spec §12 Q1: evidence only). D2 is
 *                     counted in code (countD2), never asked of the model. The coach sets all six levels.
 *   An N/A anywhere else is refused, as FICO 6-12 does: that indicator keeps no level (or no result), the rest of the
 *   reply stands, and a warning names it.
 *
 * Totals count numeric DC levels only. NA and IE leave both sides of the ratio. The six combined indicators never
 * enter a DC total. Domains live under v6-only keys (v6_teacher / v6_children / v6_subject), never a V3 key, so a
 * reader written for V3 cannot sum a v6 row (V3 C5 and v6 C5 are different indicators).
 *
 * Self-recordings: V3 still scores every recording and drives the teacher's report (the v10 coaching A/B test reads
 * it). This scorer runs only when the fico_dc_rubric switch says 'shadow' (or 'v6', which today behaves as shadow),
 * and its output is stored under analysis_data.shadow.fico17_v6, never sent (fico17-v6/shadow.js).
 */

const v6 = require('./fico17-v6');

const DC_MAX = v6.DC_CODES.length * 4; // 44
const EVIDENCE_CODES = ['C3', 'C5', 'C7', 'D3', 'D4'];

// Spec §5.6.
const KINDS = {
  C3: [['name_called', 'the teacher names a child before the question'], ['pair_talk', '"tell your partner"'], ['everyone_write', '"everyone write your answer"'], ['random_pick', 'names picked at random']],
  C5: [['signal', 'the teacher\'s signal to change activity; add "starts": "MM:SS" when the next activity is heard starting']],
  C7: [['pairs_or_groups', 'children put in pairs or groups'], ['shared_task', 'a task the group can only finish together'], ['product', 'what the group must make'], ['roles', 'roles or turns inside the group'], ['report_back', 'the group reports back']],
  D3: [['child_agrees_or_adds', 'a Student line that answers, agrees with or adds to the previous Student line'], ['second_child_named_to_agree', 'the teacher names a second child to agree']],
  D4: [['unsure_answer', '"Maybe...", "Should I say...?", or an answer that changes halfway'], ['second_try', 'a second try after a wrong answer'], ['unasked_answer', 'an answer given without being asked']],
};

const LEVEL_RESULTS = [1, 2, 3, 4, 'NA', 'IE'];
const COMBINED_RESULTS = [null, 'NA', 'IE'];
const TIME_RE = /^\d{1,3}:\d{2}$/;
const NEAR_SECONDS = 30;

// ─── Prompt (spec §5.3) ───────────────────────────────────────────────

function renderLevelBlock(ind) {
  const lines = [`### Indicator: ${ind.code} ${ind.name}`, `Definition: ${ind.definition}`];
  for (const l of ind.levels) {
    lines.push(`Level ${l.n} (${v6.LEVEL_LABELS[l.n]}): ${l.text}`);
    if (l.example) lines.push(`   Example (not from this lesson): ${l.example}`);
  }
  lines.push(`Couldn't tell: ${ind.couldnt_tell}`);
  const na = v6.naDcRule(ind.code);
  if (na && na.level) lines.push(`N/A: ${na.level}`);
  return lines.join('\n');
}

// "Combined indicator." text without the clause that asks for a transcript-only level (spec Appendix A conflict note).
function reportLine(text) {
  return String(text || '')
    .replace(/,?\s*(with|and) the level the transcript alone supports/i, '')
    .replace(/\s+\./g, '.')
    .trim();
}

// An indicator's "Couldn't tell" text without a sentence that points at an N/A it no longer has (D3's "This is separate
// from the N/A line below…", option A of 19 Nov: D3 has no N/A).
function couldntTellLine(ind) {
  const text = String(ind.couldnt_tell || '');
  if (v6.naDcRule(ind.code)) return text;
  return text.split(/(?<=\.)\s+/).filter((sentence) => !/N\/A/.test(sentence)).join(' ').trim();
}

function renderEvidenceBlock(ind) {
  const lines = [
    `### Evidence: ${ind.code} ${ind.name}`,
    `Definition: ${ind.definition}`,
    `Report: ${reportLine(ind.combined_evidence)}`,
    `Kinds: ${KINDS[ind.code].map(([k, d]) => `${k} (${d})`).join('; ')}`,
    `Couldn't tell: ${couldntTellLine(ind)}`,
  ];
  // Per-indicator N/A (19 Nov): the N/A rule comes from the approved table (C5 only), never the rubric's na_rule (D3's is dropped).
  const na = v6.naDcRule(ind.code);
  if (na && na.evidence) lines.push(`N/A rule: ${na.evidence}`);
  return lines.join('\n');
}

const SCHEMA = `{
  "rubric": "fico17_v6",
  "levels": {
    "C1": {"result": 3, "because": "one short line on why this level", "evidence": [{"time": "12:40", "quote": "exact words from the transcript"}]},
    "C2": {"result": "NA", "because": "...", "evidence": []},
    "C4": {...}, "C6": {...}, "C8": {...}, "D1": {...}, "D5": {...},
    "F1": {"result": "IE", "because": "...", "evidence": [...]},
    "F2": {...}, "F3": {...}, "F4": {...}
  },
  "combined_evidence": {
    "C3": {"result": null, "items": [{"time": "05:10", "quote": "exact words", "kind": "name_called"}]},
    "C5": {"result": null, "items": [{"time": "14:02", "quote": "exact words", "kind": "signal", "starts": "14:40"}]},
    "C7": {"result": null, "items": []},
    "D3": {"result": null, "items": []},
    "D4": {"result": "IE", "items": []}
  }
}
- levels.<code>.result is one of 1, 2, 3, 4, "IE", and "NA" only for ${v6.DC_NA_LEVEL_CODES.join(', ')}.
- combined_evidence.<code>.result is null, "IE", or "NA" only for ${v6.DC_NA_EVIDENCE_CODES.join(', ')} — NEVER a number.
- Every "time" is MM:SS from the transcript; every "quote" is copied exactly from the transcript line at that time.`;

let _cached = null; // { version, prompt }

function getSystemPrompt() {
  if (_cached && _cached.version === v6.DC_PROMPT_VERSION) return _cached.prompt;
  const part1 = v6.DC_CODES.map((c) => renderLevelBlock(v6.indicator(c))).join('\n\n');
  const part2 = EVIDENCE_CODES.map((c) => renderEvidenceBlock(v6.indicator(c))).join('\n\n');
  const prompt = `You are an expert classroom observer scoring one primary-school lesson with FICO17 v6 (the ICT classroom observation rubric).

You are reading the transcript of one primary-school lesson. Each line is
\`[MM:SS] Speaker (LANG): text\`; speakers are labelled Teacher or Student.
Every child is labelled "Student": never count different children by that label.
Score only what the transcript shows. Never infer that something "probably happened".
A number in a level counts things you can find in the transcript (answers, questions, times the teacher does
something), never different children.

PART 1 – LEVELS. For each indicator in Part 1, choose the ONE level (1-4) whose
description best fits the whole lesson, using only what is in the transcript.
If the indicator's "Couldn't tell" condition applies, return "IE" instead of a level.
Return "NA" only for an indicator that has an N/A line, and only when that line applies.
Give 1-3 evidence items, each a timestamp and the exact words from the transcript.

${part1}

PART 2 – EVIDENCE ONLY. For each indicator in Part 2, do NOT give a level.
List up to 5 moments from the transcript that match what is asked, each with a
timestamp, the exact words, and a kind. If none, return an empty list.
If the indicator's "Couldn't tell" condition applies, set "result": "IE".
Set "result": "NA" only for an indicator that has an N/A rule, and only when that rule applies.
(How many children spoke is counted separately; do not report it.)

${part2}

Return only JSON matching this schema:
${SCHEMA}`;
  _cached = { version: v6.DC_PROMPT_VERSION, prompt };
  return prompt;
}

// Spec §5.5 step 1: added to the user prompt on the one retry after a reply that would not parse.
const RETRY_NOTE = 'Your last reply was not valid JSON. Return only the JSON.';

/**
 * The per-lesson user prompt. Everything that varies by lesson lives here, never in the system prompt, so the
 * system prompt stays one cached string per prompt_version.
 *   metadata.transcriptQuality  the gate's assess() result; 'partial' adds its TRANSCRIPT GAPS block (spec §5.3)
 *   metadata.retry              true on the §5.5 retry: the same prompt plus RETRY_NOTE
 */
// q484: the per-lesson prompt is a template (prompt store key dc.v6.user): the words are text, the lesson's own values are
// slots computed below. The code template is the fallback and the seed.
const USER_TEMPLATE = '{{context}}TRANSCRIPT:\n{{transcript}}\n{{gaps}}\nScore Part 1 and report Part 2 for this lesson. Return only the JSON.';
const DC11_USER_FROM = 'Score Part 1 and report Part 2 for this lesson.';
const DC11_USER_TO = 'Score each indicator for this lesson.';

/** The slots of the per-lesson prompt: what varies by lesson, as the if/else sentences it has always had. */
function userPromptSlots(transcript, metadata = {}) {
  const { grade, subject, duration, transcriptQuality } = metadata || {};
  const ctx = [];
  if (grade) ctx.push(`Grade: ${grade}`);
  if (subject) ctx.push(`Subject: ${subject}`);
  if (duration) ctx.push(`Recording length: ${Math.round(Number(duration) / 60)} minutes`);
  const gaps = transcriptQuality ? require('../../observe/transcript-quality').promptGaps(transcriptQuality) : '';
  return { context: ctx.length ? `${ctx.join('\n')}\n\n` : '', transcript, gaps: gaps ? `\n${gaps}\n` : '' };
}

/** The per-lesson prompt from a template (the code's, or a stored one). `dc11`: the 11-only scorer's closing sentence. */
function renderUserPrompt(template, transcript, metadata = {}, { dc11 = false } = {}) {
  const { retry } = metadata || {};
  const prompt = require('../../prompts/template').renderTemplate(template, userPromptSlots(transcript, metadata));
  const out = retry ? `${prompt}\n\n${RETRY_NOTE}` : prompt;
  return dc11 ? out.replace(DC11_USER_FROM, DC11_USER_TO) : out;
}

/**
 * The per-lesson user prompt. Everything that varies by lesson lives here, never in the system prompt, so the
 * system prompt stays one cached string per prompt_version.
 *   metadata.transcriptQuality  the gate's assess() result; 'partial' adds its TRANSCRIPT GAPS block (spec §5.3)
 *   metadata.retry              true on the §5.5 retry: the same prompt plus RETRY_NOTE
 */
function buildAnalysisPrompt(transcript, metadata = {}) {
  return renderUserPrompt(USER_TEMPLATE, transcript, metadata);
}

// ─── Transcript reading ───────────────────────────────────────────────

function toSeconds(t) {
  const parts = String(t).split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

const LINE_RE = /\[?(\d{1,2}:)?(\d{1,3}):(\d{2})\]?\s*(.*)$/;

/** The transcript as [{ t (seconds), speaker, text, raw }]; lines with no timestamp are skipped. */
function lines(transcript) {
  const out = [];
  for (const raw of String(transcript || '').split('\n')) {
    const m = raw.match(LINE_RE);
    if (!m || raw.indexOf(m[0]) > 4) continue;
    const t = (m[1] ? Number(m[1].slice(0, -1)) * 3600 : 0) + Number(m[2]) * 60 + Number(m[3]);
    const rest = m[4];
    const sp = rest.match(/^([A-Za-z]+)/);
    out.push({ t, speaker: sp ? sp[1] : '', text: rest, raw });
  }
  return out;
}

const squash = (s) => String(s || '').toLowerCase().replace(/[\s"'“”‘’.,!?؟،۔…]+/g, ' ').trim();

/** Spec §5.6: Student lines, split at the midpoint between the first and last timestamp. Null with no timestamps. */
function countD2(transcript) {
  const ls = lines(transcript);
  if (!ls.length) return null;
  const mid = (ls[0].t + ls[ls.length - 1].t) / 2;
  let first = 0;
  let second = 0;
  for (const l of ls) {
    if (!/^Student/i.test(l.speaker)) continue;
    if (l.t <= mid) first += 1; else second += 1;
  }
  return { student_turns_first_half: first, student_turns_second_half: second };
}

// ─── Validator (spec §5.5) ────────────────────────────────────────────

/**
 * Checks a reply in place. Drops evidence whose quote is not in the transcript within ±30 s of its time (counted in
 * `dropped`). An evidence time that is unusable is repaired from the quote's own line, or the item dropped (`repaired`).
 * Returns { ok, errors, dropped, warnings, repaired }. Never fills a default level.
 */
function validate(analysis, transcript) {
  const errors = [];
  const warnings = [];
  let dropped = 0;
  const a = analysis || {};
  const ls = lines(transcript);
  const tMin = ls.length ? ls[0].t : null;
  const tMax = ls.length ? ls[ls.length - 1].t : null;
  const whole = squash(transcript);

  const quoted = (item) => {
    const q = squash(item.quote);
    if (!q) return false;
    if (!ls.length) return whole.includes(q);
    const at = toSeconds(item.time);
    return ls.some((l) => Math.abs(l.t - at) <= NEAR_SECONDS && squash(l.text).includes(q));
  };

  // An evidence item whose time cannot be used (not mm:ss, or outside the lesson) is not a reason to refuse the read:
  // its quote is looked for in the transcript. Found: the item keeps the quote and takes the time of the line that has
  // it (repaired). Not found: it is dropped, as a quote that is not in the transcript always is. Levels are never touched.
  let repaired = 0;
  const clock = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  const placeOf = (item) => {
    const q = squash(item && item.quote);
    if (!q || !ls.length) return null;
    const hit = ls.find((l) => squash(l.text).includes(q));
    return hit ? clock(hit.t) : null;
  };
  const timeUsable = (it) => {
    if (!it || typeof it.time !== 'string' || !TIME_RE.test(it.time)) return false;
    const s = toSeconds(it.time);
    return !(tMin !== null && (s < tMin - NEAR_SECONDS || s > tMax + NEAR_SECONDS));
  };

  const checkItems = (code, items, where) => {
    if (!Array.isArray(items)) { errors.push(`${code}: ${where} is not a list`); return []; }
    const usable = [];
    for (const it of items) {
      if (timeUsable(it)) { usable.push(it); continue; }
      const at = placeOf(it);
      if (at) { usable.push({ ...it, time: at }); repaired += 1; } else dropped += 1;
    }
    if (errors.length) return usable;
    const kept = usable.filter(quoted);
    dropped += usable.length - kept.length;
    return kept;
  };

  const levels = a.levels && typeof a.levels === 'object' ? a.levels : null;
  if (!levels) errors.push('levels missing');
  // Design rule (bd-ra8xu.44, see fico17-v6/index.js): the six combined indicators never carry a DC level. A reply that
  // grades one is refused outright, never stored.
  for (const code of v6.COMBINED_CODES) {
    if (levels && levels[code] !== undefined) errors.push(`${code}: a combined indicator has a DC level; the DC gives evidence only`);
  }
  for (const code of v6.DC_CODES) {
    const row = levels && levels[code];
    if (!row) { errors.push(`${code}: missing from levels`); continue; }
    if (!LEVEL_RESULTS.includes(row.result)) { errors.push(`${code}: invalid result ${JSON.stringify(row.result)}`); continue; }
    // Per-indicator N/A (19 Nov): N/A only where the table lets the DC give it (C2). Elsewhere it is refused as FICO 6-12 refuses it:
    // that indicator keeps no level (the coach then sets it), and the rest of the reply stands.
    if (row.result === 'NA' && !v6.DC_NA_LEVEL_CODES.includes(code)) {
      warnings.push(`${code}: N/A is not allowed for this indicator; kept with no level`);
      row.result = null;
      row.na_refused = true;
    }
    const before = errors.length;
    const kept = checkItems(code, row.evidence || [], 'evidence');
    if (errors.length === before) {
      row.evidence = kept;
      if (!kept.length && (row.result === 3 || row.result === 4)) warnings.push(`${code}: level ${row.result} with no evidence left`);
    }
  }

  const ce = a.combined_evidence && typeof a.combined_evidence === 'object' ? a.combined_evidence : null;
  if (!ce) errors.push('combined_evidence missing');
  for (const code of EVIDENCE_CODES) {
    const row = ce && ce[code];
    if (!row) { errors.push(`${code}: missing from combined_evidence`); continue; }
    const result = row.result === undefined ? null : row.result;
    if (!COMBINED_RESULTS.includes(result)) { errors.push(`${code}: combined result must be null, NA or IE, got ${JSON.stringify(row.result)}`); continue; }
    if (result === 'NA' && !v6.DC_NA_EVIDENCE_CODES.includes(code)) {
      warnings.push(`${code}: N/A is not allowed for this indicator's evidence; kept as evidence only`);
      row.result = null;
      row.na_refused = true;
    }
    const before = errors.length;
    const kept = checkItems(code, row.items || [], 'items');
    if (errors.length === before) row.items = kept.slice(0, 5);
  }
  // fix-dc T5.1 (spec §5.6, R22): the schema never asks for D2, so a model that sends one has drifted. Counts the code
  // could use are tolerated (computeScores overwrites them); a result or anything that is not a count is refused.
  const d2 = ce && ce.D2;
  if (d2 !== undefined && d2 !== null) {
    const counts = ['student_turns_first_half', 'student_turns_second_half'];
    if (typeof d2 !== 'object' || d2.result !== undefined) errors.push('D2: counted in code; the DC never gives D2 a result');
    else if (counts.some((k) => d2[k] !== undefined && !(Number.isInteger(d2[k]) && d2[k] >= 0))) errors.push('D2: turn counts must be whole numbers');
  }

  return { ok: errors.length === 0, errors, dropped, warnings, repaired };
}

// ─── Scores ───────────────────────────────────────────────────────────

function summaryOf(row) {
  const ev = (row && Array.isArray(row.evidence) && row.evidence[0]) || null;
  const because = (row && row.because) || '';
  const quote = ev ? ` [${ev.time}] "${ev.quote}"` : '';
  return v6.clip(`${because}${quote}`.trim(), 500);
}

/**
 * Adds up a v6 reply. Keeps levels / combined_evidence as returned, stamps rubric + prompt_version, builds
 * analysis.domains under the v6 keys, and analysis.scores over numeric DC levels only.
 * @param {object} analysis    the model's reply (spec §5.4)
 * @param {boolean} [_hasLp]   unused (lesson-plan fidelity is computed separately)
 * @param {string} [transcript] when given, D2's turn counts are added (spec §5.6)
 */
function computeScores(analysis, _hasLp, transcript) {
  const a = analysis || {};
  Object.assign(a, v6.stamp('dc'));
  a.levels = a.levels || {};
  // Design rule (bd-ra8xu.44): only the 11 DC indicators keep a DC level; any level for the six combined indicators is
  // dropped here as well, so no stored v6 analysis can carry one.
  for (const code of v6.COMBINED_CODES) delete a.levels[code];
  // Per-indicator N/A (19 Nov): a stray N/A (a reply that skipped the validator) is refused here too, so none is ever stored.
  for (const code of v6.DC_CODES) {
    const row = a.levels[code];
    if (row && row.result === 'NA' && !v6.DC_NA_LEVEL_CODES.includes(code)) { row.result = null; row.na_refused = true; }
  }
  a.combined_evidence = a.combined_evidence || {};
  for (const code of EVIDENCE_CODES) {
    const row = a.combined_evidence[code];
    if (row && row.result === 'NA' && !v6.DC_NA_EVIDENCE_CODES.includes(code)) { row.result = null; row.na_refused = true; }
  }
  // fix-dc T5.1: with a transcript, D2 is always the code's count, whatever the model sent (none when no line is timed).
  if (transcript) {
    const d2 = countD2(transcript);
    if (d2) a.combined_evidence.D2 = d2; else delete a.combined_evidence.D2;
  }

  const domains = {};
  for (const section of Object.values(v6.SECTIONS)) {
    const indicators = section.codes.map((code) => {
      const ind = v6.indicator(code);
      if (v6.isCombined(code)) {
        const ce = a.combined_evidence[code] || {};
        return {
          id: code, name: ind.name, kind: 'combined', set_by: 'coach', score: null, result: null, applicable: false,
          dc_result: code === 'D2' || ce.result === undefined ? null : (ce.result || null), // D2: counts, never a result
          evidence: (ce.items || []).map((i) => `[${i.time}] "${i.quote}"`).join(' '),
          evidence_items: ce.items || [],
          evidence_summary: '',
        };
      }
      const row = a.levels[code] || {};
      const result = v6.normLevel(row.result);
      const numeric = typeof result === 'number';
      return {
        id: code, name: ind.name, kind: 'dc', set_by: 'dc', result, score: numeric ? result : null, applicable: numeric,
        evidence: (row.evidence || []).map((i) => `[${i.time}] "${i.quote}"`).join(' ') || (row.because || ''),
        evidence_items: row.evidence || [],
        evidence_summary: summaryOf(row),
        because: row.because || '',
      };
    });
    const counted = indicators.filter((i) => typeof i.score === 'number');
    domains[section.domain] = {
      key: section.key,
      name: section.name,
      indicators,
      domain_score: counted.reduce((s, i) => s + i.score, 0),
      domain_max: counted.length * 4,
      indicators_applicable: counted.length,
    };
  }
  a.domains = domains;

  const dcLevels = Object.fromEntries(v6.DC_CODES.map((c) => [c, a.levels[c]]));
  const t = v6.totals(dcLevels);
  // rubric: the v6 stamp every cross-session reader checks (fico17-v6/stamp.js), so this never joins a V3 average.
  a.scores = { overall_marks: t.marks, overall_max_marks: t.max, overall_percentage: t.percentage, counted: t.counted, rubric: v6.RUBRIC_KEY };
  return a;
}

function getPerformanceBand(percentage) {
  if (percentage >= 85) return 'excellent';
  if (percentage >= 70) return 'proficient';
  if (percentage >= 50) return 'developing';
  return 'emerging';
}

function getScoringConstants() {
  const domains = {};
  for (const s of Object.values(v6.SECTIONS)) {
    domains[s.domain] = {
      key: s.key,
      displayName: s.name,
      indicatorCount: s.codes.length,
      indicators: s.codes.map((c) => ({ id: c, name: v6.indicator(c).name, kind: v6.indicator(c).kind, levels: Object.fromEntries(v6.indicator(c).levels.map((l) => [l.n, l.text])) })),
    };
  }
  return { domains, maxMarks: DC_MAX, scaleMax: 4, totalIndicators: v6.CODES.length, dcIndicators: v6.DC_CODES.length };
}

// ─── Starred mode (queue #184) ─────────────────────────────────────────
// Operator 19 Nov ~14:15: "yeah those six are the starred ones. hitl only are the starred ones basically" (the rule,
// ~11:20: "Starred indicators are the one that do not get sent to DC and are mandatorily filled by the HITL"). In starred
// mode the starred indicators (rubric field `starred`: C3 C5 C7 D2 D3 D4) are never sent to the DC: the prompt has no
// evidence part and no block for them, a reply that brings anything for them is refused, and the stored analysis keeps
// nothing for them (no combined_evidence, no D2 count); it names them in `starred`. The coach sets them as today.
// Behind app_settings.fico_v6_starred (coaching/fico-s-switch.js isV6StarredOn), OFF by default; off, nothing changes.
const STARRED_PROMPT_VERSION = `fico17-v6-dc-2s+${v6.RUBRIC_SHA8}`;
// The levels-only schema and prompt (no evidence part), for the codes asked. Starred mode and the 11-only mode share them.
const levelsOnlySchema = (asked) => `{
  "rubric": "fico17_v6",
  "levels": {
${asked.map((c, i) => (i === 0
    ? `    "${c}": {"result": 3, "because": "one short line on why this level", "evidence": [{"time": "12:40", "quote": "exact words from the transcript"}]}`
    : `    "${c}": {...}`)).join(',\n')}
  }
}
- levels.<code>.result is one of 1, 2, 3, 4, "IE", and "NA" only for ${v6.DC_NA_LEVEL_CODES.join(', ')}.
- Every "time" is MM:SS from the transcript; every "quote" is copied exactly from the transcript line at that time.`;
let _starredCached = null;

function levelsOnlyPrompt(asked) {
  return `You are an expert classroom observer scoring one primary-school lesson with FICO17 v6 (the ICT classroom observation rubric).

You are reading the transcript of one primary-school lesson. Each line is
\`[MM:SS] Speaker (LANG): text\`; speakers are labelled Teacher or Student.
Every child is labelled "Student": never count different children by that label.
Score only what the transcript shows. Never infer that something "probably happened".
A number in a level counts things you can find in the transcript (answers, questions, times the teacher does
something), never different children.

For each indicator below, choose the ONE level (1-4) whose
description best fits the whole lesson, using only what is in the transcript.
If the indicator's "Couldn't tell" condition applies, return "IE" instead of a level.
Return "NA" only for an indicator that has an N/A line, and only when that line applies.
Give 1-3 evidence items, each a timestamp and the exact words from the transcript.

${asked.map((c) => renderLevelBlock(v6.indicator(c))).join('\n\n')}

Return only JSON matching this schema:
${levelsOnlySchema(asked)}`;
}

function getStarredSystemPrompt() {
  if (_starredCached && _starredCached.version === STARRED_PROMPT_VERSION) return _starredCached.prompt;
  const prompt = levelsOnlyPrompt(v6.DC_CODES.filter((c) => !v6.isStarred(c)));
  _starredCached = { version: STARRED_PROMPT_VERSION, prompt };
  return prompt;
}

function validateStarred(analysis, transcript) {
  const a = analysis || {};
  const errors = [];
  const ce = a.combined_evidence && typeof a.combined_evidence === 'object' ? a.combined_evidence : null;
  for (const code of v6.STARRED_CODES) {
    if (ce && ce[code] !== undefined) errors.push(`${code}: starred: never asked of the Digital Coach`);
  }
  // The level checks are the full validator's, over a copy that brings no evidence part (none was asked).
  const copy = { ...a, combined_evidence: Object.fromEntries(EVIDENCE_CODES.map((c) => [c, { result: null, items: [] }])) };
  const base = validate(copy, transcript);
  if (a.levels) for (const code of v6.DC_CODES) if (copy.levels && copy.levels[code]) a.levels[code] = copy.levels[code];
  const all = [...errors, ...base.errors];
  return { ok: all.length === 0, errors: all, dropped: base.dropped, warnings: base.warnings, repaired: base.repaired };
}

function computeScoresStarred(analysis, hasLp) {
  const a = analysis || {};
  delete a.combined_evidence;
  const out = computeScores(a, hasLp); // no transcript: no D2 count
  delete out.combined_evidence;
  out.prompt_version = STARRED_PROMPT_VERSION;
  out.starred = v6.STARRED_CODES.slice();
  return out;
}

/** The v6 scorer in starred mode: the same interface and name, so every v6 reader treats its analysis as v6. */
function starredVariant() {
  // 19 Nov ~17:00 (operator: "those are not starred"): v6 stars none, so starred mode is today's v6, never a v6 that
  // drops the combined six's evidence. It comes back on its own if the rubric ever marks one.
  if (!v6.STARRED_CODES.length) return module.exports;
  return {
    ...module.exports,
    promptVersion: STARRED_PROMPT_VERSION,
    starredMode: true,
    getSystemPrompt: getStarredSystemPrompt,
    validate: validateStarred,
    computeScores: computeScoresStarred,
  };
}

// ─── The 11 only, for a teacher's own recording (queue #282) ────────────
// The operator, 25 Nov: "lets get DC live for Islamabad on Fico v6, with just the 11 indicators". On a self-recording
// the Digital Coach scores the 11 DC indicators and nothing else: the six combined ones (C3 C5 C7 D2 D3 D4) are coach-only
// and are dropped from her scoring and her report, not shown as evidence any more. So the prompt has the 11 level blocks
// and no evidence part, a reply that brings a level or evidence for one of the six is refused, and the stored analysis
// has no row, no evidence and no student-turn count for them (domains hold the 11 rows only). It is stamped
// indicator_set 'dc11' so every reader can tell it from a coach visit's v6 (where the coach sets the six).
// Coach visits are untouched: /observe and /observe2 keep the full v6 scorer above.
const DC11_PROMPT_VERSION = `fico17-v6-dc11-1+${v6.RUBRIC_SHA8}`;
const DC11_SET = 'dc11';
let _dc11Cached = null;

function getDc11SystemPrompt() {
  if (_dc11Cached && _dc11Cached.version === DC11_PROMPT_VERSION) return _dc11Cached.prompt;
  const prompt = levelsOnlyPrompt(v6.DC_CODES);
  _dc11Cached = { version: DC11_PROMPT_VERSION, prompt };
  return prompt;
}

/** The per-lesson prompt, asking for the levels only (the full one asks for "Part 1" and "Part 2"). */
function buildDc11AnalysisPrompt(transcript, metadata = {}) {
  return renderUserPrompt(USER_TEMPLATE, transcript, metadata, { dc11: true });
}

/**
 * The lesson topic a v6 read may carry (a plain string, up to TOPIC_MAX characters), or null. Never throws and never
 * makes a read invalid: a missing, empty or non-text topic is simply blank.
 */
const TOPIC_MAX = 80;
function topicOf(raw) {
  if (typeof raw !== 'string') return null;
  const t = raw.replace(/\s+/g, ' ').trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  if (!t) return null;
  return t.length > TOPIC_MAX ? `${t.slice(0, TOPIC_MAX - 1).trim()}…` : t;
}

function validateDc11(analysis, transcript) {
  const a = analysis || {};
  const errors = [];
  const ce = a.combined_evidence && typeof a.combined_evidence === 'object' ? a.combined_evidence : null;
  if (ce) {
    for (const code of v6.COMBINED_CODES) {
      if (ce[code] !== undefined) errors.push(`${code}: not one of the 11: never asked of the Digital Coach on a self-recording`);
    }
  }
  // The level checks (the six never carry a level, each of the 11 present and valid, quotes in the transcript) are the
  // full validator's, over a copy whose evidence part is empty (none was asked).
  const copy = { ...a, combined_evidence: Object.fromEntries(EVIDENCE_CODES.map((c) => [c, { result: null, items: [] }])) };
  const base = validate(copy, transcript);
  if (a.levels) for (const code of v6.DC_CODES) if (copy.levels && copy.levels[code]) a.levels[code] = copy.levels[code];
  const all = [...errors, ...base.errors];
  return { ok: all.length === 0, errors: all, dropped: base.dropped, warnings: base.warnings, repaired: base.repaired };
}

function computeScoresDc11(analysis, hasLp) {
  const a = analysis || {};
  // In the live path GPT5MiniService.analyzePedagogy adds up the reply before the validator sees it, so anything the
  // model volunteered for the six is dropped here; its codes are kept (never shown) so the drift can be counted.
  const ce = a.combined_evidence && typeof a.combined_evidence === 'object' ? a.combined_evidence : {};
  const lv = a.levels && typeof a.levels === 'object' ? a.levels : {};
  const brought = v6.COMBINED_CODES.filter((c) => ce[c] !== undefined || lv[c] !== undefined);
  delete a.combined_evidence;
  const out = computeScores(a, hasLp); // no transcript: no D2 count
  delete out.combined_evidence;
  for (const d of Object.values(out.domains || {})) {
    d.indicators = (d.indicators || []).filter((i) => !v6.isCombined(i.id));
  }
  out.prompt_version = DC11_PROMPT_VERSION;
  out.indicator_set = DC11_SET;
  if (brought.length) out.dropped_six = brought;
  else delete out.dropped_six;
  return out;
}

/** The v6 scorer for a self-recording: the 11 only. Same interface and name, so every v6 reader treats it as v6. */
function dc11Variant() {
  return {
    ...module.exports,
    promptVersion: DC11_PROMPT_VERSION,
    dc11: true,
    indicatorSet: DC11_SET,
    getSystemPrompt: getDc11SystemPrompt,
    buildAnalysisPrompt: buildDc11AnalysisPrompt,
    validate: validateDc11,
    computeScores: computeScoresDc11,
  };
}

module.exports = {
  name: 'fico17_v6',
  version: '6.0',
  rubric: v6.RUBRIC_KEY,
  promptVersion: v6.DC_PROMPT_VERSION,
  displayName: 'FICO17 v6',
  maxMarks: DC_MAX,
  hasDebrief: false,
  hasLPBonus: false,

  getSystemPrompt,
  buildAnalysisPrompt,
  computeScores,
  getPerformanceBand,
  getScoringConstants,
  validate,
  topicOf,
  TOPIC_MAX,
  countD2,
  lines,
  EVIDENCE_CODES,
  KINDS,
  RETRY_NOTE,
  USER_TEMPLATE,
  renderUserPrompt,
  starredVariant,
  getStarredSystemPrompt,
  STARRED_PROMPT_VERSION,
  dc11Variant,
  DC11_PROMPT_VERSION,
  DC11_SET,
};
