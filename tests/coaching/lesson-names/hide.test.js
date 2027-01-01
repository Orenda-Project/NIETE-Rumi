'use strict';
/**
 * Names out of a lesson's text before it is saved: the rules, on made-up lessons. Every name here is invented.
 */
const { hideNames } = require('../../../bot/shared/services/coaching/lesson-names/hide');
const { buildDiarizationFromTokens, detectSilences } = require('../../../bot/shared/services/coaching/diarization-from-tokens');

const child = (student_name, father_name = null) => ({ student_name, father_name });
const ROSTER = [child('Ayesha Bibi', 'Tanvir Abbasi'), child('Muhammad Ahsan', 'Karim Khan'), child('Zohaib Hassan'), child('Roshni'), child('Umar Farooq'), child('Noor Fatima'), child('Eeshal Khan')];
const PEOPLE = { teacher: 'Shumaila Naz', coach: 'Parveen Akhtar', school: 'IMSG Tarlai', roster: ROSTER };
const turn = (text, who = 'Teacher', at = '00:05') => `[${at}] ${who} (UR): ${text}`;
const spoken = (text, people = PEOPLE) => hideNames({ transcript: turn(text) }, people).transcript.replace(/^\[00:05\] Teacher \(UR\): /, '');

describe('people in the class', () => {
  test('a child on the class list, typed there in English letters, is hidden in an Urdu lesson', () => {
    expect(spoken('آج زوہیب نے سبق پڑھا۔')).toBe('آج [name 1] نے سبق پڑھا۔');
  });

  test('two children keep two numbers, and a child keeps the same one through the lesson, in either script', () => {
    const transcript = [turn('عائشہ، آپ بتائیں'), turn('زوہیب، آپ بتائیں', 'Teacher', '00:09'), turn('شاباش عائشہ۔ Ayesha, very good', 'Teacher', '00:14')].join('\n\n');
    expect(hideNames({ transcript }, PEOPLE).transcript).toBe([turn('[name 1]، آپ بتائیں'), turn('[name 2]، آپ بتائیں', 'Teacher', '00:09'), turn('شاباش [name 1]۔ [name 1], very good', 'Teacher', '00:14')].join('\n\n'));
  });

  test('first name and last name become one mark, محمد in front included', () => {
    expect(spoken('محمد احسن خان کھڑے ہو جائیں')).toBe('[name 1] کھڑے ہو جائیں');
  });

  test('a common name that is not on the class list is hidden too', () => {
    expect(spoken('کل سلمان اسکول نہیں آیا', { roster: [] })).toBe('کل [name 1] اسکول نہیں آیا');
  });

  test('an unusual name is hidden when a child is called by it', () => {
    expect(spoken('ژالین، آپ بتائیں', { roster: [] })).toBe('[name 1]، آپ بتائیں');
  });

  test('the teacher, the coach and the school have marks of their own', () => {
    expect(spoken('مس شمائلہ اور مس پروین ترلائی آئیں')).toBe('مس [the teacher] اور مس [the coach] [the school] آئیں');
  });

  test('English lessons: only a word written as a name', () => {
    expect(spoken('Good, Zohaib. Zohaib, what is a noun? The noor of the sun.')).toBe('Good, [name 1]. [name 1], what is a noun? The noor of the sun.');
    expect(spoken('Hassan and Sana are reading. Dua is a prayer.', { roster: [] })).toBe('[name 1] and [name 2] are reading. Dua is a prayer.');
  });
});

