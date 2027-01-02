'use strict';
/**
 * One night of the clean-up: what the setting lets it do, in which order, what it says, and when it runs at all.
 */
const { run, tick } = require('../../bot/shared/services/seven-day-cleanup');
const { world, lesson, filesOfLesson, uuid, url, ago, DAY, NOW } = require('./world');

const ON = { mode: 'on', from: '2027-02-01' };
const night = (setting, over = {}) => {
  const files = { ...filesOfLesson(1), [`audio/${uuid(900)}/1.ogg`]: NOW - 9 * DAY, [`classroom_audio/${uuid(900)}/2027-03/portal_lost.ogg`]: NOW - 9 * DAY, 'lesson_plans/x.pdf': 1 };
  const w = world({ files, ...over, tables: {
    app_settings: setting === undefined ? [] : [{ key: 'seven_day_cleanup', value: setting }],
    coaching_sessions: [lesson(1), lesson(2, { created_at: ago(3), completed_at: ago(3) })],
    audio_sessions: [{ id: uuid(11), created_at: ago(9), audio_url: `audio/${uuid(900)}/1.ogg`, transcript: 'Salam' }],
    conversations: [{ id: uuid(21), created_at: ago(9), content: 'How do I teach fractions?' }], ...over.tables } });
  w.deps.challenge = () => ({ isKeptKey: () => true, childVoiceBucket: () => 'voices', forgetAudioKey: async () => true });
  return w;
};
const errors = (w) => w.logs.filter((l) => l[2] === 'error').map((l) => l[0]);
const place = (w, name) => w.events.filter(([e, d]) => e === 'seven_day_cleanup.place' && d.place === name).map(([, d]) => d)[0];
const untouched = (w) => { expect(w.deleted).toEqual([]); expect(w.cleared).toEqual([]); expect(w.t('conversations')[0].content).toMatch(/fractions/); };

describe('off', () => {
  test.each([[undefined], [false], ['off'], [{ mode: 'off' }]])('%j: it reads its setting and nothing else, and says nothing', async (setting) => {
    const w = night(setting);
    expect(await run({ now: NOW }, w.deps)).toEqual({ mode: 'off' });
    expect(w.db.reads.map((r) => r.table)).toEqual(['app_settings']);
    expect(w.logs.concat(w.events)).toEqual([]);
    untouched(w);
  });
  test.each([[true], ['on'], [{ mode: 'on' }], [{ mode: 'on', from: '2027-02-01', days: 1 }]])('%j is not a setting: off, with an error line', async (setting) => {
    const w = night(setting);
    expect(await run({ now: NOW }, w.deps)).toEqual({ mode: 'off' });
    expect(errors(w)).toHaveLength(1);
    untouched(w);
  });
  test('a setting that cannot be read is off, with an error line', async () => {
    const w = night(ON, { failTables: { app_settings: 'timeout' } });
    expect(await run({ now: NOW }, w.deps)).toEqual({ mode: 'off' });
    expect(errors(w)).toHaveLength(1);
    untouched(w);
  });
});

describe('a dry run', () => {
  test('counts every place, changes nothing, and works before the database change is there', async () => {
    const w = night({ mode: 'dry_run' }, { noFunction: true });
    expect(await run({ now: NOW }, w.deps)).toMatchObject({ mode: 'dry_run', failed_places: [] });
    expect(place(w, 'lessons')).toMatchObject({ mode: 'dry_run', due: 1, cleaned: 1, files: 4 });
    expect(place(w, 'audio_sessions')).toMatchObject({ due: 1, files: 1 });
    expect(place(w, 'conversations')).toMatchObject({ due: 1 });
    expect(place(w, 'files_without_a_row')).toMatchObject({ due: 1 });
    untouched(w);
  });
});

