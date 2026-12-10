/**
 * bd-zrdvmi.111 — Grade 2 Urdu chapter 13 is titled «لطیفہ» in the book (pp.98-104), but days 2 and 3
 * were named «لطائف» in the LP menu and on the hosted "Full details" pages (ICT sheet row 1017:
 * "Sabaq ka name latifa ha"). Red first. Other grades' «لطائف» chapters (G1 ch12, G3 ch14) are
 * really titled so in their books and must not change.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'bot', 'data', 'lp_catalog.json'), 'utf8'));
const book = (key) => catalog.books.find((b) => b.book_key === key);
const lesson = (key, ch, id) => book(key).chapters.find((c) => c.number === ch).lessons.find((l) => l.lesson_id === id);
const PAGES = path.join(ROOT, 'portal', 'public', 'v9h-b17a6a909a0664e9', 'g2_ch13');

describe('G2 Urdu ch13 days name the lesson as the book does (bd-zrdvmi.111)', () => {
  test('chapter title is لطیفہ', () => {
    expect(book('grade_2_urdu').chapters.find((c) => c.number === 13).title).toBe('لطیفہ');
  });

  test.each([
    ['grade_2_urdu_ch13_seg2', 'بلند خوانی — لطیفہ'],
    ['grade_2_urdu_ch13_seg3', 'تفہیم — لطیفہ کو سمجھنا'],
  ])('%s menu text says «%s», never لطائف', (id, topic) => {
    const l = lesson('grade_2_urdu', 13, id);
    expect(l.topic).toBe(topic);
    for (const s of [l.topic, l.topic_short, l.row.metadata]) {
      expect(s).not.toContain('لطائف');
      expect(s).toContain('لطیفہ');
    }
  });

  test.each(['seg2', 'seg3', 'seg4'])('hosted Full details page %s never says لطائف', (seg) => {
    const html = fs.readFileSync(path.join(PAGES, `g2_ch13_Urdu_${seg}.v9.html`), 'utf8');
    expect(html).not.toContain('لطائف');
  });

  test('other grades keep their own لطائف chapters', () => {
    expect(book('grade_1_urdu').chapters.find((c) => c.number === 12).title).toBe('لطائف');
    expect(book('grade_3_urdu').chapters.find((c) => c.number === 14).title).toBe('لطائف');
  });
});
