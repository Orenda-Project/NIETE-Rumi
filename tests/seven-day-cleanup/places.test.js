'use strict';
/**
 * The places that are not a lesson: voice notes, children's test recordings, photographed pages, chats. A file goes before
 * the row lets go of its link, a row that has to wait doesn't block the ones behind it, and a server without a table is fine.
 */
const fs = require('fs');
const path = require('path');
const { PLACES, TEXTS, KEPT, cleanPlace, cleanTexts, cleanReadings } = require('../../bot/shared/services/seven-day-cleanup/places');
const { world, uuid, ago, DAY, NOW } = require('./world');

const UNTIL = NOW - 7 * DAY;
const place = (table) => [...PLACES, ...TEXTS].find((p) => p.table === table);
const run = (w, table, over = {}) => cleanPlace(place(table), { from: NOW - 30 * DAY, until: UNTIL, now: NOW, limit: 1000, ...over }, w.deps);
const note = (n, over = {}) => ({ id: uuid(n), created_at: ago(9), audio_url: `audio/${uuid(900)}/${n}.ogg`, transcript: 'Salam', ...over });
const filesFor = (rows) => Object.fromEntries(rows.map((r) => [r.audio_url, 1]));

describe('a place with files', () => {
  test('the file goes first, then the link and the words; newer rows and rows from before the start stay', async () => {
    const rows = [note(1), note(2, { created_at: ago(6) }), note(3, { created_at: ago(40) })];
    const w = world({ tables: { audio_sessions: rows }, files: filesFor(rows) });
    expect(await run(w, 'audio_sessions')).toMatchObject({ cleaned: 1, failed: 0, waiting: 0, files: 1 });
    expect(w.t('audio_sessions').map((r) => r.audio_url === null && r.transcript === null)).toEqual([true, false, false]);
    expect(w.cleared[0].deletedBefore).toEqual([`audio/${uuid(900)}/1.ogg`]);
  });
  test('a file that could not be deleted keeps its row, and the rows behind it still go', async () => {
    const rows = [note(1), note(2), note(3)];
    const w = world({ tables: { audio_sessions: rows }, files: filesFor(rows), refuse: [`audio/${uuid(900)}/1.ogg`] });
    expect(await run(w, 'audio_sessions')).toMatchObject({ cleaned: 2, failed: 1, why: { file_not_deleted: 1 } });
    expect(w.t('audio_sessions')[0]).toMatchObject({ audio_url: expect.any(String), transcript: 'Salam' });
  });
  test('photographed pages with their file type go; an unknown link keeps the row', async () => {
    const page = { url: `images/${uuid(900)}/1.jpeg`, mime: 'image/jpeg', uploaded_at: ago(9) };
    const w = world({ tables: { pic_lp_sessions: [{ id: uuid(1), created_at: ago(9), updated_at: ago(9), pages: [page], caption: 'page 12', detected: { ocr_text: 'A poem' } },
      { id: uuid(2), created_at: ago(9), updated_at: ago(9), pages: [{ url: 'https://other.example/x/1.jpeg' }], caption: null, detected: null }] }, files: { [page.url]: 1 } });
    expect(await run(w, 'pic_lp_sessions')).toMatchObject({ cleaned: 1, failed: 1, files: 1, why: { unknown_file: 1 } });
    expect(w.t('pic_lp_sessions')[0]).toMatchObject({ pages: [], caption: null, detected: null });
    expect([...w.have.keys()]).toEqual([]);
  });
  test('a child\'s recording waits while it is being marked, at most 14 days; a marked one goes', async () => {
    const block = (n, over) => ({ id: uuid(n), created_at: ago(9), updated_at: ago(9), audio_r2_key: `child-test/production/s/${n}/ur.ogg`, audio_r2_keys: null, photo_r2_key: null, transcript: null, ai_status: 'scored', ...over });
    const rows = [block(1, { ai_status: 'pending' }), block(2, { ai_status: 'scoring', created_at: ago(15) }), block(3)];
    const w = world({ tables: { child_test_blocks: rows }, files: Object.fromEntries(rows.map((r) => [r.audio_r2_key, 1])) });
    expect(await run(w, 'child_test_blocks')).toMatchObject({ cleaned: 2, waiting: 1 });
    expect([...w.have.keys()]).toEqual(['child-test/production/s/1/ur.ogg']);
  });
  test('a dispute\'s voice note stays 30 days, as long as the dispute keeps its lesson; then it goes, and what the teacher wrote stays', async () => {
    const dispute = (n, days) => ({ id: uuid(n), created_at: ago(days), deleted_at: null, reason_text: 'I did ask them', items: [{ code: 'B2', note: 'At minute 12' }], voice_note_key: `report-dispute-notes/${uuid(n)}.m4a` });
    const files = { [`report-dispute-notes/${uuid(1)}.m4a`]: 1, [`report-dispute-notes/${uuid(2)}.m4a`]: 1 };
    const w = world({ tables: { report_disputes: [dispute(1, 31), dispute(2, 30)] }, files });
    expect(await run(w, 'report_disputes', { from: null, dry: true })).toMatchObject({ due: 1, files: 1 });
    expect(await run(w, 'report_disputes', { from: null, until: NOW - 60 * DAY })).toMatchObject({ cleaned: 0 }); // a clean-up set to 60 days is not cut short
    expect(await run(w, 'report_disputes', { from: null })).toMatchObject({ cleaned: 1, failed: 0, files: 1 });
    expect([...w.have.keys()]).toEqual([`report-dispute-notes/${uuid(2)}.m4a`]);
    expect(w.t('report_disputes')).toEqual([{ ...dispute(1, 31), voice_note_key: null }, dispute(2, 30)]);
  });
  test('a coach\'s form goes here only when it belongs to no lesson', async () => {
    const form = (n, lesson) => ({ id: uuid(n), created_at: ago(9), updated_at: ago(9), coaching_session_id: lesson, photos: [`observe2/${n}/p1.jpg`] });
    const w = world({ tables: { observation_field_forms: [form(1, null), form(2, uuid(7))] }, files: { 'observe2/1/p1.jpg': 1, 'observe2/2/p1.jpg': 1 } });
    expect(await run(w, 'observation_field_forms')).toMatchObject({ cleaned: 1 });
    expect([...w.have.keys()]).toEqual(['observe2/2/p1.jpg']);
  });
  test('a row somebody is working on is left for the next night', async () => {
    const w = world({ tables: { pic_lp_sessions: [{ id: uuid(1), created_at: ago(9), updated_at: ago(9), pages: [{ url: `images/${uuid(900)}/1.jpeg` }] }] } });
    const was = w.deps.r2.deleteKey;
    w.deps.r2.deleteKey = async (k) => { w.t('pic_lp_sessions')[0].updated_at = ago(0); return was(k); };
    expect(await run(w, 'pic_lp_sessions')).toMatchObject({ cleaned: 0, failed: 1, why: { touched: 1 } });
  });
  test('at most the set number a night, it stops at shutdown, and a row that refuses to change is not tried for ever', async () => {
    const rows = [1, 2, 3].map((n) => note(n));
    expect(await run(world({ tables: { audio_sessions: rows.map((r) => ({ ...r })) } }), 'audio_sessions', { limit: 2 })).toMatchObject({ cleaned: 2, more: true });
    expect(await run(world({ tables: { audio_sessions: rows.map((r) => ({ ...r })) } }), 'audio_sessions', { stop: () => true })).toMatchObject({ cleaned: 0, stopped: true });
    const w = world({ tables: { audio_sessions: rows.map((r) => ({ ...r })) } });
    w.deps.supabase = { ...w.db, rpc: async () => ({ data: 1, error: null }) };
    expect(await run(w, 'audio_sessions')).toMatchObject({ failed: 3, why: { still_there: 3 } });
  });
  test('a dry run counts and changes nothing', async () => {
    const rows = [note(1), note(2, { audio_url: null }), note(3)];
    const w = world({ tables: { audio_sessions: rows }, files: filesFor([rows[0], rows[2]]) });
    expect(await run(w, 'audio_sessions', { from: null, dry: true })).toMatchObject({ due: 3, files: 2, waiting: 0 });
    expect(w.deleted).toEqual([]);
    expect(w.cleared).toEqual([]);
  });
  test('a server without that table has nothing to do; any other failure to read is thrown', async () => {
    const w = world();
    const answer = (error) => { const q = new Proxy({}, { get: (_, k) => (k === 'then' ? (ok) => ok({ data: null, error }) : () => q) }); return { ...w.deps, supabase: { from: () => q } }; };
    expect(await cleanPlace(place('calls'), { from: null, until: UNTIL, now: NOW, limit: 9 }, answer({ code: 'PGRST205', message: 'Could not find the table' }))).toMatchObject({ cleaned: 0, no_table: true });
    await expect(cleanPlace(place('calls'), { from: null, until: UNTIL, now: NOW, limit: 9 }, answer({ code: '57014', message: 'timeout' }))).rejects.toThrow(/calls: timeout/);
  });
});

