'use strict';
/**
 * messages-store.js — the Supabase side of the TDE teacher messages (queue #492). One method per read or write the service needs, so the
 * service is tested against messages-memory-store.js with the same surface.
 *
 *   reads:  app_settings (tde_messages, tde_live), tde_engine_rules (messages.*), tde_skills, tde_enrolments, tde_engine_events,
 *           users (the one teacher, at send time), coaching_sessions + teacher_training_progress + tde_tick_snapshots (one teacher's week),
 *           teacher_nudges (through its own store module)
 *   writes: tde_teacher_messages only (the ledger: planned -> sending -> sent | skipped | failed | expired)
 * Every read that fails THROWS: a count shown as 0 because it could not be read would tell a teacher something false.
 */
const { tickStoreReads } = require('./tick-reads');
const { FRAMEWORKS, STATUSES } = require('../tick-reports');

const TABLE = 'tde_teacher_messages';
const EVENT_TYPES = ['focus_set', 'focus_switched', 'focus_cleared', 'skill_rested'];
const MAX_SESSIONS = 100;

async function must(q, what) {
  const { data, error } = await q;
  if (error) throw new Error(`${what} failed: ${error.message || 'error'}`);
  return data;
}

function supabaseMessagesStore(client = require('../../../config/supabase')) {
  const table = (n) => client.from(n);
  const base = tickStoreReads(client);

  return {
    ...base,

    async listRules(version) {
      return (await must(table('tde_engine_rules').select('rule_key, rule_value').eq('config_version', version).like('rule_key', 'messages.%'), 'tde_engine_rules read')) || [];
    },

    async listSkills(version) {
      return (await must(table('tde_skills').select('code, name_en, name_ur').eq('config_version', version), 'tde_skills read')) || [];
    },

    async recentEvents(version, { sinceDate, includeDry }) {
      let q = table('tde_engine_events').select('teacher_id, event_type, skill_code, tick_date, payload, dry_run')
        .eq('config_version', version).gte('tick_date', sinceDate).in('event_type', EVENT_TYPES);
      if (!includeDry) q = q.eq('dry_run', false);
      return (await must(q.order('tick_date', { ascending: true }).limit(5000), 'tde_engine_events read')) || [];
    },

    /** The teacher the message is addressed to, read at send time (the language may have changed). */
    async readTeacher(id) {
      const { data, error } = await table('users').select('id, name, phone_number, preferred_language').eq('id', id).is('deleted_at', null).maybeSingle();
      if (error) throw new Error(`users read failed: ${error.message || 'error'}`);
      return data || null;
    },

    /** One teacher's week: genuine reports, training modules finished, the tick snapshots at the end of the week and a week before. */
    async readWeek(version, id, { fromIso, toIso, weekStart }) {
      const sessions = await must(table('coaching_sessions').select('id, observer_user_id')
        .eq('user_id', id).in('status', STATUSES).in('framework', FRAMEWORKS).not('analysis_data', 'is', null).is('duplicate_of_session_id', null)
        .gte('created_at', fromIso).lt('created_at', toIso).limit(MAX_SESSIONS), 'coaching_sessions read');
      const training = await must(table('teacher_training_progress').select('module_id').eq('user_id', id).gte('completed_at', fromIso).lt('completed_at', toIso).limit(500), 'teacher_training_progress read');
      const snap = async (upto) => {
        let q = table('tde_tick_snapshots').select('skill_code, standings').eq('config_version', version).eq('teacher_id', id);
        if (upto) q = q.lte('tick_date', upto);
        const rows = await must(q.order('tick_date', { ascending: false }).limit(1), 'tde_tick_snapshots read');
        return rows && rows[0] ? { skill_code: rows[0].skill_code, standings: rows[0].standings } : null;
      };
      return { sessions: sessions || [], trainingDone: (training || []).length, now: await snap(null), then: await snap(weekStart) };
    },

    /** The teacher's teacher_nudges rows from a PKT date (the ask cap reads these). Through the nudge store: nothing else touches that table. */
    async nudgeRows(id, fromDate) {
      return require('../../nudges/teacher-nudges.store').rowsFor(id, { fromDate });
    },

    async ledgerInsert(row) {
      const made = await must(table(TABLE).upsert(row, { onConflict: 'config_version,teacher_id,message_kind,message_key', ignoreDuplicates: true }).select(), `${TABLE} write`);
      return { created: !!(made && made.length), row: made && made[0] ? made[0] : null };
    },

    async ledgerOpen(version) {
      return (await must(table(TABLE).select('*').eq('config_version', version).eq('status', 'planned').is('deleted_at', null).order('created_at', { ascending: true }).limit(500), `${TABLE} read`)) || [];
    },

    /** planned -> sending, once: the conditional UPDATE is the claim (two workers each get only the rows their own UPDATE won). */
    async ledgerClaim(id) {
      const won = await must(table(TABLE).update({ status: 'sending' }).eq('id', id).eq('status', 'planned').select('id'), `${TABLE} claim`);
      return !!(won && won.length);
    },

    async ledgerMark(id, status, patch = {}) {
      await must(table(TABLE).update({ ...patch, status }).eq('id', id), `${TABLE} update`);
      return true;
    },

    async ledgerSentSince(version, id, fromDate) {
      return (await must(table(TABLE).select('sent_date').eq('config_version', version).eq('teacher_id', id).eq('status', 'sent').is('deleted_at', null).gte('sent_date', fromDate), `${TABLE} read`)) || [];
    },
  };
}

module.exports = { supabaseMessagesStore, TABLE, EVENT_TYPES };
