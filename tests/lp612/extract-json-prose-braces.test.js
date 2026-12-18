/**
 * bd-ehz254.55 — a revision reply that opens with prose containing braces.
 *
 * Prod, 17 Dec 05:13Z: the model answered "Looking at the defects: MATH_LEAK from `\overparen{XAY}` ..."
 * and only then the lesson JSON. The brace scan started at the first '{' — the LaTeX `{XAY}` — failed to
 * parse that, and gave up, so the page-fixing revision was thrown away and an over-cap lesson went out.
 * A candidate that does not parse must not end the scan while a later '{' may still hold the object.
 */
const { extractJson } = require('../../bot/shared/services/lp612-author.service');

describe('extractJson skips braces in leading prose', () => {
  test('LaTeX braces before the JSON object do not hide it', () => {
    const reply = 'Looking at the defects: MATH_LEAK from `\\overparen{XAY}` used as plain text.\n\n'
      + '{"lesson_id": "g9_math_07", "sections": [{"id": "introduction", "minutes": 5}]}';
    expect(extractJson(reply)).toEqual({ lesson_id: 'g9_math_07', sections: [{ id: 'introduction', minutes: 5 }] });
  });

  test('several brace groups in prose are all skipped', () => {
    const reply = 'Fix {a} and {b, c} first, then:\n{"ok": true}';
    expect(extractJson(reply)).toEqual({ ok: true });
  });

  test('a reply with only a broken object still fails loudly', () => {
    expect(() => extractJson('Here: {XAY} and nothing else')).toThrow(/does not parse/);
  });

  test('no brace at all still says so', () => {
    expect(() => extractJson('no json here')).toThrow(/no JSON object/);
  });
});

describe('a broken lesson never yields one of its inner objects', () => {
  test('a broken outer object with a valid inner object still fails', () => {
    const reply = '{"lesson_id": "x", "sections": [{"id": "introduction"} {"id": "practice"}]}';
    expect(() => extractJson(reply)).toThrow(/does not parse/);
  });
});

describe('a broken lesson never yields one of its inner objects', () => {
  test('a broken outer object with a valid inner object still fails', () => {
    const reply = '{"lesson_id": "x", "sections": [{"id": "introduction"} {"id": "practice"}]}';
    expect(() => extractJson(reply)).toThrow(/does not parse/);
  });
});
