'use strict';
/**
 * q484 — the prompt store: the Digital Coach reads a prompt from the database only when dc_prompt_source says so for the
 * caller, and uses the prompt in code on ANY problem (no row, a wrong sha, a rubric that moved, a failed read).
 */
const { tableDouble } = require('../helpers/table-double');

let mockDb;
jest.mock('../../shared/config/supabase', () => ({ from: (...a) => mockDb.from(...a) }));
jest.mock('../../shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));

const crypto = require('crypto');
const { logToFile } = require('../../shared/utils/logger');
const store = require('../../shared/services/prompts/prompt-store');
const { renderTemplate } = require('../../shared/services/prompts/template');
const fw = require('../../shared/services/coaching/frameworks/fico17-v6-framework');
const sw = require('../../shared/services/coaching/fico-rubric-switch');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const KEY = 'dc.v6.dc11';
const rubric = fw.DC11_PROMPT_VERSION.split('+')[1];
const code = () => fw.dc11Variant().getSystemPrompt();
const ver = (over = {}) => {
  const body = over.body !== undefined ? over.body : code();
  return { id: `v-${over.version || 1}`, key: KEY, version: 1, body, slots: [], sha256: sha(body), code_stamp: fw.DC11_PROMPT_VERSION, rubric_sha8: rubric, note: null, created_by: 'seed', created_at: '2026-12-16T00:00:00Z', ...over };
};
const setting = (value) => ({ key: 'dc_prompt_source', value });

function world({ versions = [ver()], labels = [{ id: 'l1', key: KEY, label: 'production', version: 1, updated_by: 'seed' }], settings = [], fail = {} } = {}) {
  mockDb = tableDouble({ prompt_versions: versions, prompt_labels: labels, app_settings: settings, prompt_label_changes: [], users: [{ id: 'u1', role: 'teacher', region: 'sihala' }] }, { failTables: fail });
  return mockDb;
}
const tableReads = (db) => db.reads.filter((r) => r.table.startsWith('prompt_')).length;

beforeEach(() => { jest.clearAllMocks(); store._resetCache(); sw._resetCache(); });

describe('renderTemplate', () => {
  test('fills {{slots}} in one pass: a value that looks like a slot is not expanded again', () => {
    expect(renderTemplate('a {{x}} b {{y}}', { x: '{{y}}', y: '$& done' })).toBe('a {{y}} b $& done');
  });
  test('a slot with no value throws, so the caller falls back to the code prompt', () => {
    expect(() => renderTemplate('a {{x}} {{z}}', { x: '1' })).toThrow(/z/);
  });
  test('an empty string is a value', () => {
    expect(renderTemplate('[{{x}}]', { x: '' })).toBe('[]');
  });
});

describe('the switch dc_prompt_source', () => {
  test.each([
    [[], 'code'],
    [[setting('production')], 'production'],
    [[setting('candidate')], 'candidate'],
    [[setting('{"*":"production"}')], 'production'],
    [[setting('{"user:u1":"candidate","*":"code"}')], 'candidate'],
    [[setting('{"user:u2":"production"}')], 'code'],
    [[setting('draft')], 'code'], // a label that is not served
    [[setting('nonsense')], 'code'],
  ])('%j → %s', async (settings, want) => {
    world({ settings });
    expect(await store.sourceFor({ userId: 'u1' })).toBe(want);
  });
  test('a failed settings read is code', async () => {
    world({ fail: { app_settings: 'down' } });
    expect(await store.sourceFor({ userId: 'u1' })).toBe('code');
  });
});

describe('applyToScorer: system prompt', () => {
  test('switch OFF (no row): the very same scorer, and no prompt table is read', async () => {
    const db = world();
    const scorer = fw.dc11Variant();
    expect(await store.applyToScorer(scorer, { userId: 'u1' })).toBe(scorer);
    expect(tableReads(db)).toBe(0);
  });

  test('switch on, stored text == code text: the stored text is served, the stamp is unchanged', async () => {
    world({ settings: [setting('production')] });
    const scorer = fw.dc11Variant();
    const out = await store.applyToScorer(scorer, { userId: 'u1' });
    expect(out).not.toBe(scorer);
    expect(out.getSystemPrompt()).toBe(code());
    expect(out.promptVersion).toBe(fw.DC11_PROMPT_VERSION);
    expect(out.promptSource).toMatchObject({ key: KEY, version: 1, label: 'production', sha256: sha(code()) });
    expect(logToFile).toHaveBeenCalledWith(expect.stringContaining('prompt-store: serving'), expect.objectContaining({ key: KEY, version: 1, sha8: sha(code()).slice(0, 8), sameAsCode: true }));
  });

  test('stored text differs: its words are served and it stamps db:<key>@v<N> on the score', async () => {
    const edited = `${code()}\nExtra line.`;
    world({ settings: [setting('production')], versions: [ver(), ver({ version: 2, body: edited })], labels: [{ id: 'l1', key: KEY, label: 'production', version: 2, updated_by: 'Hataf' }] });
    const out = await store.applyToScorer(fw.dc11Variant(), { userId: 'u1' });
    expect(out.getSystemPrompt()).toBe(edited);
    expect(out.promptVersion).toBe(`db:${KEY}@v2`);
    const scored = out.computeScores({ levels: Object.fromEntries(['C1', 'C2', 'C4', 'C6', 'C8', 'D1', 'D5', 'F1', 'F2', 'F3', 'F4'].map((c) => [c, { result: 3 }])) }, false);
    expect(scored.prompt_version).toBe(`db:${KEY}@v2`);
  });

  test('candidate serves the candidate label, never production', async () => {
    const edited = `${code()}\ncandidate`;
    world({ settings: [setting('candidate')], versions: [ver(), ver({ version: 2, body: edited })], labels: [
      { id: 'l1', key: KEY, label: 'production', version: 1, updated_by: 'seed' },
      { id: 'l2', key: KEY, label: 'candidate', version: 2, updated_by: 'Hataf' }] });
    expect((await store.applyToScorer(fw.dc11Variant(), { userId: 'u1' })).getSystemPrompt()).toBe(edited);
  });

  test.each([
    ['no label on that source', { labels: [] }],
    ['the label points at a missing version', { versions: [] }],
    ['a body that does not match its sha', { versions: [ver({ sha256: sha('other') })] }],
    ['a rubric that is not the code\'s', { versions: [ver({ rubric_sha8: 'deadbeef' })] }],
    ['a failed read, nothing read before', { fail: { prompt_labels: 'down' } }],
  ])('uses the code prompt on %s', async (_n, over) => {
    world({ settings: [setting('production')], ...over });
    const scorer = fw.dc11Variant();
    const out = await store.applyToScorer(scorer, { userId: 'u1' });
    expect(out.getSystemPrompt()).toBe(code());
    expect(out.promptSource).toBeUndefined();
  });

  test('a refused row is logged as a warning, naming the reason', async () => {
    world({ settings: [setting('production')], versions: [ver({ rubric_sha8: 'deadbeef' })] });
    await store.applyToScorer(fw.dc11Variant(), { userId: 'u1' });
    expect(logToFile).toHaveBeenCalledWith(expect.stringContaining('prompt-store: refused'), expect.objectContaining({ key: KEY, reason: 'rubric_changed' }), 'warn');
  });

  test('rollback: moving the label back serves the old version at the next read', async () => {
    const edited = `${code()}\nnew`;
    const db = world({ settings: [setting('production')], versions: [ver(), ver({ version: 2, body: edited })], labels: [{ id: 'l1', key: KEY, label: 'production', version: 2, updated_by: 'Hataf' }] });
    expect((await store.applyToScorer(fw.dc11Variant(), { userId: 'u1' })).getSystemPrompt()).toBe(edited);
    db.tables.prompt_labels[0].version = 1;
    store._resetCache();
    expect((await store.applyToScorer(fw.dc11Variant(), { userId: 'u1' })).getSystemPrompt()).toBe(code());
  });

  test('a read that fails after a good one keeps serving the last good version', async () => {
    const edited = `${code()}\nnew`;
    const db = world({ settings: [setting('production')], versions: [ver(), ver({ version: 2, body: edited })], labels: [{ id: 'l1', key: KEY, label: 'production', version: 2, updated_by: 'Hataf' }] });
    expect((await store.applyToScorer(fw.dc11Variant(), { userId: 'u1' }, 0)).getSystemPrompt()).toBe(edited);
    mockDb = tableDouble(db.tables, { failTables: { prompt_labels: 'down' } });
    expect((await store.applyToScorer(fw.dc11Variant(), { userId: 'u1' })).getSystemPrompt()).toBe(edited);
  });
});

describe('applyToScorer: the per-lesson user prompt', () => {
  test('a stored user template is used by the full and the 11-only scorer, retry note and 11-only sentence kept', async () => {
    const tpl = 'LESSON>>{{context}}{{transcript}}{{gaps}}<<\nScore Part 1 and report Part 2 for this lesson. Return only the JSON.';
    world({ settings: [setting('production')], versions: [ver(), ver({ key: 'dc.v6.user', body: tpl, slots: ['context', 'transcript', 'gaps'], rubric_sha8: null, code_stamp: null })],
      labels: [{ id: 'l1', key: KEY, label: 'production', version: 1, updated_by: 's' }, { id: 'l2', key: 'dc.v6.user', label: 'production', version: 1, updated_by: 's' }] });
    const out = await store.applyToScorer(fw.dc11Variant(), { userId: 'u1' });
    expect(out.buildAnalysisPrompt('T', { grade: '4', retry: true })).toBe(`LESSON>>Grade: 4\n\nT<<\nScore each indicator for this lesson. Return only the JSON.\n\n${fw.RETRY_NOTE}`);
    expect(out.promptVersion).toBe(`${fw.DC11_PROMPT_VERSION}+db:dc.v6.user@v1`);
  });
});

describe('resolveTemplate (the focused report, the voice note, the debrief)', () => {
  test('OFF: null. ON with a valid row: the body, its version and sha. Bad row: null', async () => {
    const body = 'T {{transcript}}';
    world({ versions: [ver({ key: 'dc.focus_report', body, rubric_sha8: null })], labels: [{ id: 'l', key: 'dc.focus_report', label: 'production', version: 1, updated_by: 's' }] });
    expect(await store.resolveTemplate('dc.focus_report', { userId: 'u1' })).toBeNull();
    world({ settings: [setting('production')], versions: [ver({ key: 'dc.focus_report', body, rubric_sha8: null })], labels: [{ id: 'l', key: 'dc.focus_report', label: 'production', version: 1, updated_by: 's' }] });
    store._resetCache(); sw._resetCache();
    expect(await store.resolveTemplate('dc.focus_report', { userId: 'u1' })).toMatchObject({ body, version: 1, sha256: sha(body), label: 'production' });
    world({ settings: [setting('production')], versions: [ver({ key: 'dc.focus_report', body, sha256: sha('x'), rubric_sha8: null })], labels: [{ id: 'l', key: 'dc.focus_report', label: 'production', version: 1, updated_by: 's' }] });
    store._resetCache(); sw._resetCache();
    expect(await store.resolveTemplate('dc.focus_report', { userId: 'u1' })).toBeNull();
  });
});

describe('writing versions and labels', () => {
  test('insertVersion numbers the next version and stores the sha; setLabel records who', async () => {
    const db = world({ versions: [], labels: [] });
    const v1 = await store.insertVersion({ key: KEY, body: 'one', createdBy: 'seed', codeStamp: 's', rubricSha8: 'r' });
    const v2 = await store.insertVersion({ key: KEY, body: 'two', createdBy: 'Hataf', note: 'try' });
    expect([v1.version, v2.version]).toEqual([1, 2]);
    expect(db.tables.prompt_versions[1]).toMatchObject({ key: KEY, version: 2, sha256: sha('two'), created_by: 'Hataf', note: 'try' });
    await store.setLabel({ key: KEY, label: 'draft', version: 2, updatedBy: 'Hataf' });
    expect(db.tables.prompt_labels).toEqual([expect.objectContaining({ key: KEY, label: 'draft', version: 2, updated_by: 'Hataf' })]);
  });
  test('no author, an unknown label, or "production" without a named person is refused', async () => {
    world({ versions: [ver()], labels: [] });
    await expect(store.insertVersion({ key: KEY, body: 'x', createdBy: '' })).rejects.toThrow(/created_by/);
    await expect(store.setLabel({ key: KEY, label: 'staging', version: 1, updatedBy: 'x' })).rejects.toThrow(/label/);
    await expect(store.setLabel({ key: KEY, label: 'production', version: 1, updatedBy: 'agent' })).rejects.toThrow(/person/);
  });
  test('history reads the trigger-written rows', async () => {
    const db = world();
    db.tables.prompt_label_changes.push({ id: 'h1', key: KEY, label: 'production', from_version: null, to_version: 1, action: 'set', changed_by: 'seed', changed_at: '2026-12-16T00:00:00Z' });
    expect(await store.history(KEY)).toEqual([expect.objectContaining({ to_version: 1, changed_by: 'seed' })]);
  });
});
