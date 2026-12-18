'use strict';
/**
 * Queue #498: the judge prompt is Rifat's, verbatim, and the operator's by hand. This pins it: a change to
 * debrief-judge-v10/prompt.txt fails here until prompt.sha256 is changed in the same commit, on purpose.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dir = path.join(__dirname, '../../shared/services/observe/debrief-judge-v10');

describe('debrief judge v10 prompt', () => {
  const text = fs.readFileSync(path.join(dir, 'prompt.txt'), 'utf8');
  test('matches the pinned sha256', () => {
    const pinned = fs.readFileSync(path.join(dir, 'prompt.sha256'), 'utf8').trim();
    expect(crypto.createHash('sha256').update(text).digest('hex')).toBe(pinned);
  });
  test('is her 4 Dec v2 text with the round-2 rules and all ten behaviours', () => {
    for (const k of ['6a.', '6b.', '6c.', 'teacher_own_reflection', 'reviewed_last_step', 'question_before_advice', 'disparaged_teacher', 'crm_block']) {
      expect(text).toContain(k);
    }
  });
  test('the judge module sends it unchanged, with only the previous-step line and the transcript added', () => {
    const J = require('../../shared/services/observe/debrief-judge-v10/judge');
    const p = J.buildPrompt('Speaker 1: سلام', null);
    expect(p.startsWith(text)).toBe(true);
    expect(p.slice(text.length)).toBe('\nPREVIOUS_STEP: none\nTRANSCRIPT (speaker labels as given by the recording system):\nSpeaker 1: سلام\n');
    expect(J.buildPrompt('t', 'ایک قدم')).toContain('PREVIOUS_STEP: ایک قدم');
  });
});
