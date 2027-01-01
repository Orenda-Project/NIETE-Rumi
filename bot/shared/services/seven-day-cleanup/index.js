'use strict';
/**
 * The seven-day clean-up: recordings, photos, the text of lessons and chats go once they are older than the set days;
 * scores, advice, times and counts stay. Runs at night on the worker (bot/workers/seven-day-cleanup-schedule.js).
 *
 * OFF until app_settings `seven_day_cleanup` says otherwise (setting.js). Before "on", on that server: the database change
 * V1.10.23 (without it the job refuses), a bucket no other app uses, and a dry run on the real data.
 *
 * Order: lessons; the other places; children's readings; chats; and last the recordings no lesson knows, when every
 * lesson has let go of its own. A place that fails is logged and the others go on. Running it twice is safe.
 * It logs counts and ids: seven_day_cleanup.place for each place, seven_day_cleanup.run for the night.
 */
const { KEY, parse } = require('./setting');
const { dueLessons, cleanLessons } = require('./lessons');
const { PLACES, TEXTS, cleanPlace, cleanTexts, cleanReadings } = require('./places');
const { filesOf } = require('./files');
const { readAll, clear } = require('./db');
const { pktDate, pktHour } = require('../nudges/pkt-time');

const DAY = 86400000;
const NIGHT = { from: 1, until: 5 }; // hours in Pakistan
const TEXTS_PER_LESSON = 20; // chats are many and small
const CLAIM_S = 2 * 24 * 60 * 60;
const SENDERS = 10; // people per query: one coach can have hundreds of visits

// Loaded only when the caller did not hand one in, so a test never opens the real database.
const DEFAULTS = {
  supabase: () => require('../../config/supabase'),
  r2: () => require('../../storage/r2'),
  redis: () => require('../cache/railway-redis.service'),
  log: () => require('../../utils/logger').logToFile,
  event: () => require('../../utils/structured-logger').logEvent,
  challenge: () => () => require('../quiz/web-quiz-challenge'),
};
const need = (given, ...names) => Object.fromEntries(names.map((n) => [n, given[n] || DEFAULTS[n]()]));

async function readSetting({ supabase, log }) {
  const { data, error } = await supabase.from('app_settings').select('value').eq('key', KEY).maybeSingle();
  if (error) { log('Seven-day clean-up: its setting could not be read, nothing is done', { error: error.message }, 'error'); return { mode: 'off' }; }
  const { wrong, ...setting } = parse(data && data.value);
  if (wrong) log('Seven-day clean-up: its setting is wrong, nothing is done', { wrong }, 'error');
  return setting;
}

const folderAndName = (link) => decodeURIComponent((/classroom_audio\/[^?]+/.exec(link) || [''])[0]);

/** Recordings a lesson still links to. By the part after the storage's address: an old link may carry another one. */
async function heldRecordings(from, supabase) {
  const rows = await readAll((a, b) => {
    const q = supabase.from('coaching_sessions').select('id,audio_url').not('audio_url', 'is', null);
    return (from == null ? q : q.gte('created_at', new Date(from).toISOString())).order('id').range(a, b);
  }, 'recordings of lessons');
  return new Set(rows.map((r) => folderAndName(r.audio_url)));
}

/**
 * Talks after a visit that a visit still links to, among these recordings. Only the visit's report data holds the link,
 * and opening that for every visit takes too long, so it is asked for the coaches who sent them. Without `from`: the visit
 * can be from before it while its talk is not.
 */
async function heldTalks(keys, supabase) {
  const senders = [...new Set(keys.map((k) => k.split('/')[1]))]; const held = new Set();
  for (let i = 0; i < senders.length; i += SENDERS) {
    const rows = await readAll((a, b) => supabase.from('coaching_sessions').select('id,talk:analysis_data->observer_debrief->>audio_r2_key')
      .eq('observation_type', 'leader_observation').in('observer_user_id', senders.slice(i, i + SENDERS)).order('id').range(a, b), 'recordings of talks');
    rows.forEach((r) => held.add(folderAndName(r.talk)));
  }
  return held;
}

