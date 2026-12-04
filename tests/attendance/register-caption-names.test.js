/**
 * The message above the register names who was absent and on leave today (bd-zrdvmi.105, ICT Feedback sheet,
 * Attendance row 2): "the message only shows the number of students ... it should include the names of absent and
 * leave students", so the teacher can forward the same message to the parents' WhatsApp group.
 *
 * Names come from the day just saved: the roster in hand plus that day's records. Counts alone stay as they were.
 * A WhatsApp document caption is capped at 1024 characters, so a long list is cut with "and N more".
 */

jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));

const { buildCaption } = require('../../bot/shared/services/attendance-register-delivery.service');
const { todayNames, nameLines } = require('../../bot/shared/services/attendance-caption-names');

const bounds = { year: 2026, month: 12, start: '2026-12-01', end: '2026-12-31' };
const people = [
  { id: 's1', student_name: 'Ali Raza' },
  { id: 's2', student_name: 'Fatima Noor' },
  { id: 's3', student_name: 'Hamza Khan' },
  { id: 's4', student_name: 'Zainab Bibi' },
];
const records = [
  { student_id: 's1', date: '2026-12-04', status: 'present' },
  { student_id: 's2', date: '2026-12-04', status: 'absent' },
  { student_id: 's3', date: '2026-12-04', status: 'leave' },
  { student_id: 's4', date: '2026-12-04', status: 'absent' },
  { student_id: 's1', date: '2026-12-03', status: 'absent' }, // another day: not today
];

describe('register caption names who was away today', () => {
  test('todayNames picks the absent and on-leave children of the day just saved, in roster order', () => {
    expect(todayNames(people, records, '2026-12-04')).toEqual({
      absent: ['Fatima Noor', 'Zainab Bibi'],
      leave: ['Hamza Khan'],
    });
  });

  test('teacher records (teacher_id) resolve the same way', () => {
    const staff = [{ id: 't1', name: 'Saima' }, { id: 't2', name: 'Bilal' }];
    const recs = [{ teacher_id: 't1', date: '2026-12-04', status: 'leave' }, { teacher_id: 't2', date: '2026-12-04', status: 'present' }];
    expect(todayNames(staff, recs, '2026-12-04')).toEqual({ absent: [], leave: ['Saima'] });
  });

  test('the caption lists the names under the counts', () => {
    const tally = { present: 1, absent: 2, leave: 1, absentNames: ['Fatima Noor', 'Zainab Bibi'], leaveNames: ['Hamza Khan'] };
    const caption = buildCaption('Grade 1 A', bounds, '2026-12-04', tally, 'student');
    expect(caption).toContain('❌ Absent: 2');
    expect(caption).toContain('Absent today: Fatima Noor, Zainab Bibi');
    expect(caption).toContain('On leave today: Hamza Khan');
  });

  test('everyone present: no name lines', () => {
    const caption = buildCaption('Grade 1 A', bounds, '2026-12-04', { present: 4, absent: 0, leave: 0, absentNames: [], leaveNames: [] }, 'student');
    expect(caption).not.toContain('today:');
  });

  test('a tally without names (older callers) still reads as before', () => {
    const caption = buildCaption('Grade 1 A', bounds, '2026-12-04', { present: 3, absent: 1, leave: 0 }, 'student');
    expect(caption).toContain('❌ Absent: 1');
    expect(caption).not.toContain('today:');
  });

  test('a very long list is cut so the caption stays under WhatsApp\'s 1024 characters', () => {
    const many = Array.from({ length: 80 }, (_, i) => `Student Number ${i + 1} Longname`);
    const caption = buildCaption('Grade 5 B', bounds, '2026-12-04', { present: 0, absent: 80, leave: 0, absentNames: many, leaveNames: [] }, 'student');
    expect(caption.length).toBeLessThanOrEqual(1024);
    expect(caption).toMatch(/and \d+ more/);
    expect(nameLines({ absentNames: many, leaveNames: [] })[0]).toMatch(/^Absent today: Student Number 1 Longname, /);
  });
});
