'use strict';

/**
 * A speech model can get stuck: it writes one word or a short phrase over and over instead of what was said
 * (bd-lk7e3f.32.25.1). A report built on that text is wrong in a way the teacher cannot see, so from 300 words on a stuck
 * transcript is never returned.
 *
 * WHAT COUNTS. Only repeats that nobody could have said. Classes do chant ("a six-word line, nine times"), so a repeat
 * counts when one or two words come twelve times or more in a row, when a longer phrase comes thirty times or more, or
 * when it runs faster than six words a second. The line is 15% of the words: a class that really chants stays far under
 * it, and a lesson in which only a small part is stuck is left as it is.
 *
 * WHAT HAPPENS. The recording is asked again in three-minute pieces; a piece that is still stuck, or that nobody
 * answered, in one-minute pieces; what is left goes to the last-resort model, when the caller may use it. The pieces are
 * joined with every word at its own time in the recording. When that is still stuck, or a part was heard by nobody, it
 * throws, like any failed transcription. A healthy transcript comes back as the very same object, with no extra request.
 *
 * Pure logic: audio.service.js hands in the tools (cut, ask, join).
 * Left out (keepAsHeard): the child test and the reading test, which are marked from each word's own time and speaker.
 * STUCK_TRANSCRIPT_RESCUE=off returns a stuck transcript as it came; the log still says it was stuck.
 */

const LIMITS = Object.freeze({
  SHARE: 0.15, // more of the words than this, and the transcript is stuck
  MIN_WORDS: 300, // a short voice note is left alone
  SHORT_PHRASE_TIMES: 12, // one or two words, this many times in a row
  LONG_PHRASE_TIMES: 30, // three to eight words
  WORDS_PER_SECOND: 6, // faster than anyone speaks
  PIECE_SECONDS: Object.freeze([180, 60]),
  AT_ONCE: 4,
  TIME_LIMIT_MS: 4 * 60 * 1000, // well inside the 45 minutes after which the watchdog starts a lesson again
});
const LONGEST_PHRASE = 8;
const SPEAKER_TAG = /^\[[\d:]+\]\s*[^:\n]{1,40}:/gm; // "[03:12] Teacher (UR):"

const textWithoutTags = (text) => String(text || '').replace(SPEAKER_TAG, ' ').trim();
const bare = (word) => word.toLowerCase().replace(/[^\p{L}\p{N}\p{M}_]/gu, ''); // vowel signs stay, punctuation goes

/** The words, with their times when there are tokens. A token can be part of a word; the space may be on either side. */
function wordsOf(answer) {
  const { tokens, text } = answer || {};
  const words = [];
  if (!tokens || !tokens.length) {
    for (const w of textWithoutTags(text).split(/\s+/)) words.push({ w });
  } else {
    let open = null;
    for (const t of tokens) {
      String((t && t.text) || '').split(/\s+/).forEach((part, i) => {
        if (i > 0) open = null;
        if (!part) return;
        if (!open) { open = { w: '', from: t.start_ms, to: t.end_ms }; words.push(open); }
        open.w += part;
        open.to = t.end_ms;
      });
    }
  }
  return words.map((x) => ({ ...x, w: bare(x.w) })).filter((x) => x.w);
}

/** The phrase that repeats from word `i` on, or null: three times or more in a row, nine words or more. */
function repeatAt(words, i) {
  const same = (a, b, size) => { for (let j = 0; j < size; j += 1) if (words[a + j].w !== words[b + j].w) return false; return true; };
  let best = null;
  for (let size = 1; size <= LONGEST_PHRASE && i + 3 * size <= words.length; size += 1) {
    let times = 1;
    while (i + (times + 1) * size <= words.length && same(i, i + times * size, size)) times += 1;
    if (times >= 3 && times * size >= 9 && (!best || times * size > best.times * best.size)) best = { times, size };
  }
  return best;
}

/**
 * How much of a transcript is stuck.
 * @param {{text?: string, tokens?: Array}} answer
 * @returns {{words: number, stuck: number, share: number}} share from 0 to 1
 */
