'use strict';
/**
 * Which feature sent a WhatsApp message (bd-m7vbno). A send log line carries `source`: an explicit name the caller
 * passes, else the name of the scope it runs in (withSource), else 'unknown', so no existing caller changes. Only a
 * short feature name is kept; anything that looks like a phone, a name or free text falls back.
 */
const SendSource = require('../shared/services/whatsapp-send-source');

describe('sourceOf', () => {
  test('outside any scope and with no name → unknown', () => {
    expect(SendSource.sourceOf()).toBe('unknown');
    expect(SendSource.sourceOf(null)).toBe('unknown');
  });
  test('an explicit feature name is kept', () => {
    expect(SendSource.sourceOf('practice_door')).toBe('practice_door');
    expect(SendSource.sourceOf('lp.delivery')).toBe('lp.delivery');
  });
  test.each([['a phone', '923001234567'], ['a name', 'Ayesha Khan'], ['too long', `a${'b'.repeat(64)}`], ['not a string', 7], ['empty', '']])(
    '%s is not a source', (_n, bad) => {
      expect(SendSource.sourceOf(bad)).toBe('unknown');
    });
});

describe('withSource', () => {
  test('every send inside the scope, across awaits, sees its name; the scope ends with it', async () => {
    const seen = await SendSource.withSource('practice_door', async () => {
      await new Promise((r) => setTimeout(r, 1));
      return SendSource.sourceOf();
    });
    expect(seen).toBe('practice_door');
    expect(SendSource.sourceOf()).toBe('unknown');
  });
  test('an explicit name beats the scope; a bad explicit name falls back to the scope', () => {
    SendSource.withSource('practice_door', () => {
      expect(SendSource.sourceOf('lp_delivery')).toBe('lp_delivery');
      expect(SendSource.sourceOf('923001234567')).toBe('practice_door');
    });
  });
  test('a bad scope name runs the function unscoped', () => {
    expect(SendSource.withSource('Ayesha Khan', () => SendSource.sourceOf())).toBe('unknown');
  });
  test('a scope inside a scope: the inner name wins, the outer returns after', () => {
    SendSource.withSource('outer', () => {
      expect(SendSource.withSource('inner', () => SendSource.sourceOf())).toBe('inner');
      expect(SendSource.sourceOf()).toBe('outer');
    });
  });
});
