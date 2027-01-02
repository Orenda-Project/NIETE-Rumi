'use strict';
/**
 * Which files the seven-day clean-up may delete. The bucket may be shared with other apps and with this app's own lesson
 * plans, story pictures and training files, so a file goes only when it is a recording, a voice note, a photo or a report
 * of one of our rows.
 */
const { filesOf, linksIn } = require('../../bot/shared/services/seven-day-cleanup/files');

const LESSON = { id: '11111111-1111-4111-8111-111111111111', user_id: '22222222-2222-4222-8222-222222222222', created_at: '2027-01-31T20:00:00Z' };
const store = (keys = {}) => {
  const have = new Set(Object.keys(keys));
  return {
    have,
    refuse: new Set(),
    listed: [],
    extractKeyFromUrl: (u) => { const m = /^https:\/\/files\.example\/bucket\/([^?]+)/.exec(u); if (m) return m[1]; if (/^https?:/.test(u)) throw new Error('not our bucket'); return u; },
    async listKeys(p) { this.listed.push(p); return [...have].filter((k) => k.startsWith(p)); },
    async listObjects(p) { return [...have].filter((k) => k.startsWith(p)).map((key) => ({ key, lastModified: new Date(keys[key]) })); },
    async deleteKey(k) { if (this.refuse.has(k)) return false; have.delete(k); return true; },
  };
};

test('recordings, voice notes, photos and reports are ours to delete, by link or by key', () => {
  const f = filesOf(store());
  for (const key of ['classroom_audio/u/2027-01/x.m4a', 'audio/u/1_2.ogg', 'voice_debriefs/u/x_debrief.mp3', 'reports/u/x_report.png', 'images/u/1_2.jpeg',
    'observe2/f/p1.jpg', 'child-test/production/school/session/urdu.ogg', 'observe_debrief_audio/s/a.ogg', 'observe-reports/s.png', 'reflection_questions/u/s_q1.ogg', 'report-dispute-notes/d.m4a']) {
    expect(f.keyOf(key)).toBe(key);
    expect(f.keyOf(`https://files.example/bucket/${key}?X-Amz-Signature=abc`)).toBe(key);
  }
});

test('lesson plans, test pictures, other buckets and plain words are not', () => {
  const f = filesOf(store());
  for (const s of ['lesson_plans/u/x.pdf', 'lp612/abc.pdf', 'child-test/stimulus/v1/g3/a/card.png', 'exams/u/1/paper.docx', 'https://elsewhere.example/classroom_audio/u/x.m4a',
    'We read aloud', 'audio', '', null, 7, `classroom_audio/${'x'.repeat(2000)}`]) expect(f.keyOf(s)).toBeNull();
});

test('the links of a column, whatever its shape; the type of a file is not a link', () => {
  expect(linksIn('audio/u/1.ogg')).toEqual(['audio/u/1.ogg']);
  expect(linksIn([{ url: 'images/u/1.jpeg', mime: 'image/jpeg', uploaded_at: '2027-01-31T20:00:00Z' }])).toEqual(['images/u/1.jpeg']);
  expect(linksIn({ ur: 'child-test/p/s/ur.ogg', parts: ['child-test/p/s/en.ogg'], content_type: 'audio/ogg' })).toEqual(['child-test/p/s/ur.ogg', 'child-test/p/s/en.ogg']);
  for (const nothing of [null, undefined, '', [], {}, 7]) expect(linksIn(nothing)).toEqual([]);
});

test('deleting says true only when every file is gone; one refusal is false', async () => {
  const r2 = store({ 'audio/u/1.ogg': 1, 'audio/u/2.ogg': 1 });
  r2.refuse.add('audio/u/2.ogg');
  expect(await filesOf(r2).remove(['audio/u/1.ogg', 'audio/u/2.ogg'])).toBe(false);
  expect([...r2.have]).toEqual(['audio/u/2.ogg']);
  r2.refuse.clear();
  expect(await filesOf(r2).remove(['audio/u/2.ogg', 'audio/u/already-gone.ogg'])).toBe(true);
});

test('files named after the lesson are found without a link: a repaired recording, the other report, a question read aloud', async () => {
  const { id, user_id: u } = LESSON; const other = id.replace(/^1/, '3');
  const mine = [`classroom_audio/${u}/2027-01/${id}_1.ogg`, `classroom_audio/${u}/2027-02/${id}-repaired_2.m4a`, `reports/${u}/${id}_report.pdf`, `reports/${u}/${id}_report.png`,
    `observe_debrief_audio/${id}/a.ogg`, `reflection_closers/${u}/${id}_closer.ogg`];
  const r2 = store(Object.fromEntries([...mine, `classroom_audio/${u}/2027-01/${other}_1.ogg`, `lesson_plans/${u}/${id}_lesson_plan.pdf`].map((k) => [k, 1])));
  expect((await filesOf(r2).namedAfter(LESSON)).sort()).toEqual(mine.sort());
  for (const p of r2.listed) expect(p).toContain(id); // never a whole folder
});

test('a lesson without a proper id or teacher lists nothing', async () => {
  const r2 = store({ 'reports/x/y_report.pdf': 1 });
  expect(await filesOf(r2).namedAfter({ id: '', user_id: null, created_at: LESSON.created_at })).toEqual([]);
  expect(r2.listed).toEqual([]);
});

test('recordings that never became a lesson go by age: ours only, never one a lesson holds, never another app\'s', async () => {
  const u = LESSON.user_id; const stranger = u.replace(/^2/, '9'); const old = Date.parse('2027-02-01'); const from = Date.parse('2027-01-15'); const until = Date.parse('2027-02-10');
  const go = [`classroom_audio/${u}/2027-02/portal_wa-aa-1.ogg`, `reflection_audio/${u}/2027-02/portal_2.webm`, `upload_pieces/${u}/portal_3/0001`];
  const r2 = store({
    ...Object.fromEntries(go.map((k) => [k, old])),
    [`classroom_audio/${u}/2027-02/portal_held.ogg`]: old, // a lesson has it
    [`classroom_audio/${u}/2027-02/${LESSON.id}_1.ogg`]: old, // named after a lesson: goes with the lesson
    [`classroom_audio/${u}/2027-02/portal_new.ogg`]: until, [`classroom_audio/${u}/2027-01/portal_before.ogg`]: from - 1,
    [`classroom_audio/${stranger}/2027-02/portal_4.ogg`]: old, [`upload_pieces/${stranger}/portal_5/0001`]: old,
  });
  const held = new Set([`classroom_audio/${u}/2027-02/portal_held.ogg`]);
  expect((await filesOf(r2).withoutARow({ ourUsers: new Set([u]), from, until, held })).sort()).toEqual(go.sort());
});
