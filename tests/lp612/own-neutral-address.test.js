/**
 * bd-gz8uro (Amena, 1 Dec: "neutral tones") — a Make my own plan speaks to men and women teachers alike. Every
 * rewrite (grades 1-5 and 6-12, make and change) is told: in Urdu, address the teacher with the آپ-imperative or an
 * impersonal line, never a gendered second-person verb (سکتی/سکتے ہیں، کریں گی/گے، چاہتی/چاہتے ہیں). Pure modules.
 */
jest.mock('../../bot/shared/config/supabase', () => ({ from: () => ({}) }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));

const { TEACHER_ADDRESS_LINE } = require('../../bot/shared/services/lp612-own-ways');
const { k5Messages } = require('../../bot/shared/services/lp-k5-own');
const { buildOwnInstruction } = require('../../bot/shared/services/lp612-own-instruction');
const { buildEditInstruction, k5EditMessages } = require('../../bot/shared/services/lp-own-edit-instruction');

const SCRIPT = {
  goal: 'Count to 20.', meta: { day: 2, topic: 'Counting' }, hook: { warmUp: { teacherAsks: 'How many?' } },
  iDo: { steps: [{ action: 'Show' }] }, weDo: { action: 'w' }, youDo: { action: 'y' }, wrap: { exitOptions: [{ prompt: 'p' }] },
};
const ANSWERS = { size: '51_70', resources: ['textbook'], level: 'mixed', way: 'tarl', note: '' };

it('the rule names the neutral آپ-imperative and the gendered forms to avoid', () => {
  expect(typeof TEACHER_ADDRESS_LINE).toBe('string');
  expect(TEACHER_ADDRESS_LINE).toMatch(/men and women/);
  expect(TEACHER_ADDRESS_LINE).toContain('کریں');
  expect(TEACHER_ADDRESS_LINE).toContain('سکتی');
  expect(TEACHER_ADDRESS_LINE).toContain('گی');
});

it('grades 1-5 make (Urdu book): the rewrite is told the rule', () => {
  const [sys] = k5Messages({ script: SCRIPT, answers: ANSWERS, lang: 'ur', grade: 2, subject: 'urdu' });
  expect(sys.content).toContain(TEACHER_ADDRESS_LINE);
});

it('grades 1-5 change: the rewrite is told the rule', () => {
  const [sys] = k5EditMessages({ script: SCRIPT, edit: { part: 'we_do', text: 'Use a game with stones instead.' }, lang: 'ur', grade: 2, subject: 'urdu' });
  expect(sys.content).toContain(TEACHER_ADDRESS_LINE);
});

it('grades 6-12 make: the rewrite is told the rule', () => {
  expect(buildOwnInstruction(ANSWERS, { grade: 8, segmentId: 'sci8.c02.p010', subject: 'science' })).toContain(TEACHER_ADDRESS_LINE);
});

it('grades 6-12 change: the rewrite is told the rule', () => {
  expect(buildEditInstruction({ part: 'activity', text: 'Use a group game with cards for the activity.' })).toContain(TEACHER_ADDRESS_LINE);
});
