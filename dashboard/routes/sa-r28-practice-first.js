'use strict';
/**
 * sa_r28_mcq_practice_first (app_settings, OFF by default; sa-battery-switches.js applies it): the spoken story questions'
 * practice example runs BEFORE the story, as "how to answer", instead of after it.
 *
 * Round 28's story questions (<lang>.story_mcq_w3, kind 'mcq') open with a practice item that brings its own one-line
 * story and its own question. Played after the story, it is the first question the child hears, about a story the child
 * never read. ON, withPracticeFirst moves that practice into an example task of its own, placed right before the story:
 *
 *   <lang>.story_howto_w3  howto: true, before: <the story's id>. Practice only (items []): Jugnu says how the questions
 *                          work (LINES[lang].intro), runs the questions' own practice item exactly as before (its passage
 *                          step, its question, its four answers, the engine's retry-once), then the lead into the story
 *                          (LINES[lang].after). The engine never scores it, never syncs its result (its practice taps stay
 *                          events) and skips it when the story after it will not run (sa-core.js).
 *   <lang>.story_w3        unchanged (its 60 s, its fluency).
 *   <lang>.story_mcq_w3    unchanged but for practice: [] (its intro already says what the questions are).
 *
 * in `tasks` and in the RDF auto / RDF manual lists. The lines are the battery's language (as every script line in a
 * form is), voiced in the round-28 voice under sa/v5/<lang>/<sha1(lang|text)[:12]>.mp3; the coach text is text only.
 * Nothing else moves: blocks B1-B5, the whole battery and the game forms carry no MCQ. OFF is never called.
 */
const LINES = Object.freeze({
  en: Object.freeze({
    intro: Object.freeze({ text: 'First, let us see how to answer a question. Jugnu will read a short example, then ask a question about it and read four answers. Each answer lights up as Jugnu reads it. When Jugnu has finished, tap the answer you think is right.', audio: 'sa/v5/en/4bcbe238e462.mp3' }),
    after: Object.freeze({ text: 'Good effort! That was just an example. Now let us go on to the story.', audio: 'sa/v5/en/529d76f0107b.mp3' }),
  }),
  ur: Object.freeze({
    intro: Object.freeze({ text: 'پہلے دیکھتے ہیں کہ سوال کا جواب کیسے دینا ہے۔ جگنو ایک چھوٹی سی مثال پڑھے گا، پھر اس کے بارے میں ایک سوال پوچھے گا اور چار جواب پڑھے گا۔ ہر جواب پڑھتے وقت روشن ہوگا۔ جب جگنو پڑھ چکے تو جو جواب ٹھیک لگے اُس پر ٹیپ کریں۔', audio: 'sa/v5/ur/846c73b076e1.mp3' }),
    after: Object.freeze({ text: 'شاباش! یہ صرف ایک مثال تھی۔ اب کہانی کی طرف چلتے ہیں۔', audio: 'sa/v5/ur/45e13d689eea.mp3' }),
  }),
});
/** What the coach reads on the coach-led brief (never spoken; no clip). */
const COACH = Object.freeze({
  en: 'First an example, so the child sees how to answer: Jugnu reads a short example, a question about it and four answers. It is not scored. Do not read the answers yourself. Then give the phone to the child.',
  ur: 'پہلے ایک مثال، تاکہ بچہ دیکھ لے کہ جواب کیسے دینا ہے: جگنو ایک چھوٹی سی مثال، اس کے بارے میں ایک سوال اور چار جواب پڑھے گا۔ اس کے نمبر نہیں لگتے۔ جواب خود نہ پڑھیں۔ پھر فون بچے کو دے دیں۔',
});
const TITLE = Object.freeze({ en: 'How to answer (an example)', ur: 'جواب کیسے دیں (مثال)' });
const LISTS = ['rdf_auto', 'rdf_manual'];

/** The example task for one story-questions task (its practice moved in), or null when it has nothing to move. */
function exampleOf(q, story, lang) {
  if (!q || q.kind !== 'mcq' || q.howto || !Array.isArray(q.practice) || !q.practice.length || !story) return null;
  if (!/_mcq/.test(q.id)) return null;
  const l = LINES[lang] || LINES.en;
  return {
    id: q.id.replace('_mcq', '_howto'), howto: true, before: story.id,
    ...(q.w3 ? { w3: true } : {}), legacy_block: null, family: q.family || null, subtask: q.subtask, lang: q.lang,
    title: { ...TITLE }, kind: 'mcq', response: 'tap',
    replay_at_s: q.replay_at_s, next_at_s: q.next_at_s, item_timeout_s: q.item_timeout_s == null ? null : q.item_timeout_s, stop: {},
    script: { intro: { ...l.intro }, after: { ...l.after } },
    instruction: { ...l.intro },
    coach_text: { text: COACH[lang] || COACH.en, src: 'r28 practice first: the questions\' practice example before the story' },
    items: [], practice: q.practice,
  };
}

/**
 * ON: every story-questions task's practice example runs before its story. Pure: never changes its input; a battery with
 * no such task (the game forms, a form without round 28's MCQ) comes back as it is.
 */
function withPracticeFirst(battery) {
  if (!battery || !Array.isArray(battery.tasks)) return battery;
  const byId = new Map(battery.tasks.map((t) => [t && t.id, t]));
  const lang = battery.lang === 'en' ? 'en' : 'ur';
  const before = new Map(); // story id -> the example that runs before it
  const emptied = new Set();
  for (const q of battery.tasks) {
    const story = q && q.depends_on && q.depends_on.task ? byId.get(q.depends_on.task) : null;
    const ex = exampleOf(q, story, lang);
    if (!ex || byId.has(ex.id) || before.has(story.id)) continue;
    before.set(story.id, ex);
    emptied.add(q.id);
  }
  if (!before.size) return battery;
  const tasks = [];
  for (const t of battery.tasks) {
    if (t && before.has(t.id)) tasks.push(before.get(t.id));
    tasks.push(t && emptied.has(t.id) ? { ...t, practice: [] } : t);
  }
  const out = { ...battery, tasks };
  for (const key of LISTS) {
    if (!Array.isArray(battery[key])) continue;
    out[key] = battery[key].flatMap((id) => {
      const ex = before.get(id);
      // the example goes into a list only with its story AND its questions there (an RDF list names both)
      const q = ex ? battery.tasks.find((t) => t && emptied.has(t.id) && t.depends_on.task === id) : null;
      return ex && q && battery[key].includes(q.id) ? [ex.id, id] : [id];
    });
  }
  return out;
}

module.exports = { LINES, COACH, TITLE, withPracticeFirst };
