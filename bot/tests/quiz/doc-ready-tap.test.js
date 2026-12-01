'use strict';
/**
 * bd-t9mxp.1 — the teacher taps "Send it" on the document_ready template.
 *
 * The tap is an inbound message, so her window is open again: the delivery is re-run
 * through the path that already owns it and its access checks — the quiz hand-out's
 * resend (same code, never a second mint) and the portal's own register send (which
 * checks the list is hers, or that she is the principal for the staff register).
 * The payload never decides WHO gets the document: it always goes to the tapper.
 */
jest.mock('../../shared/utils/logger', () => ({ logToFile: jest.fn() }));

const Tap = require('../../shared/services/doc-ready-tap');

const FROM = '+92300FIXTURE1';
const ME = { id: 'u-me' };

function deps(over = {}) {
  return {
    quizOwner: jest.fn(async () => 'u-me'),
    resendQuiz: jest.fn(async () => ({ ok: true })),
    sendRegister: jest.fn(async () => ({ delivered: true })),
    ...over,
  };
}

test('not our payload → not handled, nothing called', async () => {
  const d = deps();
  expect(await Tap.handleTap('observe_report_x', FROM, ME, d)).toBe(false);
  expect(d.resendQuiz).not.toHaveBeenCalled();
});

test('quiz tap → the hand-out is resent to the tapper, never a first send', async () => {
  const d = deps();
  expect(await Tap.handleTap('doc_ready_quiz_q-1', FROM, ME, d)).toBe(true);
  expect(d.quizOwner).toHaveBeenCalledWith('q-1');
  expect(d.resendQuiz).toHaveBeenCalledWith('q-1', FROM);
});

test('quiz tap from someone who does not own the quiz → nothing is sent', async () => {
  const d = deps({ quizOwner: jest.fn(async () => 'u-someone-else') });
  expect(await Tap.handleTap('doc_ready_quiz_q-1', FROM, ME, d)).toBe(true);
  expect(d.resendQuiz).not.toHaveBeenCalled();
});

test('staff register tap → the portal send, staff register, that month, for the tapper', async () => {
  const d = deps();
  expect(await Tap.handleTap('doc_ready_reg_staff_2026-11', FROM, ME, d)).toBe(true);
  expect(d.sendRegister).toHaveBeenCalledWith({ userId: 'u-me', listId: 'staff', month: '2026-11', staff: true });
});

test('class register tap → the portal send for that list (its own ownership check applies)', async () => {
  const d = deps();
  await Tap.handleTap('doc_ready_reg_list-9_2026-11', FROM, ME, d);
  expect(d.sendRegister).toHaveBeenCalledWith({ userId: 'u-me', listId: 'list-9', month: '2026-11', staff: false });
});

test('no user for the number, a bad register ref, or an unknown kind → handled, nothing sent', async () => {
  const d = deps();
  expect(await Tap.handleTap('doc_ready_quiz_q-1', FROM, null, d)).toBe(true);
  expect(await Tap.handleTap('doc_ready_reg_list-9', FROM, ME, d)).toBe(true);
  expect(await Tap.handleTap('doc_ready_zzz_1', FROM, ME, d)).toBe(true);
  expect(d.resendQuiz).not.toHaveBeenCalled();
  expect(d.sendRegister).not.toHaveBeenCalled();
});

test('a dependency that throws never breaks the webhook', async () => {
  const d = deps({ resendQuiz: jest.fn(async () => { throw new Error('boom'); }) });
  await expect(Tap.handleTap('doc_ready_quiz_q-1', FROM, ME, d)).resolves.toBe(true);
});
