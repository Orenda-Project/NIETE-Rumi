'use strict';
/**
 * bd-wpqqk8 — scripts/carry-lp-asset-sources.js: a re-printed lesson version gets a quiz source
 * only on proof (its render input, or its page words), never just because an older one exists.
 */
const S = require('../../scripts/carry-lp-asset-sources');

const plan = (fact) => ({
  meta: { topic: 'Plants need water' },
  goal: 'Children explain why plants need water and sunlight to grow',
  iDo: { keyFact: fact, worked: { problem: 'Two pots, one watered', work: ['the dry pot wilts'], answer: 'water helps it grow' } },
  youDo: { problems: [{ prompt: 'Draw a plant with roots stem leaves and flower' }] },
  wrap: { keyFacts: ['Roots take in water from the soil'] },
});
const OLD = plan('Roots carry water up the stem to the leaves');
const PAGE_SAME = 'Plants need water. Children explain why plants need water and sunlight to grow. Roots carry water up the stem to the leaves. Two pots, one watered; the dry pot wilts; water helps it grow. Draw a plant with roots stem leaves and flower. Roots take in water from the soil.';

const asset = (o) => ({ id: `a-${o.lesson_id}-${o.version_stamp}`, content_hash: `h${o.version_stamp}`, r2_key: `k/${o.lesson_id}/${o.version_stamp}.pdf`, source_sha1: null, created_at: '2026-01-01', is_current: false, ...o });

function deps({ assets, sources, page = PAGE_SAME, apply = false, builds = null, decisions = null, verifiedFor = null }) {
  const written = [];
  const scripts = new Map(sources.map((s) => [s.asset_id, s.slide_script]));
  return {
    written,
    d: {
      apply, builds, decisions, verifiedFor,
      readAssets: async () => assets,
      readSources: async () => sources.map(({ slide_script, ...k }) => k),
      readScript: async (id) => scripts.get(id),
      pageText: async () => page,
      upsertSource: async (row) => { written.push(row); },
    },
  };
}

const old1 = asset({ lesson_id: 'grade_4_general_science_ch1_seg1', version_stamp: 'v8a', created_at: '2026-08-01' });
const cur1 = asset({ lesson_id: 'grade_4_general_science_ch1_seg1', version_stamp: 'reprint', created_at: '2026-11-27', is_current: true, source_sha1: 'sha-built' });
const src1 = { asset_id: old1.id, lesson_id: old1.lesson_id, version_stamp: 'v8a', content_hash: old1.content_hash, verified: 'backfill:link', source_url: 'https://x/_slide_script.json', slide_script: OLD };

describe('candidates', () => {
  test('only current, non-assessment versions with no exact source; newest sourced older version picked', () => {
    const older2 = asset({ lesson_id: old1.lesson_id, version_stamp: 'v8b', created_at: '2026-09-01' });
    const sourced = { ...src1, asset_id: older2.id, version_stamp: 'v8b', content_hash: older2.content_hash };
    const test995 = asset({ lesson_id: 'grade_4_general_science_ch1_seg995', version_stamp: 'x', is_current: true });
    const fine = asset({ lesson_id: 'grade_4_math_ch1_seg1', version_stamp: 'ok', is_current: true });
    const fineSrc = { asset_id: fine.id, lesson_id: fine.lesson_id, version_stamp: 'ok', content_hash: fine.content_hash };
    const c = S.candidates([old1, older2, cur1, test995, fine], [src1, sourced, fineSrc]);
    expect(c).toHaveLength(1);
    expect(c[0].current.id).toBe(cur1.id);
    expect(c[0].older.version_stamp).toBe('v8b');
  });
});

