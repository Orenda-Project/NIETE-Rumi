/**
 * A certificate issued with a misspelled or incomplete name keeps it for ever.
 *
 * Issuance freezes the account's name into training_certificates.teacher_name_snapshot, and the
 * PDF cached at pdf_r2_key prints it. Until now only a missing name (blank or the 'Teacher'
 * placeholder) was repaired. A teacher whose name was issued as "Surya Batool", or as just
 * "Musa", could correct the account name or re-register, and still download the old name on
 * every later download, because the snapshot and the cached PDF were both kept. Support then
 * corrected certificates by hand, again and again.
 *
 * The rule now, in the one fetch-or-mint path every surface uses (portal, /certificate, the
 * training Flow): when the account has a real name that differs from the snapshot, re-render
 * the PDF with the account name (same key, code, level and date) and store it as the
 * snapshot. The name the certificate was first issued with is kept in teacher_name_issued
 * (written once, never overwritten) with the time of the correction, so a corrected
 * certificate always shows what it said before.
 */

const { EventEmitter } = require('events');

let svc;
let uploads;
let texts;
let renderShouldThrow;

function makePdfkitMock() {
  return function PDFDocument() {
    const doc = new EventEmitter();
    const chain = () => doc;
    doc.page = { width: 842, height: 595, margins: { top: 50, bottom: 50, left: 50, right: 50 } };
    doc.registerFont = chain; doc.font = chain; doc.fontSize = chain;
    doc.fillColor = chain; doc.strokeColor = chain; doc.lineWidth = chain;
    doc.rect = chain; doc.roundedRect = chain; doc.moveTo = chain; doc.lineTo = chain;
    doc.fill = chain; doc.stroke = chain; doc.fillAndStroke = chain;
    doc.opacity = chain; doc.save = chain; doc.restore = chain;
    doc.translate = chain; doc.rotate = chain;
    doc.image = chain; doc.widthOfString = () => 100; doc.heightOfString = () => 12;
    doc.text = (t) => {
      if (renderShouldThrow) throw new Error('boom: renderer exploded');
      texts.push(String(t));
      return doc;
    };
    doc.end = () => setImmediate(() => { doc.emit('data', Buffer.from('%PDF-1.3')); doc.emit('end'); });
    return doc;
  };
}

/**
 * Supabase stand-in with one row list per table. Reads match every .eq filter; an UPDATE
 * applies to the rows its own .eq/.is filters match and is visible to the next read.
 * failColumn: an UPDATE whose payload names this column fails, as on a database where the
 * migration has not been applied yet.
 */
function makeSupabase(tables, { failColumn } = {}) {
  const state = {};
  for (const [t, rows] of Object.entries(tables)) state[t] = rows.map((r) => ({ ...r }));
  const updates = [];
  const client = {
    _state: state,
    _updates: updates,
    from: jest.fn((table) => {
      const rows = state[table] || [];
      const filters = {};
      const match = () => rows.filter((r) => Object.entries(filters).every(([k, v]) => r[k] === v));
      const chain = {};
      chain.select = jest.fn(() => chain);
      chain.eq = jest.fn((c, v) => { filters[c] = v; return chain; });
      chain.order = jest.fn(() => chain);
      chain.maybeSingle = jest.fn(async () => ({ data: match()[0] || null, error: null }));
      chain.update = jest.fn((payload) => {
        const uf = {};
        const u = {};
        const run = () => {
          if (failColumn && Object.prototype.hasOwnProperty.call(payload, failColumn)) {
            updates.push({ table, payload, filters: { ...uf }, matched: 0, failed: true });
            return { error: { message: `column "${failColumn}" does not exist` } };
          }
          const hit = rows.filter((r) => Object.entries(uf).every(([k, v]) => (r[k] ?? null) === v));
          updates.push({ table, payload, filters: { ...uf }, matched: hit.length });
          for (const r of hit) Object.assign(r, payload);
          return { error: null };
        };
        u.eq = jest.fn((c, v) => { uf[c] = v; return u; });
        u.is = jest.fn((c, v) => { uf[c] = v; return u; });
        u.then = (res, rej) => Promise.resolve(run()).then(({ error }) => ({ data: null, error })).then(res, rej);
        return u;
      });
      return chain;
    }),
  };
  return client;
}

const USER = '00000000-0000-4000-8000-000000000002';
const CODE = 'PFX-20261213-CD34EF';
const KEY = `certs/${USER}/${CODE}.pdf`;

const CERT = {
  id: 'cert-2', user_id: USER, level_id: 2,
  certificate_code: CODE,
  teacher_name_snapshot: 'Test Taecher Gamma',
  teacher_name_issued: null,
  teacher_name_corrected_at: null,
  level_name_snapshot: 'Level 2',
  issued_at: '2026-12-13T06:16:27Z',
  pdf_r2_key: KEY,
};
const CORRECT = 'Test Teacher Gamma';