function measure(answer) {
  const words = wordsOf(answer);
  let stuck = 0;
  for (let i = 0; i < words.length;) {
    const r = repeatAt(words, i);
    if (!r) { i += 1; continue; }
    const count = r.times * r.size;
    const perSecond = count / ((words[i + count - 1].to - words[i].from) / 1000); // NaN without times: then only the count decides
    const enough = r.size <= 2 ? LIMITS.SHORT_PHRASE_TIMES : LIMITS.LONG_PHRASE_TIMES;
    if (r.times >= enough || perSecond > LIMITS.WORDS_PER_SECOND) stuck += count;
    i += count;
  }
  return { words: words.length, stuck, share: words.length ? stuck / words.length : 0 };
}

const isStuck = (answer) => measure(answer).share > LIMITS.SHARE;
const percent = (share) => Math.round(share * 100);

const lastWordEnds = ({ tokens }) => (tokens && tokens.length ? (tokens[tokens.length - 1].end_ms || 0) / 1000 : 0);

/** Where to cut `seconds` into even pieces of about `size`; empty when it is too short to cut. */
function cutPoints(seconds, size) {
  const n = Math.round(seconds / size);
  return Array.from({ length: Math.max(0, n - 1) }, (_, i) => ((i + 1) * seconds) / n);
}

/** `fn` over the list, a few at a time, answers in the list's order. */
async function inTurns(list, fn) {
  const out = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(LIMITS.AT_ONCE, list.length) }, async () => {
    while (next < list.length) { const i = next; next += 1; out[i] = await fn(list[i]); }
  }));
  return out;
}

/**
 * Speaker numbers start again in every piece: whoever says most in a piece is speaker 1 there. A piece heard without
 * labels is speaker 1's too, when the others have them (`labelled`): "unknown" would become one more person.
 */
function numberSpeakers(tokens, labelled) {
  const said = new Map();
  for (const t of tokens) if (t.speaker) said.set(t.speaker, (said.get(t.speaker) || 0) + 1);
  if (!said.size) return labelled ? tokens.map((t) => ({ ...t, speaker: '1' })) : tokens;
  const order = [...said].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  return tokens.map((t) => (t.speaker ? { ...t, speaker: String(order.indexOf(t.speaker) + 1) } : t));
}

/** The last-resort model gives text only: its words are spread evenly over the piece, at half confidence. */
function spreadWords(text, seconds, language) {
  const words = textWithoutTags(text).split(/\s+/).filter(Boolean);
  const each = (seconds * 1000) / words.length;
  return words.map((w, i) => ({
    text: ` ${w}`, start_ms: Math.round(i * each), end_ms: Math.round((i + 1) * each), confidence: 0.5, language,
  }));
}

/** One transcript from the pieces, in order, each word at its own time in the recording. */
function join(pieces) {
  const said = pieces.map((p) => ({ ...p, tokens: p.answer.tokens || [] }));
  const counts = new Map();
  for (const p of said) if (p.answer.language) counts.set(p.answer.language, (counts.get(p.answer.language) || 0) + measure(p.answer).words);
  const language = [...counts].sort((a, b) => b[1] - a[1]).map(([l]) => l)[0] || null;
  const text = said.map((p) => textWithoutTags(p.answer.text)).filter(Boolean).join(' ');
  if (!said.some((p) => p.tokens.length)) return { text, language, tokens: [] };

  const labelled = said.some((p) => p.tokens.some((t) => t.speaker));
  const tokens = said.flatMap((p) => {
    const own = numberSpeakers(p.tokens.length ? p.tokens : spreadWords(p.answer.text, p.to - p.from, p.answer.language || language), labelled);
    const shift = Math.round(p.from * 1000);
    return own.map((t, i) => ({
      ...t,
      text: i === 0 && !/^\s/.test(t.text || '') ? ` ${t.text || ''}` : t.text, // two pieces must not run two words together
      start_ms: t.start_ms + shift,
      end_ms: t.end_ms + shift,
    }));
  });
  return { text, language, tokens };
}

