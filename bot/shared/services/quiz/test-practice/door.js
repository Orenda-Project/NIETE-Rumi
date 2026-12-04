'use strict';
/**
 * The practice door (A/B test ict-quiz-practice-door). `context(st)` answers who is asking, for the finish hook and
 * for every practice call: the switch on, a genuine session token whose share code matches, an eligible child
 * (arm.js) and that child's arm. `field(body, out)` is the finish screen's `{practice_door}`: arm B, under the day's
 * cap. Switch off → `{}` and nothing past the switch is read.
 *
 * Arm: QA's force_b list → B. Else the arm the ledger (the local copy of the draw) holds; if it cannot be read, the
 * card's default_arm from ab/registry.json, with no draw and no write (ab-local-arm.js). Else, on no row, a draw by phone group (assignArm, launch gate G1),
 * recorded only once the test is in ab/registry.json, so no child is pinned to the control arm before the test
 * starts. A child whose phone already carries a drawn child joins that child's group and arm; otherwise the group
 * key is the phone binding, else the phone they play on (device_ref); with neither, their own id (logged, no ids).
 */
const path = require('path');
const AB = require('../../ab-assign.service');
const LocalArm = require('../../ab-local-arm');
const T = require('../web-quiz-token');
const Bindings = require('../child-phone-bindings.repo');
const { logToFile } = require('../../../utils/logger');
const Arm = require('./arm');
const Cap = require('./cap');
const Pool = require('./pool.repo');
const Ledger = require('./ledger');
const AbLog = require('../../ab-log-context');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..', '..');
// Tagged with ab_test/ab_unit_id (+ ab_arm once drawn) from the scope or an explicit ctx (bd-ie63nx).
const warn = (m, ctx = null) => logToFile(`⚠️ practice_door ${m}`, AbLog.tag(null, ctx));
const abLog = (m) => logToFile(m);
let registeredCache = null;

function registered() {
  if (registeredCache === null) {
    const reg = AB.readRegistry(REPO_ROOT);
    registeredCache = Boolean(reg && reg.ok && reg.entries.some((e) => e.flag_key === Arm.FLAG_KEY && e.test_id === Arm.TEST_ID));
  }
  return registeredCache;
}

async function armOf(flag, studentId) {
  const unit = { testId: Arm.TEST_ID, unitId: studentId };
  if (flag.forceB.has(studentId)) return 'b';
  // The local copy of the draw decides; unreadable → the card's default arm, no draw, nothing written (bd-b32z56.3).
  const local = await LocalArm.localArm({ testId: Arm.TEST_ID, unitId: studentId, registry: AB.readRegistry(REPO_ROOT), fallback: Arm.CONTROL });
  if (local.source === 'local' && (local.arm === 'a' || local.arm === 'b')) return local.arm;
  if (local.why === 'read_failed') return local.arm === 'b' ? 'b' : Arm.CONTROL;
  const devices = await Pool.devicesOf(studentId);
  const joined = Arm.inherit(await Ledger.readArmsOf(await Pool.childrenOn(devices, studentId)));
  if (joined && joined.meet) warn('groups meet: children drawn into different arms share a phone', unit);
  let arm; let key;
  if (joined) ({ arm, block: key } = joined);
  else {
    let bindings = [];
    try { bindings = await Bindings.activeForChild(studentId); } catch (e) { warn(`bindings ${e.message}`, unit); }
    const g = Arm.groupKeyOf(bindings, studentId, devices);
    if (g.fallback) warn('unit fallback: no phone binding or device, drawn on the child', unit);
    key = g.key;
    arm = Arm.drawArm({ flag, studentId, groupKey: key, assign: (t) => AB.assignArm(t, { log: abLog }) });
  }
  if (registered()) await Ledger.writeArm(studentId, arm, key);
  return arm;
}

async function flagOn() {
  const flag = Arm.parseFlag(await AB.readSwitch(Arm.FLAG_KEY));
  return flag.on ? flag : null;
}

/** {flag, s, quiz, arm} for an eligible child, else null. Never throws. */
async function context(st, flag = null) {
  try {
    const f = flag || (await flagOn());
    if (!f) return null;
    const tok = T.verify(st, 's');
    if (!tok || !tok.sid) return null;
    const s = await Pool.sessionOf(tok.sid);
    if (!s || s.share_code_id !== tok.sc) return null;
    const quiz = await Pool.quizOf(s.quiz_id);
    if (!Arm.eligible(s, quiz)) return null;
    return { flag: f, s, quiz, arm: await armOf(f, s.student_id) };
  } catch (e) {
    warn(`context ${e.message}`);
    return null;
  }
}

/** Rounds the child may still play today (0 = capped). */
async function roundsLeft(studentId, now = new Date()) {
  const n = Pool.roundsSince(await Pool.practiceRows(studentId), Cap.pktDayStart(now));
  return Math.max(0, Cap.ROUNDS_PER_DAY - n);
}

async function field(body = {}, out = {}, { now = new Date() } = {}) {
  try {
    const flag = await flagOn();
    if (!flag || !out || !out.score) return {};
    const ctx = await context(body.st, flag);
    if (!ctx || ctx.arm !== 'b') return {};
    const ab = { testId: Arm.TEST_ID, arm: ctx.arm, unitId: ctx.s.student_id };
    const left = await AbLog.run(ab, () => roundsLeft(ctx.s.student_id, now));
    return left > 0 ? { practice_door: { rounds_left: left } } : {};
  } catch (e) {
    warn(`field ${e.message}`);
    return {};
  }
}

module.exports = { context, roundsLeft, field, _reset: () => { registeredCache = null; } };
