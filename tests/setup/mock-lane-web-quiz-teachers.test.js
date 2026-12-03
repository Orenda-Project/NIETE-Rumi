/**
 * The mock lane gives the web quiz to the teachers the 8 Oct seed named, not to "all".
 *
 * The seed snapshot copies app_settings from the sandbox as it stands. The 2 Dec seed (seed-20261202-082010) carries
 * the sandbox's web_quiz_teachers = "all", where the 8 Oct one held a list of seven teachers. With "all", the E2E
 * driver's own teacher gets the web quiz: a child's QUIZ-<code> text is answered with one "Start quiz" link button
 * (web-quiz-old-link.js) that only a browser can open, so every chat-quiz scenario in training lost its quiz
 * (class quiz T37–T44, T56–T58: 16 of 16 passed on 2 Dec, 2 of 16 on 3 Dec, bd-kbo9h0.29).
 *
 * The scenarios that test the web quiz set web_quiz_teachers themselves for their own run (training.cjs flip(),
 * language.cjs LANG36). Everything else runs with the 8 Oct list, so seed-overrides.sql pins it.
 *
 * Pinned here, statically (no database needed, so CI runs it).
 */
const fs = require('fs');
const path = require('path');
const { REPO } = require('./test-seam-gates-lib');

const OVERRIDES = 'supabase/baseline/seed-overrides.sql';
const OCT_LIST = [
  'ed213762-a989-4507-a938-6321e3a7645e',
  '2aef02a3-08ee-4d81-a79f-be499dc0c4c8',
  'eef30381-7a42-4f28-a1e3-0f29c0aef4cb',
  'cd0ea217-7a87-4c38-993c-c9c18102b5b1',
  '906b0199-7686-4551-bb59-8e4d98e3cf67',
  '66e6e730-d989-4ed7-8186-572040bc207d',
  'd70ca2cc-8e0d-42c0-80b7-081b64b92f99',
];

/** Every `update public.app_settings set value = '<json>'::jsonb … where key = '<key>'` in the overrides. */
function overriddenSettings() {
  const sql = fs.readFileSync(path.join(REPO, OVERRIDES), 'utf8');
  const out = {};
  const re = /update public\.app_settings set value = '([^']*)'::jsonb[^;]*?where key = '([^']+)'\s*;/gi;
  let m;
  while ((m = re.exec(sql)) !== null) out[m[2]] = JSON.parse(m[1]);
  return out;
}

// The quiz switches the 8 Oct seed held. The 2 Dec seed holds 197 (quiz_*, web_quiz_*, teacher_report*): the other
// 179 change the teacher's /quiz home and the quiz offer (quiz_teacher_home, quiz_one_door, ...), so the training
// scenarios written against 8 Oct found no "make a fresh quiz" button (QUIZ_FLOW:NO_FRESH_CTA).
const OCT_QUIZ_KEYS = [
  'quiz_author_gates_v2', 'teacher_report_teachers', 'teacher_report_template', 'web_quiz_challenge',
  'web_quiz_challenge_listen', 'web_quiz_challenge_questions', 'web_quiz_challenge_realtime', 'web_quiz_enabled',
  'web_quiz_handset_link', 'web_quiz_handset_merge', 'web_quiz_hub', 'web_quiz_hub_door', 'web_quiz_identity',
  'web_quiz_items_v2', 'web_quiz_library', 'web_quiz_old_link_redirect', 'web_quiz_roster_id', 'web_quiz_teachers',
];

/** The keys kept by the `delete from public.app_settings … and key not in (…)` statement over the quiz switches. */
function keptQuizKeys() {
  const sql = fs.readFileSync(path.join(REPO, OVERRIDES), 'utf8');
  const m = /delete from public\.app_settings\s+where \(key like 'quiz\\_%' or key like 'web\\_quiz\\_%' or key like 'teacher\\_report%'\)\s+and key not in \(([^)]*)\)\s*;/i.exec(sql);
  if (!m) return null;
  return m[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')).sort();
}

describe('mock lane: the quiz switches are the 8 Oct seed\'s', () => {
  test('seed-overrides.sql sets web_quiz_teachers to the 8 Oct list of seven teachers, never "all"', () => {
    const v = overriddenSettings().web_quiz_teachers;
    expect(v).toEqual(OCT_LIST);
  });

  test('seed-overrides.sql deletes every quiz switch the 8 Oct seed did not hold, so the code default decides it', () => {
    expect(keptQuizKeys()).toEqual([...OCT_QUIZ_KEYS].sort());
  });
});
