'use strict';
/**
 * The one video after a practice round (A/B test ict-quiz-practice-door, arm B; bd-ek4vxb.5.2). Pure: no I/O.
 * A round's topics are free-form lesson titles, so video-match.json (reviewed by hand, each id checked on prod with a
 * ready quiz) matches them by grade and pattern; within a grade the first matching row wins. A row with vid null
 * blocks a video for that topic: no video teaches it well enough. No match, no video.
 */
const TABLE = require('./video-match.json');

function videoFor(grade, topics, rows = TABLE.rows) {
  if (grade == null) return null;
  const mine = rows.filter((r) => String(r.grade) === String(grade));
  for (const topic of topics || []) {
    if (!topic) continue;
    const row = mine.find((r) => new RegExp(r.pattern, 'i').test(topic));
    if (row && row.vid) return { vid: row.vid, title: row.title };
  }
  return null;
}

// The topics the child missed most come first; then the round's own topics, in order.
function forRound(grade, items, result) {
  const topicOf = new Map((items || []).map((i) => [i.qid, i.topic]));
  const missed = new Map();
  ((result && result.items) || []).forEach((g) => {
    const t = topicOf.get(g.qid);
    if (!g.right && t) missed.set(t, (missed.get(t) || 0) + 1);
  });
  const first = [...missed.keys()].sort((a, b) => missed.get(b) - missed.get(a));
  return videoFor(grade, [...first, ...topicOf.values()]);
}

module.exports = { videoFor, forRound };
