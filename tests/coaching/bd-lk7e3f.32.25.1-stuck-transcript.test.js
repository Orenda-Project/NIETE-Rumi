/**
 * bd-lk7e3f.32.25.1: a transcript in which the speech model got stuck on one word or phrase is never returned.
 *
 * The next Soniox model, which takes over the old model names on 1 Feb 2027, now and then writes one word or phrase over
 * and over instead of what was said; today's model does it too, less often. These tests cover the pure module: what
 * counts as stuck (a class that chants does not), and what is asked again. No network, no files: the tools are handed in.
 */

const { measure, rescueIfStuck, LIMITS } = require('../../bot/shared/services/stuck-transcript');

/** Tokens for these words, said at `rate` words a second from `at` seconds on. Soniox puts the space before a word. */
const say = (words, { at = 0, rate = 2, speaker = '1', language = 'ur' } = {}) => words.map((w, i) => ({
  text: ` ${w}`, start_ms: Math.round((at + i / rate) * 1000), end_ms: Math.round((at + (i + 0.9) / rate) * 1000),
  speaker, language, confidence: 0.98,
}));
const lesson = (n, from = 0) => Array.from({ length: n }, (_, i) => `lafz${from + i}`);
const again = (n, ...phrase) => Array.from({ length: n }, () => phrase).flat();
const answer = (tokens, extra = {}) => ({ text: tokens.map((t) => t.text).join('').trim(), language: 'ur', tokens, ...extra });
const textOf = (tokens) => tokens.map((t) => t.text).join('').trim().split(/\s+/);

describe('measure: only repeats that nobody could have said', () => {
  test('a lesson without repeats has none', () => {
    expect(measure(answer(say(lesson(500))))).toEqual({ words: 500, stuck: 0, share: 0 });
  });

  test('one word 340 times in a row is stuck, even at a normal pace', () => {
    const m = measure(answer([...say(lesson(160)), ...say(again(340, 'fi'), { at: 80, rate: 1.9 })]));
    expect(m).toEqual({ words: 500, stuck: 340, share: 0.68 });
  });

  test('a class that chants a six-word line nine times is not stuck', () => {
    const chant = again(9, 'two', 'times', 'two', 'is', 'four', 'yes');
    expect(measure(answer([...say(lesson(60)), ...say(chant, { at: 30, rate: 1.3 })])).stuck).toBe(0);
  });

  test('a four-word line said 21 times at a speaking pace is not stuck', () => {
    expect(measure(answer(say(again(21, 'ek', 'do', 'teen', 'char'), { rate: 2.1 }))).stuck).toBe(0);
  });

  test('a phrase that runs faster than anyone speaks is stuck', () => {
    expect(measure(answer(say(again(16, 'aur', 'phir', 'wo'), { rate: 11 }))).stuck).toBe(48);
  });

  test('a longer phrase 30 times or more is stuck at any pace', () => {
    expect(measure(answer(say(again(30, 'ek', 'do', 'teen', 'char'), { rate: 2 }))).stuck).toBe(120);
  });

  test('a word said eleven times is a teacher, twelve times is the model', () => {
    expect(measure(answer(say(again(11, 'shabash'), { rate: 2 }))).stuck).toBe(0);
    expect(measure(answer(say(again(12, 'shabash'), { rate: 2 }))).stuck).toBe(12);
  });

  test('commas, full stops and capitals do not hide a repeat', () => {
    expect(measure(answer(say(again(6, 'جی،', 'جی۔'), { rate: 2 }))).stuck).toBe(12);
    expect(measure(answer(say(again(6, 'In', 'in,'), { rate: 2 }))).stuck).toBe(12);
  });

  test('words that differ only in their vowel signs are different words', () => {
    expect(measure(answer(say(again(6, 'كَتَبَ', 'كُتِبَ'), { rate: 2 }))).stuck).toBe(0); // a pair, six times: not one word twelve times
  });

  test('a word spelled in several tokens is one word, whichever side the space is on', () => {
    const before = again(12, ' sha', 'ba', 'sh').map((text, i) => ({ text, start_ms: i * 200, end_ms: i * 200 + 150 }));
    const after = again(12, 'sha', 'ba', 'sh ').map((text, i) => ({ text, start_ms: i * 200, end_ms: i * 200 + 150 }));
    expect(measure({ tokens: before })).toEqual({ words: 12, stuck: 12, share: 1 });
    expect(measure({ tokens: after })).toEqual({ words: 12, stuck: 12, share: 1 });
  });

  test('without word times (the last-resort model) the count alone decides', () => {
    expect(measure({ text: again(40, 'thank', 'you').join(' '), tokens: [] })).toEqual({ words: 80, stuck: 80, share: 1 });
    expect(measure({ text: again(9, 'two', 'times', 'two').join(' '), tokens: [] }).stuck).toBe(0);
  });

  test('speaker names and clock times in the text are not words', () => {
    const text = again(12, '[00:10] Teacher (UR): acha').join('\n\n');
    expect(measure({ text, tokens: [] })).toEqual({ words: 12, stuck: 12, share: 1 });
  });

  test('an empty or broken token is passed over', () => {
    expect(measure({ tokens: [null, {}, { text: null }, ...say(['acha'])] })).toEqual({ words: 1, stuck: 0, share: 0 });
  });

  test('nothing heard is not stuck', () => {
    for (const nothing of [{ text: '', tokens: [] }, { text: null }, {}, null, undefined]) {
      expect(measure(nothing)).toEqual({ words: 0, stuck: 0, share: 0 });
    }
  });
});

