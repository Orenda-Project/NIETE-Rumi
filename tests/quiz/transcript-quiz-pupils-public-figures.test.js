'use strict';
/**
 * A famous person's name is never blanked out as "a child" (bd-b5auce).
 *
 * The pupil-name scrub replaced any word that matched a child in the room,
 * even inside a famous name. With a pupil called محمد in the class, NIETE
 * prod quizzes showed «حکیم ایک بچہ سعید» (Hakim Muhammad Said),
 * «وزیراعظم ایک بچہ محمد علی» (Chaudhry Muhammad Ali), and, in a G3
 * Islamiyat quiz, «حضرت ایک بچہ صلی اللہ علیہ وآلہ وسلم» in six of seven
 * questions. A name word with a title before it (حضرت, حکیم, وزیراعظم,
 * قائد اعظم, Hazrat, Hakim…) or an honorific after it (ﷺ, صلی اللہ,
 * علیہ السلام, رضی اللہ, PBUH…) is a public figure, never a child in the room.
 * A child's name anywhere else is still scrubbed.
 *
 * Every pupil below is synthetic.
 */

const {
  pupilTokens, scrubPupils, pupilAsSubject,
} = require('../../bot/shared/services/quiz/transcript-quiz-pupils');

jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));
const Digest = require('../../bot/shared/services/quiz/transcript-quiz-digest.service');
const { excerptsFor } = require('../../bot/shared/services/quiz/transcript-quiz-author.service');

// Synthetic children in the room: Muhammad Ali, and Chaudhry Said.
const PUPILS = [{ latin: 'Muhammad Ali', ur: 'محمد علی' }, { latin: 'Chaudhry Said', ur: 'چوہدری سعید' }];
const HASHES = pupilTokens(PUPILS);

describe('scrubPupils keeps a famous name whole', () => {
  test.each([
    ['حکیم محمد سعید نے ہمدرد بنایا۔'],
    ['حضرت محمد صلی اللہ علیہ وآلہ وسلم مکہ میں پیدا ہوئے۔'],
    ['حضرت محمد ﷺ نے سچ بولنے کا حکم دیا۔'],
    ['وزیراعظم چوہدری محمد علی نے آئین بنایا۔'],
    ['قائد اعظم محمد علی جناح پاکستان کے بانی ہیں۔'],
    ['حضرت علی رضی اللہ عنہ بہادر تھے۔'],
    ['Hazrat Muhammad (PBUH) was born in Makkah.'],
    ['Hakim Muhammad Said founded Hamdard.'],
    ['Quaid-e-Azam Muhammad Ali Jinnah founded Pakistan.'],
  ])('%s', (text) => {
    expect(scrubPupils(text, HASHES)).toBe(text);
  });
});

describe('scrubPupils still blanks a child in the room', () => {
  test.each([
    ['محمد، بورڈ پر آئیں۔', 'ایک بچہ، بورڈ پر آئیں۔'],
    ['ڈاکٹر نے محمد کو دوائی دی۔', 'ڈاکٹر نے ایک بچہ کو دوائی دی۔'],
    ['محمد علی چپ چاپ بیٹھے ہیں۔', 'ایک بچہ چپ چاپ بیٹھے ہیں۔'],
    ['Muhammad saw a bird.', 'a child saw a bird.'],
    ['Well done Said, sit down.', 'Well done a child, sit down.'],
    // teachers call a pupil "Mr. X" or «جناب X صاحب» (prod replay, 22 Dec): not a title here
    ['Mr. Muhammad, come here.', 'Mr. a child, come here.'],
    ['یہ جناب محمد صاحب کے لیے ہے۔', 'یہ جناب ایک بچہ صاحب کے لیے ہے۔'],
    ['محترمہ سعید، بیٹھ جائیں۔', 'محترمہ ایک بچہ، بیٹھ جائیں۔'],
  ])('%s', (text, want) => {
    expect(scrubPupils(text, HASHES)).toBe(want);
  });

  test('a title that is itself a child\'s name does not shield the next word', () => {
    const h = pupilTokens([{ latin: 'Hakim Ali', ur: 'حکیم علی' }]);
    expect(scrubPupils('حکیم علی، بیٹھ جائیں۔', h)).toBe('ایک بچہ، بیٹھ جائیں۔');
  });
});

