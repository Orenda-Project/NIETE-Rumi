import { describe, it, expect } from 'vitest';
import { flnKeyOf, flnKeyForName, flnLibraryHref, withFlnSubjects } from './flnClass';

/**
 * Digital Coaching's Grade and subject picker names the three FLN subjects (Reading Hour · English, Reading Hour · Urdu,
 * Numeracy) for Grades 1-5 while the FLN picker switch is on, so a teacher can pick an FLN lesson without opening one
 * first; From the library then opens that subject's FLN lesson list to choose from.
 */
describe('withFlnSubjects', () => {
  it('adds the three FLN subjects after the books for Grades 1-5, in the page language', () => {
    const out = withFlnSubjects({ 3: ['English', 'Math'], 7: ['Science'] }, 'en');
    expect(out[3]).toEqual(['English', 'Math', 'Reading Hour · English', 'Reading Hour · Urdu', 'Numeracy']);
    expect(out[7]).toEqual(['Science']);
    expect(withFlnSubjects({}, 'ur')[1]).toEqual(['ریڈنگ آور — انگریزی', 'ریڈنگ آور — اردو', 'بنیادی حساب']);
  });
  it('fills every grade 1-5 even before the catalogue loads, and never touches 6-12', () => {
    const out = withFlnSubjects({}, 'en');
    expect(Object.keys(out).map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('flnKeyForName / flnKeyOf', () => {
  it('knows an FLN subject by its name in either language', () => {
    expect(flnKeyForName('Numeracy')).toBe('num');
    expect(flnKeyForName('ریڈنگ آور — انگریزی')).toBe('rh-en');
    expect(flnKeyForName('Reading Hour · Urdu')).toBe('rh-ur');
    expect(flnKeyForName('Math')).toBeNull();
    expect(flnKeyForName(null)).toBeNull();
  });
  it('reads a class picked as FLN by its featureKey', () => {
    expect(flnKeyOf({ featureKey: 'fln:num' })).toBe('num');
    expect(flnKeyOf({ featureKey: 'fln:nope' })).toBeNull();
    expect(flnKeyOf({ featureKey: 'math' })).toBeNull();
    expect(flnKeyOf(null)).toBeNull();
  });
});

describe('flnLibraryHref', () => {
  it('opens the subject lesson list for the grade, to choose a plan for DC', () => {
    expect(flnLibraryHref('num', 3)).toBe('/portal/fln/list/num?grade=3&pick=dc');
  });
});