describe('run', () => {
  test('dry run: the page says the same plan -> would carry, writes nothing', async () => {
    const { d, written } = deps({ assets: [old1, cur1], sources: [src1] });
    const [r] = await S.run(d);
    expect(r).toMatchObject({ decision: 'carry', outcome: 'would_write', proof: 'page_words', verified: S.VERIFIED.PAGE });
    expect(written).toEqual([]);
  });

  test('apply: the older script is bound to the CURRENT version triple, provenance named', async () => {
    const { d, written } = deps({ assets: [old1, cur1], sources: [src1], apply: true });
    await S.run(d);
    expect(written).toEqual([{
      asset_id: cur1.id, lesson_id: cur1.lesson_id, version_stamp: 'reprint', content_hash: cur1.content_hash,
      slide_script: OLD, source_url: src1.source_url, verified: 'carry:page_words',
    }]);
  });

  test('a page whose plan changed is never carried', async () => {
    const page = PAGE_SAME.replace('Roots carry water up the stem to the leaves', 'Leaves make food from sunlight air and chlorophyll');
    const { d, written } = deps({ assets: [old1, cur1], sources: [src1], page, apply: true });
    const [r] = await S.run(d);
    expect(r.decision).toBe('mismatch');
    expect(r.missing).toEqual(expect.arrayContaining(['carry']));
    expect(written).toEqual([]);
  });

  test('build input equal to the older script -> carried on that proof, no page read', async () => {
    const { d, written } = deps({ assets: [old1, cur1], sources: [src1], page: '', apply: true,
      builds: new Map([[`${cur1.lesson_id}|sha-built`, JSON.parse(JSON.stringify(OLD))]]) });
    const [r] = await S.run(d);
    expect(r).toMatchObject({ decision: 'carry', proof: 'build_input', outcome: 'written' });
    expect(written[0]).toMatchObject({ verified: 'carry:build_input', slide_script: OLD, source_url: src1.source_url });
  });

  test('field order does not matter (the database stores jsonb with its own key order)', async () => {
    const reordered = JSON.parse(JSON.stringify({ wrap: OLD.wrap, youDo: OLD.youDo, iDo: { worked: OLD.iDo.worked, keyFact: OLD.iDo.keyFact }, goal: OLD.goal, meta: OLD.meta }));
    const { d } = deps({ assets: [old1, cur1], sources: [src1], builds: new Map([[`${cur1.lesson_id}|sha-built`, reordered]]) });
    const [r] = await S.run(d);
    expect(r).toMatchObject({ decision: 'carry', verified: 'carry:build_input' });
  });

  test('build input that differs (a content fix) -> the fixed input becomes the source', async () => {
    const fixed = plan('Roots take water from the soil; the stem carries it to the leaves');
    const { d, written } = deps({ assets: [old1, cur1], sources: [src1], apply: true,
      builds: new Map([[`${cur1.lesson_id}|sha-built`, fixed]]) });
    const [r] = await S.run(d);
    expect(r.decision).toBe('reprint');
    expect(written[0]).toMatchObject({ verified: 'reprint:build_input', slide_script: fixed, source_url: null, asset_id: cur1.id });
  });

  test('a build input for a different render of that day is not proof', async () => {
    const { d } = deps({ assets: [old1, cur1], sources: [src1], page: '',
      builds: new Map([[`${cur1.lesson_id}|some-other-sha`, OLD]]) });
    const [r] = await S.run(d);
    expect(r.decision).toBe('no_page_text');
  });

  test('no older source and no build input -> skipped, named', async () => {
    const lone = asset({ lesson_id: 'grade_2_math_ch1_seg1', version_stamp: 'r', is_current: true });
    const { d } = deps({ assets: [lone], sources: [] });
    const [r] = await S.run(d);
    expect(r).toMatchObject({ decision: 'no_older_source', outcome: 'skipped' });
  });

  test('--decisions from another site apply only to the identical pair, with that site\'s provenance', async () => {
    const pair = `${cur1.lesson_id}|reprint|${cur1.content_hash}>${old1.lesson_id}|v8a|${old1.content_hash}`;
    const { d, written } = deps({ assets: [old1, cur1], sources: [src1], apply: true,
      decisions: new Map([[pair, 'carry']]), verifiedFor: new Map([[pair, 'carry:page_words']]) });
    const [r] = await S.run(d);
    expect(r.pair).toBe(pair);
    expect(written).toHaveLength(1);
    const other = deps({ assets: [old1, cur1], sources: [src1], apply: true, decisions: new Map([['x>y', 'carry']]) });
    const [r2] = await S.run(other.d);
    expect(r2.decision).toBe('no_decision');
    expect(other.written).toEqual([]);
  });

  test('a read error is reported on the day, never written', async () => {
    const { d, written } = deps({ assets: [old1, cur1], sources: [src1], apply: true });
    d.pageText = async () => { throw new Error('NoSuchKey'); };
    const [r] = await S.run(d);
    expect(r).toMatchObject({ outcome: 'error', error: 'NoSuchKey' });
    expect(written).toEqual([]);
  });
});

describe('parseArgs', () => {
  test('reads every flag', () => {
    expect(S.parseArgs(['--expect-ref', 'abc', '--out', 'o.json', '--apply', '--limit', '5', '--build-inputs', 'b.jsonl', '--decisions', 'd.json']))
      .toEqual({ expectRef: 'abc', out: 'o.json', apply: true, limit: 5, buildInputs: 'b.jsonl', decisions: 'd.json' });
  });
});