// Prod replay, 22 Dec: 27 of 588 recordings recorded a child whose name holds
// «اللہ» («عبد اللہ»), so every «اللہ تعالیٰ» and «صلی اللہ علیہ» was blanked too.
describe('a word that is never a child on its own', () => {
  const h = pupilTokens([{ latin: 'Abdullah', ur: 'عبد اللہ' }, { latin: 'Ghulam Rasool', ur: 'غلام رسول' }, { latin: 'Madam Sadia', ur: 'میڈم سعدیہ' }]);

  test.each([
    ['اللہ تعالیٰ نے دنیا بنائی۔'],
    ['بسم اللہ پڑھ کر کھانا شروع کریں۔'],
    ['آپ اللہ کے رسول ہیں۔'],
    ['میڈم، میں نے کام کر لیا۔'],
  ])('%s is kept', (text) => {
    expect(scrubPupils(text, h)).toBe(text);
  });

  test('the child\'s whole name is still blanked', () => {
    expect(scrubPupils('عبد اللہ، بیٹھ جائیں۔ غلام رسول، آپ پڑھیں۔', h)).toBe('ایک بچہ، بیٹھ جائیں۔ ایک بچہ، آپ پڑھیں۔');
  });

  test('the validator does not call «اللہ» a child', () => {
    const q = { question: 'اللہ تعالیٰ نے انسان کو کس چیز سے بنایا؟', options: ['مٹی', 'پانی', 'آگ'], explanation: 'سبق میں پڑھا۔' };
    expect(pupilAsSubject(q, { digest: { pupil_tokens: h, people: [], key_terms: [] } })).toBeNull();
  });
});

describe('the digest and the author keep the famous name', () => {
  const OLD = {
    topic: 'Hakim Muhammad Said', topic_as_taught: 'حکیم محمد سعید', subject: 'urdu', grade_band: '3-5', language_of_instruction: 'ur', confidence: 0.9,
    slos: [{ id: 'S1', statement: 'حکیم محمد سعید کی خدمات بیان کرنا', statement_en: 'describe Hakim Muhammad Said\'s work', taught_level: 'recall', evidence_quote: 'حکیم محمد سعید نے ہمدرد بنایا' }],
    key_terms: [], examples_used: ['حضرت محمد صلی اللہ علیہ وسلم کی سچائی', 'محمد علی کی کاپی'], misconceptions_surfaced: [],
  };

  test('the digest keeps a public figure in people and in its text, and still scrubs the child', () => {
    const d = Digest.normaliseDigest({ ...OLD, people: [{ latin: 'Hakim Muhammad Said', ur: 'حکیم محمد سعید' }], pupils_named: PUPILS });
    expect(d.topic_as_taught).toBe('حکیم محمد سعید');
    expect(d.slos[0].statement).toBe('حکیم محمد سعید کی خدمات بیان کرنا');
    expect(d.examples_used).toEqual(['حضرت محمد صلی اللہ علیہ وسلم کی سچائی', 'ایک بچہ کی کاپی']);
    expect(d.people).toEqual([{ latin: 'Hakim Muhammad Said', ur: 'حکیم محمد سعید' }]);
  });

  test('a person whose name is only a child\'s name is still taken out of people', () => {
    const d = Digest.normaliseDigest({ ...OLD, people: [{ latin: 'Muhammad Ali', ur: 'محمد علی' }], pupils_named: PUPILS });
    expect(d.people).toEqual([]);
  });

  test('the transcript excerpts keep the famous name and scrub the child', () => {
    const digest = Digest.normaliseDigest({ ...OLD, people: [], pupils_named: PUPILS });
    const transcript = 'آج ہم حضرت محمد صلی اللہ علیہ وسلم کی سچائی پڑھیں گے۔ محمد علی، آپ پڑھیں۔';
    const ex = excerptsFor(transcript, digest);
    expect(ex).toMatch('حضرت محمد صلی اللہ علیہ وسلم');
    expect(ex).toMatch('ایک بچہ، آپ پڑھیں');
  });
});

describe('the validator does not call a famous name a child', () => {
  const digest = { pupil_tokens: HASHES, people: [], key_terms: [] };
  const q = (question) => ({ question, options: ['کراچی', 'لاہور', 'مکہ'], explanation: 'سبق میں پڑھا۔' });

  test.each([
    ['حکیم محمد سعید نے کون سا ادارہ بنایا؟'],
    ['حضرت محمد صلی اللہ علیہ وسلم کہاں پیدا ہوئے؟'],
    ['وزیراعظم چوہدری محمد علی کس ملک کے وزیراعظم تھے؟'],
  ])('%s', (stem) => {
    expect(pupilAsSubject(q(stem), { digest })).toBeNull();
  });

  test('a child named in a question is still a fault', () => {
    expect(pupilAsSubject(q('محمد کس شہر میں رہتا ہے؟'), { digest })).toBe('it names a child from the recording');
  });
});
