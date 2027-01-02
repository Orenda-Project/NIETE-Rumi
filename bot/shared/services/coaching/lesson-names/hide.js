'use strict';
/**
 * Names out of a lesson's text before it is saved: transcript, word pieces, speakers data and silence marks.
 *
 * Who is hidden: the children on the teacher's class lists (matched by sound, the lists are in English letters), common
 * given names, a word a child is called by («X، آپ بتائیں»), the teacher, the coach and the school. Phone and identity card
 * numbers, e-mail addresses and links go too.
 * Who is not: religious and historical people, places, and everyday words. An everyday word that is also a child's name
 * (روشنی light, نور) is hidden only where a child is called by it, so the lesson still reads as a lesson.
 *
 * Each person keeps one number through the lesson, [name 1], [name 2]: the scoring asks whether the teacher calls on
 * different children by name, which one shared mark would hide.
 *
 * The older remover (video-reco/redact-names.js) serves one short quote at a time, where hiding too much costs nothing;
 * on whole lessons it hid five times as many words, most of them ordinary. Its name and everyday word lists are used here.
 *
 * Pure: no I/O, no clock. The input is never changed.
 */

const LEX = require('../video-reco/name-lexicon');
const { nameKey: key, ROLE_STOP } = require('../video-reco/redact-names');
const { subjectVocab } = require('../video-reco/select');
const { hasDevanagari, transliterateToUrdu } = require('../../../utils/devanagari-guard');
const SOUND = require('./sound');
const WORDS = require('./words');

const VERSION = 1;
const WORD = /[ء-غف-يً-ٰٟ-ۓە‌]+|[ऀ-ॣ०-ॿ]+|[A-Za-z]+/g;
const ARABIC = /[؀-ۿ]/;
const setOf = (s) => new Set(s.split(' ').map(key));

const PREFIX = setOf(WORDS.PREFIX);
const GOD = setOf(WORDS.GOD);
const SURNAME = setOf(WORDS.SURNAME);
const JOINS = setOf(WORDS.JOINS);
const TITLE = setOf(WORDS.TITLE);
const BLESSING = setOf(WORDS.BLESSING);
const SON_OF = setOf(WORDS.SON_OF);
const PLACE = setOf(WORDS.PLACE);
const KIN = setOf(WORDS.KIN);
const PRAISE = setOf(WORDS.PRAISE);
const AND = setOf('اور and');
const DID = key('نے');
const SERVANT_OF = key('عبد');
const MORE_A_WORD = setOf(WORDS.MORE_A_WORD);

const apart = (k) => !PREFIX.has(k) && !GOD.has(k);
const COMMON = new Set([...LEX.urStrong, ...LEX.latStrong, ...setOf(WORDS.NAMES_IN_ENGLISH)].filter(apart));
const ALSO_A_WORD = new Set([...LEX.urAmbig, ...LEX.latAmbig].filter((k) => apart(k) && !COMMON.has(k)));
const COMMON_BY_SOUND = SOUND.index([...LEX.latStrong, ...LEX.latAmbig].filter(apart));
const EVERYDAY = new Set([...LEX.urCommon, ...LEX.latCommon, ...LEX.vocab, ...subjectVocab().map(key)]
  .filter((k) => !COMMON.has(k) && !ALSO_A_WORD.has(k)));

// The speech service, and Hindi script turned into Urdu script, spell a name with the nearest letter: آیشا, اہمد, صلمان.
const nearest = (k) => k.replace(/[ثص]/g, 'س').replace(/ط/g, 'ت').replace(/[ذضظژ]/g, 'ز').replace(/[عآء]/g, 'ا').replace(/[ئے]/g, 'ی')
  .replace(/ؤ/g, 'و').replace(/ں/g, 'ن').replace(/[حۃ]/g, 'ہ').replace(/ہ$/, 'ا').replace(/ا{2,}/g, 'ا');
