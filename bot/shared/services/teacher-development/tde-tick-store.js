'use strict';
/**
 * tde-tick-store.js — the Supabase side of the nightly TDE tick (queue #489). One method per read or write the service needs, so the
 * service is tested against an in-memory store with the same surface (tests/teacher-development/tick-fakes.js).
 *
 *   reads: app_settings (tde_live, tde_act, tde_visits), tde_engine_rules, the six config tables, tde_enrolments, tde_tick_snapshots,
 *          coaching_sessions (a teacher's own FICO sessions, the T2 filter)
 *   queue #490 adds: coaching_sessions (her newest HITL observation) and tde_visit_recommendations (her open ledger row, written by
 *          visit-ledger.planLedger's plan: insert, update or close).
 *   writes (all upserts, so a re-run changes nothing): tde_tick_snapshots, tde_engine_events, and, only for a teacher who ACTS,
 *          tde_focus, tde_skill_readings, tde_skill_standing
 * Every table is keyed by config_version. Teachers are keyed by users.id; no name or phone is read or written here.
 */
const { configFromRows } = require('./replay');
const { FRAMEWORKS, STATUSES, toReport } = require('./tick-reports');

const PAGE = 1000;

async function must(q, what) {
  const { data, error } = await q;
  if (error) throw new Error(`${what} failed: ${error.message || 'error'}`);
  return data;
}

