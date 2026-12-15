/**
 * TASK-399 (bd-jsmqmx): the FLN reading checks place a child by the pass count in the script, not by marks.
 * The answer key printed "Placed here when the pass count is met (see the script): 1 mark each", a leftover of
 * the marked oral papers' 'each' rubric. The placement line prints alone; marked oral papers keep their marks text.
 */
const fs = require('fs');
const path = require('path');
const Renderer = require('../../bot/shared/services/assessment/assessment-paper.renderer');
const Fixed = require('../../bot/shared/services/assessment/fln-fixed-set');
const Oral = require('../../bot/shared/services/assessment/fde-oral-sheet');

const ROOT = path.join(__dirname, '../../bot/shared/data/fln-placement');
const SIGNED = { checked_by: 'test-only', date: '2026-12-15', open: [] };
const body = (h) => h.replace(/<style[\s\S]*?<\/style>/g, '');
const CASES = [];
for (const lang of ['ur', 'en']) for (const band of ['g1-2', 'g3', 'g4-5']) for (const round of [1, 2]) CASES.push([lang, band, round]);

describe.each(CASES)('placement key %s/%s round %s', (lang, band, round) => {
  const file = JSON.parse(fs.readFileSync(path.join(ROOT, `${lang}/${band}.json`), 'utf8'));
  const sets = file.sets.map((s) => ({ ...JSON.parse(JSON.stringify(s)), review: SIGNED }));
  const pack = Fixed.buildRoundPack({ sets, round, setKey: `fln/${lang}/${band}` });
  const html = body(Renderer.renderAnswerKey({ examJson: pack.examJson, grade: band === 'g3' ? 3 : band === 'g1-2' ? 2 : 4, subject: lang === 'ur' ? 'urdu' : 'english', schoolName: null }));

  test('the placement line prints with no marks text', () => {
    const line = lang === 'ur' ? 'نمبر پورے ہوں تو بچہ اسی سطح پر ہے' : 'Placed here when the pass count is met';
    expect(html).toContain(line);
    expect(html).not.toMatch(/marks? each/);
    expect(html).not.toContain('نمبر فی جواب');
  });
});

test('a marked oral paper keeps its marks text', () => {
  const html = Oral.oralSheet({ marks: 5, tasks: [{ id: 't', kind: 'read', marks: 5, label_en: 'Read', label_ur: 'پڑھیں', scoring: 'each', rubric: [{ en: 'Each word read', ur: 'ہر لفظ', marks: 1 }] }], content: [{ id: 't', items: ['cat', 'dog'] }], title_en: 'Oral', note_en: '' }, { medium: 'en', text: (s) => String(s) });
  expect(html).toContain('Each word read: 1 mark each');
});