const COMMON_NEAREST = new Set([...COMMON].filter((k) => ARABIC.test(k) && [...k].length >= 4).map(nearest));
const VERY_COMMON = new Set([...LEX.urCommon, ...LEX.latCommon]);

const FIGURES = new Map(); // first word → the phrases that start with it
for (const phrase of WORDS.PUBLIC_FIGURES) {
  const keys = phrase.split(' ').map(key);
  if (!FIGURES.has(keys[0])) FIGURES.set(keys[0], []);
  FIGURES.get(keys[0]).push(keys);
}

const CALLED = /^\s*[،,]\s*(آپ|تم|بتاؤ|بتائیں|بتائے|پڑھو|پڑھیں|سناؤ|سنائیں|کھڑے|کھڑی|آؤ|آئیں|ادھر|you|tum|aap|ap|batao|bataen|parho|come|stand|read|please|what|can)(?![\p{L}])/iu;
const GREETING = /(?:السلام علیکم|اسلام علیکم|وعلیکم السلام|good (?:morning|afternoon)|hello)[\s،,]+$/iu;
const SENTENCE_END = /[۔.؟?!]/;
const SPACE_ONLY = /^\s*$/;

const MARK = { teacher: '[the teacher]', coach: '[the coach]', school: '[the school]' };
const OUR_MARKS = /\[(?:name \d+|the teacher|the coach|the school|number|email|link)\]/g;
const DIGITS = /[۰-۹٠-٩]/g;
const asciiDigit = (d) => String(d.charCodeAt(0) - (d >= '۰' ? 0x6F0 : 0x660));
const PATTERNS = [ // run on a copy with English digits, same length
  [/https?:\/\/[^\s،۔]+/g, '[link]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]'],
  [/(?<![\d+])(?:\+92|0092|92|0)[\s-]?3\d{2}[\s-]?\d{7}(?!\d)/g, '[number]'],
  [/(?<!\d)0\d{2,3}-\d{6,8}(?!\d)/g, '[number]'],
  [/(?<!\d)\d{5}-\d{7}-\d(?!\d)/g, '[number]'],
];

// ── who is in this lesson ────────────────────────────────────────────────────────────────────────

const wordsIn = (s) => (String(s || '').match(WORD) || []).map((w) => w.replace(/‌/g, ''));

/** One group of names: as written in Urdu, as written in English letters, and the latter filed by sound. */
function group(words) {
  const keys = words.map(key).filter((k) => [...k].length >= 3 && !ROLE_STOP.has(k) && apart(k));
  const latin = [...new Set(keys.filter((k) => !ARABIC.test(k)))];
  const urdu = new Set(keys.filter((k) => ARABIC.test(k)));
  const bySound = SOUND.index(latin);
  // «آئیں» sounds like Ayan: a very common word must share three consonants with the name
  const heard = (k) => SOUND.meets(k, bySound).length > 0 && (!VERY_COMMON.has(k) || SOUND.consonants(k) >= 3);
  return (k) => (ARABIC.test(k) ? urdu.has(k) || heard(k) : latin.some((n) => n[0] === k[0] && SOUND.sameLatin(n, k)));
}

/** The first own name of a child is what the class calls them; the rest of it, and the father's name, are weaker signs. */
function classList(roster) {
  const called = [];
  const rest = [];
  for (const r of Array.isArray(roster) ? roster : []) {
    if (!r) continue;
    for (const full of [r.student_name, r.student_name_urdu]) {
      const words = wordsIn(full);
      const own = words.filter((w) => !PREFIX.has(key(w)) && !SURNAME.has(key(w)));
      own.forEach((w, i) => (i ? rest : called).push(w));
      words.forEach((w, i) => { if (words[i + 1] && JOINS.has(key(w))) called.push(w + words[i + 1]); });
    }
    for (const full of [r.father_name, r.father_name_urdu]) rest.push(...wordsIn(full));
  }
  return { called: group(called), rest: group(rest) };
}

