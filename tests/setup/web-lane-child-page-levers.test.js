/**
 * bd-kbo9h0.31.27 — the levers the web lane's child-page drivers use for the scenarios moved from training.feature.
 * Each one stands in for something the lane cannot wait for or does not hold, so each is pinned to the product code
 * it mirrors: a lever that drifts from it would pass scenarios the product no longer satisfies.
 *
 *   niete_clipwarm_tick.cjs        makes the queue service's sweep-tick call for the clip warm job, word for word
 *   challengedraw.cjs        loads the challenge months from the registry seed migration (not invented rows)
 *   practicedoor.cjs pickArm the phone-group arm, computed with the product's own draw (ab-assign armFor, arm.js SALT)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

describe('the clip warm lever is the sweep tick\'s own call', () => {
  const worker = read('bot/workers/sqs-worker.js');
  const lever = read('.claude/qa/shared/niete_clipwarm_tick.cjs');
  test('the worker tick calls switchOn() then daily()', () => {
    expect(worker).toContain('if (await ClipWarm.switchOn()) await ClipWarm.daily();');
  });
  test('the lever makes the same two calls, in that order, per tick', () => {
    expect(lever).toMatch(/const on = await ClipWarm\.switchOn\(\);\s*\n\s*const out = on \? await ClipWarm\.daily\(\{ now \}\) : null;/);
  });
  // Which databases it refuses: tests/e2e-mock/test-tools-refuse-real-databases.test.js runs it.
  test('the lever stands in for the voice only', () => {
    expect(lever).toMatch(/require\.resolve\(P\('services\/tts'\)\)/);
    expect((lever.match(/require\.cache\[/g) || []).length).toBe(1);
  });
});

describe('the challenge months come from the registry seed migration', () => {
  test('the driver\'s pattern finds the seed\'s challenge_periods insert', () => {
    const drv = read('.claude/qa/web/features/web-quiz-child-page/challengedraw.cjs');
    const seed = read('bot/database/migrations/web_quiz_challenge_registry_seed.sql');
    expect(drv).toContain("web_quiz_challenge_registry_seed.sql");
    const m = seed.match(/INSERT INTO public\.challenge_periods[\s\S]*?ON CONFLICT \(period_id\) DO NOTHING;/);
    expect(m).not.toBeNull();
    expect(m[0]).toMatch(/'2026-12'/);
  });
});

describe('the practice door\'s phone-group arm is the product\'s draw', () => {
  const AB = require(path.join(ROOT, 'bot/shared/services/ab-assign.service.js'));
  const Arm = require(path.join(ROOT, 'bot/shared/services/quiz/test-practice/arm.js'));
  const { pickArm } = require(path.join(ROOT, '.claude/qa/web/features/web-quiz-child-page/lib.cjs'));
  test('pickArm(key) is armFor over the test\'s SALT and shares', () => {
    for (let i = 0; i < 50; i++) {
      const key = 'dv:' + crypto.randomBytes(16).toString('hex');
      expect(pickArm(AB, Arm, key)).toBe(AB.armFor(Arm.SALT, key, { ...Arm.SHARES_BP }));
    }
  });
  test('it agrees with drawArm (the door\'s own draw) for a child not in force_b', () => {
    const flag = Arm.parseFlag(true);
    for (let i = 0; i < 50; i++) {
      const key = 'pg:' + crypto.randomBytes(16).toString('hex');
      // drawArm needs the registry to serve B (assignArm G1); the test id is in ab/registry.json
      const drawn = Arm.drawArm({ flag, studentId: crypto.randomUUID(), groupKey: key, assign: (t) => AB.assignArm(t, { log: () => {} }) });
      expect(pickArm(AB, Arm, key)).toBe(drawn);
    }
  });
});
