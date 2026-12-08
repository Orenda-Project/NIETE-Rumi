/**
 * bd-lbqlym (queue #425) — runs the Python tests for scripts/training-abr/encode.py inside the normal jest run,
 * so "the encoder never overwrites or leaves training/abr/" is checked on every PR, not just by hand.
 */
const { spawnSync } = require('child_process');
const path = require('path');

test('encode.py: never writes outside training/abr/, never replaces, dry-run touches nothing', () => {
  const r = spawnSync('python3', [path.join(__dirname, '..', '..', 'scripts', 'training-abr', 'test_encode.py')], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${r.stdout}\n${r.stderr}`);
  expect(r.stderr).toMatch(/OK/);
});
