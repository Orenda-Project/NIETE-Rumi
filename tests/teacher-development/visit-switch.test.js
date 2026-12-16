'use strict';
// queue #490 — the tde_visits switch: who gets a ledger row, who sees the list. Default OFF; only a real `true` turns it on.
const sw = require('../../bot/shared/services/teacher-development/visit-switch');

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

test.each([[undefined], [null], [{}], [{ on: false }], [{ on: 'true' }], [{ on: 1 }], ['nonsense'], [[true]], ['{"on":"yes"}']])('off for %j', (v) => {
  const s = sw.parseVisits(v);
  expect(s.on).toBe(false);
  expect(s.coversTeacher(A)).toBe(false);
  expect(s.showsTo(A)).toBe(false);
});

test('on with no lists: every teacher gets a row and every leader sees the list', () => {
  const s = sw.parseVisits({ on: true });
  expect(s.on).toBe(true);
  expect(s.coversTeacher(A)).toBe(true);
  expect(s.showsTo(B)).toBe(true);
});

test('on with teachers and coaches: only those (case-insensitive), nobody else', () => {
  const s = sw.parseVisits({ on: true, teachers: [A.toUpperCase()], coaches: [B] });
  expect(s.coversTeacher(A)).toBe(true);
  expect(s.coversTeacher(B)).toBe(false);
  expect(s.showsTo(B)).toBe(true);
  expect(s.showsTo(A)).toBe(false);
});

test('an empty list means nobody, not everybody', () => {
  const s = sw.parseVisits({ on: true, teachers: [], coaches: [] });
  expect(s.coversTeacher(A)).toBe(false);
  expect(s.showsTo(A)).toBe(false);
});

test('a JSON string value (a text column) reads the same', () => {
  expect(sw.parseVisits('{"on":true,"coaches":["' + A + '"]}').showsTo(A)).toBe(true);
});

test('the notice switch is its own, off by default, and needs a template name before anything can send', () => {
  expect(sw.parseNotice(undefined)).toMatchObject({ on: false, template: null });
  expect(sw.parseNotice({ on: true })).toMatchObject({ on: true, template: null, canSend: false });
  expect(sw.parseNotice({ on: true, template: 'tde_visit_x', coaches: [A] })).toMatchObject({ on: true, template: 'tde_visit_x', canSend: true });
  expect(sw.parseNotice({ on: true, template: 'tde_visit_x', coaches: [A] }).allows(B)).toBe(false);
  expect(sw.parseNotice({ on: true, template: 'tde_visit_x', coaches: [A] }).allows(A)).toBe(true);
  expect(sw.parseNotice({ on: false, template: 'tde_visit_x' }).canSend).toBe(false);
});