describe('words with no file', () => {
  const chat = (n, over = {}) => ({ id: uuid(n), created_at: ago(9), role: 'user', content: 'How do I teach fractions?', ...over });
  test('old chats lose their text and stay as rows, so the counts of messages do not change', async () => {
    const w = world({ tables: { conversations: [chat(1), chat(2, { created_at: ago(2) }), chat(3, { content: '' })] } });
    expect(await cleanTexts(place('conversations'), { from: null, until: UNTIL, limit: 1000 }, w.deps)).toMatchObject({ cleaned: 1, failed: 0 });
    expect(w.t('conversations').map((r) => r.content)).toEqual(['', 'How do I teach fractions?', '']);
    expect(w.cleared).toHaveLength(1);
  });
  test('in groups, up to the limit; it ends when the database changes nothing', async () => {
    const many = Array.from({ length: 2500 }, (_, i) => chat(i + 1));
    const w = world({ tables: { conversations: many.map((r) => ({ ...r })) } });
    expect(await cleanTexts(place('conversations'), { from: null, until: UNTIL, limit: 2000 }, w.deps)).toMatchObject({ cleaned: 2000, more: true });
    expect(w.cleared.map((c) => c.ids.length)).toEqual([1000, 1000]);
    w.deps.supabase = { ...w.db, rpc: async () => ({ data: 0, error: null }) };
    expect(await cleanTexts(place('conversations'), { from: null, until: UNTIL, limit: 2000 }, w.deps)).toMatchObject({ cleaned: 0, failed: 500 });
  });
  test('a dry run only counts', async () => {
    const w = world({ tables: { lesson_plan_requests: [{ id: uuid(1), created_at: ago(9), full_message: 'Grade 4 plants' }, { id: uuid(2), created_at: ago(9), full_message: null }] } });
    expect(await cleanTexts(place('lesson_plan_requests'), { from: null, until: UNTIL, limit: 5, dry: true }, w.deps)).toEqual({ due: 1 });
    expect(w.cleared).toEqual([]);
  });
});