beforeEach(() => {
  jest.resetModules();
  uploads = []; texts = []; renderShouldThrow = false;
  process.env.R2_BUCKET_NAME = 'test-bucket';
  process.env.R2_ENDPOINT = 'https://acct.r2.cloudflarestorage.com';

  jest.doMock('pdfkit', makePdfkitMock, { virtual: true });
  jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
  jest.doMock('../../bot/shared/storage/r2', () => ({
    uploadBuffer: jest.fn(async (buffer, key, contentType) => {
      uploads.push({ buffer, key, contentType });
      return `https://acct.r2.cloudflarestorage.com/test-bucket/${key}`;
    }),
    buildR2PublicUrl: (key) => `https://acct.r2.cloudflarestorage.com/test-bucket/${key}`,
    getPresignedUrl: jest.fn(async (url) => `${url}?X-Amz-Signature=deadbeef`),
  }));

  svc = require('../../bot/shared/services/training/certificate-pdf.service');
});

const fetchIt = (supabase) => svc.fetchOrMintCertificatePdf(supabase, { userId: USER, certificateCode: CODE });

describe('a certificate whose account name was corrected after issue', () => {
  it('re-renders with the corrected name, keeping key, code, level and date', async () => {
    const supabase = makeSupabase({ training_certificates: [CERT], users: [{ id: USER, name: CORRECT }] });

    const out = await fetchIt(supabase);

    expect(uploads).toHaveLength(1);
    expect(uploads[0].key).toBe(KEY);
    expect(texts).toContain(CORRECT);
    expect(texts).not.toContain('Test Taecher Gamma');
    expect(out).toMatchObject({
      teacher_name: CORRECT, minted: true, pdf_r2_key: KEY,
      certificate_code: CODE, level_name: 'Level 2', issued_at: '2026-12-13T06:16:27Z',
    });
  });

  it('a name completed later (first name only at issue) is printed in full', async () => {
    const supabase = makeSupabase({
      training_certificates: [{ ...CERT, teacher_name_snapshot: 'Delta' }],
      users: [{ id: USER, name: 'Delta Epsilon' }],
    });

    const out = await fetchIt(supabase);

    expect(texts).toContain('Delta Epsilon');
    expect(out.teacher_name).toBe('Delta Epsilon');
  });

  it('stores the corrected name and keeps the issued one, so the next download is cached', async () => {
    const supabase = makeSupabase({ training_certificates: [CERT], users: [{ id: USER, name: CORRECT }] });

    await fetchIt(supabase);
    const row = supabase._state.training_certificates[0];
    expect(row.teacher_name_snapshot).toBe(CORRECT);
    expect(row.teacher_name_issued).toBe('Test Taecher Gamma');
    expect(typeof row.teacher_name_corrected_at).toBe('string');

    uploads = []; texts = [];
    const again = await fetchIt(supabase);
    expect(uploads).toHaveLength(0);
    expect(again.minted).toBe(false);
    expect(again.teacher_name).toBe(CORRECT);
  });

  it('a second correction keeps the FIRST issued name, never the one in between', async () => {
    const supabase = makeSupabase({
      training_certificates: [{ ...CERT, teacher_name_snapshot: 'Test Middle Gamma', teacher_name_issued: 'First Issued' }],
      users: [{ id: USER, name: CORRECT }],
    });

    await fetchIt(supabase);

    const row = supabase._state.training_certificates[0];
    expect(row.teacher_name_snapshot).toBe(CORRECT);
    expect(row.teacher_name_issued).toBe('First Issued');
  });

  it('keeps serving the stored PDF and the old snapshot when the re-render fails', async () => {
    const supabase = makeSupabase({ training_certificates: [CERT], users: [{ id: USER, name: CORRECT }] });
    renderShouldThrow = true;

    const out = await fetchIt(supabase);

    expect(out.pdf_r2_key).toBe(KEY);
    expect(out.minted).toBe(false);
    const row = supabase._state.training_certificates[0];
    expect(row.teacher_name_snapshot).toBe('Test Taecher Gamma');
    expect(row.teacher_name_issued).toBe(null);
  });

  it('still corrects the snapshot on a database without the new columns (migration not applied yet)', async () => {
    const supabase = makeSupabase(
      { training_certificates: [CERT], users: [{ id: USER, name: CORRECT }] },
      { failColumn: 'teacher_name_issued' },
    );

    const out = await fetchIt(supabase);

    expect(out.teacher_name).toBe(CORRECT);
    expect(supabase._state.training_certificates[0].teacher_name_snapshot).toBe(CORRECT);
  });
});

