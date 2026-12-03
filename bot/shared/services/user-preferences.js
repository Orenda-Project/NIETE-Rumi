/**
 * bd-k8nwp5 — users.preferences, read and written by key.
 *
 * users.preferences is one jsonb shared by many features (observe_teachers, observe_onboarded,
 * coach_training_done, video_clips, observation_framework, ...). A writer that spreads an in-hand
 * `user.preferences` and writes the whole object back erases every key that object does not carry:
 * a row selected without `preferences`, or one loaded before another feature wrote its key.
 * That is how a portal "Preview report" erased coaches' Coach Training progress (26 Nov 2026).
 *
 * So a writer never trusts the object it was handed: it reads the column from the database by id,
 * merges ONLY its own keys, and writes that back (the clip-pref.js / coach-training-progress pattern).
 */

const supabase = require('../config/supabase');

const asObject = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

/** The stored preferences for this user ({} when unset). Throws on a failed read. */
async function readPreferences(userId) {
  const { data, error } = await supabase.from('users').select('preferences').eq('id', userId).maybeSingle();
  if (error) throw error;
  return asObject(data && data.preferences);
}

/**
 * Set `patch`'s keys on the stored preferences, keeping every other key. Returns the merged object.
 * Throws on a failed read or write — and never writes after a failed read, so a read error cannot
 * become an erase.
 */
async function mergePreferences(userId, patch) {
  if (!userId) throw new Error('mergePreferences: no userId');
  const current = await readPreferences(userId);
  const merged = { ...current, ...asObject(patch) };
  const { error } = await supabase.from('users').update({ preferences: merged }).eq('id', userId);
  if (error) throw error;
  return merged;
}

module.exports = { readPreferences, mergePreferences };
