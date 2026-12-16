'use strict';
/** The three reads the messages job shares with the tick's store: a setting, the enrolled teachers. Kept here so messages-store.js has no second copy. */
function tickStoreReads(client) {
  const table = (n) => client.from(n);
  return {
    async getSetting(key) {
      const { data, error } = await table('app_settings').select('value').eq('key', key).maybeSingle();
      if (error) throw new Error(`app_settings read failed: ${error.message || 'error'}`);
      return data ? data.value : null;
    },
    async listEnrolled(version) {
      const { data, error } = await table('tde_enrolments').select('teacher_id, since').eq('config_version', version).eq('is_active', true);
      if (error) throw new Error(`tde_enrolments read failed: ${error.message || 'error'}`);
      return data || [];
    },
  };
}
module.exports = { tickStoreReads };