/** What is true of a word wherever it stands; worked out once per lesson. */
function reader({ teacher, coach, school, roster }) {
  const list = classList(roster);
  const noSurname = (s) => wordsIn(s).filter((w) => !SURNAME.has(key(w)));
  const roles = [['teacher', group(noSurname(teacher))], ['coach', group(noSurname(coach))], ['school', group(noSurname(school))]];
  const seen = new Map();
  return (k) => {
    let r = seen.get(k);
    if (r) return r;
    const urdu = ARABIC.test(k);
    const everyday = EVERYDAY.has(k) || ROLE_STOP.has(k) || GOD.has(k);
    const named = [...k].length >= 3 && !ROLE_STOP.has(k) && apart(k);
    r = {
      urdu,
      everyday,
      prefix: PREFIX.has(k),
      surname: SURNAME.has(k),
      common: COMMON.has(k) || /^عبدال.{2}/.test(k)
        || (urdu && !everyday && !ALSO_A_WORD.has(k) && [...k].length >= 4 && COMMON_NEAREST.has(nearest(k))),
      alsoAWord: ALSO_A_WORD.has(k),
      called: named && list.called(k),
      rest: named && list.rest(k),
      role: named && !everyday ? (roles.find(([, has]) => has(k)) || [null])[0] : null,
    };
    r.unknown = named && !everyday && !r.common && !r.alsoAWord && !r.surname;
    r.soundsCommon = r.unknown && urdu && SOUND.meets(k, COMMON_BY_SOUND).length > 0;
    seen.set(k, r);
    return r;
  };
}

// ── one turn ─────────────────────────────────────────────────────────────────────────────────────

/** The turn with its numbers, links and our own marks blanked out (same length), and the spans they take. */
function blank(text) {
  const spans = [];
  let s = text.replace(DIGITS, asciiDigit);
  const cover = (m) => '\uFFFC'.repeat(m.length);
  s = s.replace(OUR_MARKS, cover);
  for (const [rx, mark] of PATTERNS) s = s.replace(rx, (m, ...a) => { spans.push({ at: a[a.length - 2], end: a[a.length - 2] + m.length, mark }); return cover(m); });
  return { s, spans };
}

const split = (s, read) => [...s.matchAll(WORD)].map((m) => {
  const k = key(m[0]);
  return { k, at: m.index, end: m.index + m[0].length, written: /^[A-Z]/.test(m[0]) || !/^[a-z]/.test(m[0]), ...read(k) };
});
const gap = (s, a, b) => s.slice(a.end, b.at);
const beside = (s, a, b) => Boolean(a && b) && SPACE_ONLY.test(gap(s, a, b));

/** Words of this turn that belong to religion, history or a place. */
function notFromTheClass(s, W) {
  const kept = new Set();
  const nameLike = (w) => !w.everyday || w.surname || TITLE.has(w.k) || BLESSING.has(w.k);
  const run = (from, step, most) => {
    for (let j = from + step, n = 0; W[j] && n < most; j += step, n++) {
      const [a, b] = step > 0 ? [W[j - 1], W[j]] : [W[j], W[j + 1]];
      if (!nameLike(W[j]) || SENTENCE_END.test(gap(s, a, b))) return;
      kept.add(j);
    }
  };
  W.forEach((w, i) => {
    for (const phrase of FIGURES.get(w.k) || []) if (phrase.every((k, j) => W[i + j] && W[i + j].k === k)) phrase.forEach((_, j) => kept.add(i + j));
    if (TITLE.has(w.k)) run(i, 1, 4);
    if (SON_OF.has(w.k)) { run(i, -1, 1); run(i, 1, 1); } else if (BLESSING.has(w.k)) run(i, -1, 4);
    if (PLACE.has(w.k) && beside(s, W[i - 1], w)) kept.add(i - 1);
  });
  return kept;
}

