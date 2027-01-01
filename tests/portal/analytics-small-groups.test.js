/**
 * Small groups on the schools analytics: a score average that rests on fewer than five different teachers is left out of
 * the answer (opts.minTeachers; the rule is dashboard/lib/small-groups.js). With one teacher observed at a school, the
 * school's average IS that teacher's score.
 *
 * Everything here goes through the two real summarisers, rows in and answer out. The last block checks the harder half on
 * random data: from every view one account can open (all regions, and each region chosen), no left-out average can be
 * worked out for a group of fewer than five teachers. Its checker is linear algebra over the numbers the answers show; it
 * shares nothing with the rule.
 */
const Schools = require('../../dashboard/services/schools-analytics.service');
const Observations = require('../../dashboard/services/observations-analytics.service');

const REGIONS = Schools.REGION_BUCKETS;
const HUMAN = 'leader_observation';
const MIN = 5;
/** A "school" of this name holds teachers with no counted school: the region's "No school" row. */
const NONE = 'none';

/** n teachers with one score each: of(3, 60) → [[60], [60], [60]]. */
const of = (n, score) => Array.from({ length: n }, () => [score]);

/** Rows as the loaders hand them over, from { region: { school: [[one teacher's scores], …] } }; a null score is "not scored". */
function rowsOf(tree, type = HUMAN) {
  const schools = [];
  const teachers = [];
  const sessions = [];
  const primary = new Map();
  for (const [region, bySchool] of Object.entries(tree)) {
    for (const [name, people] of Object.entries(bySchool)) {
      const id = name === NONE ? null : `${region}/${name}`;
      if (id) schools.push({ id, name, emis: String(schools.length + 1), region, is_active: true, is_probable_test: false });
      for (const scores of people) {
        const user = `teacher-${teachers.length + 1}`;
        teachers.push({ user_id: user, school_id: id });
        primary.set(user, region);
        for (const s of scores) {
          const sections = s !== null && typeof s === 'object' ? s : { b: s, c: s, d: s };
          sessions.push({ school_id: id, user_id: user, is_test: false, observation_type: type, pct: sections.c, sections });
        }
      }
    }
  }
  const lists = { fdeSchoolEmis: null, primary, midHigh: new Map(), missing: { schools: true, teachers: false, coaches: true } };
  return { rows: { schools, teachers, sessions }, lists };
}

/** One score of one answer, as a viewer reads it: the headline, each region's card, each school's row. */
const figures = (out, avg, n) => ({
  headline: out.overview[avg],
  cards: Object.fromEntries(out.regions.filter((r) => r[n] > 0).map((r) => [r.region, r[avg]])),
  rows: Object.fromEntries(out.schools.filter((s) => s[n] > 0).map((s) => [s.name || NONE, s[avg]])),
});

/** The two answers that carry score averages. A region's card pools its observations on one, and is the mean of its schools' averages on the other. */
const PAGES = {
  schools: {
    answer: (tree, opts = {}) => { const { rows, lists } = rowsOf(tree); return Schools.summarizeSchoolsAnalytics(rows, { lists, minTeachers: MIN, ...opts }); },
    avg: 'avgHitl', n: 'hitlN', schoolMeans: false,
  },
  observations: {
    answer: (tree, opts = {}) => { const { rows, lists } = rowsOf(tree); return Observations.summarizeObservationsAnalytics(rows, { lists, minTeachers: MIN, ...opts }).human; },
    avg: 'sectionC', n: 'sectionCN', schoolMeans: true,
  },
};
const view = (page, tree, opts) => figures(PAGES[page].answer(tree, opts), PAGES[page].avg, PAGES[page].n);

