'use strict';
/**
 * tde-visit-notice-store.js — the Supabase side of the dark WhatsApp notice (queue #490). One method per read or write
 * tde-visit-notice.service.js needs; the service is tested against an in-memory fake with this surface.
 *   reads:  app_settings, tde_visit_recommendations (open rows never messaged), users + leader_schools (the coaches of the teacher's school)
 *   writes: tde_visit_recommendations.notified_at, only after Meta accepted a message
 */
async function must(q, what) {
  const { data, error } = await q;
  if (error) throw new Error(`${what} failed: ${error.message || 'error'}`);
  return data;
}

function supabaseNoticeStore(client = require('../../config/supabase')) {
  const table = (name) => client.from(name);
  return {
    async getSetting(key) {
      const { data, error } = await table('app_settings').select('value').eq('key', key).maybeSingle();
      if (error) throw new Error(`app_settings read failed: ${error.message || 'error'}`);
      return data ? data.value : null;
    },

    async listUnnoticed(version, limit) {
      return (await must(table('tde_visit_recommendations').select('id, teacher_id, primary_reason, due_on').eq('config_version', version).eq('status', 'open').is('notified_at', null).order('created_at', { ascending: true }).limit(limit), 'tde_visit_recommendations read')) || [];
    },

    /** The coaches who hold this teacher's school (a principal is not messaged: the in-app list is hers). */
    async coachesOf(teacherId) {
      const { data: me } = await table('users').select('school_id').eq('id', teacherId).maybeSingle();
      if (!me || !me.school_id) return [];
      const held = (await must(table('leader_schools').select('leader_user_id').eq('school_id', me.school_id), 'leader_schools read')) || [];
      const ids = [...new Set(held.map((h) => h.leader_user_id).filter(Boolean))];
      if (!ids.length) return [];
      const coaches = (await must(table('users').select('id, name, phone_number, preferred_language').in('id', ids).eq('role', 'coach'), 'users read')) || [];
      return coaches.map((c) => ({ id: c.id, name: c.name || null, phone: c.phone_number || null, language: c.preferred_language || null }));
    },

    async teacherName(teacherId) {
      const { data } = await table('users').select('name').eq('id', teacherId).maybeSingle();
      return data ? data.name || null : null;
    },

    async markNotified(id, atIso) {
      await must(table('tde_visit_recommendations').update({ notified_at: atIso }).eq('id', id), 'tde_visit_recommendations write');
    },
  };
}

module.exports = { supabaseNoticeStore };