/** Is somebody being called, praised or greeted by this word? */
function calledBy(s, W, i) {
  const w = W[i];
  const before = s.slice(0, w.at);
  const after = s.slice(w.end);
  const opens = SPACE_ONLY.test(before) || /[۔.؟?!]\s*$/.test(before);
  if (CALLED.test(after) || GREETING.test(before)) return 'called';
  if (W[i + 1] && KIN.has(W[i + 1].k) && beside(s, w, W[i + 1])) return 'called';
  if (W[i - 1] && PRAISE.has(W[i - 1].k) && /^\s*[،,]?\s*$/.test(gap(s, W[i - 1], w)) && /^\s*(?:[۔!،؟.,?]|$)/.test(after)) return 'called';
  if (opens && /^\s*[،,!؟?]/.test(after)) return 'opens';
  if (opens && /^\s*[۔.]?\s*$/.test(after)) return 'alone';
  return null;
}

/** Which words of a turn are hidden: an array of 'teacher' | 'coach' | 'school' | 'child' | null. */
function decide(s, W, kept, { elsewhere, childs }) {
  const hide = W.map(() => null);
  const open = (i) => !hide[i] && !kept.has(i) && W[i].written;
  W.forEach((w, i) => {
    if (!open(i) || w.prefix) return;
    const call = calledBy(s, W, i);
    if (elsewhere.has(w.k) && !call) return; // this lesson's religious or historical person, named again without the title
    if (w.role && !(w.called && call)) { hide[i] = w.role; return; }
    const named = (W[i - 1] && W[i - 1].prefix && beside(s, W[i - 1], w)) || (W[i + 1] && W[i + 1].surname && beside(s, w, W[i + 1]))
      || (W[i + 1] && W[i + 1].k === DID && beside(s, w, W[i + 1]));
    if (w.common || (w.called && !w.everyday && !w.alsoAWord) || childs.has(w.k)
      || (w.alsoAWord && (call || named)) || (w.called && ((call && call !== 'alone') || (named && !w.everyday)))
      || (w.rest && !w.everyday && call)
      || (w.unknown && (call === 'called' || (call === 'opens' && w.soundsCommon)))) hide[i] = 'child';
  });
  const nameWord = (w) => w.common || w.alsoAWord || ((w.called || w.rest) && !w.everyday);
  for (let i = 1; i < W.length; i++) { // the rest of a name: surname, second name, the اللہ of عبد اللہ
    if (open(i) && hide[i - 1] === 'child' && beside(s, W[i - 1], W[i]) && (W[i].surname || GOD.has(W[i].k) || nameWord(W[i]))) hide[i] = 'child';
  }
  for (let i = W.length - 2; i >= 0; i--) { // محمد and سید in front of it
    if (open(i) && hide[i + 1] === 'child' && beside(s, W[i], W[i + 1]) && (W[i].prefix || W[i].k === SERVANT_OF)) hide[i] = 'child';
  }
  for (let pass = 0; pass < 2; pass++) { // «X اور [name]», «[name]، X، …»
    W.forEach((w, i) => {
      if (!open(i) || elsewhere.has(w.k) || !(w.called || nameWord(w))) return;
      const joined = (W[i + 1] && AND.has(W[i + 1].k) && hide[i + 2] === 'child') || (W[i - 1] && AND.has(W[i - 1].k) && hide[i - 2] === 'child');
      const listed = hide[i - 1] === 'child' && /^\s*[،,]\s*$/.test(gap(s, W[i - 1], w)) && /^\s*(?:[،,]|اور\s|and\s)/.test(s.slice(w.end));
      if (joined || listed) hide[i] = 'child';
    });
  }
  return hide;
}

// ── a lesson ─────────────────────────────────────────────────────────────────────────────────────

/**
 * A child of this class has a name that is also a word (نور, ایمان, جنت). In our lessons the word is then four to five times
 * as common, so it is taken for the child; not when the lesson says it again and again and hardly ever to somebody.
 */
