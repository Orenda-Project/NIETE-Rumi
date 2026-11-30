'use strict';
/**
 * bd-m8zwt1.5 (queue #164 → #438) — the typed-topic guard put the wrong goal first. Each case below is a word a tester
 * typed on sandbox on 19 Nov, against the real goal wording of that grade (workbench/own-goal/k5.out.json):
 *
 *   "multiplicaton"   → "Count and write in multiple steps" first (a shared start beat a one-letter misspelling)
 *   "counting 1 to 10" (G5 science) → a G4 goal about a waxy "coating" (two letters off on a 7-letter word)
 *   "plants"          → the planets of the Solar System (a real word treated as a misspelling of another)
 *   "addition of 2-digit numbers" → the "2" pulled "Multiply 2 digit numbers" above adding
 *   "جمع" (maths), "اسم" (English), "پودے" (science) → nothing: no Urdu-script → English goal words
 *   "kill germs"      → refused as a blocked word, though it is a science topic
 */
const G = require('../../bot/shared/services/lp-own-goal-guard');

const row = (id, text, chapter = null) => ({ segment_id: id, slo_descriptions: [text], chapter_title: chapter, menu_title: null });
const MULT = 'Multiplication Mountain: Climbing the Numbers';
const G3_MATHS = [
  row('ch1_seg1', 'Count up to 9999 (4-digit numbers).', 'Number Ninjas: Mastering the Thousands'),
  row('ch2_seg1', 'Add up to 4-digit numbers with and without regrouping in written form.', 'Plus and Minus Mysteries'),
  row('ch3_seg1a', 'Count and write in multiple steps.', MULT),
  row('ch3_seg1b', 'Use concrete and pictorial representations to show that multiplication can be done in any order.', MULT),
  row('ch3_seg5', 'Multiply 2 digit numbers by 1 digit number mentally and in written form.', MULT),
];
const G3_ENGLISH = [
  row('e1', 'Show awareness of one or more listeners by developing sensitivity to ways that others express meaning.'),
  row('e2', 'Understand and use different types of nouns i.e. common, proper (e.g. names of people, places).'),
];
const G5_SCIENCE = [
  row('s1', 'Understand that soil composition can change, which can support, or hinder, plant growth.', 'The Ground Beneath Us'),
  row('s2', 'Describe the natural satellites of the planets of the Solar System.', 'Space Missions'),
  row('s3', 'Identify the main parts of flowering plants and describe their functions.', 'Plant Life'),
  row('s4', 'Explain how washing hands and boiling water kill germs and prevent disease.', 'Healthy Living'),
];
const G4_SCIENCE = [
  row('g4', 'Describe common physical adaptations of plants (e.g. a thick stem, a waxy coating helps it survive with less water).'),
];
const ids = (r) => r.suggestions.map((s) => s.segmentId);

describe('a close misspelling outranks a word that only shares its start', () => {
  it('"multiplicaton" → the multiplication goal first; "multiple steps" (same chapter) only after it', () => {
    const r = ids(G.guardTopic('multiplicaton', { rows: G3_MATHS }));
    expect(r[0]).toBe('ch3_seg1b');
    if (r.includes('ch3_seg1a')) expect(r.indexOf('ch3_seg1a')).toBeGreaterThan(r.indexOf('ch3_seg1b'));
  });
  it('sim: one letter off scores above a shared start', () => {
    expect(G.sim('multiplicaton', 'multiplication')).toBeGreaterThan(G.sim('multiplicaton', 'multiple'));
  });
});

describe('two letters off needs a long word', () => {
  it('"counting" is not a misspelt "coating"', () => {
    expect(G.sim('counting', 'coating')).toBe(0);
    const r = G.guardTopic('counting 1 to 10', { rows: G5_SCIENCE, others: [{ grade: 4, rows: G4_SCIENCE }] });
    expect(r.otherGrade).toBeUndefined();
  });
  it('two letters left out still matches: "aditon" → addition (real G3 wording, 29 Nov)', () => {
    expect(G.sim('aditon', 'addition')).toBe(0.8);
    const rows = [row('a1', 'Solve real-world word problems involving addition and subtraction.')];
    expect(ids(G.guardTopic('aditon', { rows }))).toEqual(['a1']);
  });
  it('a long word two letters off still matches: "multiplcaton" → multiplication', () => {
    expect(G.sim('multiplcaton', 'multiplication')).toBeGreaterThan(0);
  });
});

describe('a real word of her grade is never read as a misspelling', () => {
  it('"plants" → plant goals, never the planets', () => {
    const r = G.guardTopic('plants', { rows: G5_SCIENCE });
    expect(ids(r)[0]).toBe('s3');
    expect(ids(r)).not.toContain('s2');
  });
  it('"plants" when the goals only say "plant" (real G5 wording) → still never the planets', () => {
    const rows = [G5_SCIENCE[0], G5_SCIENCE[1]];
    expect(ids(G.guardTopic('plants', { rows }))).toEqual(['s1']);
    expect(ids(G.guardTopic('پودے', { rows }))).toEqual(['s1']);
  });
  it('"planets" still finds the planets', () => {
    expect(ids(G.guardTopic('planets', { rows: G5_SCIENCE }))[0]).toBe('s2');
  });
});

describe('a number only breaks a tie', () => {
  it('"addition of 2-digit numbers" → adding first, not "Multiply 2 digit numbers"', () => {
    expect(ids(G.guardTopic('addition of 2-digit numbers', { rows: G3_MATHS }))[0]).toBe('ch2_seg1');
  });
});

describe('Urdu script finds English goals', () => {
  it('"جمع" in maths → adding', () => {
    const r = G.guardTopic('جمع', { rows: G3_MATHS });
    expect(r.status).toBe('ok');
    expect(ids(r)[0]).toBe('ch2_seg1');
  });
  it('"اسم" in English → nouns', () => {
    expect(ids(G.guardTopic('اسم', { rows: G3_ENGLISH }))[0]).toBe('e2');
  });
  it('"پودے" in science → plants', () => {
    expect(ids(G.guardTopic('پودے', { rows: G5_SCIENCE }))[0]).toBe('s3');
  });
  it('"paudon ke hisse" (Roman Urdu) → parts of plants', () => {
    expect(ids(G.guardTopic('paudon ke hisse', { rows: G5_SCIENCE }))[0]).toBe('s3');
  });
});

describe('a school phrase with a blocked word is allowed', () => {
  it('"kill germs" is a science topic, not a refusal', () => {
    const r = G.guardTopic('kill germs', { rows: G5_SCIENCE });
    expect(r.status).toBe('ok');
    expect(ids(r)[0]).toBe('s4');
  });
  it('"kill" alone and "kill people" stay blocked', () => {
    expect(G.guardTopic('kill', { rows: G5_SCIENCE }).status).toBe('blocked');
    expect(G.guardTopic('kill people', { rows: G5_SCIENCE }).status).toBe('blocked');
  });
});
