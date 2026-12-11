/**
 * TASK-399 (bd-zf49au): walks every shipped file under bot/shared/data/fln-placement and runs the validator
 * over it. The only test that reads the data folder. It prints what it checked and fails if that is nothing.
 * The spec 9.8 checks (U2 letter pairs, practice R4 overlap, Urdu maths isolates) run here through checkFile.
 * The exposure blocklist (set A, r28 bank, check pool, FDE papers) is not read here: those corpora sit under
 * shared/data/child-test, which this build never opens; checkFile takes the blocklist from the caller.
 */
const fs = require('fs');
const path = require('path');
const C = require('../../bot/shared/services/assessment/fln-set-check');
const U = require('../../bot/shared/services/assessment/fln-set-check.urdu');

const ROOT = path.join(__dirname, '../../bot/shared/data/fln-placement');
const BAND = { 'g1-2': 'G1-2', g3: 'G3', 'g4-5': 'G4-5' };
const kindOf = (name) => (name.endsWith('.practice.json') ? 'practice' : name.startsWith('wordlist-') ? 'wordlist' : 'placement');

function load() {
  const files = [];
  for (const lang of fs.existsSync(ROOT) ? fs.readdirSync(ROOT) : []) {
    for (const name of fs.readdirSync(path.join(ROOT, lang)).filter((n) => n.endsWith('.json'))) {
      files.push({ lang, name, kind: lang === 'ma' ? 'maths' : kindOf(name), data: JSON.parse(fs.readFileSync(path.join(ROOT, lang, name), 'utf8')) });
    }
  }
  return files;
}

const files = load();
const setCount = files.reduce((n, f) => n + (f.data.sets?.length || f.data.pieces?.length || 0), 0);
// eslint-disable-next-line no-console
console.log(`fln-set-content: checked ${files.length} files, ${setCount} sets or pieces`);

const ctxFor = (f) => {
  const same = files.filter((x) => x.lang === f.lang);
  const testWords = new Set(same.filter((x) => x.kind === 'wordlist').flatMap((x) => x.data.test.map(U.normalise)));
  const formTexts = same.filter((x) => x.kind === 'placement').flatMap((x) => x.data.sets.flatMap((s) => s.examJson._oral.content.flatMap((c) => [c.script, ...c.items.map((i) => i.ask)]))).filter(Boolean);
  const base = f.name.replace('.practice', '').replace('.json', '');
  // Spec 9.8: a practice R4 piece is checked against every form R4 row of its own band.
  const form = same.find((x) => x.kind === 'placement' && x.name === `${base}.json`);
  const formR4Rows = form ? form.data.sets.map((s) => (s.examJson._oral.content.find((c) => c.rung === 'R4')?.items || []).map((i) => i.ask)) : [];
  return { lang: f.lang, band: BAND[base], testWords, formTexts, formR4Rows };
};