describe('rescueIfStuck', () => {
  const LONG = 720; // a 12-minute lesson
  const stuckWhole = answer([...say(lesson(160)), ...say(again(400, 'fi'), { at: 80, rate: 1.9 })]);

  /**
   * Tools that record what was asked. `hears` answers by the piece's span, e.g. { '180-360': answer }; a span that is
   * not named hears a healthy piece (two speakers, times from zero, as a real piece comes back).
   */
  function tools({ hears = {}, elsewhere, seconds = LONG, ...rest } = {}) {
    const asked = []; const askedElsewhere = []; const events = []; const spans = new Map([['lesson.ogg', [0, seconds]]]);
    const healthy = ([from]) => answer([
      ...say(lesson(100, from * 10), { speaker: '2' }), ...say(lesson(20, from * 10 + 100), { at: 55, speaker: '1' }),
    ]);
    const reply = (list, file) => {
      const [from, to] = spans.get(file); const span = `${Math.round(from)}-${Math.round(to)}`; list.push(span);
      return { span, at: [from, to] };
    };
    return {
      asked, askedElsewhere, events,
      given: {
        recording: 'lesson.ogg',
        seconds: async () => seconds,
        cut: async (file, offsets) => {
          const [from, to] = spans.get(file); const edges = [from, ...offsets.map((o) => from + o), to];
          return edges.slice(0, -1).map((a, i) => { const f = `${file}/${i}`; spans.set(f, [a, edges[i + 1]]); return f; });
        },
        hear: async (file) => {
          const { span, at } = reply(asked, file);
          const said = span in hears ? hears[span] : healthy(at);
          if (said instanceof Error) throw said;
          return said;
        },
        ...(elsewhere ? { hearElsewhere: async (file) => { const { span } = reply(askedElsewhere, file); const said = elsewhere[span] ?? elsewhere.any; if (!said || said instanceof Error) throw said || new Error('down'); return said; } } : {}),
        answerFrom: ({ tokens, text, language }) => ({ text: tokens.length ? textOf(tokens).join(' ') : text, language, tokens }),
        log: (level, event, data) => events.push({ level, event, data }),
        ...rest,
      },
    };
  }

  test('a healthy transcript comes back as the very same object, and nothing else is asked', async () => {
    const t = tools(); const healthy = answer(say(lesson(900)));
    await expect(rescueIfStuck(healthy, t.given)).resolves.toBe(healthy);
    expect(t.asked).toEqual([]); expect(t.events).toEqual([]);
  });

  test('a class that chants for a third of the lesson is left alone', async () => {
    const t = tools(); const chanting = answer([...say(lesson(400)), ...say(again(40, 'a', 'for', 'apple', 'b', 'for', 'ball').slice(0, 29 * 6), { at: 200, rate: 2 })]);
    await expect(rescueIfStuck(chanting, t.given)).resolves.toBe(chanting);
    expect(t.asked).toEqual([]);
  });

  test('up to 15 words in 100 may be stuck: the transcript is returned as today', async () => {
    const t = tools(); const mild = answer([...say(lesson(850)), ...say(again(150, 'fi'), { at: 425 })]);
    await expect(rescueIfStuck(mild, t.given)).resolves.toBe(mild);
    const worse = answer([...say(lesson(849)), ...say(again(151, 'fi'), { at: 425 })]);
    await expect(rescueIfStuck(worse, t.given)).resolves.not.toBe(worse);
  });

  test('a voice note or a child reading (under 300 words) is never touched', async () => {
    const t = tools(); const short = answer(say([...lesson(99), ...again(200, 'the')]));
    await expect(rescueIfStuck(short, t.given)).resolves.toBe(short);
    expect(t.asked).toEqual([]);
  });

  test('STUCK_TRANSCRIPT_RESCUE=off returns everything as it came, and the log says so when it was stuck', async () => {
    const t = tools({ seconds: 0 }); const healthy = answer(say(lesson(900))); process.env.STUCK_TRANSCRIPT_RESCUE = 'off';
    try {
      await expect(rescueIfStuck(healthy, t.given)).resolves.toBe(healthy);
      expect(t.events).toEqual([]);
      await expect(rescueIfStuck(stuckWhole, t.given)).resolves.toBe(stuckWhole);
    } finally { delete process.env.STUCK_TRANSCRIPT_RESCUE; }
    expect(t.asked).toEqual([]);
    expect(t.events).toEqual([{ level: 'warn', event: 'transcription.stuck.found', data: { words: 560, sharePct: 71, seconds: 290, language: 'ur', rescue: 'off' } }]);
  });

  test('a stuck lesson is asked again in three-minute pieces, and the pieces are joined in order', async () => {
    const t = tools(); const got = await rescueIfStuck(stuckWhole, t.given);
    expect(t.asked).toEqual(['0-180', '180-360', '360-540', '540-720']);
    expect(measure(got)).toEqual({ words: 480, stuck: 0, share: 0 });
    expect(textOf(got.tokens).slice(118, 122)).toEqual(['lafz118', 'lafz119', 'lafz1800', 'lafz1801']); // no words run together at the seam
    expect(got.language).toBe('ur');
  });

  test('every word keeps its own time in the lesson', async () => {
    const got = await rescueIfStuck(stuckWhole, tools().given);
    const first = (w) => got.tokens.find((x) => x.text.trim() === w);
    expect(first('lafz0').start_ms).toBe(0);
    expect(first('lafz1800').start_ms).toBe(180000);
    expect(first('lafz5500')).toMatchObject({ start_ms: 540000 + 55000 }); // the second speaker, 55 s into the last piece
  });

  test('speaker numbers start again in every piece: whoever says most is speaker 1 in all of them', async () => {
    const other = answer([...say(lesson(100, 7000), { speaker: '9' }), ...say(lesson(20, 7100), { at: 55, speaker: '4' })]);
    const got = await rescueIfStuck(stuckWhole, tools({ hears: { '180-360': other } }).given);
    const speaker = (w) => got.tokens.find((x) => x.text.trim() === w).speaker;
    expect([speaker('lafz0'), speaker('lafz100'), speaker('lafz7000'), speaker('lafz7100')]).toEqual(['1', '2', '1', '2']);
    expect(other.tokens[0].speaker).toBe('9'); // the piece's own answer is not changed
  });

  test('a piece that came back without speaker labels is the main speaker\'s, when the others have labels', async () => {
    const plain = answer(say(lesson(120, 7000)).map(({ speaker, ...x }) => x));
    const got = await rescueIfStuck(stuckWhole, tools({ hears: { '180-360': plain } }).given);
    const from = got.tokens.filter((x) => /lafz7\d\d\d/.test(x.text));
    expect(from).toHaveLength(120); expect(new Set(from.map((x) => x.speaker))).toEqual(new Set(['1']));
  });

  test('a lesson is cut into even pieces, with no sliver at the end', async () => {
    const t = tools({ seconds: 790 }); await rescueIfStuck(stuckWhole, t.given);
    expect(t.asked).toEqual(['0-198', '198-395', '395-593', '593-790']);
  });

  test('a recording of up to four and a half minutes goes straight to one-minute pieces', async () => {
    const t = tools({ seconds: 200 }); await rescueIfStuck(stuckWhole, t.given);
    expect(t.asked).toEqual(['0-67', '67-133', '133-200']);
  });

  test('a piece that is still stuck is asked again in one-minute pieces, and only that piece', async () => {
    const t = tools({ hears: { '180-360': answer(say(again(300, 'fi'))) } }); const got = await rescueIfStuck(stuckWhole, t.given);
    expect(t.asked).toEqual(['0-180', '180-360', '360-540', '540-720', '180-240', '240-300', '300-360']);
    expect(measure(got).stuck).toBe(0);
    expect(got.tokens.find((x) => x.text.trim() === 'lafz2400').start_ms).toBe(240000);
  });

  test('a piece nobody answered is asked again the same way', async () => {
    const t = tools({ hears: { '0-180': new Error('busy') } }); const got = await rescueIfStuck(stuckWhole, t.given);
    expect(t.asked.slice(4)).toEqual(['0-60', '60-120', '120-180']);
    expect(measure(got).stuck).toBe(0);
  });

  describe('the last-resort model', () => {
    const loop = answer(say(again(300, 'fi'))); const stillStuck = { '180-360': loop, '240-300': loop };

    test('hears only what is still stuck after the one-minute pieces', async () => {
      const t = tools({ hears: stillStuck, elsewhere: { any: { text: lesson(50, 9000).join(' '), language: 'ur', tokens: [], source: 'whisper' } } });
      const got = await rescueIfStuck(stuckWhole, t.given);
      expect(t.askedElsewhere).toEqual(['240-300']);
      expect(measure(got).stuck).toBe(0);
      const words = got.tokens.filter((x) => /lafz90\d\d/.test(x.text)); expect(words).toHaveLength(50);
      expect(words[0].start_ms).toBe(240000); expect(words[49].end_ms).toBe(300000); // spread over its own minute
      expect(new Set(words.map((x) => x.speaker))).toEqual(new Set(['1'])); // it does not tell speakers apart
      expect(words.every((x) => x.confidence === 0.5)).toBe(true); // what the bot already gives a transcript without speakers
    });

    test('is never asked when the caller may not use it', async () => {
      const t = tools({ hears: { ...stillStuck, '180-240': loop, '300-360': loop } });
      await expect(rescueIfStuck(stuckWhole, t.given)).rejects.toMatchObject({ code: 'TRANSCRIPT_STUCK' });
      expect(t.askedElsewhere).toEqual([]);
    });

    test('that gets stuck as well does not make the transcript healthy', async () => {
      const t = tools({ hears: { ...stillStuck, '180-240': loop, '300-360': loop }, elsewhere: { any: { text: again(200, 'you').join(' '), tokens: [] } } });
      await expect(rescueIfStuck(stuckWhole, t.given)).rejects.toMatchObject({ code: 'TRANSCRIPT_STUCK' });
      expect(t.askedElsewhere).toEqual(['180-240', '240-300', '300-360']);
    });

    test('a whole lesson heard by it stays text without tokens, as its answers are today', async () => {
      const down = new Error('down'); const text = lesson(40, 50).join(' ');
      const t = tools({ seconds: 100, hears: { '0-50': down, '50-100': down }, elsewhere: { any: { text, language: 'ur', tokens: [] } } });
      const got = await rescueIfStuck(stuckWhole, t.given);
      expect(got).toEqual({ text: `${text} ${text}`, language: 'ur', tokens: [] });
    });
  });

  test('one stuck minute in a long lesson is kept, when the whole is under the limit', async () => {
    const loop = answer(say(again(60, 'fi'))); const t = tools({ hears: { '180-360': loop, '240-300': loop } });
    const got = await rescueIfStuck(stuckWhole, t.given);
    const m = measure(got); expect(m.stuck).toBe(60); expect(m.share).toBeLessThanOrEqual(LIMITS.SHARE);
  });

  test('a part that nobody could hear is never passed over in silence', async () => {
    const down = new Error('down'); const t = tools({ hears: { '180-360': down, '240-300': down }, elsewhere: { any: down } });
    await expect(rescueIfStuck(stuckWhole, t.given)).rejects.toMatchObject({ code: 'TRANSCRIPT_STUCK' });
    expect(t.askedElsewhere).toEqual(['240-300']);
  });

  test('a part in which nothing was said is fine', async () => {
    const got = await rescueIfStuck(stuckWhole, tools({ hears: { '180-360': { text: '', language: null, tokens: [] } } }).given);
    expect(measure(got).words).toBe(360);
    expect(got.language).toBe('ur');
  });

  test('a voice recording without speaker labels stays without them', async () => {
    const plain = (n) => answer(say(lesson(80, n)).map(({ speaker, ...t }) => t)); const loop = answer(say(again(300, 'fi')));
    const t = tools({ seconds: 120, hears: { '0-60': plain(0), '60-120': loop }, elsewhere: { any: { text: lesson(30, 500).join(' '), language: 'ur', tokens: [] } } });
    const got = await rescueIfStuck(stuckWhole, t.given);
    expect(got.tokens).toHaveLength(110); expect(got.tokens.some((x) => x.speaker)).toBe(false);
  });

  test('when the length is not known, the last word of the first answer stands in for it', async () => {
    const t = tools({ seconds: 0 }); t.given.cut = async (file, offsets) => { t.offsets = offsets; return ['x']; };
    t.given.hear = async () => answer(say(lesson(50)));
    await rescueIfStuck(stuckWhole, t.given);
    expect(t.offsets).toEqual([expect.closeTo(stuckWhole.tokens.at(-1).end_ms / 2000, 1)]); // 290 s: two pieces
    t.offsets = null; t.given.seconds = async () => { throw new Error('ffprobe exited with code 1'); };
    await rescueIfStuck(stuckWhole, t.given);
    expect(t.offsets).toHaveLength(1);
  });

  test('never more than four are asked at the same time', async () => {
    let now = 0; let most = 0; const t = tools({ seconds: 45 * 60 }); const hear = t.given.hear;
    t.given.hear = async (f) => { now += 1; most = Math.max(most, now); await new Promise((r) => setTimeout(r, 2)); now -= 1; return hear(f); };
    await rescueIfStuck(stuckWhole, t.given);
    expect(t.asked).toHaveLength(15); expect(most).toBe(4);
  });

  test('it stops asking after four minutes and fails', async () => {
    let clock = 0; const t = tools({ seconds: 45 * 60, now: () => clock }); const hear = t.given.hear;
    t.given.hear = async (f) => { clock += 30000; return hear(f); };
    await expect(rescueIfStuck(stuckWhole, t.given)).rejects.toMatchObject({ code: 'TRANSCRIPT_STUCK' });
    expect(t.asked.length).toBeLessThan(15);
  });

  test('when the time is up, what was heard so far decides', async () => {
    let clock = 0; const loop = answer(say(again(60, 'fi'))); const t = tools({ seconds: 45 * 60, now: () => clock, hears: { '180-360': loop } });
    const hear = t.given.hear; t.given.hear = async (f) => { const a = await hear(f); if (t.asked.length === 15) clock = LIMITS.TIME_LIMIT_MS + 1; return a; };
    const got = await rescueIfStuck(stuckWhole, t.given);
    expect(t.asked).toHaveLength(15); // all three-minute pieces, and no one-minute piece after them
    expect(measure(got).stuck).toBe(60);
  });

  test.each([
    ['breaks', async () => { throw new Error('ffmpeg exited with code 1'); }, 'ffmpeg exited with code 1'],
    ['gives no pieces', async () => [], 'no pieces'],
  ])('when cutting %s, the whole recording goes to the last-resort model; without one it fails, and the log says why', async (_, cut, why) => {
    const t = tools({ cut, elsewhere: { '0-720': answer(say(lesson(700))) } });
    expect(textOf((await rescueIfStuck(stuckWhole, t.given)).tokens)).toHaveLength(700);
    expect(t.askedElsewhere).toEqual(['0-720']);

    const alone = tools({ cut });
    await expect(rescueIfStuck(stuckWhole, alone.given)).rejects.toMatchObject({ code: 'TRANSCRIPT_STUCK' });
    expect(alone.events.map((e) => e.event)).toEqual(['transcription.stuck.found', 'transcription.stuck.failed']);
    expect(alone.events[1].data).toMatchObject({ pieces: 1, stillStuck: 1, cutError: why });
  });

  test('each step leaves one line in the log, with numbers and none of the words', async () => {
    const t = tools({ hears: { '180-360': new Error('busy') } }); await rescueIfStuck(stuckWhole, t.given);
    expect(t.events.map((e) => [e.level, e.event])).toEqual([['warn', 'transcription.stuck.found'], ['info', 'transcription.stuck.rescued']]);
    expect(t.events[0].data).toMatchObject({ words: 560, sharePct: 71, seconds: 720, language: 'ur' });
    expect(t.events[1].data).toMatchObject({ pieces: 6, lastResort: 0, words: 720, sharePct: 0 });
    expect(JSON.stringify(t.events)).not.toMatch(/lafz|"fi"/);
  });

  test('a rescue that fails says so in the log, and its message gives the teacher\'s words away nowhere', async () => {
    const loop = answer(say(again(300, 'fi'))); const t = tools({ hears: { '0-180': loop, '0-60': loop, '60-120': loop, '120-180': loop } });
    const err = await rescueIfStuck(stuckWhole, t.given).catch((e) => e);
    expect(err.message).toMatch(/stuck/i); expect(err.message).not.toMatch(/timeout|network|connection|lafz|\bfi\b/);
    expect(t.events.map((e) => [e.level, e.event])).toEqual([['warn', 'transcription.stuck.found'], ['error', 'transcription.stuck.failed']]);
    expect(t.events[1].data).toMatchObject({ stillStuck: 3, notHeard: 0 });
  });
});