function childsNames(turns) {
  const said = new Map();
  for (const { s, W, kept } of turns) {
    W.forEach((w, i) => {
      if (!w.called || !w.alsoAWord || MORE_A_WORD.has(w.k) || kept.has(i)) return;
      const n = said.get(w.k) || { times: 0, calls: 0 };
      n.times += 1;
      if (calledBy(s, W, i)) n.calls += 1;
      said.set(w.k, n);
    });
  }
  return new Set([...said].filter(([, n]) => n.times <= 3 || n.calls * 4 >= n.times).map(([k]) => k));
}

/** Hands out the numbers: the same person, in either script, keeps the first one given. */
function numbering(start) {
  const people = [];
  const same = (a, b) => a === b || (ARABIC.test(a) && !ARABIC.test(b) && SOUND.meets(a, SOUND.index([b])).length > 0)
    || (!ARABIC.test(a) && !ARABIC.test(b) && SOUND.sameLatin(a, b));
  return {
    of(k) {
      let p = people.find((x) => same(x.k, k) || same(k, x.k));
      if (!p) { p = { k, n: start + people.length + 1 }; people.push(p); }
      return p.n;
    },
    count: () => people.length,
  };
}

const HEAD = /^\[\d+(?::\d+)+\]\s[^:\n]{1,40}:\s/; // "[00:05] Teacher (UR): "
const apply = (text, spans) => {
  let out = '';
  let at = 0;
  for (const x of spans) { out += text.slice(at, x.at) + x.mark; at = x.end; }
  return out + text.slice(at);
};

function lesson(people, turns) {
  const read = reader(people || {});
  const parsed = new Map(); // text of a turn → its words, once
  const open = (text) => {
    if (!parsed.has(text)) { const { s, spans } = blank(text); const W = split(s, read); parsed.set(text, { s, spans, W, kept: notFromTheClass(s, W) }); }
    return parsed.get(text);
  };
  const elsewhere = new Set();
  for (const t of turns) { const { W, kept } = open(t); for (const i of kept) if (!W[i].everyday && !W[i].prefix && !TITLE.has(W[i].k) && !BLESSING.has(W[i].k)) elsewhere.add(W[i].k); }
  const childs = childsNames(turns.map(open));
  const last = Math.max(0, ...turns.flatMap((t) => [...t.matchAll(/\[name (\d+)\]/g)].map((m) => Number(m[1]))));
  const numbers = numbering(last);
  const done = new Map();
  const spansOf = (text) => {
    if (done.has(text)) return done.get(text);
    const { s, spans: fixed, W, kept } = open(text);
    const hide = decide(s, W, kept, { elsewhere, childs });
    const spans = [...fixed];
    for (let i = 0; i < W.length; i++) {
      if (!hide[i]) continue;
      let j = i;
      while (hide[j + 1] === hide[i] && beside(s, W[j], W[j + 1])) j++;
      const main = W.slice(i, j + 1).find((w) => !w.prefix && !w.surname && !GOD.has(w.k) && w.k !== SERVANT_OF) || W[i];
      spans.push({ at: W[i].at, end: W[j].end, words: j - i + 1, mark: MARK[hide[i]] || `[name ${numbers.of(main.k)}]` });
      i = j;
    }
    spans.sort((a, b) => a.at - b.at);
    const saved = [...kept].filter((i) => W[i].written && !hide[i] && (W[i].common || (W[i].called && !W[i].everyday && !W[i].alsoAWord))).length;
    const r = { spans, kept: saved };
    done.set(text, r);
    return r;
  };
  return { spansOf, clean: (text) => apply(text, spansOf(text).spans), names: numbers.count };
}

/** Hindi script: each word is turned into Urdu script as a whole, as the transcript was, and stays in its first piece. */
function piecesInUrdu(run) {
  if (!run.some((t) => hasDevanagari(t.text))) return run;
  const out = run.map((t) => ({ ...t }));
  let word = [];
  const flush = () => {
    const whole = word.map(([i]) => i).filter((i, n, a) => a.indexOf(i) === n);
    const text = word.map(([, c]) => c).join('');
    if (hasDevanagari(text)) whole.forEach((i, n) => { out[i].text += n ? '' : transliterateToUrdu(text); });
    else word.forEach(([i, c]) => { out[i].text += c; });
    word = [];
  };
  run.forEach((t, i) => {
    if (typeof t.text !== 'string') return;
    out[i].text = '';
    for (const c of t.text) { if (/\s/.test(c)) { flush(); out[i].text += c; } else word.push([i, c]); }
  });
  flush();
  return out;
}

