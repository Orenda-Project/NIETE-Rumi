'use strict';
/**
 * bd-764qsf: the quiz voice read G6-8 maths wrong. The #624 clip sweep heard "2 × (8 + 3)" said as "2 times 8 plus 3"
 * (the brackets dropped, so the sum changed), "3x − 9" as "3 times minus 9", "|−8|" as "negative eight", "3³" as
 * "three thirds", and nested [ { ( ) } ] skipped. The voice reads brackets, the absolute value, powers and a number
 * written as a word before x right when they are written as words (outputs/probe1-4.json in the bd-764qsf work
 * folder: every line recorded with the quiz voice and transcribed); "3x" and "3 x" both came back "3 times".
 *
 * voiceText (web-quiz-publish) gives the voice those words; the page keeps the text. A clip's key is made from the
 * words the voice is given, so only a line with one of these symbols gets a new clip.
 */
jest.mock('../../../shared/config/supabase', () => ({}));
jest.mock('../../../shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));
jest.mock('../../../shared/utils/structured-logger', () => ({ logEvent: jest.fn(), getCurrentCorrelationId: () => null }));
jest.mock('openchemlib', () => require('../../../../tests/__mocks__/openchemlib.js'));

const Publish = require('../../../shared/services/quiz/web-quiz-publish.service');
const { UX_STRINGS } = require('../../../shared/config/ux-strings');

const say = (t, lang = 'en') => Publish.voiceText(t, lang);

describe('brackets that group a sum are said: "open bracket … close bracket"', () => {
  test.each([
    ['Perimeter = 2 × (8 + 3) = 22 m.', 'Perimeter = 2 times open bracket 8 + 3 close bracket = 22 m.'],
    ['Simplify: [ 3 × { 20 − (4 + 6) } ]', 'Simplify: open bracket 3 times open bracket 20 minus open bracket 4 + 6 close bracket close bracket close bracket'],
    ['A student solves 2(x + 6) = 38 − 4(x − 1).', 'A student solves 2 open bracket x + 6 close bracket = 38 minus 4 open bracket x minus 1 close bracket.'],
    ['2 × (length + breadth)', '2 times open bracket length + breadth close bracket'],
    ['Simplify: { 50 − bar(7 + 3) × 2 }', 'Simplify: open bracket 50 minus bar open bracket 7 + 3 close bracket times 2 close bracket'],
    ['2 × (8 × 5 + 8 × 3 + 3 × 5) = 2 × 79 = 158 cm².', '2 times open bracket 8 times 5 + 8 times 3 + 3 times 5 close bracket = 2 times 79 = 158 cm².'],
    ['(12 - 4) ÷ 2', 'open bracket 12 minus 4 close bracket divided by 2'],
    ['[ 4 × { 18 − 8 } ]', 'open bracket 4 times open bracket 18 minus 8 close bracket close bracket'],
  ])('%s', (text, said) => expect(say(text)).toBe(said));

  test('a number with its own sign in brackets is "negative" / "positive", never "minus minus"', () => {
    expect(say('+28 − (−15) becomes +28 + (+15).')).toBe('+28 minus negative 15 becomes +28 + positive 15.');
    expect(say('(-3) × 4 = −12')).toBe('negative 3 times 4 = −12');
  });
});

describe('algebra, absolute value and powers', () => {
  test.each([
    ['Solve 3x − 9 = 18. What is x?', 'Solve three X minus 9 = 18. What is x?'],
    ['Distribute to get 2x + 8 = 40 − 2x, so 4x = 32 and x = 8.', 'Distribute to get two X + 8 = 40 minus two X, so four X = 32 and x = 8.'],
    ['4x = 24 − 8', 'four X = 24 minus 8'],
    ['12y + 5a − 2b', 'twelve y + five a minus two b'],
    ['|−8| is bigger because −8 has a minus sign', 'the absolute value of minus 8 is bigger because minus 8 has a minus sign'],
    ['|x|', 'the absolute value of x'],
    ['|−3 + 1| = 2', 'the absolute value of open bracket −3 + 1 close bracket = 2'],
    ['7² × 3³', '7 squared times 3 cubed'],
    ['2⁵ = 32, 2^4 = 16 and 2^3 = 8', '2 to the power of 5 = 32, 2 to the power of 4 = 16 and 2 cubed = 8'],
    ['x² + 2x + 1', 'x squared + two X + 1'],
    ['3x²', 'three X squared'],
    ['(a + b)²', 'open bracket a + b close bracket squared'],
    // a minus beside a letter, and 3x said after the minus words (review of the 336 changed G6-8 lines)
    ['40 - 2x', '40 minus two X'],
    ['3x - y = 6', 'three X minus y = 6'],
    ['(x - 4)(3x + 2)', 'open bracket x minus 4 close bracket open bracket three X + 2 close bracket'],
    ['(2x-3)', 'open bracket two X minus 3 close bracket'],
    ['(x minus 4) (3x plus 2)', 'open bracket x minus 4 close bracket open bracket three X plus 2 close bracket'],
    ['(2x)(−4) + (−3)(−4)', 'open bracket two X close bracket negative 4 + negative 3 negative 4'],
    ['(2x)(3x) = 6x²', 'open bracket two X close bracket open bracket three X close bracket = six X squared'],
    ['6x² - 8x - 9x + 12', 'six X squared minus eight X minus nine X + 12'],
    ['3(0) - y = 6', '3(0) minus y = 6'],
    ['4m and 7m; P = 2l + 2b', 'four m and seven m; P = two l + two b'],
  ])('%s', (text, said) => expect(say(text)).toBe(said));
});

describe('left as written (no maths group, a unit, a range, a set, a direction)', () => {
  test.each([
    'Area is 36 m² and volume is 125 cm³.',
    'There are two 2s in 36. Class 6B. The 1st and 4th rows.',
    'COVID-19 and the x-axis and the y-coordinate',
    'Marks 30-39',
    '[laughs] Well done',
    'A = {cat, dog, cow}',
    'x = y + 2. What is x?',
    'Rivers (like the Indus) are long.',
    'Read pages (4 to 6).',
    '5x5 grid',
    'His score was | 8 out of 10 | today',
  ])('%s', (text) => expect(say(text)).toBe(text));
});

describe('Urdu: the words come from the catalog; 6x is spaced', () => {
  test('brackets, powers and the absolute value are the catalog\'s Urdu words', () => {
    const w = (k) => UX_STRINGS[k].ur;
    expect(say('2 × (8 + 3)', 'ur')).toBe(`2 ضرب ${w('wqSayOpenBracket')} 8 + 3 ${w('wqSayCloseBracket')}`);
    expect(say('7² × 3³', 'ur')).toBe(`7 ${w('wqSaySquared')} ضرب 3 ${w('wqSayCubed')}`);
    expect(say('|−8|', 'ur')).toBe(w('wqSayAbsoluteValue').replace('{x}', '−8'));
    // the Urdu voice read "6x" as «چھ گنا» (six times); "6 x" came back "six X"
    expect(say('6x² + 19x + 10', 'ur')).toBe(`6 x ${w('wqSaySquared')} + 19 x + 10`);
  });

  test('every new spoken word has English and Urdu', () => {
    ['wqSayOpenBracket', 'wqSayCloseBracket', 'wqSaySquared', 'wqSayCubed', 'wqSayToThePower', 'wqSayAbsoluteValue', 'wqSayNegative', 'wqSayPositive']
      .forEach((k) => { expect(UX_STRINGS[k].en).toBeTruthy(); expect(UX_STRINGS[k].ur).toBeTruthy(); });
  });
});

// bd-ehz254.67: the step before the voice removes any "[…]" that is not a voice direction, so an interval was not said
// at all ("The range is [0, π]" → "The range is"). Prod 24 Dec 2026: 8 clips of one trigonometry quiz.
// It becomes a round bracket, as "[0, 5]" already did, and the sign before π is a word.
describe('an interval with a Greek letter or ∞ is said', () => {
  const { prepareForSoniox } = require('../../../shared/services/tts/text/soniox-text');
  test.each([
    ['The range of arccos x is [0, π].', 'The range of arccos x is (0, π).'],
    ['[-(π)/2, (π)/2]', '(negative (π)/2, (π)/2)'],
    ['[−π, π]', '(negative π, π)'],
    ['[0, 2π] or [0, π]', '(0, 2π) or (0, π)'],
    ['[-2π, ∞]', '(negative 2π, ∞)'],
    ['x is in [-3, 5]', 'x is in (−3, 5)'],
  ])('%s', (text, said) => {
    expect(say(text)).toBe(said);
    const ready = prepareForSoniox(said, 'en');
    expect(ready.dropped).toEqual([]);
    expect(ready.text).toMatch(/[π∞\d]/);
  });

  test('in Urdu too', () => {
    const said = say('حد [0, π] ہے', 'ur');
    expect(said).toBe('حد (0, π) ہے');
    expect(prepareForSoniox(said, 'ur').dropped).toEqual([]);
  });

  test('a minus between two terms is still "minus"', () => {
    expect(say('2π − π = π')).toBe('2π minus π = π');
    expect(say('cos(π − θ)')).toContain('minus');
    expect(say('cos(π − θ)')).not.toContain('negative');
  });

  test('a voice direction, a round-bracket point and words in square brackets stay as they are', () => {
    expect(say('[warmly] Well done')).toBe('[warmly] Well done');
    expect(say('The point (2, 3)')).toBe('The point (2, 3)');
    expect(say('Read the word [cat]')).toBe('Read the word [cat]');
  });
});
