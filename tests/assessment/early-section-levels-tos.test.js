/**
 * bd-5jmnfj.4.60 / bd-dl0c2y — a G1-2 FDE pattern's section level targets add up to its own table of
 * specifications. G1 Maths summed to Remember 11 / Understand 56 / Apply 33 against a TOS of 20/50/30,
 * so a paper meeting every section exactly still failed checkBlueprint with LEVEL. The TOS wins.
 */
const fs = require('fs');
const path = require('path');
const { TOLERANCE } = require('../../bot/shared/services/assessment/blueprint-check');

const DIR = path.join(__dirname, '../../bot/shared/services/assessment/patterns/early');
const FILES = fs.readdirSync(DIR).filter((f) => /^g\d-.+\.js$/.test(f));

describe.each(FILES)('%s', (file) => {
  const S = require(path.join(DIR, file));
  const targeted = S.sections.filter((s) => s.levels);

  test('each section\'s level targets add up to the marks it carries', () => {
    for (const sec of targeted) {
      const marks = sec.slots.reduce((s, sl) => s + (sl.generate || 0) * (sl.marks_each || 0), 0);
      const levels = Object.values(sec.levels).reduce((a, b) => a + b, 0);
      if (marks) expect({ sec: sec.id, levels }).toEqual({ sec: sec.id, levels: marks });
    }
  });

  test('the sections together sit within tolerance of the TOS', () => {
    const sum = { Remember: 0, Understand: 0, Apply: 0 };
    targeted.forEach((s) => Object.keys(sum).forEach((k) => { sum[k] += s.levels[k] || 0; }));
    const total = Object.values(sum).reduce((a, b) => a + b, 0);
    for (const k of Object.keys(sum)) {
      expect({ level: k, off: Math.abs((100 * sum[k]) / total - S.tos[k]) <= TOLERANCE }).toEqual({ level: k, off: true });
    }
  });
});