describe('children\'s readings in the quiz challenge', () => {
  const reading = (n, over = {}) => ({ id: uuid(n), created_at: ago(9), meta: { audio_key: `child-voice/production/kept/2027-03-01/${n}/read-1.webm`, items: [{ v: 'ok' }] }, ...over });
  const challenge = (w) => ({ childVoiceBucket: () => 'voices', isKeptKey: (k) => /\/kept\//.test(k),
    forgetAudioKey: async (id, key) => { const r = w.t('web_quiz_challenge_runs').find((x) => x.id === id && x.meta.audio_key === key); if (!r) return false; r.meta = { ...r.meta, audio_key: null }; return true; } });
  const go = (w, ch, over = {}) => cleanReadings({ from: null, until: UNTIL, now: NOW, limit: 1000, ...over }, { ...w.deps, challenge: () => ch });
  test('the recording goes from its own bucket, then its link; the marks stay', async () => {
    const w = world({ tables: { web_quiz_challenge_runs: [reading(1), reading(2, { created_at: ago(1) }), { id: uuid(3), created_at: ago(9), meta: { items: [] } }] } });
    const asked = []; w.deps.r2.deleteKey = async (k, o) => { asked.push([k, o]); return true; };
    expect(await go(w, challenge(w))).toMatchObject({ cleaned: 1, failed: 0, files: 1 });
    expect(asked).toEqual([['child-voice/production/kept/2027-03-01/1/read-1.webm', { bucket: 'voices' }]]);
    expect(w.t('web_quiz_challenge_runs')[0].meta).toEqual({ audio_key: null, items: [{ v: 'ok' }] });
  });
  test('a failed delete keeps the link; a key from elsewhere is not touched; a dry run counts', async () => {
    const w = world({ tables: { web_quiz_challenge_runs: [reading(1), reading(2, { meta: { audio_key: 'quiz-audio/a.mp3' } })] } });
    expect(await go(w, challenge(w), { dry: true })).toMatchObject({ due: 2 });
    w.deps.r2.deleteKey = async () => false;
    expect(await go(w, challenge(w))).toMatchObject({ cleaned: 0, failed: 2, why: { file_not_deleted: 1, unknown_file: 1 } });
    expect(w.t('web_quiz_challenge_runs')[0].meta.audio_key).toMatch(/kept/);
  });
});

