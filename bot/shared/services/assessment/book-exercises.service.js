'use strict';
/**
 * AG row 21 (Hafsa, 1 Oct; Amena 21 Nov: a tick-list) — a chapter's own exercise questions, so the teacher
 * can see them and tick the ones she wants on her paper.
 *
 * Schema-first: no new table. The questions are read out of the chapter's page text the generator already
 * uses (book-content.service), by one model call per chapter, and every question is checked against that
 * page text so nothing the model invented reaches her. The list is cached per book + chapter in Redis,
 * so the model runs once per chapter, not once per teacher.
 *
 * Heavy dependencies are required inside the functions: the pure parser is tested on its own.
 */

const CACHE_VERSION = 'v1';
const CACHE_TTL_SECONDS = 30 * 24 * 3600;
const MAX_CHAPTERS = 12;
/**
 * bd-vqqa7o: the job's model reasons before it answers and the reasoning spends this same budget. At 12,000
 * (no effort set) 33 prod lists were cut off on 23 Nov, every one at 11,986 tokens, some after ~1,100
 * characters of JSON. Copying questions out needs little thought: low effort, and the paper generator's room.
 */
const MAX_OUTPUT_TOKENS = 32000;
const REASONING = { effort: 'low' };
const URDU_MEDIUM = new Set(['urdu', 'islamiat', 'genk', 'sst', 'general_knowledge', 'social_studies']);

