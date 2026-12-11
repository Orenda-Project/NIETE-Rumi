/**
 * bd-4b0l9b.1 — an FLN (Reading Hour / Numeracy) plan picked for a Digital Coaching recording.
 *
 * FLN plans have no PDF the bot can fetch; the portal holds the corpus. So the portal turns the picked plan
 * into its plain text, and the bot grades the lesson against that text (the same path as a pasted plan).
 */
const Svc = require('../../dashboard/services/fln-coaching-plan');

const PLAN = {
  id: '10208', title: 'Counting to 10', lang: 'en', subject: 'num', minutes: { total: 35 },
  slo: ['Count objects to 10'], resources: ['Bottle caps'],
  setup: [{ kind: 'say', text: 'Put caps on each desk' }],
  sections: [
    { kind: 'opening', minutes: 5, groups: [{ header: 'Warm up', items: [{ kind: 'say', text: 'Let us **count**' }, { kind: 'ask', text: 'How many?' }, { kind: 'answer', text: 'Ten' }] }] },
    { kind: 'practice', groups: [{ level: 'beginner', items: [{ text: 'Count 5 caps' }] }] },
  ],
  homework: 'Count spoons at home',
};

describe('flnPlanText', () => {
  test('carries the title, outcomes, materials, setup, every section move and the homework, in order', () => {
    const t = Svc.flnPlanText(PLAN);
    const order = ['Counting to 10', 'Count objects to 10', 'Bottle caps', 'Put caps on each desk', 'Opening', 'Warm up',
      'Say: Let us count', 'Ask: How many?', 'Answer: Ten', 'Practice', 'Beginner', 'Count 5 caps', 'Homework', 'Count spoons at home'];
    let at = -1;
    for (const s of order) {
      const i = t.indexOf(s);
      expect({ s, found: i > at }).toEqual({ s, found: true });
      at = i;
    }
    expect(t).not.toMatch(/\*\*/);
  });

  test('an Urdu plan gets Urdu labels', () => {
    const t = Svc.flnPlanText({ ...PLAN, lang: 'ur' });
    expect(t).toContain('کہیں:');
    expect(t).toContain('آغاز');
  });

  test('a plan with no moves gives null, not a title alone', () => {
    expect(Svc.flnPlanText({ id: '1', title: 'Empty', sections: [] })).toBeNull();
    expect(Svc.flnPlanText(null)).toBeNull();
  });
});

describe('resolveFlnPick', () => {
  const corpus = (over = {}) => ({
    ensure: jest.fn().mockResolvedValue(true),
    plan: jest.fn((id) => (id === '10208' ? PLAN : null)),
    isHidden: jest.fn().mockReturnValue(false),
    ...over,
  });
  const on = jest.fn().mockResolvedValue(true);

  test('a served plan for a teacher with the picker on → its text', async () => {
    const out = await Svc.resolveFlnPick({ userId: 'u1', flnId: '10208' }, { corpus: corpus(), flagOn: on });
    expect(out.text).toContain('Counting to 10');
    expect(on).toHaveBeenCalledWith('u1');
  });

  test('picker off → plan_not_found, the corpus is never read', async () => {
    const c = corpus();
    const out = await Svc.resolveFlnPick({ userId: 'u1', flnId: '10208' }, { corpus: c, flagOn: jest.fn().mockResolvedValue(false) });
    expect(out).toEqual({ reason: 'plan_not_found' });
    expect(c.plan).not.toHaveBeenCalled();
  });

  test('a failed flag read is off', async () => {
    const out = await Svc.resolveFlnPick({ userId: 'u1', flnId: '10208' }, { corpus: corpus(), flagOn: jest.fn().mockRejectedValue(new Error('db')) });
    expect(out).toEqual({ reason: 'plan_not_found' });
  });

  test('not a plan id, an unknown plan, or a hidden plan → plan_not_found', async () => {
    for (const flnId of ['abc', '', '1'.repeat(12), 10208]) {
      // eslint-disable-next-line no-await-in-loop
      expect(await Svc.resolveFlnPick({ userId: 'u1', flnId }, { corpus: corpus(), flagOn: on })).toEqual({ reason: 'plan_not_found' });
    }
    expect(await Svc.resolveFlnPick({ userId: 'u1', flnId: '999' }, { corpus: corpus(), flagOn: on })).toEqual({ reason: 'plan_not_found' });
    expect(await Svc.resolveFlnPick({ userId: 'u1', flnId: '10208' }, { corpus: corpus({ isHidden: () => true }), flagOn: on })).toEqual({ reason: 'plan_not_found' });
  });

  test('corpus not loaded → plan_not_ready', async () => {
    const out = await Svc.resolveFlnPick({ userId: 'u1', flnId: '10208' }, { corpus: corpus({ ensure: jest.fn().mockResolvedValue(false) }), flagOn: on });
    expect(out).toEqual({ reason: 'plan_not_ready' });
  });
});
