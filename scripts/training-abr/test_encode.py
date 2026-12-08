"""bd-lbqlym (queue #425) — tests for the training-video ABR encoder.

Run:  python3 scripts/training-abr/test_encode.py   (also run by tests/scripts/training-abr-encode.test.js)

What they pin down, in order of how much it matters:
  1. NOTHING is ever written outside `training/abr/`, and nothing is overwritten (conditional put).
  2. Dry-run (the default) touches nothing: no ffmpeg, no download, no upload.
  3. Ali's 360p settings are what the command line carries.
  4. The key layout and the master playlist are what the backend route and the player expect.
"""
import importlib.util
import os
import sys
import tempfile
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('encode', os.path.join(HERE, 'encode.py'))
encode = importlib.util.module_from_spec(spec)
sys.modules['encode'] = encode
spec.loader.exec_module(encode)


class PreconditionFailed(Exception):
    """What botocore raises (as ClientError) on a 412; the encoder reads the code, not the class."""
    def __init__(self):
        self.response = {'Error': {'Code': 'PreconditionFailed'}, 'ResponseMetadata': {'HTTPStatusCode': 412}}


class FakeS3:
    def __init__(self, objects=None):
        self.objects = dict(objects or {})  # key -> {'Body': bytes, 'ETag': str, 'ContentType': str}
        self.puts = []
        self.deletes = []

    def put_object(self, Bucket, Key, Body, ContentType, IfNoneMatch=None, **kw):
        self.puts.append({'Bucket': Bucket, 'Key': Key, 'IfNoneMatch': IfNoneMatch, 'ContentType': ContentType})
        if IfNoneMatch == '*' and Key in self.objects:
            raise PreconditionFailed()
        data = Body.read() if hasattr(Body, 'read') else Body
        self.objects[Key] = {'Body': data, 'ETag': '"e%d"' % len(self.objects), 'ContentType': ContentType}
        return {}

    def head_object(self, Bucket, Key):
        o = self.objects[Key]
        return {'ContentLength': len(o['Body']), 'ContentType': o['ContentType'], 'ETag': o['ETag']}

    def delete_object(self, **kw):
        self.deletes.append(kw)
        raise AssertionError('the encoder must never delete')

    def get_paginator(self, name):
        outer = self

        class P:
            def paginate(self, Bucket, Prefix=''):
                yield {'Contents': [
                    {'Key': k, 'ETag': v['ETag'], 'Size': len(v['Body'])}
                    for k, v in sorted(outer.objects.items()) if k.startswith(Prefix)
                ]}
        return P()


class KeyLayout(unittest.TestCase):
    def test_prefix_sits_beside_the_original_under_abr(self):
        self.assertEqual(
            encode.abr_prefix('training/TALEEMABAD/128/6f6c7785-2490.mp4'),
            'training/abr/TALEEMABAD/128/6f6c7785-2490/')

    def test_rehosted_keys_keep_their_path(self):
        self.assertEqual(encode.abr_prefix('training/rehosted/ISAPS/9/abc.mp4'), 'training/abr/rehosted/ISAPS/9/abc/')

    def test_only_training_mp4_keys_are_inputs(self):
        for bad in ('reports/x.mp4', 'training/abr/a/b/360p.mp4', 'training/TALEEMABAD/1/a.pdf', 'training/x.mp4.bak'):
            with self.assertRaises(ValueError, msg=bad):
                encode.abr_prefix(bad)


class NeverOverwriteOrEscape(unittest.TestCase):
    def test_refuses_a_key_outside_abr(self):
        s3 = FakeS3()
        for key in ('training/TALEEMABAD/128/orig.mp4', 'training/other.mp4', 'abr/x', 'training/abr', '../training/abr/x'):
            with self.assertRaises(ValueError, msg=key):
                encode.put_new(s3, 'b', key, b'x', 'video/mp4')
        self.assertEqual(s3.puts, [])

    def test_put_is_conditional_so_it_cannot_replace(self):
        s3 = FakeS3()
        status = encode.put_new(s3, 'b', 'training/abr/a/360p.mp4', b'abc', 'video/mp4')
        self.assertEqual(status, 'uploaded')
        self.assertEqual(s3.puts[0]['IfNoneMatch'], '*')

    def test_existing_key_is_left_alone(self):
        s3 = FakeS3({'training/abr/a/360p.mp4': {'Body': b'old', 'ETag': '"old"', 'ContentType': 'video/mp4'}})
        status = encode.put_new(s3, 'b', 'training/abr/a/360p.mp4', b'NEW', 'video/mp4')
        self.assertEqual(status, 'exists')
        self.assertEqual(s3.objects['training/abr/a/360p.mp4']['Body'], b'old')

    def test_upload_is_read_back_for_size_and_type(self):
        s3 = FakeS3()
        encode.put_new(s3, 'b', 'training/abr/a/360p.mp4', b'abc', 'video/mp4')
        encode.verify_upload(s3, 'b', 'training/abr/a/360p.mp4', 3, 'video/mp4')
        with self.assertRaises(RuntimeError):
            encode.verify_upload(s3, 'b', 'training/abr/a/360p.mp4', 4, 'video/mp4')
        with self.assertRaises(RuntimeError):
            encode.verify_upload(s3, 'b', 'training/abr/a/360p.mp4', 3, 'application/vnd.apple.mpegurl')

    def test_original_etags_diff_catches_a_change_and_ignores_abr(self):
        orig = {'Body': b'o', 'ETag': '"o1"', 'ContentType': 'video/mp4'}
        s3 = FakeS3({'training/T/1/a.mp4': orig})
        before = encode.snapshot_originals(s3, 'b')
        encode.put_new(s3, 'b', 'training/abr/T/1/a/360p.mp4', b'abc', 'video/mp4')
        self.assertEqual(encode.diff_snapshots(before, encode.snapshot_originals(s3, 'b')), [])
        s3.objects['training/T/1/a.mp4']['ETag'] = '"o2"'
        self.assertEqual(len(encode.diff_snapshots(before, encode.snapshot_originals(s3, 'b'))), 1)


