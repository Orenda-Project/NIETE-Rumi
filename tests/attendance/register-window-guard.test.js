/**
 * bd-t9mxp.1 — the register goes through the 24-hour window guard.
 *
 * Before: sendDocument straight to the principal. Outside the window Meta accepts it
 * and refuses it later (131047), so the portal said "Sent on WhatsApp" for a file
 * that never arrived — 37 registers in the week to 30 Nov (queue #457).
 */

const mockSupabase = { from: jest.fn() };
const mockSendDocument = jest.fn().mockResolvedValue(true);
const mockDeliverDocument = jest.fn();

jest.mock('../../bot/shared/config/supabase', () => mockSupabase);
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/storage/r2', () => ({ uploadBuffer: jest.fn().mockResolvedValue('https://r2.example/r.xlsx') }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({ sendDocument: mockSendDocument }));
jest.mock('../../bot/shared/services/document-window-guard', () => ({
  ...jest.requireActual('../../bot/shared/services/document-window-guard'),
  deliverDocument: (...a) => mockDeliverDocument(...a),
}));

const delivery = require('../../bot/shared/services/attendance-register-delivery.service');

const STAFF = [{ id: 'u1', name: 'Ayesha Khan' }];
const PHONE = '+92300FIXTURE1';

function db() {
  mockSupabase.from.mockImplementation((table) => {
    if (table === 'teacher_attendance_records') {
      const chain = {
        select: () => chain, eq: () => chain, gte: () => chain, lte: () => chain,
        then: (res, rej) => Promise.resolve({ data: [], error: null }).then(res, rej),
      };
      return chain;
    }
    if (table === 'attendance_sessions') {
      const chain = { select: () => chain, eq: () => chain, gte: () => chain, lte: async () => ({ data: [], error: null }) };
      return chain;
    }
    if (table === 'student_lists') {
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'list-9', class_name: 'Grade 5', section: 'A' } }) }) }) };
    }
    if (table === 'students') {
      const q = { select: () => q, eq: () => q, order: async () => ({ data: [{ id: 's1', student_name: 'A', roll_number: 1 }] }) };
      return q;
    }
    if (table === 'schools') {
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { name: 'GGPS Dhoke Ratta' } }) }) }) };
    }
    if (table === 'users') {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { id: 'p1', phone_number: PHONE, preferred_language: 'ur' } }),
            eq: () => { const q = { is: () => q, order: async () => ({ data: STAFF }) }; return q; },
          }),
        }),
      };
    }
    return {};
  });
}

const run = () => delivery.deliverTeacherRegister({
  principalUserId: 'p1', schoolId: 'sch1', date: '2026-11-14', staff: STAFF,
});

beforeEach(() => { jest.clearAllMocks(); db(); });

it('window open: the guard runs the same free sendDocument and the register is delivered', async () => {
  mockDeliverDocument.mockImplementation(async ({ sendFree }) => ({ route: 'free', sent: await sendFree() }));
  const out = await run();
  expect(out.delivered).toBe(true);
  expect(mockSendDocument).toHaveBeenCalledTimes(1);
  const args = mockDeliverDocument.mock.calls[0][0];
  expect(args.phone).toBe(PHONE);
  expect(args.kind).toBe('reg');
  // The tap re-runs the portal's own send: the staff register, this month.
  expect(args.ref).toBe('staff_2026-11');
  expect(args.language).toBe('ur');
  expect(args.label).toContain('GGPS Dhoke Ratta');
});

it('window closed + template sent: no document, not delivered, says so', async () => {
  mockDeliverDocument.mockResolvedValue({ route: 'template', sent: true });
  const out = await run();
  expect(mockSendDocument).not.toHaveBeenCalled();
  expect(out.delivered).toBe(false);
  expect(out.error).toBe('window_closed_template_sent');
});

it('window closed + no template: not delivered, window_closed', async () => {
  mockDeliverDocument.mockResolvedValue({ route: 'skipped', sent: false, reason: 'window_closed' });
  const out = await run();
  expect(mockSendDocument).not.toHaveBeenCalled();
  expect(out).toMatchObject({ delivered: false, error: 'window_closed' });
});

it('a class register taps back to its own list', async () => {
  mockDeliverDocument.mockResolvedValue({ route: 'skipped', sent: false, reason: 'window_closed' });
  await delivery.deliverRegister({
    userId: 'p1', subject: 'student', targetId: 'list-9', date: '2026-11-14',
    roster: [{ id: 's1', student_name: 'A', roll_number: 1 }],
  });
  expect(mockDeliverDocument).toHaveBeenCalledTimes(1);
  expect(mockDeliverDocument.mock.calls[0][0].ref).toBe('list-9_2026-11');
});
