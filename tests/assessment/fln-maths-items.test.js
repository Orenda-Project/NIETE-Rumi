/**
 * bd-zf49au.7 — maths red-team (finding 83) and Urdu pedagogy re-read (finding 84).
 * One item = one skill: no two-skill items, no above-book-level division,
 * and the rounding item sits under place value, not decimals.
 */
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '../../bot/shared/data/fln-placement');
const sets = (sub, re) =>
  fs.readdirSync(path.join(DIR, sub)).filter((f) => re.test(f))
    .flatMap((f) => JSON.parse(fs.readFileSync(path.join(DIR, sub, f), 'utf8')).sets || []);
const maths = sets('ma', /^g\d\.json$/);
const items = (s) => Object.entries(s.examJson.unseen).flatMap(([domain, skills]) =>
  Object.entries(skills).flatMap(([skill, qs]) => qs.map((q) => ({ domain, skill, ...q }))));

describe('FLN maths items, one skill each (finding 83)', () => {
  test('there are ten maths sets', () => expect(maths).toHaveLength(10));

  test('g5 rounding item sits under place value, not decimals', () => {
    for (const s of maths.filter((x) => x.grade === 5)) {
      const it = items(s).find((q) => q.skill === 'round_to_100');
      expect(it.domain).toBe('place_value');
      expect(it.item_no).toBe(1);
    }
  });

  test('no question also asks for simplest form', () => {
    for (const s of maths) for (const q of items(s)) {
      expect(q.question).not.toMatch(/simplest form|سب سے چھوٹی شکل/);
      expect(q.skill).not.toMatch(/_simplest$/);
    }
  });

  test('division word problem stays at book level (3-digit by 2-digit)', () => {
    for (const s of maths) for (const q of items(s)) expect(q.skill).not.toBe('div_4d_2d_remainder_word');
    for (const s of maths.filter((x) => x.grade === 5)) {
      const it = items(s).find((q) => q.item_no === 8);
      expect(it.skill).toBe('div_3d_2d_remainder_word');
      expect(it.answer).toMatch(/28|۲۸/);
    }
  });

  test('the finished red-team note is gone; only calibration stays open', () => {
    for (const s of maths) {
      const open = s.review.open.join('\n');
      expect(open).not.toMatch(/No pedagogy red-team pass/);
      expect(open).not.toMatch(/item quality, materials, teacher script/);
      expect(open).toMatch(/cut-offs/);
    }
  });
});

describe('Urdu G3 and G4-5 pedagogy re-read (finding 84)', () => {
  test('no Urdu set still carries the finding 84 note', () => {
    for (const s of [...sets('ur', /^g3\.json$/), ...sets('ur', /^g4-5\.json$/)]) {
      expect(s.review.open.join('\n')).not.toMatch(/finding 84/);
    }
  });
});