class FfmpegSettings(unittest.TestCase):
    def cmd(self, **kw):
        return ' '.join(encode.cmd_360p('ffmpeg', 'in.mp4', '/w/360p.mp4', **kw))

    def test_alis_settings(self):
        c = self.cmd()
        for piece in ('scale=-2:360', '-crf 28', '-maxrate 500k', '-c:a aac', '-b:a 64k', '-c:v libx264', '+faststart'):
            self.assertIn(piece, c)

    def test_keyframes_every_four_seconds_so_segments_can_cut_there(self):
        c = self.cmd()
        self.assertIn('expr:gte(t,n_forced*4)', c)
        self.assertIn('-sc_threshold 0', c)

    def test_hls_pack_is_single_file_fmp4_by_byte_range(self):
        c = ' '.join(encode.cmd_pack_hls('ffmpeg', '/w/360p.mp4', '/w', '360p'))
        for piece in ('-c copy', '-hls_segment_type fmp4', '-hls_flags single_file', '-hls_playlist_type vod', '360p-hls.mp4', '360p.m3u8'):
            self.assertIn(piece, c)

    def test_full_is_a_copy_never_a_re_encode(self):
        c = ' '.join(encode.cmd_pack_hls('ffmpeg', 'orig.mp4', '/w', 'full'))
        self.assertIn('-c copy', c)
        self.assertNotIn('libx264', c)


class Master(unittest.TestCase):
    def test_lists_both_renditions_lowest_first(self):
        m = encode.build_master([
            {'name': 'full', 'bandwidth': 7300000, 'average': 7000000, 'width': 1920, 'height': 1080, 'codecs': 'avc1.640028,mp4a.40.2'},
            {'name': '360p', 'bandwidth': 600000, 'average': 450000, 'width': 640, 'height': 360, 'codecs': 'avc1.4d401f,mp4a.40.2'},
        ])
        lines = m.splitlines()
        self.assertEqual(lines[0], '#EXTM3U')
        self.assertLess(m.index('360p.m3u8'), m.index('full.m3u8'))
        self.assertIn('RESOLUTION=640x360', m)
        self.assertIn('BANDWIDTH=600000', m)
        self.assertIn('CODECS="avc1.4d401f,mp4a.40.2"', m)

    def test_codec_string_from_ffprobe_profile_and_level(self):
        self.assertEqual(encode.avc1_codec('High', 40), 'avc1.640028')
        self.assertEqual(encode.avc1_codec('Main', 31), 'avc1.4d001f')
        self.assertEqual(encode.avc1_codec('Constrained Baseline', 30), 'avc1.42401e')


class Credentials(unittest.TestCase):
    def test_reads_the_names_the_niete_env_files_use(self):
        env = {'R2_ACCESS_KEY_ID': 'a', 'R2_SECRET_ACCESS_KEY': 'b', 'R2_ENDPOINT': 'https://x', 'R2_BUCKET_NAME': 'bkt'}
        self.assertEqual(encode.credentials(env), ('a', 'b'))

    def test_a_missing_name_says_which_one(self):
        with self.assertRaises(SystemExit) as cm:
            encode.credentials({'R2_ENDPOINT': 'https://x'})
        self.assertIn('R2_ACCESS_KEY_ID', str(cm.exception))

    def test_load_env_strips_quotes_and_ignores_comments(self):
        with tempfile.NamedTemporaryFile('w', suffix='.env', delete=False) as f:
            f.write('# c\nR2_BUCKET_NAME="bkt"\nOTHER = x y\n')
        try:
            self.assertEqual(encode.load_env(f.name)['R2_BUCKET_NAME'], 'bkt')
        finally:
            os.unlink(f.name)


class DryRun(unittest.TestCase):
    def test_default_run_does_nothing_but_plan(self):
        s3 = FakeS3({'training/T/1/a.mp4': {'Body': b'o', 'ETag': '"o"', 'ContentType': 'video/mp4'}})
        with tempfile.TemporaryDirectory() as w, mock.patch.object(encode.subprocess, 'run') as run:
            plan = encode.run(s3, 'b', ['training/T/1/a.mp4'], workdir=w, ffmpeg='ffmpeg', ffprobe='ffprobe', apply=False)
        run.assert_not_called()
        self.assertEqual(s3.puts, [])
        self.assertEqual(plan[0]['status'], 'planned')
        self.assertEqual(plan[0]['prefix'], 'training/abr/T/1/a/')

    def test_refuses_to_plan_a_key_that_is_already_an_abr_key(self):
        s3 = FakeS3()
        with tempfile.TemporaryDirectory() as w:
            plan = encode.run(s3, 'b', ['training/abr/T/1/a/360p.mp4'], workdir=w, ffmpeg='f', ffprobe='p', apply=False)
        self.assertEqual(plan[0]['status'], 'skipped')


if __name__ == '__main__':
    unittest.main(verbosity=2)
