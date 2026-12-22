// training-portal/lib — what the parts share, on top of the child-quiz driver's own helpers (web-quiz-child-page/lib.cjs,
// re-exported as L): a quiz of its OWN per scenario (the bot caches a quiz's questions 5 minutes, so a shared code would
// be read stale), the run's own bot modules (to check what the WhatsApp side draws from the same row), a 360 px phone,
// and DOM measures.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('../web-quiz-child-page/lib.cjs');
const { expect } = L;

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
const PLAIN = [
  ['Which part of a plant makes food using sunlight?', ['Root', 'Leaf', 'Seed', 'Fruit'], 'B'],
  ['Which part carries water from the roots to the leaves?', ['Flower', 'Fruit', 'Stem', 'Seed'], 'C'],
];
const newCode = (prefix) => (prefix || 'TP') + crypto.randomBytes(3).toString('hex').toUpperCase();

// A quiz of the demo science teacher (the plant quiz's teacher, class 4-A), with its own open code.
// qs: [text, [a,b,c,d], key, media, why]. Returns { code, quizId }.
async function quiz(ctx, { topic, lang = 'en', qs, code, from = 'AB12CD', subject = null }) {
  code = code || newCode();
  const quizId = await L.one(ctx, "insert into quizzes (teacher_id, quiz_source, topic, grade, subject, status, language, total_students_sent) "
    + 'select teacher_id, ' + L.q('lesson_plan') + ', ' + L.q(topic) + ', grade, ' + (subject ? L.q(subject) : 'subject') + ", 'sent', " + L.q(lang) + ', 0 from quizzes where id = (select quiz_id from quiz_share_codes where code = ' + L.q(from) + ') returning id');
  expect(quizId, 'could not make a quiz from ' + from);
  let k = 0;
  for (const [text, opts, key, media, why] of qs) {
    k += 1;
    await ctx.sql('insert into quiz_questions (quiz_id, question_text, option_a, option_b, option_c, option_d, correct_option, explanation, difficulty_level, sort_order, media) values ('
      + [L.q(quizId), L.q(text), ...[0, 1, 2, 3].map((i) => (opts[i] == null ? 'null' : L.q(opts[i]))), L.q(key), L.q(why || 'Because.'), 3, k,
        media ? L.q(JSON.stringify(media)) + '::jsonb' : 'null'].join(', ') + ')');
  }
  const cols = (await ctx.sql("select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'quiz_share_codes' "
    + "and column_name not in ('id', 'code', 'quiz_id', 'topic', 'language', 'uses_count', 'created_at', 'report_sent_at', 'invited_by_student_id', 'parent_share_code_id', 'active', 'expires_at')")).trim();
  await ctx.sql('insert into quiz_share_codes (code, quiz_id, topic, language, active, uses_count, created_at, ' + cols + ') select ' + [L.q(code), L.q(quizId), L.q(topic), L.q(lang)].join(', ')
    + ', true, 0, now(), ' + cols + ' from quiz_share_codes where code = ' + L.q(from));
  expect(await L.codeRow(ctx, code), 'the code ' + code + ' was not written');
  return { code, quizId };
}

async function payload(page, ctx, code) {
  const r = await page.request.get(ctx.baseUrl + '/api/wq/quiz/' + code);
  expect(r.status() === 200, 'GET /api/wq/quiz/' + code + ' -> ' + r.status());
  return (await r.json()).quiz;
}
const find = (qz, start) => qz.questions.find((x) => x.text.startsWith(start));

// The run's own bot module (its detached worktree <run>/src): the same code the WhatsApp side runs. A module that requires
// config/supabase (quiz-forward.js) aborts the whole runner (exit 78) without SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY, so
// the runner is given the run's own local database first, from <run>/portal/.env (dev-portal.sh writes both there).
function botModule(ctx, rel) {
  expect(ctx.runDir, 'no run dir on ctx (WEB_RUN_DIR)');
  if (!process.env.INTERNAL_API_KEY && ctx.internalKey) process.env.INTERNAL_API_KEY = ctx.internalKey;
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    let env = '';
    try { env = fs.readFileSync(path.join(ctx.runDir, 'portal', '.env'), 'utf8'); } catch (_) { /* no portal env: the require reports it */ }
    for (const k of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
      const v = (new RegExp('^' + k + '=(.*)$', 'm').exec(env) || [])[1];
      if (!process.env[k] && v) process.env[k] = v.trim().replace(/^["']|["']$/g, '');
    }
  }
  return require(path.join(ctx.runDir, 'src', 'bot', rel));
}

async function phone(page, width, height) { await page.setViewportSize({ width: width || 360, height: height || 640 }); }
const rect = (page, sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

module.exports = { L, expect, PNG, PLAIN, newCode, quiz, payload, find, botModule, phone, rect, overlap };
