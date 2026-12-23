'use strict';
/**
 * bd-ml33lr.2 (queue #672). NIETE prod: one teacher's G11 Physics ch11 chapter paper failed 5 times (15, 16, 17 and
 * twice on 22 Dec), and 17 G9/G11 science papers since 22 Nov, every time with N20 FIGURE_REF left on the last try.
 * In 15 of the 17 every such "figure" is printed: "the current in the circuit" when the passage describes the circuit in
 * words, or "the material in the table" when the passage prints the table. Those are answerable, so not a missing
 * figure. A circuit or table the paper does NOT print stays hard, and so does a graph or chart.
 * Other flaws (answer leaks over the cap of 2, near-duplicates) still fail 9 of the 17; this file is about N20 only.
 * THERMISTOR, LOAD and RESISTIVITY are the 22 Dec passages, verbatim.
 */
const m = require('../../../bot/shared/services/assessment/board-checks/figure-ban');

const BOARD = { mode: 'board' };
const mc = (id, question) => ({ id, slot: 'A.Q1', type: 'scenario', question, options: ['A) x', 'B) y', 'C) z', 'D) w'], answer: 'A) x' });
const paperOf = (text, question) => ({
  unseen: { objective: { scenario: [{ id: 'grp', slot: 'A.Q1', type: 'scenario', stimulus: { text, items: [mc('c1', question)] } }] } },
});
const hard = (r) => r.issues.filter((i) => i.hard).map((i) => i.code);

const THERMISTOR = 'Noor builds a room-temperature alarm. An NTC thermistor, sealed in a small glass bulb, is joined in series with a 2000 Ω resistor across a 9 V battery of negligible internal resistance. At 20 °C the thermistor has a resistance of 1000 Ω. At 40 °C it has a resistance of 400 Ω.';
const LOAD = 'Passage 4 (Internal resistance). Imran has a battery of e.m.f. 12 V and internal resistance 1 ohm. It is connected to a 5 ohm load. A voltmeter across the load reads less than 12 V.';
const RESISTIVITY = 'Mahnoor compares materials for a project. Resistivity values from the book (in Ω m): Aluminium 2.7 x 10^-8; Graphite 8 x 10^-6; Silicon 2.3 x 10^3; Quartz 5 x 10^16. She uses a graphite rod of length 0.50 m and cross-section area 2.0 x 10^-6 m^2.';
const MACHINES = 'Laiba tests three machines and records:\nMachine | Input (J) | Useful output (J)\nP | 500 | 400\nQ | 600 | 240\nR | 250 | 125';
const PARTICLES = "Laiba's teacher gives a table of three particles.\nParticle P: made of protein only; has no cells.\nParticle Q: made of circular RNA only; has no cells.\nParticle R: has RNA or DNA; has no cells.";

describe('N20: a circuit the passage describes in words is printed', () => {
  test('22 Dec paper 1: "the current in the circuit" after a described series circuit is not hard', () => {
    expect(hard(m.run(paperOf(THERMISTOR, 'When the room warms from 20 °C to 40 °C, the current in the circuit:'), BOARD))).toEqual([]);
  });
  test('22 Dec paper 2: a battery joined to a load is a described circuit', () => {
    expect(hard(m.run(paperOf(LOAD, 'The current in the circuit is:'), BOARD))).toEqual([]);
  });
  test('the passage itself saying "in the circuit" about the circuit it describes is not hard', () => {
    const r = m.run(paperOf('Zainab joins a 4 ohm resistor and an 8 ohm resistor in series across a 24 V battery of negligible internal resistance. There is no junction anywhere in the circuit.', 'The current is:'), BOARD);
    expect(hard(r)).toEqual([]);
  });
  test('still hard: "in the circuit" with no circuit described anywhere', () => {
    expect(hard(m.run(paperOf('Ali studies how lamps behave.', 'Which lamp in the circuit glows brightest?'), BOARD))).toEqual(['FIGURE_REF']);
  });
  test('still hard: "the circuit shown" even when components are named', () => {
    expect(hard(m.run(paperOf(THERMISTOR, 'In the circuit shown, the p.d. across the resistor is:'), BOARD))).toEqual(['FIGURE_REF']);
  });
});

describe('N20: a table the passage prints is printed', () => {
  test('22 Dec paper 1: "in the table" after a ;-separated list of values is not hard', () => {
    expect(hard(m.run(paperOf(RESISTIVITY, 'Which material in the table is the best electrical insulator?'), BOARD))).toEqual([]);
  });
  test('a | table in the passage, asked from the main question "Read the table" is not hard', () => {
    const p = paperOf(MACHINES, 'Which machine is the most efficient?');
    p.unseen.objective.scenario[0].stimulus.items[0].main_question = 'Read the table and choose the correct option.';
    expect(hard(m.run(p, BOARD))).toEqual([]);
  });
  test('rows written as "Name: facts" lines are a printed table', () => {
    expect(hard(m.run(paperOf(PARTICLES, 'Which particle in the table is a viroid?'), BOARD))).toEqual([]);
  });
  test('still hard: "in the table" with no table printed', () => {
    expect(hard(m.run(paperOf('Hira measures the density of some metals.', 'Which metal in the table is densest?'), BOARD))).toEqual(['FIGURE_REF']);
  });
  test('still hard: a graph named after a printed table in the same question', () => {
    expect(hard(m.run(paperOf(MACHINES, 'Use the table, then from the graph give the output of P:'), BOARD))).toEqual(['FIGURE_REF']);
  });
  test('still hard: a graph is not printed just because its data table is', () => {
    expect(hard(m.run(paperOf(MACHINES, 'From the graph, the useful output of P is:'), BOARD))).toEqual(['FIGURE_REF']);
  });
});