describe('words that are not a person in the class', () => {
  test('محمد alone, اللہ and a blessing stay', () => {
    const t = 'ہمارے نبی حضرت محمد صلی اللہ علیہ وسلم پر درود، ان شاء اللہ';
    expect(spoken(t)).toBe(t);
  });

  test('a religious person stays although a child has the name; the child is still hidden when called', () => {
    const transcript = [turn('حضرت عمر رضی اللہ عنہ دوسرے خلیفہ تھے'), turn('عمر کا انصاف مشہور ہے'), turn('عمر، آپ بتائیں')].join('\n\n');
    expect(hideNames({ transcript }, PEOPLE).transcript).toBe([turn('حضرت عمر رضی اللہ عنہ دوسرے خلیفہ تھے'), turn('عمر کا انصاف مشہور ہے'), turn('[name 1]، آپ بتائیں')].join('\n\n'));
  });

  test.each(['قائد اعظم محمد علی جناح نے پاکستان بنایا', 'علامہ اقبال ہمارے قومی شاعر ہیں', 'سورۃ یوسف پڑھیں', 'فیصل مسجد اسلام آباد میں ہے', 'محمد بن قاسم سندھ آئے', 'عبدالستار ایدھی نے خدمت کی', 'Allama Iqbal was a poet'])(
    'history, religion and places stay: %s', (t) => expect(spoken(t)).toBe(t));

  test('an everyday word stays although a child has it as a name, and is hidden when that child is called', () => {
    expect(spoken('روشنی سیدھی لکیر میں چلتی ہے')).toBe('روشنی سیدھی لکیر میں چلتی ہے');
    expect(spoken('روشنی، آپ بتائیں')).toBe('[name 1]، آپ بتائیں');
    expect(spoken('شاباش روشنی۔')).toBe('شاباش [name 1]۔');
  });

  test('a very common word is never taken for a name that only sounds like it', () => {
    expect(spoken('آئیں، آپ بتائیں', { roster: [child('Ayan')] })).toBe('آئیں، آپ بتائیں');
  });

  describe('a name that is also a word (نور light, a girl called Noor)', () => {
    test('a child in the class: hidden, also where nobody calls her', () => {
      expect(spoken('نور کی کاپی لائیں')).toBe('[name 1] کی کاپی لائیں');
    });
    test('no such child: it is the word', () => {
      expect(spoken('نور کی کرن دیکھیں', { roster: [child('Zohaib')] })).toBe('نور کی کرن دیکھیں');
    });
    test('a lesson about light says it again and again: only the call is hidden', () => {
      const t = 'سورج کا نور، چاند کا نور، نور پھیلتا ہے، نور تیز ہے، نور سفید ہے';
      expect(hideNames({ transcript: [turn(t), turn('نور، آپ بتائیں')].join('\n') }, PEOPLE).transcript).toBe([turn(t), turn('[name 1]، آپ بتائیں')].join('\n'));
    });
  });

  test('an unusual word that nobody is called by stays', () => {
    const t = 'یہ انعطاف کا زاویہ ہے اور یہ کروموسوم ہے';
    expect(spoken(t)).toBe(t);
  });
});

describe('numbers, addresses and links', () => {
  test('counting stays', () => {
    const t = '1 2 3 4 5 6 7 8 9 10 11 12 گنتی کریں، 1000000 اور 20000000000 بڑے عدد ہیں';
    expect(spoken(t)).toBe(t);
  });

  test.each([['میرا نمبر 03001234567 ہے', 'میرا نمبر [number] ہے'], ['+92 300 1234567 پر', '[number] پر'], ['۰۳۰۰۱۲۳۴۵۶۷ لکھ لیں', '[number] لکھ لیں'],
    ['شناختی کارڈ 61101-1234567-1', 'شناختی کارڈ [number]'], ['لکھیں ali.test@example.com', 'لکھیں [email]'], ['دیکھیں https://example.com/a?b=1', 'دیکھیں [link]']])(
    'hidden: %s', (a, b) => expect(spoken(a)).toBe(b));
});

describe('the shape of the text', () => {
  test('time, speaker and blank lines are untouched, also when a speaker label looks like a name', () => {
    const transcript = `${turn('سلام')}\n\n${turn('زوہیب', 'Student 2', '01:02')}\n`;
    expect(hideNames({ transcript }, PEOPLE).transcript).toBe(`${turn('سلام')}\n\n${turn('[name 1]', 'Student 2', '01:02')}\n`);
  });

  test('a mark that is already there is left alone, and a second pass changes nothing', () => {
    const once = spoken('عائشہ اور زوہیب آئیں');
    expect(spoken(once)).toBe(once);
    const word = spoken('جنت زوہیب نے بنائی');
    expect(word).toBe('جنت [name 1] نے بنائی');
    expect(spoken(word)).toBe(word);
  });
});

// "زوہیب" arrives from the speech service in pieces, as real lessons do
const tok = (text, start_ms, speaker = '1') => ({ text, start_ms, end_ms: start_ms + 200, confidence: 0.9, speaker, language: 'ur' });
const TOKENS = [tok('زو', 0), tok('ہیب', 200), tok('، ', 400), tok('آپ ', 500), tok('بتائیں', 700), tok('۔', 900), tok('ز', 5000, '2'), tok('مین ', 5200, '2'), tok('گول ', 5400, '2'), tok('ہے', 5600, '2'), tok('عائ', 9000), tok('شہ', 9200), tok(' بھی', 9400)];
const heard = () => ({ transcript: [turn('زوہیب، آپ بتائیں۔', 'Teacher', '00:00'), turn('زمین گول ہے', 'Student'), turn('عائشہ بھی', 'Teacher', '00:09')].join('\n\n'), tokens: TOKENS, diarization: buildDiarizationFromTokens(TOKENS), silences: detectSilences(TOKENS) });

