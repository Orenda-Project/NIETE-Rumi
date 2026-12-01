'use strict';
/**
 * Grade 1 Maths, FDE 2023-24 model paper: 50 marks, oral mental maths 5 + written 45.
 * ToS target Remember 20 / Understand 50 / Apply 30 (%). Marks per item follow the model paper.
 */

const { makeSubject } = require('./chrome');

module.exports = makeSubject({
  grade: 1,
  key: 'maths',
  medium: 'en',
  name_en: 'Mathematics',
  name_ur: 'ریاضی',
  tos: { Remember: 20, Understand: 50, Apply: 30 },
  pages: 292,
  sections: [
    {
      id: 'A',
      label_en: 'Numbers and counting',
      // bd-5jmnfj.4.60: R3/U14/A8 + R2/U11/A7 summed to 11/56/33 against the ToS; set to the ToS 20/50/30 (Haroon to confirm).
      levels: { Remember: 5, Understand: 12, Apply: 8 },
      slots: [
        { slot: 'g1.maths.A.Q1', label_en: 'Q1.', type: 'Missing Numbers', generate: 5, marks_each: 1,
          instruction_en: 'Write the missing numbers.',
          prompt_rule: 'Five rows of four or five numbers in order up to 100, each with one blank (__) to fill. Answer: the missing number.' },
        { slot: 'g1.maths.A.Q2', label_en: 'Q2.', type: 'Number Series', generate: 5, marks_each: 2,
          instruction_en: 'Complete the series.',
          prompt_rule: 'Five series (count on by 1, 2, 5 or 10, or count back by 1) with two blanks each; 1 mark per blank. Answer: both numbers.' },
        { slot: 'g1.maths.A.Q3', label_en: 'Q3.', type: 'Count and Write', generate: 5, marks_each: 1, lines: 1, picture_only: true,
          instruction_en: 'Count and write the number.', picture: ['count', 'dots'],
          prompt_rule: 'Five items, each a picture of 1 to 10 of one book object (picture: {kind:"count", name, n}) or dots ({kind:"dots", n}). The instruction asks the question; the item needs no stem. Answer: n.' },
        { slot: 'g1.maths.A.Q4', label_en: 'Q4.', type: 'Compare Numbers', generate: 5, marks_each: 1, lines: 0,
          instruction_en: 'Write <, > or = in the box.',
          prompt_rule: 'Five pairs of numbers up to 100 written "34 ☐ 43". Answer: the sign.' },
      ],
    },
    {
      id: 'B',
      label_en: 'Sums, shapes and measuring',
      levels: { Remember: 4, Understand: 10, Apply: 6 },
      note_en: 'Teacher: the teacher reads each story in Q5 and Q6 aloud, twice; the child listens and writes the working.', // v37 G1 Maths Q5/Q6: a 6-year-old hears the story
      slots: [
        { slot: 'g1.maths.B.Q5', label_en: 'Q5.', type: 'Addition Word Problems', generate: 5, marks_each: 1, lines: 2,
          instruction_en: 'Listen to the story and solve. Show your working.',
          prompt_rule: 'Five one-step addition stories from the book, sums up to 20; each story is one sentence of at most 10 words with one name, one object and numbers up to 20, never two-part stories (morning and evening); each story ends with its question ("How many ... now?"), never facts alone; the teacher reads each story aloud, so the child hears it rather than reads it. Answer: the number sentence and the sum. The key pays the number: any correct working earns it (a number sentence, counting or a drawing); never write "writes the number sentence" or the unit as a requirement, the paper only says "Show your working". One rule: a correct answer with no working still earns the mark (the key says so in its accept line).' },
        { slot: 'g1.maths.B.Q6', label_en: 'Q6.', type: 'Subtraction Word Problems', generate: 5, marks_each: 1, lines: 2,
          instruction_en: 'Listen to the story and solve. Show your working.',
          prompt_rule: 'Five one-step take-away stories from the book, numbers up to 20; each story is one sentence of at most 10 words with one name and one object, never two-part stories; each story ends with its question ("How many ... are left?"), never facts alone; the teacher reads each story aloud. Answer: the number sentence and the difference. The key pays the number: any correct working earns it (a number sentence, counting or a drawing); never write "writes the number sentence" or the unit as a requirement, the paper only says "Show your working". One rule: a correct answer with no working still earns the mark (the key says so in its accept line).' },
        { slot: 'g1.maths.B.Q7', label_en: 'Q7.', type: 'Name the Shape', generate: 5, marks_each: 1, lines: 1, picture_only: true,
          instruction_en: 'Write the name of each shape.', picture: ['shapes'],
          prompt_rule: 'Five items, each one shape the book teaches (circle, square, triangle, rectangle, oval, star, heart) drawn as picture: {kind:"shapes", shapes:[{shape}]}. The item needs no stem. Answer: the name. Never the same shape twice.' },
        { slot: 'g1.maths.B.Q8', label_en: 'Q8.', type: 'Measurement', generate: 5, marks_each: 1, lines: 1,
          instruction_en: 'Look and answer.', picture: ['scene'],
          prompt_rule: 'Five compare items from the book\'s measurement pages (longer/shorter, taller/shorter, heavier/lighter, more/less). Each carries picture: {kind:"scene", describe} naming two objects of different kinds side by side that lie straight, standing or lying on one base line with a gap between them, never one above, under or overlapping the other; the two objects differ by at least double in the compared measure and the picture draws that difference plainly; heavier/lighter pairs are ones every Grade 1 child knows without the picture (a brick and a feather, an elephant and a mouse), never judged from drawn size; e.g. "a pencil and a crayon"; never two of the same thing; never ribbon, rope, string or anything that curls. Stem asks which is longer/heavier etc. Name each object with one plain word a Grade 1 child can say and spell (pencil, crayon, bus, motorbike, brick, feather, elephant, mouse), the same word in the describe and in the answer, never a made-up or two-word brand name. Only objects a 6-year-old names one way, drawn plainly (bus, pencil, crayon, elephant, mouse, tree, flower, brick as a red wall brick with its pattern of lines, never a plain grey block that could be an eraser or a box); the child writes the name, so the key lists the usual other names in accept (`scheme.accept`: block for brick, bike or motorcycle for motorbike). Answer: the object, named as in the describe and without a size word ("the pencil", never "the long pencil").',
          // v24: "a long ribbon and a short ribbon" keyed "the long ribbon", which only repeats the stem (bd-5jmnfj.4.55).
          answer_ok: (q) => {
            const a = String(q.answer || '').toLowerCase().replace(/^the\s+/, '').trim();
            const d = String((q.picture && q.picture.describe) || '').toLowerCase();
            return a.length > 0 && !/\b(under|over|above|below|on top of|in front of|behind|overlapping)\b/.test(d) && !/\b(long|short|tall|small|big|heavy|light|more|less)\b/.test(a) && d.includes(a);
          } },
      ],
    },
  ],
  oral: {
    tasks: [
      { id: 'oral_maths', kind: 'oral_maths', marks: 5,
        label_en: 'Mental maths', label_ur: 'زبانی ریاضی',
        instruction_en: 'Ask each question aloud once. The child answers aloud; no paper or fingers counted against them.',
        instruction_ur: 'ہر سوال ایک بار بلند آواز سے پوچھیں۔ بچہ زبانی جواب دے۔',
        ask: 'Five quick questions read aloud: count on, one more/one less, add or take away within 10, which number is bigger. Each with its answer. An item\'s script has no number other than the one(s) it asks about: no story with other counts (never "three flowers, four birds" before "count on from 4").',
        n: 5,
        rubric: [
          { marks: 5, en: 'All five right', ur: 'پانچوں درست' },
          { marks: 3, en: 'Three or four right', ur: 'تین یا چار درست' },
          { marks: 1, en: 'One or two right', ur: 'ایک یا دو درست' },
          { marks: 0, en: 'None right or no answer', ur: 'کوئی درست نہیں' },
        ] },
    ],
  },
});