function supabaseStore(client = require('../../config/supabase'), { pageSize = PAGE } = {}) {
  const table = (name) => client.from(name);
  const upsert = (name, rows, onConflict) => (rows.length ? must(table(name).upsert(rows, { onConflict }), `${name} write`) : Promise.resolve());

  return {
    async getSetting(key) {
      const { data, error } = await table('app_settings').select('value').eq('key', key).maybeSingle();
      if (error) throw new Error(`app_settings read failed: ${error.message || 'error'}`);
      return data ? data.value : null;
    },

    async getRule(version, key) {
      const { data, error } = await table('tde_engine_rules').select('rule_value').eq('config_version', version).eq('rule_key', key).maybeSingle();
      if (error) throw new Error(`tde_engine_rules read failed: ${error.message || 'error'}`);
      return data ? data.rule_value : undefined;
    },

    /** The engine config of one version, or null when the version has no skills. */
    async loadConfig(version) {
      const read = (name, cols) => must(table(name).select(cols).eq('config_version', version), `${name} read`);
      const [skills, map, training, bands, weights, rules] = await Promise.all([
        read('tde_skills', 'code, name_en, rank'),
        read('tde_indicator_skill_map', 'rubric, indicator, skill_code, weight'),
        read('tde_training_skill_map', 'course_no, skill_code, is_home, confidence'),
        read('tde_level_bands', 'level, name_en, lower_bound, lower_inclusive, upper_bound, upper_inclusive'),
        read('tde_source_weights', 'source, weight, counted'),
        read('tde_engine_rules', 'rule_key, rule_value'),
      ]);
      if (!skills || !skills.length) return null;
      return configFromRows({ version, skills, indicator_skill_map: map || [], training_skill_map: training || [], level_bands: bands || [], source_weights: weights || [], engine_rules: (rules || []).map((r) => ({ rule_key: r.rule_key, rule_value: JSON.stringify(r.rule_value) })) }); // jsonb arrives decoded; configFromRows wants JSON text
    },

    async listEnrolled(version) {
      return (await must(table('tde_enrolments').select('teacher_id, since').eq('config_version', version).eq('is_active', true), 'tde_enrolments read')) || [];
    },

    /** The newest snapshot of an EARLIER tick date (so tonight's re-run starts from the same place). */
    async loadSnapshot(version, teacherId, beforeDate) {
      const rows = await must(table('tde_tick_snapshots').select('tick_date, state').eq('config_version', version).eq('teacher_id', teacherId).lt('tick_date', beforeDate).order('tick_date', { ascending: false }).limit(1), 'tde_tick_snapshots read');
      return rows && rows[0] ? { tick_date: rows[0].tick_date, state: rows[0].state } : null;
    },

    /** The newest snapshot under any OTHER config version (a recalibration carries it over). */
    async loadAnySnapshot(teacherId, notVersion) {
      const rows = await must(table('tde_tick_snapshots').select('config_version, tick_date, state').eq('teacher_id', teacherId).neq('config_version', notVersion).order('tick_date', { ascending: false }).limit(1), 'tde_tick_snapshots read');
      return rows && rows[0] ? { config_version: rows[0].config_version, tick_date: rows[0].tick_date, state: rows[0].state } : null;
    },

    /** The teacher's genuine FICO reports (DC + coach) after `afterIso` and up to `uptoIso`, oldest first. The T2 filter. */
    async fetchReports(teacherId, { afterIso, uptoIso, createdSinceIso }) {
      const reports = [];
      for (let from = 0; ; from += pageSize) {
        let q = table('coaching_sessions')
          .select('id, user_id, framework, observer_user_id, analysis_data, analysis_completed_at, completed_at, created_at, duplicate_of_session_id')
          .eq('user_id', teacherId)
          .in('status', STATUSES)
          .in('framework', FRAMEWORKS)
          .not('analysis_data', 'is', null)
          .is('duplicate_of_session_id', null);
        if (createdSinceIso) q = q.gte('created_at', createdSinceIso);
        const page = (await must(q.order('created_at', { ascending: true }).range(from, from + pageSize - 1), 'coaching_sessions read')) || [];
        for (const row of page) {
          const r = toReport(row);
          if (!r) continue;
          if (afterIso && Date.parse(r.report_at) <= Date.parse(afterIso)) continue;
          if (Date.parse(r.report_at) > Date.parse(uptoIso)) continue;
          reports.push(r);
        }
        if (page.length < pageSize) break;
      }
      return reports.sort((a, b) => (Date.parse(a.report_at) - Date.parse(b.report_at)) || String(a.report_id).localeCompare(String(b.report_id)));
    },

    /** Queue #490: her newest HITL observation (any coach or principal) up to the tick time, or null. The same rows coach-v2 calls a visit. */
    async lastHitl(teacherId, uptoIso) {
      const rows = await must(table('coaching_sessions').select('id, created_at').eq('user_id', teacherId).eq('observation_type', 'leader_observation').not('status', 'in', '(failed,cancelled)').lte('created_at', uptoIso).order('created_at', { ascending: false }).limit(1), 'coaching_sessions read');
      return rows && rows[0] ? { at: new Date(rows[0].created_at).toISOString(), session_id: rows[0].id } : null;
    },

    /** Her one open ledger row of this version, or null. */
    async getOpenVisit(version, teacherId) {
      const rows = await must(table('tde_visit_recommendations').select('*').eq('config_version', version).eq('teacher_id', teacherId).eq('status', 'open').limit(1), 'tde_visit_recommendations read');
      return rows && rows[0] ? rows[0] : null;
    },

    /** Apply visit-ledger.planLedger's plan: close the row a HITL answered, then insert or update the open one. */
    async applyVisitPlan(version, teacherId, plan) {
      if (plan.close) {
        const { id, ...patch } = plan.close;
        await must(table('tde_visit_recommendations').update(patch).eq('id', id), 'tde_visit_recommendations close');
      }
      const w = plan.write;
      if (!w) return;
      if (w.op === 'insert') await must(table('tde_visit_recommendations').insert({ config_version: version, teacher_id: teacherId, ...w.row }), 'tde_visit_recommendations write');
      else await must(table('tde_visit_recommendations').update(w.row).eq('id', w.id), 'tde_visit_recommendations write');
    },

    async saveTeacher(version, teacherId, out) {
      const own = { config_version: version, teacher_id: teacherId };
      await upsert('tde_tick_snapshots', [{ ...own, ...out.snapshot }], 'config_version,teacher_id,tick_date');
      await upsert('tde_engine_events', out.events.map((e) => ({ ...own, ...e, skill_key: e.skill_code || '' })), 'config_version,teacher_id,tick_date,rule_key,skill_key');
      if (out.focus) await upsert('tde_focus', [{ ...own, ...out.focus }], 'config_version,teacher_id');
      await upsert('tde_skill_readings', (out.readings || []).map((r) => ({ ...own, ...r })), 'config_version,session_id,skill_code');
      await upsert('tde_skill_standing', (out.standings || []).map((s) => ({ ...own, ...s })), 'config_version,teacher_id,skill_code');
    },
  };
}

module.exports = { supabaseStore };