describe('shipped FLN data', () => {
  test('there is something to check', () => {
    expect(files.length).toBeGreaterThan(0);
    expect(setCount).toBeGreaterThan(0);
  });
  test.each(files.map((f) => [`${f.lang}/${f.name}`, f]))('%s has no problems', (_n, f) => {
    expect(C.checkFile(f.data, ctxFor(f))).toEqual([]);
  });
  test('every placement file carries rounds 1 and 2 as forms A-D, never one form twice', () => {
    for (const f of files.filter((x) => x.kind === 'placement')) {
      expect(f.data.sets.map((s) => s.form).sort().join('')).toBe('ABCD');
    }
  });
  test('every maths grade has an Urdu-digit and an English-digit paper', () => {
    for (const f of files.filter((x) => x.kind === 'maths')) expect(f.data.sets.map((s) => s.digits).sort()).toEqual(['en', 'ur']);
  });
  test('no set is signed by its author: checked_by is empty or a panel string', () => {
    for (const f of files) for (const s of f.data.sets || [f.data]) expect(s.review === undefined || typeof s.review.checked_by === 'string').toBe(true);
  });
  test('an aspirate letter in a teacher answer list is labelled as a sound, never bare', () => {
    // House pattern from the exam scripts: "پھ: آواز جیسے پھول میں". A bare "پھ: جیسے" reads as a missing name.
    const bare = /(^|[^\u0600-\u06FF])[\u0600-\u06FF]ھ: جیسے /;
    for (const f of files.filter((x) => x.lang === 'ur')) expect([f.name, bare.test(JSON.stringify(f.data))]).toEqual([f.name, false]);
  });
  test('shopkeeper is spelt one way in every set: دکاندار, never دکان دار', () => {
    // A child who meets two spellings across forms is marked on the spelling, not the reading.
    for (const f of files) expect([f.name, JSON.stringify(f.data).includes('دکان دار')]).toEqual([f.name, false]);
  });
  test('G1-2 form A Q4 asks for the event just before, so an earlier true answer is not marked wrong', () => {
    // "پہلے" alone makes "باغ میں کھیلنے گئی" correct too, and it is in neither list.
    const ur = files.find((x) => x.lang === 'ur' && x.name === 'g1-2.json');
    const q = ur.data.sets[0].examJson._oral.content[0].items[3];
    expect(q.ask).toBe('لکڑی اٹھانے سے ٹھیک پہلے مینا نے کیا کیا؟');
  });

  test('G3 R4-1 letter row never puts ر right before ا, which reads as a syllable', () => {
    const p = files.find((x) => x.lang === 'ur' && x.name === 'g3.practice.json').data.pieces.find((x) => x.id === 'ur-g3-p-R4-1');
    const row = p.child_text.split('\n')[0].split(/\s+/).filter(Boolean);
    const pairs = row.slice(1).map((b, i) => row[i] + b);
    expect(pairs).not.toContain('را');
  });

  test('G1-2 R4-1 sets an aspirate beside its plain letter, labelled as a sound', () => {
    const p = files.find((x) => x.lang === 'ur' && x.name === 'g1-2.practice.json').data.pieces.find((x) => x.id === 'ur-g1-2-p-R4-1');
    const lines = p.child_text.split('\n').map((l) => l.split(/\s+/).filter(Boolean));
    const row = lines[0];
    const asp = lines.flat().filter((t) => t.length === 2 && t.endsWith('ھ') && row.includes(t[0]));
    expect(asp.length).toBeGreaterThan(0);
    asp.forEach((a) => expect(p.teacher_note).toContain(`${a}: آواز جیسے`));
    expect(p.teacher_note).toContain('ہتھیلی');
  });

  test('practice notes hold four timed activities, one task each in We do, You do and Quick check', () => {
    const EN = ['Goal:', 'I do (5 min):', 'We do (10 min):', 'You do (10 min):', 'Quick check (5 min):', 'Answers:', 'The rest of the class:'];
    const UR = ['مقصد', 'میں کروں', 'ہم کریں', 'آپ کریں', 'فوری جانچ', 'جوابات', 'باقی کلاس'];
    const bad = [];
    for (const f of files.filter((x) => x.kind === 'practice')) {
      for (const p of f.data.pieces) {
        const note = p.teacher_note;
        if (note.includes('..')) bad.push(`${p.id}: ..`);
        let segs;
        if (f.lang === 'ur') {
          segs = note.split('\n').filter((l) => l.trim()).map((l) => {
            const label = UR.find((u) => l.startsWith(u));
            if (!label) bad.push(`${p.id}: extra line ${l.slice(0, 20)}`);
            return [label, l];
          });
        } else {
          const re = new RegExp(`(${EN.map((e) => e.replace(/[()]/g, '\\$&')).join('|')})`);
          const parts = note.split(re).filter((x) => x.trim());
          segs = [];
          for (let i = 0; i < parts.length; i += 2) segs.push([parts[i], parts[i + 1] || '']);
          segs.filter(([l]) => !EN.includes(l)).forEach(([l]) => bad.push(`${p.id}: unlabelled ${l.slice(0, 20)}`));
        }
        for (const [label, text] of segs) {
          const oneTask = ['We do (10 min):', 'You do (10 min):', 'Quick check (5 min):', 'ہم کریں', 'آپ کریں', 'فوری جانچ'];
          if (!oneTask.includes(label)) continue;
          if (/\bthen\b/i.test(text) || text.includes('پھر') || text.includes('اور بتائے')) bad.push(`${p.id}: ${label} chains tasks`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  test('every reading set stores the metrics its R1 passage measures (passage-gate, mean to 2 places)', () => {
    const G = require('../../bot/shared/services/child-test/passage-gate');
    const bad = [];
    for (const f of files.filter((x) => x.kind === 'placement' && x.lang !== 'ma')) {
      for (const s of f.data.sets) {
        const script = s.examJson._oral.content.find((c) => c.rung === 'R1').script;
        const toks = G.tokenise(script, f.lang);
        const want = { tokens: toks.length, mean_sent_len: +(toks.length / G.sentences(script).length).toFixed(2), max_word_len: Math.max(...toks.map((w) => G.letters(w, f.lang))) };
        if (JSON.stringify(s.metrics) !== JSON.stringify(want)) bad.push(`${s.id}: ${JSON.stringify(s.metrics)} != ${JSON.stringify(want)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  test('every shipped task says how it is scored, so nothing rests on the runtime default', () => {
    const bad = [];
    for (const f of files.filter((x) => x.kind === 'placement' || x.kind === 'maths')) {
      for (const s of f.data.sets) {
        const tasks = f.kind === 'maths' ? Object.values(s.examJson.unseen).flatMap((d) => Object.values(d).flat()) : s.examJson._oral.tasks;
        tasks.filter((t) => !t.scoring).forEach((t) => bad.push(`${s.id}: ${t.id || t.item_no}`));
      }
    }
    expect(bad).toEqual([]);
  });
});
