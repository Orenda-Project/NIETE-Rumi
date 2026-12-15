'use strict';
/**
 * The coach's school card lists a GB teacher's trainings as her own Training page does: NIETE (and I-SAPS), no
 * Oxbridge, no Beaconhouse. An ICT teacher on the same card keeps all four. Made-up data only (public repo).
 */
const Card = require('../../dashboard/services/coach-school-card.service');

const SCOPES = [
  ['p-mh', 'niete_middle_high', 'v-niete', [3, 4]], ['p-mh', 'niete_middle_high', 'v-isaps', null],
  ['p-mh', 'niete_middle_high', 'v-bh', null], ['p-mh', 'niete_middle_high', 'v-ox', null],
];
const LEVELS = [['v-niete', 'TALEEMABAD', 3], ['v-isaps', 'ISAPS', 27], ['v-bh', 'BEACONHOUSE', 40], ['v-ox', 'OXBRIDGE', 50]];

function cardQuery(teachers) {
  return async (sql, params) => {
    const tag = (String(sql).match(/\/\* sc:([a-z-]+) \*\//) || [])[1];
    if (tag === 'training-scopes') {
      return { rows: teachers.filter(t => params[0].includes(t.id)).flatMap(t => SCOPES.map(([program_id, program_key, vendor_id, level_ids]) => ({
        user_id: t.id, program_id, program_key, teacher_level: ['MIDDLE', 'HIGH'], vendor_id, level_ids,
        user_source: t.source || null, region_organization: t.org || null,
      }))) };
    }
    if (tag === 'training-levels') {
      return { rows: LEVELS.filter(([v]) => params[0].includes(v)).map(([vendor_id, vendor_key, level_id]) => ({
        vendor_id, vendor_key, vendor_name: vendor_key, unlock_logic: 'all_modules', level_id, order_index: 0, parts: 2,
      })) };
    }
    if (tag === 'training-done') return { rows: [] };
    if (tag === 'training-band-work') return { rows: [] };
    throw new Error(`unexpected read ${tag}`);
  };
}
const keysOf = (map, id) => map.get(id).vendors.map(v => v.vendor_key).sort();

it('GB teachers (moawin organization, or the GB import source) lose Oxbridge and Beaconhouse; ICT keeps all four', async () => {
  const teachers = [
    { id: 'u-gb', org: 'moawin' }, { id: 'u-gb-src', source: 'main_rumi_gb' }, { id: 'u-ict', org: 'niete' }, { id: 'u-none' },
  ];
  const out = await Card.internals.trainingsOf(cardQuery(teachers), teachers.map(t => t.id));
  expect(keysOf(out, 'u-gb')).toEqual(['ISAPS', 'TALEEMABAD']);
  expect(keysOf(out, 'u-gb-src')).toEqual(['ISAPS', 'TALEEMABAD']);
  expect(keysOf(out, 'u-ict')).toEqual(['BEACONHOUSE', 'ISAPS', 'OXBRIDGE', 'TALEEMABAD']);
  expect(keysOf(out, 'u-none')).toEqual(['BEACONHOUSE', 'ISAPS', 'OXBRIDGE', 'TALEEMABAD']);
  expect(out.get('u-gb').levels.map(l => l.id)).toEqual(expect.not.arrayContaining([40, 50]));
});
