/**
 * G5 Social Studies Q2 map frame (bd-5jmnfj.20): the teacher is sent to the book's own blank
 * outline map of Pakistan, p. 60 in both the Urdu and English G5 books (prod textbook_pages,
 * 29 Nov). The model never writes a page for the map, so the pattern fixes it; a page the model
 * does write never moves it.
 *
 * Pure, no I/O.
 */

const Patterns = require('../../bot/shared/services/assessment/patterns');
const { applyLayout } = require('../../bot/shared/services/assessment/fde-layout');

const G5 = Patterns.get('fde_g5_2027').subjects;
const MAP = 'social_studies.A.Q2';
const NOW = '2026-11-29T00:00:00.000Z';

const mapLayout = (item) => applyLayout({ unseen: { subjective: { 'Map Labelling': [{ question: 'پاکستان کا نقشہ', answer: 'چین، بھارت، افغانستان، ایران، بحیرہ عرب', slot: MAP, ...item }] } } },
  G5.social_studies, { grade: 5, subject: 'social_studies' }, { now: NOW }).examJson._layout;
const frameOf = (L, slot) => L.sections.flatMap((s) => s.slots).find((s) => s.slot === slot).frame;

describe('G5 SST map frame names the book page of the blank outline map', () => {
  it('the map supply line and frame carry book p. 60 when the item names no page', () => {
    const L = mapLayout({});
    const supply = L.supplies.find((s) => s.slot === MAP);
    expect(supply).toEqual(expect.objectContaining({ kind: 'map', book_page: 60 }));
    expect(supply.line_en).toContain('(book p. 60)');
    expect(supply.line_ur).toContain('کتاب ص 60');
    expect(frameOf(L, MAP).book_page).toBe(60);
  });

  it('a page the model writes on the map item never replaces p. 60', () => {
    const L = mapLayout({ book_page: 53 });
    expect(L.supplies.find((s) => s.slot === MAP).book_page).toBe(60);
    expect(frameOf(L, MAP).book_page).toBe(60);
  });

  it('other frames still take the page their item names', () => {
    const L = applyLayout({ unseen: { subjective: { 'Label the Diagram': [{ question: 'Symbols used in a circuit diagram', answer: 'x', book_page: 168, slot: 'science.A.Q1b' }] } } },
      G5.science, { grade: 5, subject: 'science' }, { now: NOW }).examJson._layout;
    expect(L.supplies.find((s) => s.slot === 'science.A.Q1b').book_page).toBe(168);
    expect(frameOf(L, 'science.A.Q1b').book_page).toBe(168);
  });
});
