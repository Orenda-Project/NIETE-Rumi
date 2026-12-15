/**
 * bd-zrdvmi.124 (ICT feedback sheet row 1022, queue #600) — the hosted "Full details" page behind the G4 English
 * ch10 day 5 phone card (Past Simple, p.117) explains both p.117 rules and its model sentences tell one story.
 * Red first: on origin/sandbox the page read the definition only and mixed "Fatima played cricket. Then, Ahmed helped
 * the team. Finally, they planned the bridge."
 */

const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', '..', 'portal', 'public', 'v9h-b17a6a909a0664e9', 'g4_ch10', 'g4_ch10_English_seg5.v9.html');
const text = () => fs.readFileSync(FILE, 'utf8').replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&gt;/g, '>')
  .replace(/\s+/g, ' ');

describe('G4 English ch10 day 5 Full details page explains the past simple (bd-zrdvmi.124)', () => {
  test('the muddled model sentences are gone', () => {
    const t = text();
    for (const s of ['Fatima played cricket', 'Ahmed helped the team', 'planned the bridge']) expect(t).not.toContain(s);
  });

  test('both p.117 rules and one sensible team-day paragraph are there', () => {
    const t = text();
    for (const s of ['Rule 1: most verbs add -ed', 'Rule 2: some verbs do not add -ed', 'eat → ate',
      'Last Monday, our class cleaned the classroom', 'we gathered sticks and string']) expect(t).toContain(s);
  });

  test('every card section link lands', () => {
    const html = fs.readFileSync(FILE, 'utf8');
    for (const id of ['open', 'explain', 'we', 'you', 'check', 'hw']) expect(html).toContain(`id="v9-${id}"`);
  });
});
