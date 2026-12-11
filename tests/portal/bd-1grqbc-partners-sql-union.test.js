/**
 * bd-1grqbc (queue #421): GET /api/portal/analytics/training-levels answered 500 on NIETE prod from 27 Nov 2026.
 * bd-tsa15l added `l.id AS level_id` to the I-SAPS arm of the partner catalogue read but not to the GBTLA and Beaconhouse
 * arms, so Postgres refused the whole statement ("each UNION query must have the same number of columns", 42601) at
 * parse time and the snapshot never loaded. The service tests feed a fake `query`, so none ever ran this SQL.
 * This test reads the SQL the loader really sends and holds every UNION ALL arm to one column list.
 */
const { loadTrainingLevelRows } = require('../../dashboard/services/training-levels-analytics.service');

/** The SQL text of the partner catalogue read, as loadTrainingLevelRows sends it. */
async function sentPartnersSql() {
  let partners = null;
  await loadTrainingLevelRows(async (sql) => {
    if (/'oxbridge' AS partner/.test(sql)) partners = sql;
    return { rows: [] };
  });
  return partners;
}

/** The output column names of one SELECT arm: the top-level select list up to its FROM (parentheses respected). */
function selectColumns(arm) {
  const body = arm.replace(/--[^\n]*/g, '');
  const start = body.search(/\bSELECT\b/i) + 'SELECT'.length;
  const cols = [];
  let depth = 0;
  let cur = '';
  for (let i = start; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (depth === 0 && /^\s+FROM\b/i.test(body.slice(i, i + 6))) break;
    if (depth === 0 && ch === ',') { cols.push(cur); cur = ''; } else cur += ch;
  }
  cols.push(cur);
  // the name a column goes by: its AS alias, else its last dotted word
  return cols.map((c) => {
    const as = c.match(/\bAS\s+(\w+)\s*$/i);
    return as ? as[1] : (c.trim().match(/(\w+)$/) || [])[1];
  });
}

describe('the partner catalogue read (PARTNERS_SQL)', () => {
  it('is sent, and every UNION ALL arm returns the same columns', async () => {
    const sql = await sentPartnersSql();
    expect(sql).toBeTruthy();
    const arms = sql.replace(/\s+ORDER BY 1, 2\s*$/, '').split(/\bUNION ALL\b/);
    expect(arms).toHaveLength(3);
    const cols = arms.map(selectColumns);
    // Postgres matches arms by position and takes the first arm's names: the three arms must agree in count and names.
    expect(cols[1]).toEqual(cols[0]);
    expect(cols[2]).toEqual(cols[0]);
    expect(cols[0]).toContain('level_id');
  });

});
