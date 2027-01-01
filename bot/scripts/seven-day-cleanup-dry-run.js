'use strict';
/**
 * What the seven-day clean-up would remove on this server: counts for each place, nothing is deleted or changed.
 *
 *   node bot/scripts/seven-day-cleanup-dry-run.js [--days 7] [--from 2027-02-01] [--per-run 100]
 *
 * It uses the database and the storage of the environment it runs in. Without --from it counts everything older than the
 * days. --per-run is how many lessons it goes through in full; all of them are counted. There is no way to delete with it:
 * deleting is switched on in app_settings `seven_day_cleanup` (bot/shared/services/seven-day-cleanup/setting.js).
 */
const { parse } = require('../shared/services/seven-day-cleanup/setting');

const KNOWN = { '--days': ['days', Number], '--from': ['from', String], '--per-run': ['per_run', Number] };

function settingFrom(argv) {
  const setting = { mode: 'dry_run' };
  for (let i = 0; i < argv.length; i += 2) {
    const [name, as] = KNOWN[argv[i]] || [];
    if (!name || argv[i + 1] === undefined) throw new Error(`Use: ${Object.keys(KNOWN).map((k) => `[${k} …]`).join(' ')}`);
    setting[name] = as(argv[i + 1]);
  }
  const { wrong } = parse(setting);
  if (wrong) throw new Error(wrong);
  return setting;
}

async function main() {
  const setting = settingFrom(process.argv.slice(2));
  const lines = [];
  const total = await require('../shared/services/seven-day-cleanup').run({ setting }, { event: (name, d) => lines.push([name, d]), log: (...a) => lines.push(a) });
  for (const [name, d] of lines) console.log(name === 'seven_day_cleanup.place' ? `${d.place}: ${JSON.stringify({ ...d, place: undefined, mode: undefined })}` : `${name} ${JSON.stringify(d)}`);
  return total.failed_places.length ? 1 : 0;
}

if (require.main === module) {
  main().then((code) => process.exit(code)).catch((e) => { console.error(e.message); process.exit(2); });
}

module.exports = { settingFrom };