/** The word pieces of one speaker's turn, cleaned together: same pieces, times and speakers, other text. */
function cleanPieces(heardRun, cleaner) {
  const run = piecesInUrdu(heardRun);
  const text = run.map((t) => (typeof t.text === 'string' ? t.text : '')).join('');
  const { spans } = cleaner.spansOf(text);
  if (!spans.length) return run;
  let at = 0;
  return run.map((t) => {
    if (typeof t.text !== 'string') return t;
    const from = at;
    const to = (at += t.text.length);
    let out = '';
    let pos = from;
    for (const x of spans) {
      if (x.end <= from || x.at >= to) continue;
      out += text.slice(pos, Math.max(pos, x.at)) + (x.at >= from ? x.mark : '');
      pos = Math.min(to, x.end);
    }
    return { ...t, text: out + text.slice(pos, to) };
  });
}

function speakerRuns(tokens) {
  const runs = [];
  for (const t of tokens) {
    const who = (t && t.speaker) || 'unknown';
    if (!runs.length || runs[runs.length - 1].who !== who) runs.push({ who, tokens: [] });
    runs[runs.length - 1].tokens.push(t || {});
  }
  return runs.map((r) => r.tokens);
}

/**
 * @param {{transcript:string, diarization?:object, tokens?:object[], silences?:object[]}} heard  what the transcription returned
 * @param {{teacher?:string, coach?:string, school?:string, roster?:object[]}} people  roster: students rows
 *        {student_name, student_name_urdu, father_name, father_name_urdu}
 * @returns {object} `heard` with the names replaced, plus `hidden`: counts only, also kept as diarization.names_out
 */
function hideNames(heard, people) {
  const { transcript, diarization, tokens, silences } = heard;
  const lines = typeof transcript === 'string' ? transcript.split('\n').map((l) => { const head = (l.match(HEAD) || [''])[0]; return [head, l.slice(head.length)]; }) : [];
  const cleaner = lesson(people, lines.map(([, t]) => t).filter(Boolean));
  const out = { ...heard };
  let words = 0;
  let kept = 0;
  if (typeof transcript === 'string') {
    out.transcript = lines.map(([head, t]) => { const r = cleaner.spansOf(t); kept += r.kept; r.spans.forEach((x) => { words += x.words || 0; }); return head + cleaner.clean(t); }).join('\n');
  }
  if (Array.isArray(tokens)) {
    out.tokens = speakerRuns(tokens).flatMap((run) => cleanPieces(run, cleaner));
    if (Array.isArray(silences)) {
      const byEnd = new Map(out.tokens.map((t) => [t.end_ms, t.text]));
      const byStart = new Map(out.tokens.map((t) => [t.start_ms, t.text]));
      out.silences = silences.map((x) => ({ ...x, prevText: byEnd.get(x.start_ms) || '', nextText: byStart.get(x.end_ms) || '' }));
    }
  }
  out.hidden = { v: VERSION, names: cleaner.names(), words, kept };
  if (diarization && typeof diarization === 'object') {
    const seg = (x) => (x && typeof x.text === 'string' ? { ...x, text: cleaner.clean(hasDevanagari(x.text) ? transliterateToUrdu(x.text) : x.text) } : x);
    const segs = (list) => (Array.isArray(list) ? list.map(seg) : list);
    out.diarization = { ...diarization, segments: segs(diarization.segments), speakers: (diarization.speakers || []).map((s) => ({ ...s, segments: segs(s.segments) })), names_out: out.hidden };
  }
  return out;
}

module.exports = { hideNames, VERSION };