/** Letters and digits only, any script, lowercased: what survives OCR spacing and punctuation. */
const squash = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const words = (s) => String(s || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

/** The question is on the pages: whole, or (for OCR slips) nearly every one of its words. */
function printedOn(text, pages, pageWords) {
  const t = squash(text);
  if (t.length < 3) return false;
  if (pages.includes(t)) return true;
  const w = words(text);
  if (w.length < 4) return false;
  return w.filter((x) => pageWords.has(x)).length / w.length >= 0.9;
}

/**
 * The model's reply → the list she sees. Keeps only questions printed on the pages, in the model's (book)
 * order; a type the subject does not offer becomes its first written type.
 */
function parseExercises(reply, pageContent, types) {
  const list = reply && Array.isArray(reply.exercises) ? reply.exercises : [];
  const offered = (types || []).filter((t) => t.category !== 'board');
  const ids = offered.map((t) => t.id);
  const fallback = (offered.find((t) => t.category === 'subjective') || offered[0] || {}).id || null;
  const pages = squash(pageContent);
  const pageWords = new Set(words(pageContent));
  const out = [];
  const kept = new Set();
  for (const e of list) {
    const text = typeof e?.text === 'string' ? e.text.trim() : '';
    if (!text || !printedOn(text, pages, pageWords)) continue;
    if (kept.has(squash(text))) continue;
    kept.add(squash(text));
    const heading = typeof e.heading === 'string' && e.heading.trim() ? e.heading.trim() : null;
    const number = e.number != null && String(e.number).trim() ? String(e.number).trim() : null;
    const ref = [heading, number ? `Q${number}` : null].filter(Boolean).join(' · ') || `Q${out.length + 1}`;
    const type = ids.includes(e.type) ? e.type : fallback;
    if (!type) continue;
    out.push({ ref, heading, text, type, page: Number.isInteger(e.page) ? e.page : null });
  }
  return out;
}

function prompt(types) {
  return 'You read a school textbook chapter and list ITS OWN exercise questions: the questions printed for '
    + 'pupils to answer (exercises, review questions, practice, "answer these", activities that ask a question). '
    + 'Not worked examples, not the lesson text, not headings.\n'
    + 'Copy each question exactly as printed, in the book\'s own language and script. An MCQ keeps its options '
    + 'in the same text. A numbered question with parts (a), (b) … is one question per part, each with the shared '
    + 'instruction in front.\n'
    + `Give each one the closest of these types: ${types.map((t) => t.id).join(', ')}.\n`
    + 'Reply with JSON only: {"exercises":[{"heading":"<exercise heading as printed>","number":"<its number>",'
    + '"text":"<the question>","type":"<one type above>","page":<page number from the === Page N === marker>}]}, '
    + 'in book order. If the chapter has no exercise questions, reply {"exercises":[]}.';
}

/**
 * bd-ehz254.24: a reply cut off inside the exercises array → {exercises: [every object that closed]}, or null.
 * Walks the text tracking strings, so a brace or quote inside a question does not end it early.
 */
function salvageExercises(raw) {
  const s = String(raw || '');
  const m = /"exercises"\s*:\s*\[/.exec(s);
  if (!m) return null;
  const done = [];
  let depth = 0; let inString = false; let escape = false; let start = -1;
  for (let i = m.index + m[0].length; i < s.length; i += 1) {
    const ch = s[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{') { if (depth === 0) start = i; depth += 1; }
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) { try { done.push(JSON.parse(s.slice(start, i + 1))); } catch { /* skip a broken one */ } }
    } else if (ch === ']' && depth === 0) break;
  }
  return done.length ? { exercises: done } : null;
}

async function readChapter({ grade, subject, chapterNumber, curriculum }) {
  const BookContent = require('./book-content.service');
  let source;
  try {
    source = await BookContent.loadChapterContent({ grade, subject, chapterNumber, ...(curriculum ? { curriculum } : {}) });
  } catch (err) {
    if (err && (err.code === 'NO_CONTENT' || err.code === 'CHAPTER_NOT_FOUND')) {
      return { chapterNumber, title: err.chapterTitle || null, exercises: [], empty: true };
    }
    throw err;
  }
  const types = require('./question-types').forSubject(subject, grade).filter((t) => t.category !== 'board');
  const { getClient } = require('../llm-client');
  const { resolveModelForJob } = require('../../config/model-registry');
  const family = URDU_MEDIUM.has(String(subject).toLowerCase()) ? 'urdu' : 'eng';
  const model = resolveModelForJob('assessment.generate', { family }).model;
  const { extractJsonFromResponse } = require('./assessment-json.util');
  const { logToFile } = require('../../utils/logger');
  const key = cacheKey({ grade, subject, chapterNumber, curriculum });
  // bd-ft93ll: an unusable reply (empty, or cut before any question closed) is asked once more: prod
  // 2 Dec, two of three such chapters read fine on the very next ask while her list showed them empty.
  for (let attempt = 1; ; attempt += 1) {
    const response = await getClient().chat.completions.create({
      model,
      job: 'assessment.generate',
      messages: [
        { role: 'system', content: prompt(types) },
        { role: 'user', content: `Grade ${grade} ${subject}, chapter ${chapterNumber}: ${source.chapterTitle || ''}\n\n${source.content}` },
      ],
      temperature: 0,
      response_format: { type: 'json_object' },
      max_tokens: MAX_OUTPUT_TOKENS,
      reasoning: REASONING,
    });
    const raw = response?.choices?.[0]?.message?.content || '';
    let reply;
    try {
      reply = extractJsonFromResponse(raw);
    } catch (err) {
      // bd-ehz254.24: a runaway question cut off at the cap; the questions before it are whole.
      reply = salvageExercises(raw);
      if (!reply) {
        if (attempt < 2) {
          logToFile('[assessment] exercises read retried', { key, error: err.message, chars: raw.length }, 'warn');
          continue;
        }
        err.chapterTitle = source.chapterTitle || null; // her list still names the chapter that failed
        throw err;
      }
      logToFile('[assessment] exercises read cut off — kept the finished questions',
        { key, kept: reply.exercises.length, chars: raw.length }, 'warn');
    }
    return { chapterNumber, title: source.chapterTitle || null, exercises: parseExercises(reply, source.content, types) };
  }
}

const cacheKey = ({ grade, subject, chapterNumber, curriculum }) =>
  `assessment:exercises:${CACHE_VERSION}:${curriculum || 'ict'}:${grade}:${String(subject).toLowerCase()}:${chapterNumber}`;

async function chapterExercises(args) {
  const Cache = require('../cache/railway-redis.service');
  const { logToFile } = require('../../utils/logger');
  const key = cacheKey(args);
  try {
    const hit = await Cache.get(key);
    const value = typeof hit === 'string' ? JSON.parse(hit) : hit;
    if (value && Array.isArray(value.exercises)) return { chapterNumber: args.chapterNumber, title: value.title ?? null, exercises: value.exercises };
  } catch (err) {
    logToFile('[assessment] exercises cache read failed', { key, error: err.message });
  }
  const started = Date.now();
  const chapter = await readChapter(args);
  logToFile('[assessment] exercises read', { key, count: chapter.exercises.length, empty: !!chapter.empty, ms: Date.now() - started });
  // An empty chapter (no text yet) is not cached: the import may fill it later.
  if (!chapter.empty) await Cache.set(key, { title: chapter.title, exercises: chapter.exercises }, CACHE_TTL_SECONDS);
  return { chapterNumber: chapter.chapterNumber, title: chapter.title, exercises: chapter.exercises };
}

/** A chapter being read right now, by key: a second teacher asking at once waits for the same read (bd-vqqa7o). */
const inFlight = new Map();
function sharedRead(args) {
  const key = cacheKey(args);
  if (!inFlight.has(key)) inFlight.set(key, chapterExercises(args).finally(() => inFlight.delete(key)));
  return inFlight.get(key);
}

/**
 * Her chapters' exercise questions, chapters in book order, each chapter read once. A chapter whose read
 * fails comes back empty and `failed` (not cached, so the next ask reads it again) and the others still
 * show; only when every chapter fails does the list fail (bd-vqqa7o).
 */
async function listExercises({ grade, subject, chapterNumbers, curriculum = null }) {
  const chapters = [...new Set((chapterNumbers || []).map(Number).filter(Number.isInteger))].sort((a, b) => a - b).slice(0, MAX_CHAPTERS);
  const settled = await Promise.allSettled(chapters.map((chapterNumber) => sharedRead({ grade, subject, chapterNumber, curriculum })));
  const failed = settled.filter((r) => r.status === 'rejected');
  if (failed.length && failed.length === settled.length) throw failed[0].reason;
  const { logToFile } = require('../../utils/logger');
  const out = settled.map((r, i) => {
    if (r.status === 'fulfilled') return r.value;
    const chapterNumber = chapters[i];
    logToFile('[assessment] exercises read failed', { key: cacheKey({ grade, subject, chapterNumber, curriculum }), error: r.reason?.message }, 'error');
    return { chapterNumber, title: r.reason?.chapterTitle ?? null, exercises: [], failed: true };
  });
  return { chapters: out };
}

module.exports = { listExercises, parseExercises, salvageExercises, MAX_CHAPTERS };
