'use strict';
/**
 * bd-zjj69d: since 11 Dec a teacher's own recording is always scored on v6 (frameworks/fico17-v6/shadow.js modeFor), so
 * a processAnalysis test that is about something else (photos, subject, language, plan fidelity, the write) and feeds
 * the processor a V3-shaped analysis would now hit "v6 read not ok". Such a test mounts this stand-in for the shadow
 * module with
 *   jest.mock('<path to bot>/shared/services/coaching/frameworks/fico17-v6/shadow', () => require('./_helpers/no-v6-shadow'));
 * and keeps testing what it was written for. It is NOT how the DC runs: tests of the rubric itself
 * (bd-ss99is-*, bd-zjj69d-*, fico17-v6-shadow*) use the real module.
 */
const real = jest.requireActual('../../../bot/shared/services/coaching/frameworks/fico17-v6/shadow');

// Only the three things that decide "is there a v6 read" are stubbed; patch / storeLate / notOkError / teacherFacing stay real.
module.exports = {
  ...real,
  modeFor: async () => 'v3',
  start: () => null,
  settle: async () => null,
  graceFor: () => 0,
};