describe('what stays as it was', () => {
  it('the same name, give or take spaces, is not re-rendered', async () => {
    const supabase = makeSupabase({
      training_certificates: [CERT],
      users: [{ id: USER, name: '  Test   Taecher Gamma ' }],
    });

    const out = await fetchIt(supabase);

    expect(uploads).toHaveLength(0);
    expect(out.minted).toBe(false);
    expect(supabase._updates.filter((u) => u.table === 'training_certificates')).toHaveLength(0);
  });

  it.each([
    ['no name', null],
    ['a blank name', '   '],
    ['the placeholder', 'Teacher'],
  ])('an account with %s never replaces a named certificate', async (_label, accountName) => {
    const supabase = makeSupabase({ training_certificates: [CERT], users: [{ id: USER, name: accountName }] });

    const out = await fetchIt(supabase);

    expect(uploads).toHaveLength(0);
    expect(out.teacher_name).toBe('Test Taecher Gamma');
    expect(supabase._updates.filter((u) => u.table === 'training_certificates')).toHaveLength(0);
  });
});

describe('an account name that is probably someone else (q487 guard)', () => {
  it('leaves a certificate alone when the account name shares no word with it, and logs why', async () => {
    const supabase = makeSupabase({ training_certificates: [CERT], users: [{ id: USER, name: 'Zainab Bibi' }] });

    const out = await fetchIt(supabase);

    expect(uploads).toHaveLength(0);
    expect(out.minted).toBe(false);
    expect(out.teacher_name).toBe('Test Taecher Gamma');
    expect(supabase._updates.filter((u) => u.table === 'training_certificates')).toHaveLength(0);
    const { logToFile } = require('../../bot/shared/utils/logger');
    const logged = logToFile.mock.calls.find((c) => String(c[0]).includes('cert_name_not_corrected'));
    expect(logged).toBeTruthy();
    expect(logged[1]).toMatchObject({ certificateCode: CODE });
  });
});

describe('certificate-name.rules', () => {
  const rules = () => require('../../bot/shared/services/training/certificate-name.rules');

  it('nameToRepair follows a real account name that differs from the snapshot', () => {
    const { nameToRepair } = rules();
    expect(nameToRepair('Test Taecher Gamma', CORRECT)).toBe(CORRECT);
    expect(nameToRepair('Delta', ' Delta  Epsilon ')).toBe('Delta Epsilon');
    expect(nameToRepair('Teacher', CORRECT)).toBe(CORRECT);
  });

  it('nameToRepair leaves the certificate when the names match or the account has none', () => {
    const { nameToRepair } = rules();
    expect(nameToRepair(CORRECT, `  ${CORRECT} `)).toBe(null);
    expect(nameToRepair('Test  Teacher Gamma', CORRECT)).toBe(null);
    expect(nameToRepair(CORRECT, null)).toBe(null);
    expect(nameToRepair(CORRECT, 'teacher')).toBe(null);
  });

  it('guard: no shared word and no prefix means leave the certificate', () => {
    const { nameToRepair } = rules();
    expect(nameToRepair('Test Taecher Gamma', 'Zainab Bibi')).toBe(null);
    expect(nameToRepair('Ayesha Khan', 'محمد علی')).toBe(null);
    expect(nameToRepair('محمد علی', 'Muhammad Ali')).toBe(null);
  });

  it('guard: a shared word, a completed name or a shortened name still follows the account', () => {
    const { nameToRepair } = rules();
    expect(nameToRepair('Test Taecher Gamma', CORRECT)).toBe(CORRECT);
    expect(nameToRepair('Musa', 'Musa Khan')).toBe('Musa Khan');
    expect(nameToRepair('Musa Khan Afridi', 'Musa Khan')).toBe('Musa Khan');
    expect(nameToRepair('Mus', 'Musa')).toBe('Musa');
    expect(nameToRepair('Teacher', 'Zainab Bibi')).toBe('Zainab Bibi');
    expect(nameToRepair(null, 'Zainab Bibi')).toBe('Zainab Bibi');
  });

  it('guard: a difference in letter case only is not re-rendered', () => {
    const { nameToRepair } = rules();
    expect(nameToRepair('ayesha khan', 'Ayesha Khan')).toBe(null);
    expect(nameToRepair('AYESHA KHAN', 'Ayesha Khan')).toBe(null);
  });

  it('a corrected name fits the snapshot column (VARCHAR 200)', () => {
    const { nameToRepair } = rules();
    expect(nameToRepair('Teacher', 'x'.repeat(300))).toHaveLength(200);
  });
});
