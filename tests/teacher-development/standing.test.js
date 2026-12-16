'use strict';
// bd-epxj54.3 — standing maths (readings -> standing -> band), per CONTRACT.md rules 2-4. Red first.
const standing = require('../../bot/shared/services/teacher-development/standing');
const { cfg, rep, LOW, MID, HIGH, deepFreeze } = require('./helpers');

const C = standing.prepareConfig(deepFreeze(JSON.parse(JSON.stringify(cfg))));

describe('readingsForReport', () => {
  test('one reading per skill: mean of the mapped indicators the report scored', () => {
    const r = standing.readingsForReport(C, rep(0, { E: LOW }));
    const byS = Object.fromEntries(r.map((x) => [x.skill_code, x]));
    expect(byS.E).toMatchObject({ mean_level: 1, n_indicators: 4 }); // C4 C5 C6 D4
    expect(byS.A).toMatchObject({ mean_level: 4, n_indicators: 2 }); // F1 F2
  });

  test('a skill no indicator feeds has no reading (F and G under v6), never 0', () => {
    const codes = standing.readingsForReport(C, rep(0)).map((x) => x.skill_code);
    expect(codes).not.toContain('F');
    expect(codes).not.toContain('G');
  });

  test('null (N/A) indicators are dropped, not counted as 0', () => {
    const r = standing.readingsForReport(C, rep(0, { E: HIGH }, { levels: { C4: null, C5: null } }));
    const e = r.find((x) => x.skill_code === 'E');
    expect(e).toMatchObject({ mean_level: 4, n_indicators: 2 });
  });

  test('a skill whose every indicator is null gets no reading', () => {
    const r = standing.readingsForReport(C, rep(0, {}, { levels: { F1: null, F2: null } }));
    expect(r.map((x) => x.skill_code)).not.toContain('A');
  });

  test('rubric decides the map: the legacy rubric feeds F (v6 does not)', () => {
    const r = standing.readingsForReport(C, rep(0, {}, { rubric: 'fico_legacy', levels: { B6: LOW, D7: LOW } }));
    expect(r.find((x) => x.skill_code === 'F')).toMatchObject({ mean_level: 1, n_indicators: 2, rubric: 'fico_legacy' });
  });

  test('means are stored at two decimals, half up', () => {
    const r = standing.readingsForReport(C, rep(0, {}, { levels: { C4: 1, C5: 1, C6: 2, D4: null } }));
    expect(r.find((x) => x.skill_code === 'E').mean_level).toBe(1.33);
  });
});

describe('round2 matches T2 (standing.py: Decimal(repr(x)), half up)', () => {
  test.each([[2.675, 2.68], [1.005, 1.01], [2.5949999999999998, 2.59], [3.1, 3.1], [1.3333333333, 1.33], [2.595, 2.6]])('%p -> %p', (x, want) => {
    expect(standing.round2(x)).toBe(want);
  });
  test('null stays null', () => expect(standing.round2(null)).toBeNull());
});

describe('levelFor (bands come from config)', () => {
  test.each([
    [1.99, 1], [2, 2], [2.5, 2], [3, 2], [3.01, 3], [4, 3], [1, 1],
  ])('avg %p -> band %p', (avg, level) => {
    expect(standing.levelFor(C.bands, avg)).toBe(level);
  });
  test('null average -> null', () => expect(standing.levelFor(C.bands, null)).toBeNull());
});

describe('standingFor / computeStandings', () => {
  const reports = (n, skills) => Array.from({ length: n }, (_, i) => rep(i * 2, skills));

  test('averages the last 5 readings, newest by date; confidence = n/5', () => {
    const rs = [...reports(3, { E: LOW }), rep(20, { E: HIGH }), rep(22, { E: HIGH }), rep(24, { E: HIGH }), rep(26, { E: HIGH })];
    const st = standing.computeStandings(C, rs).find((s) => s.skill_code === 'E');
    expect(st).toMatchObject({ n_reports: 5, confidence: 1, n_v6: 5, avg_level: 3.4, level: 3 });
  });

  test('two reports -> confidence 0.4', () => {
    const st = standing.computeStandings(C, reports(2, { E: LOW })).find((s) => s.skill_code === 'E');
    expect(st).toMatchObject({ n_reports: 2, confidence: 0.4, level: 1 });
  });

  test('a skill with no reading: avg and level null, n_reports 0 ("no data")', () => {
    const st = standing.computeStandings(C, reports(3, {})).find((s) => s.skill_code === 'G');
    expect(st).toMatchObject({ avg_level: null, level: null, n_reports: 0, confidence: 0 });
  });

  test('rows come back in rank order (E first)', () => {
    const codes = standing.computeStandings(C, reports(1, {})).map((s) => s.skill_code);
    expect(codes).toEqual(['E', 'A', 'B', 'C', 'D', 'F', 'G']);
  });

  test('source weights apply: hitl weight 3 pulls the average toward the coach', () => {
    const c2 = JSON.parse(JSON.stringify(cfg));
    c2.source_weights.find((w) => w.source === 'hitl').weight = 3;
    const rs = [rep(0, { E: HIGH }), rep(1, { E: LOW }, { source: 'hitl' })];
    const st = standing.computeStandings(standing.prepareConfig(c2), rs).find((s) => s.skill_code === 'E');
    expect(st.avg_level).toBe(1.75); // (4*1 + 1*3) / 4
  });

  test('a source that is not counted (training) never enters', () => {
    const rs = [rep(0, { E: LOW }, { source: 'training' })];
    const st = standing.computeStandings(C, rs).find((s) => s.skill_code === 'E');
    expect(st.n_reports).toBe(0);
  });

  test('n_v6 counts the v6 readings in the window', () => {
    const rs = [rep(0, { B: MID }, { rubric: 'fico_legacy' }), rep(1, { B: MID }), rep(2, { B: MID })];
    const st = standing.computeStandings(C, rs).find((s) => s.skill_code === 'B');
    expect(st).toMatchObject({ n_reports: 3, n_v6: 2 });
  });
});
