/**
 * Three choices never split 2 + 1 (bd-5jmnfj.4.42). The v18 G1 GK Q2 v printed (الف) and (ب) on one
 * row and (ج) alone under (الف), because any choice over 14 letters put the choices in two columns.
 * Three choices now sit in three columns when the longest fits one, and one under another when not.
 */

const { optionsGrid } = require('../../bot/shared/services/assessment/assessment-paper-fde.renderer');

test('short choices keep four columns', () => {
  expect(optionsGrid(['پرندہ', 'جنگلی جانور', 'گھریلو جانور'])).toBe('four');
});

test('three choices with one over 14 letters sit in three columns, not 2 + 1', () => {
  expect(optionsGrid(['سورج کے گرد گھومتی ہے', 'چاند', 'ستارہ'])).toBe('three');
});

test('three choices too long for a third of the line sit one under another', () => {
  expect(optionsGrid(['ہم ہاتھ دھو کر کھانا کھاتے ہیں اور شکر ادا کرتے ہیں', 'چاند', 'ستارہ'])).toBe('one');
});

test('two or four long choices keep two columns', () => {
  expect(optionsGrid(['a very long first option', 'b'])).toBe('two');
  expect(optionsGrid(['a very long first option', 'b', 'c', 'd'])).toBe('two');
});