describe('nothing is forgotten', () => {
  const root = path.join(__dirname, '../..'); const dir = path.join(root, 'infrastructure/supabase/migrations');
  const sql = (f) => fs.readFileSync(f, 'utf8').replace(/--.*$/gm, '');
  const versions = fs.readdirSync(dir).filter((f) => /^V.*\.sql$/.test(f));

  test('the database allows exactly the columns listed here', () => {
    const file = sql(path.join(dir, versions.find((f) => f.includes('seven_day_cleanup'))));
    const allowed = JSON.parse(/allowed CONSTANT jsonb := '([^']+)'/.exec(file)[1]);
    const LESSON_TABLES = ['coaching_sessions', 'quizzes', 'video_recommendations'];
    const rule = (v) => (v === null ? 'null' : v === '' ? 'empty' : 'list');
    for (const p of [...PLACES, ...TEXTS]) {
      for (const [col, v] of Object.entries(p.clear)) expect([p.table, col, allowed[p.table] && allowed[p.table][col]]).toEqual([p.table, col, rule(v)]);
      if (p.table !== 'observation_field_forms') expect(Object.keys(allowed[p.table]).sort()).toEqual(Object.keys(p.clear).sort());
    }
    expect(allowed.video_recommendations).toEqual({ moment_quote: 'null', reason_en: 'words', reason_ur: 'words', step_text_query: 'words' });
    expect(Object.keys(allowed).sort()).toEqual([...new Set([...LESSON_TABLES, ...PLACES.map((p) => p.table), ...TEXTS.map((p) => p.table)])].sort());
  });

  test('a new database gets the same functions and rules as one that took the change', () => {
    const flat = (f) => sql(f).replace(/\s+/g, ' ');
    const change = flat(path.join(dir, versions.find((f) => f.includes('seven_day_cleanup'))))
      .replace("SET LOCAL lock_timeout = '3s';", '').replace("NOTIFY pgrst, 'reload schema';", '').trim();
    expect(change.length).toBeGreaterThan(5000);
    expect(flat(path.join(root, 'infrastructure/supabase/00_complete-schema.sql')).includes(change)).toBe(true);
  });

  test('every column that sounds like a voice, a photo or somebody\'s words is cleaned, or kept with a reason', () => {
    const SOUNDS = /audio|voice|recording|transcript|photo|image|picture|quote|moment|heard|caption|ocr_text|extracted_|clip|message(?!_id|_type|_model)|comment|content$|narrative|answers?$|answer_text/;
    const DETAIL = /_(language|lang|format|status|seconds|bytes|size|cost|hash|provider|count|at|ms|type|warnings|score|model|confidence|consent|consent_by|metadata|source)$|^error_message$|^has_|^is_/;
    const TEXT = /^(text|character varying|varchar|jsonb?|uuid\[\]|text\[\])/i;
    const found = new Set();
    const see = (table, column, type) => { if (SOUNDS.test(column) && !DETAIL.test(column) && TEXT.test(type)) found.add(`${table.replace(/"|^public\./g, '')}.${column}`); };
    for (const f of [path.join(root, 'supabase/baseline/schema.sql'), ...versions.map((v) => path.join(dir, v))]) {
      const s = sql(f);
      for (const [, table, body] of s.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?([\w."]+)\s*\(([\s\S]*?)\n\s*\)[^;]*;/gi)) {
        for (const line of body.split('\n')) { const c = /^\s*"?(\w+)"?\s+([A-Za-z].*)$/.exec(line); if (c) see(table, c[1], c[2]); }
      }
      for (const [, table, body] of s.matchAll(/ALTER TABLE (?:IF EXISTS )?(?:ONLY )?([\w."]+)([\s\S]*?);/gi)) {
        for (const [, c, type] of body.matchAll(/ADD COLUMN (?:IF NOT EXISTS )?"?(\w+)"?\s+([A-Za-z]+(?: varying)?(?:\[\])?)/gi)) see(table, c, type);
      }
    }
    expect(found.size).toBeGreaterThan(60);
    const lessons = JSON.parse(/allowed CONSTANT jsonb := '([^']+)'/.exec(sql(path.join(dir, versions.find((f) => f.includes('seven_day_cleanup')))))[1]);
    const cleaned = new Set(Object.entries(lessons).flatMap(([t, cols]) => Object.keys(cols).map((c) => `${t}.${c}`)));
    const kept = Object.values(KEPT).flat();
    const unknown = [...found].filter((c) => !cleaned.has(c) && !kept.includes(c) && !kept.includes(c.split('.')[0]));
    expect(unknown).toEqual([]);
  });
});