/**
 * Return the transcript, or what was heard instead when the model got stuck. Throws (code TRANSCRIPT_STUCK) when
 * nothing helps.
 *
 * @param {{text: string, language: ?string, tokens: Array}} first  what the first supplier heard in the whole recording
 * @param {object} tools
 * @param {string} tools.recording                         the recording's file
 * @param {() => Promise<number>} tools.seconds            its length, 0 when unknown
 * @param {(file: string, at: number[]) => Promise<string[]>} tools.cut   the file, cut at these seconds: the pieces in order
 * @param {(file: string) => Promise<object>} tools.hear   the usual request, for one piece
 * @param {(file: string) => Promise<object>} [tools.hearElsewhere]   the last-resort model; leave out when this caller may not use it
 * @param {(joined: object) => object} tools.answerFrom    the caller's own answer from {text, language, tokens}
 * @param {(level: 'info'|'warn'|'error', event: string, data: object) => void} [tools.log]   numbers only, never the words
 */
async function rescueIfStuck(first, { recording, seconds, cut, hear, hearElsewhere = null, answerFrom, log = () => {}, now = Date.now }) {
  const before = measure(first);
  if (before.words < LIMITS.MIN_WORDS || before.share <= LIMITS.SHARE) return first;

  const off = process.env.STUCK_TRANSCRIPT_RESCUE === 'off';
  const started = now();
  const timeIsUp = () => now() - started > LIMITS.TIME_LIMIT_MS;
  const length = (!off && (await seconds().catch(() => 0))) || lastWordEnds(first);
  log('warn', 'transcription.stuck.found', {
    words: before.words, sharePct: percent(before.share), seconds: Math.round(length), language: first.language || null, ...(off ? { rescue: 'off' } : {}),
  });
  if (off) return first;

  // `answer` is a healthy answer; `stuck` is the best we have when there is none.
  const ask = async (piece, tool, by) => {
    if (timeIsUp()) return piece;
    const heard = await tool(piece.file).catch(() => null);
    if (!heard) return piece;
    return isStuck(heard) ? { ...piece, stuck: heard } : { ...piece, answer: heard, by };
  };

  let cutError = null;
  let pieces = [{ from: 0, to: length, file: recording, stuck: first }];
  for (const size of LIMITS.PIECE_SECONDS) {
    if (timeIsUp()) break; // what was heard so far decides
    const list = [];
    for (const p of pieces) {
      const at = p.answer ? [] : cutPoints(p.to - p.from, size);
      let files = [];
      if (at.length) {
        try { files = await cut(p.file, at); } catch (err) { cutError = err.message; }
        if (!files.length) cutError = cutError || 'no pieces';
      }
      if (!files.length) { list.push(p); continue; } // it stays one piece, and can still go to the last-resort model
      const edges = [0, ...at, p.to - p.from];
      files.forEach((file, i) => list.push({ from: p.from + edges[i], to: p.from + edges[i + 1], file, unasked: true }));
    }
    pieces = await inTurns(list, (p) => (p.unasked ? ask({ from: p.from, to: p.to, file: p.file }, hear) : p));
    if (pieces.every((p) => p.answer)) break;
  }
  if (hearElsewhere) pieces = await inTurns(pieces, (p) => (p.answer ? p : ask(p, hearElsewhere, 'last-resort')));

  const notHeard = pieces.filter((p) => !p.answer && !p.stuck).length;
  const joined = notHeard ? null : join(pieces.map((p) => ({ ...p, answer: p.answer || p.stuck })));
  const after = measure(joined);
  const facts = {
    pieces: pieces.length, lastResort: pieces.filter((p) => p.by).length, stillStuck: pieces.filter((p) => !p.answer && p.stuck).length,
    notHeard, words: after.words, sharePct: percent(after.share), tookMs: now() - started, ...(cutError ? { cutError } : {}),
  };
  if (!joined || after.share > LIMITS.SHARE) {
    log('error', 'transcription.stuck.failed', facts);
    const err = new Error(`Transcript stuck on a repeated phrase: ${facts.stillStuck} of ${facts.pieces} parts still stuck, ${notHeard} not heard`);
    err.code = 'TRANSCRIPT_STUCK';
    throw err;
  }
  log('info', 'transcription.stuck.rescued', facts);
  return answerFrom(joined);
}

module.exports = { measure, rescueIfStuck, LIMITS };