describe.each(Object.keys(PAGES))('the rule, on /analytics/%s', (page) => {
  const { answer, avg, n } = PAGES[page];

  it('an average needs five different teachers: with four it is left out, with five it is shown', () => {
    const out = view(page, { Nilore: { a: of(4, 60), b: of(4, 64), c: of(5, 70), d: of(6, 80) } });
    expect(out.rows).toEqual({ a: null, b: null, c: 70, d: 80 });
    expect(out.headline).toBe(69.8);
    expect(out.cards).toEqual({ Nilore: page === 'schools' ? 69.8 : 68.5 });
  });

  it('teachers count, not observations: one teacher seen twelve times is still one teacher', () => {
    const often = [Array(12).fill(55)];
    const out = view(page, { Nilore: { a: often, b: often, c: often, d: often, e: often, f: of(5, 70) } });
    expect(out.rows).toEqual({ a: null, b: null, c: null, d: null, e: null, f: 70 });
  });

  it('a teacher observed but not scored is not one of the five', () => {
    const fourOfSix = [...of(4, 60), ...of(2, null)];
    expect(view(page, { Nilore: { a: fourOfSix, b: fourOfSix, c: of(5, 70) } }).rows).toEqual({ a: null, b: null, c: 70 });
  });

  it('every count stays as it was: only averages are left out', () => {
    const tree = { Nilore: { a: of(1, 41), b: of(6, 70), [NONE]: of(2, 50) }, Tarnol: { c: of(9, 80) } };
    const counts = (o) => JSON.parse(JSON.stringify(o, (k, v) => (/^(avg|section[BCD]$)/.test(k) ? undefined : v)));
    const on = answer(tree);
    expect(counts(on)).toEqual(counts(answer(tree, { minTeachers: null })));
    expect(on.schools.find((s) => s.name === 'a')).toMatchObject({ [avg]: null, [n]: 1 });
  });

  it('with no minimum given, every average is there, as before', () => {
    const tree = { Nilore: { a: of(1, 41), b: of(6, 70) } };
    for (const minTeachers of [null, undefined]) expect(view(page, tree, { minTeachers }).rows).toEqual({ a: 41, b: 70 });
  });

  it('fewer than five teachers in all: no average anywhere, never a 0', () => {
    const out = answer({ Nilore: { a: of(2, 41) }, Tarnol: { b: of(2, 70) } });
    expect(figures(out, avg, n)).toEqual({ headline: null, cards: { Nilore: null, Tarnol: null }, rows: { a: null, b: null } });
    expect(out.overview[n]).toBe(4);
  });

  it('a region of fewer than five is left out, and so is the next smallest, or the headline would give it away', () => {
    const out = view(page, {
      Nilore: { a: of(1, 41), b: of(3, 70) },
      Sihala: { c: of(7, 60), d: of(8, 62) },
      Tarnol: { e: of(20, 75), f: of(9, 66) },
    });
    expect(out.cards).toMatchObject({ Nilore: null, Sihala: null });
    expect(out.cards.Tarnol).not.toBeNull();
    // Sihala's own schools would add up to the card left out, so the smaller of them goes too.
    expect(out.rows).toEqual({ a: null, b: null, c: null, d: 62, e: 75, f: 66 });
    expect(out.headline).toBe(67.9);
  });

  it('choosing a region changes nothing that is left out: same rows, same cards, its headline goes with its card', () => {
    const tree = {
      Nilore: { a: of(1, 41), b: of(3, 70) }, Sihala: { c: of(7, 60), d: of(8, 62) },
      Tarnol: { e: of(20, 75), f: of(2, 66), g: of(9, 50) }, 'B.K': { h: of(3, 44), [NONE]: of(4, 47) },
    };
    const all = view(page, tree);
    for (const region of ['Nilore', 'Sihala', 'Tarnol', 'B.K']) {
      const one = answer(tree, { region });
      const seen = figures(one, avg, n);
      expect(seen.cards).toEqual(all.cards);
      expect(one.schools.filter((s) => s.name).map((s) => [s.name, s[avg]])).toEqual(
        answer(tree).schools.filter((s) => s.region === region && s.name).map((s) => [s.name, s[avg]]),
      );
      expect([region, seen.headline === null]).toEqual([region, all.cards[region] === null]);
    }
  });
});

