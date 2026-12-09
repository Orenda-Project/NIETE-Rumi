'use strict';
/**
 * bd-k10vyi (queue #423, operator 9 Dec 2026) — who is the coach in a debrief, decided from what is said.
 *
 * Today the voice with the most words is called "Coach" (speaker-roles.js). A coach who asks and waits talks less than
 * the teacher, so the label lands on the teacher: 70 of 144 Coach/Teacher-labelled debriefs in the latest 200 were
 * swapped (49%), and 15 of 40 in the eval set. A small-model role pass, told to ALWAYS guess, named the coach right in
 * 39 of 40 with 0 wrong (page https://claude.ai/artifact/BGCLCpVpKmVSQTC7F5iwvo).
 *
 * The pass runs after Soniox and before the transcript is stored. gpt-6-luna, then claude-haiku-5.5, then the old
 * word-count rule. It is behind app_settings `debrief_role_pass` (off = undo, and off when the row is absent or
 * unreadable). New debriefs only. The judge prompt is untouched.
 */
const RP = require('../../shared/services/observe/debrief-role-pass');
const Switch = require('../../shared/services/observe/debrief-role-pass-switch');

// A swapped debrief: the teacher talks most, so the word-count rule named her "Coach".
const SWAPPED = [
  '[00:03] Teacher (UR): Thank you for having me in your class today. What did you like about it?',
  '[00:15] Coach (UR): I tried the new activity with the counters. The children enjoyed it and most of them finished the task, and then we did the second page together as a group.',
  '[00:52] Teacher (UR): What will you do next time to make sure the quiet ones answer too?',
  '[01:05] Coach (UR): Next time I will ask them to talk to a partner first, and then I will pick someone to share the answer with everybody in the class.',
].join('\n\n');
const NEUTRAL = SWAPPED.replace(/Teacher \(/g, 'Speaker 1 (').replace(/Coach \(/g, 'Speaker 2 (');
const THREE = `${SWAPPED}\n\n[01:30] Speaker 3 (UR): Sorry to interrupt, the head teacher is calling.`;

const lines = (t) => t.split('\n\n').map((l) => l.replace(/^\[[\d:]+\] ([^(]+?) \(.*$/, '$1'));

function deps(answers, over = {}) {
  const calls = [];
  const queue = Array.isArray(answers) ? [...answers] : [answers];
  return {
    calls,
    enabled: async () => true,
    llm: {
      completeJson: jest.fn(async (prompt, opts) => {
        calls.push({ prompt, opts });
        const next = queue.length > 1 ? queue.shift() : queue[0];
        if (next instanceof Error) throw next;
        return { result: next, usage: {} };
      }),
    },
    log: jest.fn(),
    now: () => new Date('2026-12-09T12:00:00Z'),
    ...over,
  };
}
const answer = (officer, teacher, extra = {}) => ({ officer_voice: officer, teacher_voice: teacher, confidence: 'high', evidence: 'A thanks the teacher for having them in class', ...extra });

describe('the switch', () => {
  test('the app_settings key and what counts as on', () => {
    expect(Switch.KEY).toBe('debrief_role_pass');
    expect(Switch.isOn(true)).toBe(true);
    expect(Switch.isOn('true')).toBe(true);
    expect(Switch.isOn(' TRUE ')).toBe(true);
    for (const v of [false, 'false', 'yes', 1, null, undefined, '']) expect(Switch.isOn(v)).toBe(false);
  });
});

describe('relabel: a swapped debrief', () => {
  test('Coach and Teacher trade places, both at once, and the answer is stored for audit', async () => {
    // Voice A = Teacher-labelled (opens, thanks, asks); Voice B = Coach-labelled (talks most).
    const d = deps(answer('A', 'B', { confidence: 'high', evidence: 'A says thank you for having me in your class' }));
    const r = await RP.relabel({ transcript: SWAPPED, sessionId: 's1' }, d);
    expect(lines(r.transcript)).toEqual(['Coach', 'Teacher', 'Coach', 'Teacher']);
    expect(r.transcript).toMatch(/^\[00:03\] Coach \(UR\): Thank you for having me/);
    expect(r.role_pass).toEqual(expect.objectContaining({
      version: 1, model_job: 'coaching.debriefRolePass', used_fallback: false, confidence: 'high',
      evidence: 'A says thank you for having me in your class', changed: true, at: '2026-12-09T12:00:00.000Z',
      label_map: { Teacher: 'Coach', Coach: 'Teacher' },
    }));
  });

  test('already right: the transcript is returned as it was and changed is false', async () => {
    const d = deps(answer('B', 'A'));
    const r = await RP.relabel({ transcript: SWAPPED, sessionId: 's1' }, d);
    expect(r.transcript).toBe(SWAPPED);
    expect(r.role_pass.changed).toBe(false);
  });
});

describe('relabel: always a guess, never Speaker 1/2', () => {
  test('neutral Speaker 1/2 become Coach and Teacher', async () => {
    const d = deps(answer('A', 'B', { confidence: 'low' }));
    const r = await RP.relabel({ transcript: NEUTRAL, sessionId: 's2' }, d);
    expect(lines(r.transcript)).toEqual(['Coach', 'Teacher', 'Coach', 'Teacher']);
    expect(r.role_pass.confidence).toBe('low');
    expect(r.role_pass.label_map).toEqual({ 'Speaker 1': 'Coach', 'Speaker 2': 'Teacher' });
  });

  test('a third voice is Other', async () => {
    const d = deps(answer('A', 'B'));
    const r = await RP.relabel({ transcript: THREE, sessionId: 's3' }, d);
    expect(lines(r.transcript)).toEqual(['Coach', 'Teacher', 'Coach', 'Teacher', 'Other']);
  });

  test('a second extra voice is Other 2', async () => {
    const four = `${THREE}\n\n[01:40] Speaker 4 (UR): Hello?`;
    const d = deps(answer('A', 'B'));
    const r = await RP.relabel({ transcript: four, sessionId: 's3' }, d);
    expect(lines(r.transcript).slice(-2)).toEqual(['Other', 'Other 2']);
  });

  test('an unsure answer is not accepted: it goes to the fallback model', async () => {
    const d = deps([answer('unsure', 'unsure', { confidence: 'low' }), answer('A', 'B')]);
    const r = await RP.relabel({ transcript: SWAPPED, sessionId: 's4' }, d);
    expect(d.calls).toHaveLength(2);
    expect(r.role_pass.used_fallback).toBe(true);
    expect(lines(r.transcript)[0]).toBe('Coach');
  });

  test('the same voice named officer and teacher is not accepted', async () => {
    const d = deps([answer('A', 'A'), answer('B', 'A')]);
    const r = await RP.relabel({ transcript: SWAPPED, sessionId: 's4' }, d);
    expect(r.role_pass.used_fallback).toBe(true);
    expect(lines(r.transcript)[0]).toBe('Teacher');
  });

  test('a missing teacher with two voices is the other voice', async () => {
    const d = deps({ officer_voice: 'A', confidence: 'medium', evidence: 'x' });
    const r = await RP.relabel({ transcript: SWAPPED, sessionId: 's4' }, d);
    expect(lines(r.transcript)).toEqual(['Coach', 'Teacher', 'Coach', 'Teacher']);
  });

  test('a confidence outside high/medium/low is stored as low', async () => {
    const d = deps(answer('A', 'B', { confidence: 'very sure' }));
    const r = await RP.relabel({ transcript: SWAPPED, sessionId: 's4' }, d);
    expect(r.role_pass.confidence).toBe('low');
  });
});

describe('relabel: the prompt', () => {
  test('is the tested always-guess prompt, voices hidden as Voice A/B', async () => {
    const d = deps(answer('A', 'B'));
    await RP.relabel({ transcript: SWAPPED, sessionId: 's5' }, d);
    const { prompt, opts } = d.calls[0];
    expect(prompt).toContain('Always commit to your best educated guess: never answer "unsure".');
    expect(prompt).toContain('Decide from what is said, never from how much each voice talks.');
    expect(prompt).toContain('[00:03] Voice A: Thank you for having me in your class today.');
    expect(prompt).not.toMatch(/\bCoach \(|\bTeacher \(|Speaker \d/);
    expect(prompt).toMatch(/JSON/);
    expect(opts).toEqual(expect.objectContaining({ job: 'coaching.debriefRolePass', maxTokens: 4000, keepScript: true }));
  });

  test('a long transcript goes as its first 2,400 characters, a marker and its last 700', () => {
    const long = Array.from({ length: 60 }, (_, i) => `[${String(i).padStart(2, '0')}:00] ${i % 2 ? 'Coach' : 'Teacher'} (UR): ${'word '.repeat(30)}end${i}`).join('\n\n');
    const p = RP.buildPrompt(long).prompt;
    const body = p.slice(p.indexOf('TRANSCRIPT EXCERPT:\n') + 'TRANSCRIPT EXCERPT:\n'.length);
    expect(body).toContain('\n[...]\n');
    const [head, tail] = body.split('\n[...]\n');
    expect(head).toHaveLength(2400);
    expect(tail).toHaveLength(700);
    expect(tail.endsWith('end59')).toBe(true);
  });
});

describe('relabel: the chain luna -> haiku -> the old rule', () => {
  test('luna throws: haiku answers, used_fallback', async () => {
    const d = deps([new Error('upstream 503'), answer('A', 'B')]);
    const r = await RP.relabel({ transcript: SWAPPED, sessionId: 's6' }, d);
    expect(d.calls.map((c) => c.opts.job)).toEqual(['coaching.debriefRolePass', 'coaching.debriefRolePassFallback']);
    expect(r.role_pass).toEqual(expect.objectContaining({ used_fallback: true, model_job: 'coaching.debriefRolePassFallback' }));
  });

  test('both fail: null, so the stored transcript keeps the word-count labels', async () => {
    const d = deps([new Error('a'), new Error('b')]);
    const r = await RP.relabel({ transcript: SWAPPED, sessionId: 's6' }, d);
    expect(r).toBeNull();
    expect(d.log).toHaveBeenCalledWith(expect.stringMatching(/role pass/i), expect.objectContaining({ sessionId: 's6' }), 'warn');
  });

  test('an answer that is not JSON or names a voice that is not there is a miss', async () => {
    const d = deps(['nonsense', answer('Z', 'B')]);
    expect(await RP.relabel({ transcript: SWAPPED, sessionId: 's6' }, d)).toBeNull();
  });
});

describe('relabel: when it does not run', () => {
  test('switch off: no model call, null', async () => {
    const d = deps(answer('A', 'B'), { enabled: async () => false });
    expect(await RP.relabel({ transcript: SWAPPED, sessionId: 's7' }, d)).toBeNull();
    expect(d.calls).toHaveLength(0);
  });

  test('switch read throws: off', async () => {
    const d = deps(answer('A', 'B'), { enabled: async () => { throw new Error('settings down'); } });
    expect(await RP.relabel({ transcript: SWAPPED, sessionId: 's7' }, d)).toBeNull();
    expect(d.calls).toHaveLength(0);
  });

  test('a single voice has nothing to decide: no call', async () => {
    const one = '[00:03] Speaker 1 (UR): Hello there, this is only one voice talking for a long time.';
    const d = deps(answer('A', 'A'));
    expect(await RP.relabel({ transcript: one, sessionId: 's7' }, d)).toBeNull();
    expect(d.calls).toHaveLength(0);
  });

  test('a transcript that is not in the labelled format is left alone', async () => {
    const d = deps(answer('A', 'B'));
    expect(await RP.relabel({ transcript: 'FO: hello. Mwalimu: hi.', sessionId: 's7' }, d)).toBeNull();
    expect(d.calls).toHaveLength(0);
  });
});

describe('the model jobs', () => {
  test('both are in the registry: luna first, Haiku 5.5 behind it, replies read as whole JSON', () => {
    const R = require('../../shared/config/model-registry');
    expect(R.JOBS['coaching.debriefRolePass']).toEqual(expect.objectContaining({ default: 'gpt-6-luna', site: 'shared/services/observe/debrief-role-pass.js' }));
    expect(R.JOBS['coaching.debriefRolePassFallback']).toEqual(expect.objectContaining({ default: 'anthropic/claude-haiku-5.5', site: 'shared/services/observe/debrief-role-pass.js' }));
    expect(R.JSON_REPAIRED_BY_CALLER['coaching.debriefRolePass']).toBe('whole');
    expect(R.JSON_REPAIRED_BY_CALLER['coaching.debriefRolePassFallback']).toBe('whole');
    expect(R.modelFor('coaching.debriefRolePass')).toBe('gpt-6-luna');
  });
});
