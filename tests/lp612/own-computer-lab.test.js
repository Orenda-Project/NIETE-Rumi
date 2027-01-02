/**
 * bd-zrdvmi.135 (ICT sheet, Lesson Plan row 858) — a Grade 6 Computer Science teacher in the computer lab had no way
 * to say so: "computers" was not a choice, and the instruction forbids anything not on her list, so a lab lesson was
 * written with no computer in it. Offered for grades 6-12 Computer Science only, never ticked for her.
 */
const { parseOwnAnswers, buildOwnInstruction } = require('../../bot/shared/services/lp612-own-instruction');

const CS = { segmentId: 'grade_6_computer_science.c05.p078-079' };
const base = { size: '31_50', resources: ['board'], level: 'on_track', way: 'practical', note: '', purpose: 'new' };
const LAB = { ...base, resources: ['board', 'computers'] };
const build = (body, ctx = CS) => buildOwnInstruction(parseOwnAnswers(body, ctx).answers, ctx);

describe('computers are a choice for a grades 6-12 Computer Science lesson only', () => {
  it.each([
    [CS], [{ segmentId: 'grade_9_computer_science.c06.p062-062' }], [{ segmentId: 'grade_9_computer_studies_urdu.c01.p001-002' }],
  ])('%j takes them', (ctx) => {
    const out = parseOwnAnswers(LAB, ctx);
    expect(out.ok).toBe(true);
    expect(out.answers.resources).toEqual(['textbook', 'board', 'computers']);
  });

  it.each([
    [{ segmentId: 'grade_7_science.c01.p001-003' }, 'practical'],
    [{ segmentId: 'grade_10_physics.c01.p001-003' }, 'practical'],
    [{ lessonId: 'grade_3_math_ch2_seg4' }, 'tarl'],
    [{ grade: 5, subject: 'Computer Science' }, 'tarl'],
    [undefined, 'tarl'],
  ])('%j refuses them', (ctx, way) => {
    expect(parseOwnAnswers({ ...base, way }, ctx).ok).toBe(true); // the same body is fine without computers
    const out = parseOwnAnswers({ ...LAB, way }, ctx);
    expect(out.ok).toBe(false);
    expect(out.error).toMatch(/resources/);
  });
});

describe('the instruction for a class in the computer lab', () => {
  it('lists the computers and puts the students on them, sharing, with a plan for a power cut', () => {
    const text = build(LAB);
    expect(text).toMatch(/What she has: textbook, board, computers in the school computer lab/);
    expect(text).toMatch(/Computer lab: .*We do/);
    expect(text).toMatch(/share/i);
    expect(text).toMatch(/power/i);
    expect(text).toMatch(/internet/i);
  });

  it('keeps You do as each student working alone', () => {
    const lab = build(LAB).split('\n').find((l) => l.startsWith('Computer lab:'));
    expect(lab).toMatch(/You do.*alone/);
  });

  it('says nothing about a lab when she did not tick computers', () => {
    expect(build(base)).not.toMatch(/computer lab/i);
  });
});
