'use strict';
/**
 * The web lane can show a lesson plan's own pages (bd-kbo9h0.31.24).
 *
 * Run 20261208-125740-teacher-lessons left PRINT01 and TL05–TL11 BLOCKED on "the demo stack has no PDF for the plan":
 * GET /api/portal/curriculum/lp/<id>/file answered 502. The run's file store DID hold the PDF (r2-reads.log:
 * lp-cache/v8/grade_4_math_ch1_seg1/aeaa12dd1372.pdf, 234,501 bytes); the portal refused to relay it
 * ("Lesson plan relay refused a non-storage URL { host: '127.0.0.1' }") because dashboard/lib/lesson-plan-file.js relays
 * only https links to the configured bucket, and the lane's store is plain http. lessons-lib servePlanFiles serves that
 * one read with the store's bytes, only when the portal answered 502.
 * Pinned here statically (no stack, so CI runs it):
 *   1. the relay really refuses the lane's http store link (so the 502 is by design, not a lane fault to fix elsewhere);
 *   2. planFileKey names the object the bot's own lookup names: the current niete_lp_assets row for a grades 1–5 plan
 *      (lesson or answer key), the render / own-plan row for a grades 6–12 render, nothing for any other read;
 *   3. storeBase is the run's file store: its port (the 5th of <run>/ports) and the bucket the run's bot uses.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const L = require('../../.claude/qa/web/flows/lessons-lib.cjs');

describe('web lane: a plan\'s own file (bd-kbo9h0.31.24)', () => {
  test('the portal relays only https storage links, so the lane\'s http store link is refused', () => {
    const { isLessonPlanStorageUrl } = require('../../dashboard/lib/lesson-plan-file');
    const keep = { e: process.env.R2_ENDPOINT, b: process.env.R2_BUCKET_NAME };
    process.env.R2_ENDPOINT = 'http://127.0.0.1:54605';
    process.env.R2_BUCKET_NAME = 'digital-coach-audio';
    try {
      expect(isLessonPlanStorageUrl('http://127.0.0.1:54605/digital-coach-audio/lp-cache/v8/grade_4_math_ch1_seg1/aeaa12dd1372.pdf')).toBe(false);
    } finally {
      if (keep.e === undefined) delete process.env.R2_ENDPOINT; else process.env.R2_ENDPOINT = keep.e;
      if (keep.b === undefined) delete process.env.R2_BUCKET_NAME; else process.env.R2_BUCKET_NAME = keep.b;
    }
  });

  test('planFileKey names the key the bot\'s lookup names, and nothing for another read', async () => {
    const asked = [];
    const ctx = { sql: async (q) => {
      asked.push(q);
      if (/from niete_lp_assets/.test(q) && /'answer_key'/.test(q)) return 'lp-cache/v8/g/abc.answer_key.pdf';
      if (/from niete_lp_assets/.test(q)) return 'lp-cache/v8/g/abc.pdf';
      if (/from niete_lp612_own_plans/.test(q)) return '';
      if (/from niete_lp612_renders/.test(q)) return 'lp612/r/xyz.pdf';
      return '';
    } };
    expect(await L.planFileKey(ctx, '/api/portal/curriculum/lp/grade_4_math_ch1_seg1/file', '?kind=lesson')).toBe('lp-cache/v8/g/abc.pdf');
    expect(asked[0]).toMatch(/lesson_id = 'grade_4_math_ch1_seg1' and asset_kind = 'lesson' and is_current/);
    expect(await L.planFileKey(ctx, '/api/portal/curriculum/lp/grade_4_english_ch6_seg995/file', '?kind=answer_key')).toBe('lp-cache/v8/g/abc.answer_key.pdf');
    expect(await L.planFileKey(ctx, '/api/portal/lp612/file/09e8f85b-eade-4f2a-aa82-8b356ad7a697', '')).toBe('lp612/r/xyz.pdf');
    expect(await L.planFileKey(ctx, '/api/portal/lp612/file/not-a-uuid', '')).toBeNull();
    expect(await L.planFileKey(ctx, '/api/portal/curriculum/lp/x/pdf', '')).toBeNull();
    // a lesson id is quoted, never pasted into the SQL
    await L.planFileKey(ctx, "/api/portal/curriculum/lp/a'b/file", '');
    expect(asked[asked.length - 1]).toContain("'a''b'");
  });

  test('storeBase is the run\'s own file store and bucket', () => {
    const run = fs.mkdtempSync(path.join(os.tmpdir(), 'web-lane-plan-files-'));
    try {
      fs.mkdirSync(path.join(run, 'src'));
      fs.writeFileSync(path.join(run, 'ports'), '4017 3107 6397 3208 54607\n');
      fs.writeFileSync(path.join(run, 'src', '.env'), 'R2_ENDPOINT=http://127.0.0.1:54607\nR2_BUCKET_NAME="digital-coach-audio"\n');
      expect(L.storeBase({ runDir: run })).toBe('http://127.0.0.1:54607/digital-coach-audio/');
    } finally { fs.rmSync(run, { recursive: true, force: true }); }
  });
});