describe('one small school beside bigger ones: its region must not give it away', () => {
  const tree = { Nilore: { a: of(1, 41), b: of(6, 70), c: of(9, 80), d: of(12, 75) }, Tarnol: { e: of(30, 60) } };

  it('/analytics/schools: the next smallest school is left out with it, and the region stays', () => {
    const out = view('schools', tree);
    expect(out.rows).toEqual({ a: null, b: null, c: 80, d: 75, e: 60 });
    expect(out.cards).toEqual({ Nilore: 74.3, Tarnol: 60 });
  });

  it('/analytics/observations: a region has two figures there (its card, and the headline once chosen), so a third goes too', () => {
    const out = view('observations', tree);
    expect(out.rows).toEqual({ a: null, b: null, c: null, d: 75, e: 60 });
    expect(out.cards).toEqual({ Nilore: 66.5, Tarnol: 60 });
  });

  it('/analytics/observations: two schools only, and the two figures would give both away: the region goes', () => {
    const out = view('observations', { Nilore: { a: of(3, 41), b: of(4, 70) }, Tarnol: { e: of(30, 60) } });
    expect(out.cards.Nilore).toBeNull();
    expect(out.rows).toMatchObject({ a: null, b: null });
  });

  it('/analytics/observations: a card leaves the "No school" row out, so that row cannot cover for a school', () => {
    const withNone = { Nilore: { a: of(3, 41), b: of(8, 70), [NONE]: of(3, 90) }, Tarnol: { e: of(30, 60) } };
    expect(view('schools', withNone).rows).toEqual({ a: null, b: 70, [NONE]: null, e: 60 });
    expect(view('observations', withNone).rows).toEqual({ a: null, b: null, [NONE]: null, e: 60 });
  });
});

describe('each score is judged on its own', () => {
  it('Digital Coach and human observations, by the teachers each one scored', () => {
    const ai = rowsOf({ Nilore: { a: of(6, 62), b: of(6, 66) } }, null);
    const people = rowsOf({ Nilore: { a: of(2, 80), b: of(4, 84) } });
    const rows = { schools: ai.rows.schools, sessions: [...ai.rows.sessions, ...people.rows.sessions] };
    const out = Schools.summarizeSchoolsAnalytics(rows, { minTeachers: MIN });
    expect(out.schools.map((s) => [s.name, s.avgFico, s.avgHitl])).toEqual([['a', 62, null], ['b', 66, null]]);
    const obs = Observations.summarizeObservationsAnalytics(rows, { minTeachers: MIN });
    expect(obs.dc.schools.map((s) => s.sectionC)).toEqual([62, 66]);
    expect(obs.human.schools.map((s) => s.sectionC)).toEqual([null, null]);
  });

  it('a section scored for fewer teachers goes alone (LP Fidelity needs a lesson plan)', () => {
    const people = [...Array(3).fill([{ b: 50, c: 60, d: 70 }]), ...Array(4).fill([{ b: null, c: 60, d: 70 }])];
    const { rows } = rowsOf({ Nilore: { a: people, b: people } });
    const out = Observations.summarizeObservationsAnalytics(rows, { minTeachers: MIN }).human.schools;
    expect(out.map((s) => [s.sectionB, s.sectionBN, s.sectionC, s.sectionD])).toEqual([[null, 3, 60, 70], [null, 3, 60, 70]]);
  });
});

// ── nothing left out can be worked back ──────────────────────────────────────

/** The rank of a small matrix of whole numbers. */
function rank(matrix) {
  const m = matrix.map((r) => [...r]);
  let k = 0;
  for (let c = 0; c < (m[0] || []).length && k < m.length; c += 1) {
    let p = k;
    for (let i = k + 1; i < m.length; i += 1) if (Math.abs(m[i][c]) > Math.abs(m[p][c])) p = i;
    if (Math.abs(m[p][c]) > 1e-9) {
      [m[k], m[p]] = [m[p], m[k]];
      for (let i = k + 1; i < m.length; i += 1) {
        const f = m[i][c] / m[k][c];
        for (let j = c; j < m[i].length; j += 1) m[i][j] -= f * m[k][j];
      }
      k += 1;
    }
  }
  return k;
}

