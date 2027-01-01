/**
 * Small groups on the schools analytics: a score average resting on fewer than MIN_TEACHERS different teachers speaks of
 * a person, not of a school (with one teacher observed, the school's average IS that teacher's score). This says which
 * averages an answer leaves out. PURE: teachers counted in, names of rows and regions out.
 *
 * Leaving out only the small ones is not enough. Each figure around them is an average of the same observations and
 * comes with its n, so one school left out alone is what its region's figure minus the other schools comes to. So more
 * goes, the smallest first, until what is left out of every figure is five teachers or more:
 *   a row         fewer than five teachers; then the next smallest row of its region, until its left-out rows have five
 *                 between them.
 *   a region      when all its rows together are still too few; then the smallest region still shown, when the headline
 *                 minus the shown regions would speak of fewer than five.
 *   the headline  only when fewer than five teachers were scored in all.
 *
 * `schoolMeans`: an answer that gives a region TWO figures, the mean of its schools' averages (its card) and the average
 * of all its observations (the headline, once that region is chosen). Set against each other, two figures cancel one
 * left-out row, and rows with the same n cancel together (they weigh the same in both). So the left-out rows must have
 * five teachers without those too, and so must the schools without the "No school" row, which the card leaves out.
 *
 * Judge ALL of a view's rows, whatever region the viewer chose: then every view leaves out the same averages, and no two
 * views can be set against each other. Each score is judged on its own, by the teachers it scored.
 * tests/portal/analytics-small-groups.test.js checks all this by linear algebra on random schools.
 *
 * Not covered: two date ranges set against each other (a day added to the range is that day's observations), or an
 * overall score estimated from its three sections. Those take work and guessing; what a page shows does not give it away.
 */
const MIN_TEACHERS = 5;

const sum = (list, key) => list.reduce((t, x) => t + x[key], 0);
/** Fewest teachers, then fewest observations, then id: every read leaves out the same ones. */
const smallestFirst = (a, b) => a.teachers - b.teachers || a.n - b.n || String(a.id).localeCompare(String(b.id));

/**
 * @param {Array<{ id: string, region: string, school?: boolean, n: number, teachers: number }>} units every row of the
 *   view for ONE score: the observations it was scored on and how many different teachers they were of (a teacher is on
 *   one row only). school: false for a region's "No school" row.
 * @param {{ min?: number, schoolMeans?: boolean }} [opts]
 * @returns {{ rows: Set<string>, regions: Set<string>, headline: boolean }} what to leave out: row ids, region names,
 *   and whether the headline over all regions goes too
 */
function smallGroups(units, { min = MIN_TEACHERS, schoolMeans = false } = {}) {
  const tooFew = (rows) => rows.length > 0 && sum(rows, 'teachers') < min;
  const schoolsOf = (rows) => rows.filter((u) => u.school !== false);
  const scored = units.filter((u) => u.n > 0).sort(smallestFirst);
  const regions = [...new Set(scored.map((u) => u.region))].map((id) => {
    const rows = scored.filter((u) => u.region === id);
    return { id, rows, teachers: sum(rows, 'teachers'), n: sum(rows, 'n') };
  }).sort(smallestFirst);

  const rowsOut = new Set(scored.filter((u) => u.teachers < min));
  const regionsOut = new Set();
  const leftOut = (rows) => rows.filter((u) => rowsOut.has(u));
  /** Would the region's figures, minus the rows shown, speak of fewer than `min` of the teachers left out? */
  const givenAway = (gone) => tooFew(gone) || (schoolMeans && (tooFew(schoolsOf(gone))
    || schoolsOf(gone).some((x) => tooFew(gone.filter((u) => u.school === false || u.n !== x.n)))));

  for (const region of regions) {
    while (!regionsOut.has(region) && givenAway(leftOut(region.rows))) {
      const next = region.rows.find((u) => !rowsOut.has(u));
      if (next) rowsOut.add(next); else regionsOut.add(region);
    }
  }

  const headline = tooFew(scored);
  if (!headline && tooFew([...regionsOut].flatMap((r) => leftOut(r.rows)))) {
    // The smallest region still shown goes too, with a row of its own left out; with none shown, the smallest row.
    const region = regions.find((r) => !regionsOut.has(r));
    if (region) regionsOut.add(region);
    if (!region || !leftOut(region.rows).length) rowsOut.add((region ? region.rows : scored).find((u) => !rowsOut.has(u)));
  }
  const ids = (set) => new Set([...set].map((x) => x.id));
  return { rows: ids(rowsOut), regions: ids(regionsOut), headline };
}

/**
 * Takes one average out of an answer { overview, regions, schools } wherever smallGroups says so: null, its n left as it
 * is (a count, and how the page tells "left out" from "nothing scored").
 *
 * @param {object} answer changed in place
 * @param {string} avg the average's key
 * @param {Array<object>} units every row of the view for that score (see smallGroups)
 * @param {{ min: number, region?: string|null, schoolMeans?: boolean }} opts region: the one the viewer chose, whose
 *   figure is then the headline
 */
function leaveOutSmallGroups(answer, avg, units, { min, region = null, schoolMeans = false }) {
  const gone = smallGroups(units, { min, schoolMeans });
  if (region ? gone.regions.has(region) : gone.headline) answer.overview[avg] = null;
  for (const r of answer.regions) if (gone.regions.has(r.region)) r[avg] = null;
  for (const s of answer.schools) if (gone.rows.has(s.schoolId)) s[avg] = null;
}

module.exports = { MIN_TEACHERS, smallGroups, leaveOutSmallGroups };
