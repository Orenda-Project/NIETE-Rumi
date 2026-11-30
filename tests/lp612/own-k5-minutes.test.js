/**
 * bd-1m511c — a grades 1–5 "Make my own" print shows the minutes of ALL five parts.
 *
 * Since bd-snkn32.30 the gate makes the opening, I Do, We Do, You Do and the check each carry minutes that add up to
 * the day's period, but the page (lp-k5-own-render.js) clocked only I Do / We Do / You Do, so the printed numbers
 * never added up to the period she reads in the header. Now the opening (hook.minutes) and the check (wrap.minutes)
 * print theirs too; a part with no minutes prints none, as before.
 */
const { renderK5Own } = require('../../bot/shared/services/lp-k5-own-render');

const script = (over = {}) => ({
  meta: { grade: 3, subject: 'English', topic: 'Sounds', minutes: 30, day: 2 },
  goal: 'Blend wh words.',
  hook: { minutes: 3, warmUp: { teacherAsks: 'What sound?', expectedAnswer: 'wh' } },
  iDo: { minutes: 6, steps: [{ say: 'I blend wh.' }] },
  weDo: { minutes: 10, action: 'Whole class blends.' },
  youDo: { minutes: 9, action: 'Each child does Activity 1.', problems: [{ prompt: 'Q1' }] },
  wrap: { minutes: 2, exitOptions: [{ prompt: 'Say one wh word.' }], homework: 'Read p.5' },
  ...over,
});

/** The minutes printed in each section's title, by section class. */
function clock(html) {
  const out = {};
  const re = /<section class="sec" style="--c:var\(--([a-z]+)\)"><div class="sh">([\s\S]*?)<\/div>/g;
  let m;
  while ((m = re.exec(html))) {
    const t = /<span class="t">([^<]+)′<\/span>/.exec(m[0]);
    out[m[1]] = t ? t[1] : null;
  }
  return out;
}

describe('bd-1m511c — the print clocks every part', () => {
  it('opening and check print their minutes beside I Do, We Do, You Do', () => {
    const c = clock(renderK5Own(script()));
    expect(c).toMatchObject({ open: '3', explain: '6', we: '10', you: '9', check: '2' });
  });

  it('a part with no minutes prints none', () => {
    const s = script();
    delete s.hook.minutes;
    delete s.wrap.minutes;
    const c = clock(renderK5Own(s));
    expect(c.open).toBeNull();
    expect(c.check).toBeNull();
    expect(c.explain).toBe('6');
  });

  it('Urdu digits in an Urdu plan', () => {
    const c = clock(renderK5Own(script(), { lang: 'ur' }));
    expect(c.open).toBe('۳');
    expect(c.check).toBe('۲');
    expect(c.explain).toBe('۶'); // the same digits as the header's (the reviewer, bd-snkn32.17)
  });
});