/**
 * The first group of fewer than five teachers whose scores the shown figures give away, or null. `gone` are the rows left
 * out ({ n, teachers }); each equation is a shown figure, as its weight on every one of them. Some mix of the figures speaks
 * of a group alone exactly when dropping the group's columns lowers the rank.
 */
function givenAway(gone, equations) {
  const full = rank(equations);
  const look = (from, group, people) => {
    for (let i = from; i < gone.length; i += 1) {
      const total = people + gone[i].teachers;
      if (total < MIN) {
        const next = [...group, i];
        if (rank(equations.map((e) => e.filter((_, j) => !next.includes(j)))) < full) return next.map((j) => gone[j]);
        const deeper = look(i + 1, next, total);
        if (deeper) return deeper;
      }
    }
    return null;
  };
  return look(0, [], 0);
}

/** What every view of one tree shows, turned into the checker's two inputs. */
function readBack(page, tree) {
  const { answer, avg, n, schoolMeans } = PAGES[page];
  const all = answer(tree);
  const people = (s) => tree[s.region][s.noSchool ? NONE : s.name].filter((scores) => scores.some((x) => x !== null)).length;
  const gone = all.schools.filter((s) => s[n] > 0 && s[avg] === null)
    .map((s) => ({ row: s.schoolId, region: s.region, school: !s.noSchool, n: s[n], teachers: people(s) }));
  const equations = [];
  const figure = (shown, weight) => { if (shown !== null) equations.push(gone.map(weight)); };
  figure(all.overview[avg], (g) => g.n);
  for (const { region, [avg]: card } of all.regions) {
    figure(card, (g) => (g.region !== region || (schoolMeans && !g.school) ? 0 : schoolMeans ? 1 : g.n));
    figure(answer(tree, { region }).overview[avg], (g) => (g.region === region ? g.n : 0));
  }
  return { all, gone, equations };
}

/** A repeatable random number in [0, 1). */
function seeded(seed) {
  let s = seed;
  return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
}

/** One to three regions of up to six small schools, some with a "No school" row, some teachers seen more than once. */
function randomTree(next) {
  const upTo = (k) => Math.floor(next() * (k + 1));
  const people = () => Array.from({ length: 1 + upTo(next() < 0.5 ? 2 : 8) }, () => Array.from({ length: 1 + upTo(2) }, () => 30 + upTo(60)));
  const tree = {};
  for (const region of REGIONS.slice(0, 1 + upTo(2))) {
    tree[region] = Object.fromEntries(Array.from({ length: upTo(6) }, (_, i) => [`s${i}`, people()]));
    if (next() < 0.4) tree[region][NONE] = people();
  }
  return tree;
}

describe('nothing left out can be worked back for fewer than five teachers', () => {
  it('the checker sees it when only the small school is left out', () => {
    const gone = [{ n: 1, teachers: 1 }];
    expect(givenAway(gone, [[1]])).toEqual(gone);
    // A second row covers it against one figure, and not against two that weigh the rows differently.
    const two = [{ n: 1, teachers: 1 }, { n: 6, teachers: 6 }];
    expect(givenAway(two, [[1, 6]])).toBeNull();
    expect(givenAway(two, [[1, 6], [1, 1]])).toEqual([two[0]]);
  });

  it.each(Object.keys(PAGES))('400 random trees on /analytics/%s, over every view', (page) => {
    const { avg, n } = PAGES[page];
    let leftOut = 0;
    for (let seed = 1; seed <= 400; seed += 1) {
      const tree = randomTree(seeded(seed));
      const { all, gone, equations } = readBack(page, tree);
      leftOut += gone.length;
      expect([seed, givenAway(gone, equations)]).toEqual([seed, null]);
      const scored = Object.values(tree).flatMap((r) => Object.values(r)).flat().length;
      // The headline is the one number everybody needs: it stays whenever five teachers were scored.
      expect([seed, all.overview[avg] === null]).toEqual([seed, scored < MIN]);
      for (const s of all.schools) if (s[avg] !== null) expect(s[n]).toBeGreaterThanOrEqual(MIN);
    }
    expect(leftOut).toBeGreaterThan(400);
  });
});