describe('the word pieces, the speakers and the silences', () => {
  test('the pieces keep their number, times and speakers, and say the same as the transcript', () => {
    const out = hideNames(heard(), PEOPLE);
    expect(out.tokens).toHaveLength(TOKENS.length);
    out.tokens.forEach((t, i) => expect({ ...t, text: null }).toEqual({ ...TOKENS[i], text: null }));
    expect(out.tokens.map((t) => t.text).join('')).toBe('[name 1]، آپ بتائیں۔زمین گول ہے[name 2] بھی');
    expect(out.transcript).toContain('[name 1]، آپ بتائیں۔');
    expect(out.transcript).toContain('[name 2] بھی');
  });

  test('the speakers data and the silence marks hold no name either', () => {
    const out = hideNames(heard(), PEOPLE);
    expect(out.diarization.segments.map((s) => s.text)).toEqual(['[name 1]، آپ بتائیں۔', 'زمین گول ہے', '[name 2] بھی']);
    expect(out.diarization.speakers.map((s) => s.tokenCount)).toEqual([9, 4]);
    expect(out.diarization.totalSegments).toBe(3);
    expect(JSON.stringify(out.silences)).not.toMatch(/عائ|شہ|زو|ہیب/);
    expect(out.silences.map((s) => s.duration_ms)).toEqual(heard().silences.map((s) => s.duration_ms));
  });

  test('pieces that came back in Hindi script are turned into Urdu script first, so their names are found too', () => {
    const tokens = [tok('स', 0), tok('लमान', 200), tok(' ने', 400), tok(' पढ़ा', 600), tok(' ہے', 800)];
    const out = hideNames({ transcript: 'سلمان نے پڑھا ہے', tokens, diarization: buildDiarizationFromTokens(tokens) }, { roster: [] });
    expect(out.transcript).toBe('[name 1] نے پڑھا ہے');
    expect(out.tokens).toHaveLength(5);
    expect(out.tokens.map((t) => t.start_ms)).toEqual([0, 200, 400, 600, 800]);
    expect(out.tokens.map((t) => t.text).join('')).toBe('[name 1] نے پڑھا ہے');
    expect(out.diarization.segments[0].text).toBe('[name 1] نے پڑھا ہے');
  });

  test('labels the speakers data already had are kept', () => {
    const h = heard(); h.diarization.speakers.forEach((s) => { s.label = s.label === 'Teacher' ? 'Coach' : 'Teacher'; s.segments.forEach((x) => { x.label = s.label; }); });
    const out = hideNames(h, PEOPLE);
    expect(out.diarization.speakers.map((s) => s.label)).toEqual(['Coach', 'Teacher']);
    expect(out.diarization.segments.map((s) => s.label)).toEqual(['Coach', 'Teacher', 'Coach']);
  });

  test('a lesson without word pieces (the fallback service) keeps its speakers data', () => {
    const diarization = { speakers: [{ id: 'speaker_0', label: 'Teacher', tokenCount: 0, segments: [] }], segments: [], totalSegments: 0, confidence: 50 };
    const out = hideNames({ transcript: 'زوہیب نے پڑھا', diarization, tokens: [], silences: [] }, PEOPLE);
    expect(out.transcript).toBe('[name 1] نے پڑھا');
    expect({ ...out.diarization, names_out: undefined }).toEqual({ ...diarization, names_out: undefined });
  });
});

describe('what is reported', () => {
  test('counts only, never a name, on the saved speakers data', () => {
    const out = hideNames(heard(), PEOPLE);
    expect(out.diarization.names_out).toEqual({ v: 1, names: 2, words: 2, kept: 0 });
    expect(out.hidden).toEqual({ v: 1, names: 2, words: 2, kept: 0 });
  });

  test('the input is not changed', () => {
    const h = heard(); const before = JSON.stringify(h);
    hideNames(h, PEOPLE);
    expect(JSON.stringify(h)).toBe(before);
  });

  test('empty and odd input does not throw', () => {
    expect(hideNames({ transcript: null, diarization: null, tokens: null, silences: null }, {}).transcript).toBe(null);
    expect(hideNames({ transcript: '' }, PEOPLE).transcript).toBe('');
    expect(hideNames({ transcript: 'سلام', tokens: [{ start_ms: 0 }, { text: null }] }, { roster: null }).tokens).toHaveLength(2);
  });
});
