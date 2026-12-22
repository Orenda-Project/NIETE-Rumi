'use strict';
/**
 * attendance-portal-presence — the Portal side of attendance.feature ATT19 on the mock lane.
 *
 * The mock lane runs the bot, its worker and the mock Graph API, not the portal server. ATT19 asks whether WhatsApp
 * and the Portal show the same teacher presence. Both channels write and read through
 * dashboard/services/attendance-repository.service.js: the Portal's GET /api/portal/attendance/presence (and /school)
 * answer from RealAttendanceRepository.getPresence / getAttendanceForSchool. This module loads THAT class from the
 * run's own checkout (<RUN_DIR>/src, the commit under test) and runs it on the run's own database (its PostgREST), so
 * the numbers compared are the ones the Portal route returns. Only the HTTP shell (login, the principal check) is not
 * exercised; the evidence row says so.
 */
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..', '..');

/** "Saved · 2 present · 0 absent · 1 on leave" (the staff register's SAVED / CONFIRM line) → counts; null when absent. */
function parseTally(text) {
  const m = /(\d+)\s+present\s*·\s*(\d+)\s+absent\s*·\s*(\d+)\s+on leave/i.exec(String(text || ''));
  return m ? { present: Number(m[1]), absent: Number(m[2]), leave: Number(m[3]) } : null;
}

/** The Portal's presence rows for one school and one day, summed: { present, absent, leave, teachers, rows }. */
async function portalPresence(repo, schoolId, date) {
  const rows = await repo.getPresence({ school_id: schoolId, start_date: date, end_date: date });
  if (!Array.isArray(rows)) throw new Error('getPresence(school_id) did not return a list');
  const sum = (k) => rows.reduce((n, r) => n + (Number(r[k]) || 0), 0);
  return { present: sum('present_days'), absent: sum('absent_days'), leave: sum('leave_days'), teachers: rows.length, rows };
}

/** Field-by-field comparison of two tallies; match only when every count is equal. */
function compareTallies(wa, portal) {
  if (!wa || !portal) return { match: false, diffs: ['missing ' + (!wa ? 'WhatsApp' : 'Portal') + ' tally'] };
  const diffs = ['present', 'absent', 'leave'].filter((k) => wa[k] !== portal[k]).map((k) => `${k}: WhatsApp ${wa[k]} vs Portal ${portal[k]}`);
  return { match: diffs.length === 0, diffs };
}

/**
 * The Portal's repository, from the run's checkout, on the run's database. `srcRoot` is <RUN_DIR>/src (falls back to
 * this checkout); `url`/`key` are the run's PostgREST (db-target dbCreds, kind 'local' only — the caller checks).
 */
function loadPortalRepo({ srcRoot, url, key }) {
  const roots = [srcRoot, REPO].filter(Boolean);
  let modPath = null;
  for (const r of roots) {
    try { modPath = require.resolve(path.join(r, 'dashboard', 'services', 'attendance-repository.service.js')); break; } catch (_) { /* next */ }
  }
  if (!modPath) throw new Error('attendance-repository.service.js not found under ' + roots.join(' or '));
  const sbPath = require.resolve('@supabase/supabase-js', { paths: roots.flatMap((r) => [path.join(r, 'bot'), path.join(r, 'dashboard'), r]) });
  const { createClient } = require(sbPath);
  const { RealAttendanceRepository } = require(modPath);
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return new RealAttendanceRepository(client);
}

module.exports = { parseTally, portalPresence, compareTallies, loadPortalRepo };