async function filesWithoutARow({ from, until, limit, stop, dry }, { supabase, r2 }) {
  const files = filesOf(r2);
  const ourUsers = new Set((await readAll((a, b) => supabase.from('users').select('id').order('id').range(a, b), 'users')).map((u) => u.id));
  const unknown = await files.withoutARow({ ourUsers, from: from == null ? 0 : from, until, held: await heldRecordings(from, supabase) });
  const talks = await heldTalks(unknown, supabase);
  const keys = unknown.filter((k) => !talks.has(k));
  if (dry) return { due: keys.length };
  const out = { cleaned: 0, failed: 0 };
  for (const key of keys.slice(0, limit)) {
    if (stop()) return { ...out, stopped: true };
    if (await files.remove([key])) out.cleaned += 1; else out.failed += 1;
  }
  return keys.length > limit ? { ...out, more: true } : out;
}

/**
 * One night. Returns { mode:'off' }, { mode, refused:true } or the night's totals.
 * `setting`: only for a dry run by hand (bot/scripts/seven-day-cleanup-dry-run.js); deleting is switched on in
 * app_settings and nowhere else.
 */
async function run({ now = Date.now(), stop = () => false, setting: byHand = null } = {}, given = {}) {
  const d = need(given, 'supabase', 'r2', 'log', 'event', 'challenge');
  if (byHand && parse(byHand).mode !== 'dry_run') throw new Error('seven-day clean-up: by hand it only counts ({"mode":"dry_run"})');
  const { mode, days, perRun, from: start } = byHand ? parse(byHand) : await readSetting(d);
  if (mode === 'off') return { mode };
  const dry = mode === 'dry_run';
  if (!dry) {
    try { await clear(d.supabase, 'coaching_sessions', [], {}); } catch (e) {
      d.log('Seven-day clean-up: refused, the database change V1.10.23 is missing on this server', { error: e.message }, 'error');
      return { mode, refused: true };
    }
  }
  const span = { from: start ? Date.parse(`${start}T00:00:00+05:00`) : null, until: now - days * DAY, now, limit: perRun, stop, dry };
  const steps = [
    ['lessons', async () => { const { lessons, ...list } = await dueLessons({ ...span, days }, d); return { ...list, ...await cleanLessons(lessons, span, d) }; }],
    ...PLACES.map((p) => [p.table, () => cleanPlace(p, span, d)]),
    ['children_readings', () => cleanReadings(span, d)],
    ...TEXTS.map((p) => [p.table, () => cleanTexts(p, { ...span, limit: perRun * TEXTS_PER_LESSON }, d)]),
    ['files_without_a_row', () => filesWithoutARow(span, d)],
  ];
  const total = { mode, days, from: start, cleaned: 0, failed: 0, files: 0, failed_places: [] };
  for (const [place, step] of steps) {
    if (stop()) { total.stopped = true; break; }
    try {
      const got = await step();
      d.event('seven_day_cleanup.place', { place, mode, ...got });
      for (const k of ['cleaned', 'failed', 'files']) total[k] += got[k] || 0;
    } catch (e) {
      total.failed_places.push(place);
      d.log('Seven-day clean-up: a place failed, tried again next time', { place, error: e.message }, 'error');
    }
  }
  d.event('seven_day_cleanup.run', total);
  return total;
}

const claimed = new Set();

/** Asked every hour: runs between 1 and 5 at night in Pakistan, once a day over all workers. Null when it is not time. */
async function tick({ now = Date.now(), stop } = {}, given = {}) {
  const hour = pktHour(now); const day = pktDate(now);
  if (hour < NIGHT.from || hour >= NIGHT.until || claimed.has(day)) return null;
  const d = { ...given, ...need(given, 'supabase', 'log', 'redis') };
  if ((await readSetting(d)).mode === 'off') return { mode: 'off' };
  claimed.add(day); // setNX says yes when Redis is down: then each worker runs it once, which is safe
  if (!(await d.redis.setNX(`${KEY}:${day}`, String(now), CLAIM_S))) return null;
  return run({ now, stop }, given);
}

module.exports = { run, tick };
