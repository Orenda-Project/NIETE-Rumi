// ICT feedback sheet, Lesson Plans (6 - 12) row 10 (bd-zrdvmi.41.1): Grade 7 Science p.84 printed
// "1/2 = 50% = 0.5" under a two-cell "Dilute | Concentrated" board grid. The auto fraction readout is
// for number grids (hundred squares, area models); a grid whose cells hold words is a labelled table.
const grid = require('../../vendor/lp-v9/diagrams/types/grid');

const text = (svg) => svg.replace(/<[^>]+>/g, ' ');

describe('lp-v9 grid auto readout', () => {
  test('a word-label grid gets no fraction readout', () => {
    const svg = grid.render({
      type: 'grid', rows: 1, cols: 2, shaded: 1,
      cellText: [[0, 0, 'Dilute — less solute'], [0, 1, 'Concentrated — more solute']],
    });
    expect(text(svg)).not.toMatch(/1\/2|50%|0\.5/);
    expect(text(svg)).toMatch(/Concentrated/);
  });

  test('an Urdu word-label grid gets no fraction readout', () => {
    const svg = grid.render({ type: 'grid', rows: 1, cols: 2, shaded: 1, lang: 'ur',
      cellText: [[0, 0, 'ہلکا محلول'], [0, 1, 'گاڑھا محلول']] });
    expect(text(svg)).not.toMatch(/50%/);
  });

  test('a number grid keeps its readout', () => {
    expect(text(grid.render({ type: 'grid', rows: 10, cols: 10, shaded: 37 }))).toMatch(/37%/);
  });

  test('an area model with digits in its cells keeps its readout', () => {
    const svg = grid.render({ type: 'grid', rows: 2, cols: 2, shaded: 1,
      cellText: [[0, 0, '12'], [0, 1, '8'], [1, 0, '3'], [1, 1, '2']] });
    expect(text(svg)).toMatch(/25%/);
  });

  test('an author legend is always kept', () => {
    const svg = grid.render({ type: 'grid', rows: 1, cols: 2, shaded: [1], legend: 'Darker = more solute',
      cellText: [[0, 0, 'Dilute'], [0, 1, 'Concentrated']] });
    expect(text(svg)).toMatch(/Darker = more solute/);
  });
});
