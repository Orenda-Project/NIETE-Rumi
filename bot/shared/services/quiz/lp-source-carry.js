'use strict';
/**
 * bd-wpqqk8 — may an older version's slide script stand as the quiz source of a re-printed
 * lesson version?
 *
 * lp-asset-source.store is exact-version only on purpose: a quiz must ask about the pages the
 * teacher holds. A re-print (phone layout, print fix, content fix) gets a new version with no
 * source row, so the quiz skips that day. This module is the proof step that lets a re-print
 * inherit the script: every word the quiz would be written from (the same fields the digest's
 * carry() reads) must be found in the text layer of the re-printed PDF. A page whose words moved
 * on (a content fix) fails, and the day needs a new source made from what it was printed from.
 *
 * Pure: no I/O. The caller extracts the page text (pdftotext) and does the reads and writes.
 */

/** Share of the script's quiz words that must be on the page. Calibrated on live data (see the bead). */
const MIN_RATIO = 0.97;
/** Fewer distinct words than this proves nothing either way. */
const MIN_WORDS = 15;

const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v : '');

/**
 * The text a quiz is written from — the fields lp-quiz-digest.service carry() reads, without
 * its pronoun rewrite (the check compares against the page as printed). Never the exit options,
 * the practice answers, or the codes that are not printed.
 */
function quizText(ss) {
  if (!ss || typeof ss !== 'object') return '';
  const meta = ss.meta || {};
  const iDo = ss.iDo || {};
  const worked = iDo.worked || {};
  const mis = iDo.misconception || {};
  const parts = [
    meta.topic, meta.chapterTitle, ...arr(meta.sloDescriptions),
    ss.goal, ss.sloFull, iDo.keyFact,
    worked.problem, ...arr(worked.work), worked.answer,
    mis.slip, mis.why, mis.fix,
    ...arr(ss.misconceptions).flatMap((m) => (m && typeof m === 'object' ? [m.slip, m.why, m.fix] : [m])),
    ...arr(ss.youDo && ss.youDo.problems).map((p) => p && p.prompt),
    ...arr(ss.wrap && ss.wrap.keyFacts),
  ];
  return parts.map(str).filter(Boolean).join('\n');
}

const ARABIC = /[؀-ۿ]/;

/** Normalised word set: lower case, letters/marks/digits only, short Latin words dropped. */
function wordsOf(text) {
  const t = String(text || '')
    .normalize('NFKC')
    .replace(/[​-‏⁠﻿ـ]/g, '') // zero-width marks, tatweel
    .replace(/(\p{L})-\s*\n\s*(\p{L})/gu, '$1$2')      // a word hyphenated across a line
    .toLowerCase();
  const out = new Set();
  for (const w of t.split(/[^\p{L}\p{M}\p{N}]+/u)) {
    if (!w) continue;
    if (/^\p{N}+$/u.test(w) || ARABIC.test(w) ? w.length >= 1 : w.length >= 3) out.add(w);
  }
  return out;
}

/**
 * @returns {{words:number, found:number, ratio:number, pageWords:number, missing:string[]}}
 *   missing is capped at 25, in script order.
 */
function compare(slideScript, pageText) {
  const want = wordsOf(quizText(slideScript));
  const have = wordsOf(pageText);
  const missing = [...want].filter((w) => !have.has(w));
  const found = want.size - missing.length;
  return {
    words: want.size,
    found,
    ratio: want.size ? found / want.size : 0,
    pageWords: have.size,
    missing: missing.slice(0, 25),
  };
}

/** 'carry' | 'mismatch' | 'no_page_text' | 'too_little_script' */
function decide(c, { minRatio = MIN_RATIO, minWords = MIN_WORDS } = {}) {
  if (!c || !c.pageWords) return 'no_page_text';
  if (c.words < minWords) return 'too_little_script';
  return c.ratio >= minRatio ? 'carry' : 'mismatch';
}

module.exports = { quizText, wordsOf, compare, decide, MIN_RATIO, MIN_WORDS };