describe('on', () => {
  test('lessons, then the other places, and last the recordings no lesson knows; the rest of the bucket stays', async () => {
    const w = night(ON);
    expect(await run({ now: NOW }, w.deps)).toMatchObject({ mode: 'on', failed_places: [] });
    expect([...w.have.keys()]).toEqual(['lesson_plans/x.pdf']);
    expect(w.t('coaching_sessions').map((r) => r.transcript_text === null)).toEqual([true, false]);
    expect(w.t('conversations')[0].content).toBe('');
    expect(w.deleted[w.deleted.length - 1]).toMatch(/portal_lost/);
    const places = w.events.filter(([e]) => e === 'seven_day_cleanup.place').map(([, d]) => d.place);
    expect(places[0]).toBe('lessons');
    expect(places[places.length - 1]).toBe('files_without_a_row');
    expect(w.events[w.events.length - 1][0]).toBe('seven_day_cleanup.run');
  });
  test('without the database change it refuses, before anything is deleted', async () => {
    const w = night(ON, { noFunction: true });
    expect(await run({ now: NOW }, w.deps)).toMatchObject({ mode: 'on', refused: true });
    expect(errors(w)).toHaveLength(1);
    untouched(w);
  });
  test('what was there before the start day stays; the day starts at midnight in Pakistan', async () => {
    const midnight = Date.parse('2027-01-31T19:00:00Z');
    const at = (n, t) => ({ id: uuid(n), created_at: new Date(t).toISOString(), content: 'x' });
    const w = night(ON, { tables: { conversations: [at(1, midnight - 1000), at(2, midnight)] } });
    await run({ now: NOW }, w.deps);
    expect(w.t('conversations').map((r) => r.content)).toEqual(['x', '']);
  });
  test('a place that fails does not stop the others, and the night says which one failed', async () => {
    const w = night(ON, { failTables: { audio_sessions: 'timeout' } });
    expect(await run({ now: NOW }, w.deps)).toMatchObject({ failed_places: ['audio_sessions'] });
    expect(w.t('conversations')[0].content).toBe('');
    expect(errors(w)).toHaveLength(1);
  });
  test('a recording a held lesson links to stays, also when the link was saved under another address', async () => {
    const key = `classroom_audio/${uuid(900)}/2027-03/portal_held.ogg`;
    const w = night(ON, { files: { [key]: NOW - 9 * DAY }, tables: { coaching_sessions: [lesson(1, { audio_url: `https://old.example/b/${key}?sig=1` })],
      report_disputes: [{ id: 'd', coaching_session_id: uuid(1), deleted_at: null, created_at: ago(8) }], audio_sessions: [] } });
    await run({ now: NOW }, w.deps);
    expect([...w.have.keys()]).toEqual([key]);
  });
  test('the talk after a visit, sent in the app, stays as long as its visit waits, and goes with it', async () => {
    const talk = (n) => `classroom_audio/${uuid(900)}/2027-03/portal_talk${n}.m4a`;
    const visit = (n, over) => lesson(n, { observation_type: 'leader_observation', observer_user_id: uuid(900), ...over, analysis_data: { observer_debrief: { audio_r2_key: talk(n) } } });
    const w = night(ON, { files: { [talk(1)]: NOW - 9 * DAY, [talk(2)]: NOW - 9 * DAY, [talk(3)]: NOW - 9 * DAY }, tables: { audio_sessions: [], coaching_sessions: [
      visit(1, { status: 'observer_review_complete', completed_at: null }), // the coach can still try this talk again
      visit(2), visit(3, { created_at: '2027-01-31T10:00:00Z', completed_at: '2027-01-31T10:00:00Z' })] } }); // the third is from before the clean-up started
    await run({ now: NOW }, w.deps);
    expect([...w.have.keys()]).toEqual([talk(1), talk(3)]);
  });
  test('when a lesson\'s links cannot be read, no recording is taken for lost', async () => {
    const w = night(ON, { failTables: { coaching_sessions: 'timeout' } });
    expect(await run({ now: NOW }, w.deps)).toMatchObject({ failed_places: ['lessons', 'files_without_a_row'] });
    expect([...w.have.keys()]).toContain(`classroom_audio/${uuid(900)}/2027-03/portal_lost.ogg`);
  });
  test('it says counts and ids only', async () => {
    const w = night(ON, { refuse: [`audio/${uuid(900)}/1.ogg`] });
    await run({ now: NOW }, w.deps);
    expect(JSON.stringify([w.logs, w.events])).not.toMatch(/Salam|fractions|adjective|https?:|\.ogg/);
  });
  test('at shutdown it stops before the next place', async () => {
    const w = night(ON); let asked = 0;
    expect(await run({ now: NOW, stop: () => { asked += 1; return asked > 2; } }, w.deps)).toMatchObject({ stopped: true });
    expect(w.t('conversations')[0].content).toMatch(/fractions/);
  });
  test('by hand it can only count', async () => {
    const w = night(undefined);
    expect(await run({ now: NOW, setting: { mode: 'dry_run' } }, w.deps)).toMatchObject({ mode: 'dry_run' });
    await expect(run({ now: NOW, setting: ON }, w.deps)).rejects.toThrow(/by hand/);
    untouched(w);
  });
});

describe('when it runs', () => {
  const clock = (pkt, day = 11) => Date.parse(`2027-03-${day}T${pkt}:00+05:00`);
  const claims = () => { const have = new Set(); return { asked: have, setNX: async (k) => { if (have.has(k)) return false; have.add(k); return true; } }; };
  test('from 1 to 5 at night in Pakistan, once, whichever worker asks', async () => {
    const redis = claims(); const w = night(ON);
    expect(await tick({ now: clock('00:59') }, { ...w.deps, redis })).toBeNull();
    expect(await tick({ now: clock('05:00') }, { ...w.deps, redis })).toBeNull();
    expect(await tick({ now: clock('01:04') }, { ...w.deps, redis })).toMatchObject({ mode: 'on' });
    expect(await tick({ now: clock('02:04') }, { ...w.deps, redis })).toBeNull();
    expect([...redis.asked]).toEqual(['seven_day_cleanup:2027-03-11']);
  });
  test('while it is off it takes no day, so switching it on at night works the same night', async () => {
    const redis = claims(); const w = night(undefined);
    expect(await tick({ now: clock('01:04', 12) }, { ...w.deps, redis })).toEqual({ mode: 'off' });
    w.t('app_settings').push({ key: 'seven_day_cleanup', value: { mode: 'dry_run' } });
    expect(await tick({ now: clock('02:04', 12) }, { ...w.deps, redis })).toMatchObject({ mode: 'dry_run' });
  });
});
