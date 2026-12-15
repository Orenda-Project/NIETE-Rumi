'use strict';
/**
 * The certificates list (POST /api/internal/training/certificates, behind the portal's certificates page) leaves
 * Oxbridge and Beaconhouse off for a Gilgit-Baltistan user. Hidden, never deleted: the rows are only filtered out
 * of the list. ICT lists everything; a failed region read lists everything.
 * Made-up data only (public repo).
 */
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/services/training/certificate-pdf.service', () => ({ listCertificates: jest.fn() }));
jest.mock('../../bot/shared/services/region.service', () => ({ regionForUser: jest.fn() }));

const supabase = require('../../bot/shared/config/supabase');
const certs = require('../../bot/shared/services/training/certificate-pdf.service');
const { regionForUser } = require('../../bot/shared/services/region.service');
const router = require('../../bot/shared/routes/internal-api.routes');

function routeBody(method, path) {
  const layer = router.stack.find((l) => l.route && l.route.path === path && l.route.methods[method]);
  const { stack } = layer.route;
  return stack[stack.length - 1].handle;
}
const response = () => { const r = {}; r.status = jest.fn(() => r); r.json = jest.fn(() => r); return r; };
const ALL = [
  { certificate_code: 'N-1', vendor_key: 'TALEEMABAD' },
  { certificate_code: 'B-1', vendor_key: 'BEACONHOUSE' },
  { certificate_code: 'O-1', vendor_key: 'OXBRIDGE' },
  { certificate_code: 'I-1', vendor_key: 'ISAPS' },
];
const codes = (res) => res.json.mock.calls[0][0].certificates.map((c) => c.certificate_code);

beforeEach(() => {
  jest.clearAllMocks();
  certs.listCertificates.mockResolvedValue(ALL);
  const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: { id: 'u-1', region: 'x', source: null }, error: null }) };
  supabase.from.mockReturnValue(chain);
});

test('a GB user: NIETE and I-SAPS certificates only', async () => {
  regionForUser.mockResolvedValue('gb');
  const res = response();
  await routeBody('post', '/training/certificates')({ body: { userId: 'u-1' }, headers: {} }, res);
  expect(codes(res)).toEqual(['N-1', 'I-1']);
});

test('an ICT user: every certificate', async () => {
  regionForUser.mockResolvedValue('ict');
  const res = response();
  await routeBody('post', '/training/certificates')({ body: { userId: 'u-1' }, headers: {} }, res);
  expect(codes(res)).toEqual(['N-1', 'B-1', 'O-1', 'I-1']);
});

test('a region read that fails keeps the full list', async () => {
  regionForUser.mockRejectedValue(new Error('registry unreadable'));
  const res = response();
  await routeBody('post', '/training/certificates')({ body: { userId: 'u-1' }, headers: {} }, res);
  expect(codes(res)).toEqual(['N-1', 'B-1', 'O-1', 'I-1']);
});
