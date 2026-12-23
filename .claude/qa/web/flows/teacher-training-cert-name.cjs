// teacher-training-cert-name — TT05 (PR #6915, 84437518): a certificate follows a corrected account name. The demo stack
// holds no certificate, so one is seeded on THIS run's database exactly as issuing leaves it (an attempt, then the
// certificate with the name of that day and no PDF yet), under an older spelling of the demo teacher's name. Her account
// name is then the corrected one, and she downloads it through the portal (GET /api/portal/training/certificates/:code
// /download → the bot's fetch-or-mint, which renders the PDF). The data check reads the certificate row back: the new
// name is its snapshot, the name it was issued with is kept once, and code, level and date are unchanged. The run's
// database predates V1.10.20 on some machines, so its two columns are added first (the migration is idempotent).
'use strict';
const fs = require('fs');
const path = require('path');
const { DEMO, expect, asRole } = require('../lib.cjs');

const ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const e164 = (p) => '92' + p.slice(1);
const q = (s) => (s === null || s === undefined ? 'null' : "'" + String(s).replace(/'/g, "''") + "'");
const MIGRATION = 'infrastructure/supabase/migrations/V1.10.20__certificate_name_correction.sql';

const certRow = async (ctx, id) => {
  const [code, level, issued, snap, issuedName, correctedAt, key] = (await ctx.sql('select certificate_code, level_id, issued_at::text, teacher_name_snapshot, '
    + "coalesce(teacher_name_issued, ''), coalesce(teacher_name_corrected_at::text, ''), coalesce(pdf_r2_key, '') from training_certificates where id = " + q(id))).split('|');
  return { code, level, issued, snap, issuedName: issuedName || null, correctedAt: correctedAt || null, key: key || null };
};

module.exports = [
  { id: 'TT05', title: 'Teacher app v2: after her name is corrected, a certificate she already holds opens with the corrected name', run: async (page, ctx) => {
    await ctx.sql(fs.readFileSync(path.join(ROOT, MIGRATION), 'utf8'));
    const [userId, name0] = (await ctx.sql('select id, name from users where phone_number = ' + q(e164(DEMO.teacher)))).split('\n')[0].split('|');
    expect(userId, 'no demo teacher ' + DEMO.teacher);
    // a level with a grand quiz, its vendor's programme: what an issued certificate points at
    const [levelId, quizId, programId, levelName] = (await ctx.sql('select l.id, g.id, p.id, l.name from training_levels l join training_grand_quizzes g on g.level_id = l.id'
      + ' join training_programs p on true where l.is_active order by l.id limit 1')).split('\n')[0].split('|');
    expect(levelId && quizId && programId, 'no training level with a grand quiz on this run\'s database');
    await ctx.sql('delete from training_certificates where user_id = ' + q(userId) + ' and level_id = ' + levelId);
    const older = 'Aysha Khan';
    const corrected = 'Ayesha Khan';
    const attempt = (await ctx.sql('insert into training_assessment_attempts (user_id, program_id, grand_quiz_id, level_id, total_questions, total_score, status) values ('
      + [q(userId), q(programId), quizId, levelId].join(', ') + ", 10, 10, 'passed') returning id")).split('\n')[0];
    const code = 'NIETE-E2E-' + Date.now().toString(36).toUpperCase();
    const certId = (await ctx.sql('insert into training_certificates (user_id, program_id, level_id, attempt_id, certificate_code, teacher_name_snapshot, level_name_snapshot, issued_at) values ('
      + [q(userId), q(programId), levelId, q(attempt), q(code), q(older), q(levelName), "now() - interval '30 days'"].join(', ') + ') returning id')).split('\n')[0];
    try {
      const before = await certRow(ctx, certId);
      await ctx.sql('update users set name = ' + q(corrected) + ' where id = ' + q(userId));
      await asRole(page, ctx, 'teacher', 'teacherV2');
      const list = await page.evaluate(() => fetch('/api/portal/training/certificates', { credentials: 'include' }).then((r) => r.json()).catch(() => null));
      const listed = list && (list.certificates || list.items || []).find((c) => c.certificate_code === code);
      expect(listed, 'her certificates list does not have the seeded certificate: ' + JSON.stringify(list).slice(0, 300));
      const res = await page.request.get(ctx.baseUrl + '/api/portal/training/certificates/' + encodeURIComponent(code) + '/download?view=1', { maxRedirects: 0 });
      expect(res.status() === 302, 'the download answered ' + res.status() + ', not a redirect to the PDF: ' + (await res.text().catch(() => '')).slice(0, 200));
      const after = await certRow(ctx, certId);
      expect(after.snap === corrected, 'the certificate still prints "' + after.snap + '", not the corrected "' + corrected + '"', { data: { after } });
      expect(after.issuedName === older, 'the name it was issued with is not kept: ' + JSON.stringify(after.issuedName), { data: { after } });
      expect(after.correctedAt, 'no correction time was recorded', { data: { after } });
      expect(after.code === before.code && after.level === before.level && after.issued === before.issued, 'the code, level or date changed: ' + JSON.stringify({ before, after }));
      expect(after.key, 'no PDF was stored for the certificate');
      // a second correction must not overwrite the first issued name
      await ctx.sql('update users set name = ' + q('Ayesha Khan Bibi') + ' where id = ' + q(userId));
      const res2 = await page.request.get(ctx.baseUrl + '/api/portal/training/certificates/' + encodeURIComponent(code) + '/download', { maxRedirects: 0 });
      const again = await certRow(ctx, certId);
      expect(res2.status() === 302 && again.snap === 'Ayesha Khan Bibi' && again.issuedName === older, 'a second correction changed the issued name or did not apply: ' + JSON.stringify(again));
      return { listedName: listed.teacher_name || null, data: { checked: 4, rows: { before: { snap: before.snap, issuedName: before.issuedName }, after: { snap: after.snap, issuedName: after.issuedName }, again: { snap: again.snap, issuedName: again.issuedName } } } };
    } finally {
      await ctx.sql('delete from training_certificates where id = ' + q(certId)).catch(() => {});
      await ctx.sql('delete from training_assessment_attempts where id = ' + q(attempt)).catch(() => {});
      await ctx.sql('update users set name = ' + q(name0 || null) + ' where id = ' + q(userId)).catch(() => {});
    }
  } },
];
