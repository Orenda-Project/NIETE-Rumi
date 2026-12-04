/**
 * bd-k8nwp5 — saving the observe roster must never erase the coach's other preferences.
 *
 * Production, 26 Nov 2026: a NIETE coach marked all 10 Coach Training modules done (14 Nov), then
 * pressed "Preview report" on a portal observation. previewReport hands the roster the row
 * loadCoach read — `id, phone_number, role, name, preferred_language, region`, no `preferences` —
 * and the roster wrote `{ ...(user.preferences || {}), observe_teachers }`, i.e. `{ observe_teachers }`
 * alone. coach_training_done and observe_onboarded were gone; her page read 0 of 10.
 *
 * The roster now reads preferences from the database by id and writes back only its own key, so
 * whatever object a caller hands it (a full WhatsApp user, a portal coach row, a stale copy) the other
 * keys survive, and a roster the coach edited is not rebuilt from history.
 *
 * Real: observe-roster, observe-command's markOnboarded, the preferences helper. Mocked: the database
 * (in-memory), the logger, WhatsApp and the observe state/debrief services.
 */
const { createFakeSupabase } = require('../observe2/helpers/fake-supabase');

let mockDb;
jest.mock('../../bot/shared/config/supabase', () => ({ from: (t) => mockDb.from(t) }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));
// observe-command.handler's senders (markOnboarded touches none of them).
jest.mock('../../bot/shared/services/whatsapp.service', () => ({ sendMessage: jest.fn() }));
jest.mock('../../bot/shared/services/observe/observe-state.service', () => ({}));
jest.mock('../../bot/shared/services/observe/observe-debrief.service', () => ({}));

const Roster = require('../../bot/shared/services/observe/observe-roster');

const COACH_ID = 'coach-1';
const DONE = { praise: '2026-11-14T06:22:22.061Z', evidence: '2026-11-14T08:03:00.645Z' };
const EDITED_ROSTER = [{ name: 'Samina', phone: '923000000001' }];

/** What portal-observe's loadCoach returns: no preferences column. */
const portalCoach = () => ({ id: COACH_ID, phone_number: '923000000009', role: 'coach', name: 'Coach', preferred_language: 'en', region: 'ICT' });

const stored = () => mockDb.__tables.users.find((u) => u.id === COACH_ID).preferences;

beforeEach(() => {
  mockDb = createFakeSupabase({
    users: [{
      id: COACH_ID,
      preferences: { coach_training_done: DONE, observe_onboarded: true, video_clips: { stopped: true }, observe_teachers: EDITED_ROSTER },
    }],
    coaching_sessions: [{
      id: 's-old', observer_user_id: COACH_ID, observation_type: 'leader_observation', created_at: '2026-10-01T00:00:00Z',
      analysis_data: { teacher_delivery: { teacher_name: 'From history', teacher_phone: '923000000002' } },
    }],
  });
});

describe('a roster save from a caller without preferences (the portal Preview report path)', () => {
  test('upsertTeacher keeps coach_training_done, observe_onboarded and every other key', async () => {
    await Roster.upsertTeacher(portalCoach(), { name: 'Sonia', phone: '923000000003' });
    const prefs = stored();
    expect(prefs.coach_training_done).toEqual(DONE);
    expect(prefs.observe_onboarded).toBe(true);
    expect(prefs.video_clips).toEqual({ stopped: true });
  });

  test("upsertTeacher builds on the coach's saved roster, not one re-derived from history", async () => {
    await Roster.upsertTeacher(portalCoach(), { name: 'Sonia', phone: '923000000003' });
    expect(stored().observe_teachers).toEqual([{ name: 'Sonia', phone: '923000000003' }, ...EDITED_ROSTER]);
  });

  test('getRoster returns the saved roster and writes nothing', async () => {
    const before = JSON.stringify(stored());
    expect(await Roster.getRoster(portalCoach())).toEqual(EDITED_ROSTER);
    expect(JSON.stringify(stored())).toBe(before);
  });

  test('removeTeacher keeps the other keys', async () => {
    await Roster.removeTeacher(portalCoach(), '923000000001');
    expect(stored().observe_teachers).toEqual([]);
    expect(stored().coach_training_done).toEqual(DONE);
  });
});

describe('a roster save from a stale user object (loaded before another writer changed preferences)', () => {
  test('a key written after the user was loaded survives', async () => {
    const whatsappUser = { id: COACH_ID, preferences: { observe_teachers: EDITED_ROSTER } }; // loaded before the coach marked modules
    await Roster.upsertTeacher(whatsappUser, { name: 'Sonia', phone: '923000000003' });
    expect(stored().coach_training_done).toEqual(DONE);
  });
});

describe('the first-ever backfill still happens once', () => {
  test('no saved roster → derived from history and persisted, other keys kept', async () => {
    mockDb.__tables.users[0].preferences = { coach_training_done: DONE };
    expect(await Roster.getRoster(portalCoach())).toEqual([{ name: 'From history', phone: '923000000002' }]);
    expect(stored()).toEqual({ coach_training_done: DONE, observe_teachers: [{ name: 'From history', phone: '923000000002' }] });
  });
});

describe('/observe onboarding flag (markOnboarded) from a stale user object', () => {
  test('setting observe_onboarded keeps keys written after the user was loaded', async () => {
    const { markOnboarded } = require('../../bot/shared/handlers/observe-command.handler');
    mockDb.__tables.users[0].preferences = { coach_training_done: DONE, observe_teachers: EDITED_ROSTER };
    await markOnboarded({ id: COACH_ID, preferences: {} }); // loaded before anything was stored
    const prefs = stored();
    expect(prefs.observe_onboarded).toBe(true);
    expect(typeof prefs.observe_onboarded_at).toBe('string');
    expect(prefs.coach_training_done).toEqual(DONE);
    expect(prefs.observe_teachers).toEqual(EDITED_ROSTER);
  });
});
