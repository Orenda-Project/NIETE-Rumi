#!/usr/bin/env python3
"""bd-lbqlym (queue #425) — make adaptive-bitrate (HLS) copies of NIETE training videos on R2.

For each original `training/<...>/<name>.mp4` this writes, BESIDE it and under new keys only:

    training/abr/<...>/<name>/360p.mp4        progressive 360p, faststart (the player's fallback)
    training/abr/<...>/<name>/360p-hls.mp4    the same 360p as one fMP4 file, read by byte range
    training/abr/<...>/<name>/360p.m3u8
    training/abr/<...>/<name>/full-hls.mp4    the ORIGINAL picture and sound, repackaged (-c copy)
    training/abr/<...>/<name>/full.m3u8
    training/abr/<...>/<name>/master.m3u8     lists 360p then full

Safety, in the order it matters:
  * The originals are never written, overwritten or deleted. Every write goes through put_new(),
    which refuses any key outside `training/abr/` and sends If-None-Match: * so R2 itself refuses
    to replace an existing object. There is no delete anywhere in this file.
  * Before and after an --apply run it lists every original under `training/` and compares ETags and sizes.
  * Dry-run is the default: it lists what it would do and touches nothing (no download, no ffmpeg, no upload).
  * Every upload is read back (size and Content-Type) before the video counts as done.

Usage (from the repo root):
    python3 scripts/training-abr/encode.py --env-file NIETE-Rumi/.env.prod --key training/TALEEMABAD/128/<uuid>.mp4
    python3 scripts/training-abr/encode.py --env-file NIETE-Rumi/.env.prod --all --apply --ffmpeg tools/static/ffmpeg ...
"""
import argparse
import datetime
import json
import os
import re
import shutil
import subprocess
import sys

ABR_ROOT = 'training/abr/'
CONTENT_TYPES = {'.mp4': 'video/mp4', '.m3u8': 'application/vnd.apple.mpegurl', '.json': 'application/json'}
LOW = '360p'
HIGH = 'full'


# ---------------------------------------------------------------- keys

def abr_prefix(key):
    """The folder under training/abr/ that belongs to one original. Raises for anything that is not an original video."""
    if (not re.match(r'^training/(?!abr/).+\.mp4$', key)) or '..' in key:
        raise ValueError('not a training video key: %r' % key)
    return ABR_ROOT + key[len('training/'):-len('.mp4')] + '/'


def assert_abr_key(key):
    if not isinstance(key, str) or not key.startswith(ABR_ROOT) or len(key) == len(ABR_ROOT) or '..' in key:
        raise ValueError('refusing to write outside %s: %r' % (ABR_ROOT, key))


def content_type_for(key):
    return CONTENT_TYPES.get(os.path.splitext(key)[1].lower(), 'application/octet-stream')


# ---------------------------------------------------------------- the only write path

def put_new(s3, bucket, key, body, content_type):
    """Create `key` if and only if it does not exist. Returns 'uploaded' or 'exists'. Never replaces."""
    assert_abr_key(key)
    try:
        s3.put_object(Bucket=bucket, Key=key, Body=body, ContentType=content_type, IfNoneMatch='*')
        return 'uploaded'
    except Exception as e:  # botocore ClientError carries the code on .response
        code = getattr(e, 'response', {}).get('Error', {}).get('Code')
        status = getattr(e, 'response', {}).get('ResponseMetadata', {}).get('HTTPStatusCode')
        if code in ('PreconditionFailed', 'ConditionalRequestConflict') or status in (412, 409):
            return 'exists'
        raise


def verify_upload(s3, bucket, key, size, content_type):
    h = s3.head_object(Bucket=bucket, Key=key)
    if h['ContentLength'] != size:
        raise RuntimeError('%s: stored %d bytes, expected %d' % (key, h['ContentLength'], size))
    if h['ContentType'] != content_type:
        raise RuntimeError('%s: stored as %s, expected %s' % (key, h['ContentType'], content_type))


# ---------------------------------------------------------------- proof the originals did not change

def snapshot_originals(s3, bucket):
    snap = {}
    for page in s3.get_paginator('list_objects_v2').paginate(Bucket=bucket, Prefix='training/'):
        for o in page.get('Contents', []):
            if not o['Key'].startswith(ABR_ROOT):
                snap[o['Key']] = (o['ETag'], o['Size'])
    return snap


def diff_snapshots(before, after):
    """What changed about objects that existed before: a different ETag or size, or gone. New objects are not a change."""
    changes = []
    for k, v in before.items():
        if k not in after:
            changes.append({'key': k, 'was': v, 'now': None})
        elif after[k] != v:
            changes.append({'key': k, 'was': v, 'now': after[k]})
    return changes


# ---------------------------------------------------------------- ffmpeg command lines

def cmd_360p(ffmpeg, src, out, preset='fast'):
    """Ali's measured settings (scale 360, crf 28, maxrate 500k, aac 64k) plus a keyframe every 4 s so HLS can cut there."""
    return [
        ffmpeg, '-hide_banner', '-loglevel', 'error', '-y', '-i', src,
        '-vf', 'scale=-2:360',
        '-c:v', 'libx264', '-preset', preset, '-profile:v', 'main', '-level', '3.1', '-pix_fmt', 'yuv420p',
        '-crf', '28', '-maxrate', '500k', '-bufsize', '1000k',
        '-force_key_frames', 'expr:gte(t,n_forced*4)', '-sc_threshold', '0',
        '-c:a', 'aac', '-b:a', '64k',
        '-movflags', '+faststart',
        out,
    ]


def cmd_pack_hls(ffmpeg, src, outdir, name):
    """Repackage (never re-encode) into one fMP4 file plus a byte-range playlist."""
    return [
        ffmpeg, '-hide_banner', '-loglevel', 'error', '-y', '-i', src,
        '-c', 'copy',
        '-f', 'hls', '-hls_time', '4', '-hls_playlist_type', 'vod', '-hls_segment_type', 'fmp4',
        '-hls_flags', 'single_file',
        '-hls_segment_filename', os.path.join(outdir, name + '-hls.mp4'),
        os.path.join(outdir, name + '.m3u8'),
    ]


def cmd_probe(ffprobe, src):
    return [ffprobe, '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', src]


# ---------------------------------------------------------------- playlists

_PROFILE_IDC = {'baseline': 0x42, 'constrained baseline': 0x42, 'main': 0x4D, 'extended': 0x58, 'high': 0x64}


def avc1_codec(profile, level):
    p = (profile or '').strip().lower()
    idc = _PROFILE_IDC.get(p, 0x64)
    constraint = 0x40 if p == 'constrained baseline' else 0x00
    return 'avc1.%02x%02x%02x' % (idc, constraint, int(level or 40) & 0xFF)


def build_master(variants):
    """variants: dicts with name, bandwidth, average, width, height, codecs. Written lowest first."""
    lines = ['#EXTM3U', '#EXT-X-VERSION:7']
    for v in sorted(variants, key=lambda v: v['bandwidth']):
        lines.append('#EXT-X-STREAM-INF:BANDWIDTH=%d,AVERAGE-BANDWIDTH=%d,RESOLUTION=%dx%d,CODECS="%s"' % (
            v['bandwidth'], v['average'], v['width'], v['height'], v['codecs']))
        lines.append(v['name'] + '.m3u8')
    return '\n'.join(lines) + '\n'


# ---------------------------------------------------------------- one video

def _stream(info, kind):
    return next((s for s in info.get('streams', []) if s.get('codec_type') == kind), None)


def _variant(name, path, duration, info_video, info_audio):
    size = os.path.getsize(path)
    average = int(size * 8 / duration) if duration else 0
    codecs = avc1_codec(info_video.get('profile'), info_video.get('level'))
    if info_audio:
        codecs += ',mp4a.40.2'
    return {
        'name': name, 'bandwidth': int(average * 1.25) or 1, 'average': average or 1,
        'width': int(info_video['width']), 'height': int(info_video['height']), 'codecs': codecs,
    }


def _sh(cmd):
    subprocess.run(cmd, check=True)


def process_one(s3, bucket, key, workdir, ffmpeg, ffprobe):
    """Download, encode, upload (new keys only), read back. Returns the manifest entry."""
    prefix = abr_prefix(key)
    if s3_exists(s3, bucket, prefix + 'master.m3u8'):
        return {'key': key, 'prefix': prefix, 'status': 'exists'}
    work = os.path.join(workdir, re.sub(r'[^A-Za-z0-9._-]', '_', key))
    os.makedirs(work, exist_ok=True)
    try:
        src = os.path.join(work, 'original.mp4')
        s3.download_file(bucket, key, src)
        probe = json.loads(subprocess.run(cmd_probe(ffprobe, src), check=True, capture_output=True, text=True).stdout)
        v, a = _stream(probe, 'video'), _stream(probe, 'audio')
        if not v:
            return {'key': key, 'prefix': prefix, 'status': 'skipped', 'reason': 'no video stream'}
        duration = float(probe['format'].get('duration') or 0)
        entry = {'key': key, 'prefix': prefix, 'duration_seconds': round(duration, 2),
                 'source': {'codec': v.get('codec_name'), 'width': v.get('width'), 'height': v.get('height'),
                            'bytes': os.path.getsize(src)}}
        if int(v.get('height') or 0) <= 360:
            entry.update(status='skipped', reason='already 360p or smaller; nothing to gain')
            return entry
        if v.get('codec_name') != 'h264':
            entry.update(status='skipped', reason='source codec %s is not h264; full rendition would need a re-encode' % v.get('codec_name'))
            return entry

        low_mp4 = os.path.join(work, LOW + '.mp4')
        _sh(cmd_360p(ffmpeg, src, low_mp4))
        _sh(cmd_pack_hls(ffmpeg, low_mp4, work, LOW))
        _sh(cmd_pack_hls(ffmpeg, src, work, HIGH))

        low_probe = json.loads(subprocess.run(cmd_probe(ffprobe, low_mp4), check=True, capture_output=True, text=True).stdout)
        lv, la = _stream(low_probe, 'video'), _stream(low_probe, 'audio')
        variants = [
            _variant(LOW, os.path.join(work, LOW + '-hls.mp4'), duration, lv, la),
            _variant(HIGH, os.path.join(work, HIGH + '-hls.mp4'), duration, v, a),
        ]
        with open(os.path.join(work, 'master.m3u8'), 'w') as f:
            f.write(build_master(variants))

        files = ['360p.mp4', '360p-hls.mp4', '360p.m3u8', 'full-hls.mp4', 'full.m3u8']
        entry['renditions'] = {}
        for name in files:
            path = os.path.join(work, name)
            entry['renditions'][name] = {'bytes': os.path.getsize(path)}
        # The master goes last: its presence is what marks a video as done (and a re-run as a no-op).
        for name in files + ['master.m3u8']:
            path = os.path.join(work, name)
            size = os.path.getsize(path)
            ctype = content_type_for(name)
            with open(path, 'rb') as fh:
                status = put_new(s3, bucket, prefix + name, fh, ctype)
            verify_upload(s3, bucket, prefix + name, size, ctype)
            if status == 'exists':
                entry.setdefault('already_there', []).append(name)
        entry['variants'] = variants
        entry['status'] = 'done'
        return entry
    finally:
        shutil.rmtree(work, ignore_errors=True)


def s3_exists(s3, bucket, key):
    try:
        s3.head_object(Bucket=bucket, Key=key)
        return True
    except Exception as e:
        code = getattr(e, 'response', {}).get('Error', {}).get('Code')
        if code in ('404', 'NoSuchKey', 'NotFound'):
            return False
        # FakeS3 raises KeyError for a missing key
        if isinstance(e, KeyError):
            return False
        raise


# ---------------------------------------------------------------- the run

def run(s3, bucket, keys, workdir, ffmpeg, ffprobe, apply=False, log=print):
    results = []
    before = snapshot_originals(s3, bucket) if apply else None
    for key in keys:
        try:
            prefix = abr_prefix(key)
        except ValueError as e:
            results.append({'key': key, 'status': 'skipped', 'reason': str(e)})
            continue
        if not apply:
            results.append({'key': key, 'prefix': prefix, 'status': 'planned'})
            continue
        try:
            entry = process_one(s3, bucket, key, workdir, ffmpeg, ffprobe)
        except Exception as e:  # one bad video must not stop the batch; it is named in the manifest
            entry = {'key': key, 'prefix': prefix, 'status': 'failed', 'reason': '%s: %s' % (type(e).__name__, e)}
        log('%-8s %s' % (entry['status'], key))
        results.append(entry)
    if apply:
        changes = diff_snapshots(before, snapshot_originals(s3, bucket))
        results.append({'status': 'originals_check', 'changed': changes, 'checked': len(before)})
        if changes:
            raise RuntimeError('ORIGINALS CHANGED: %r' % changes[:5])
    return results


# ---------------------------------------------------------------- cli

def load_env(path):
    env = {}
    with open(path) as f:
        for line in f:
            m = re.match(r'^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$', line)
            if m:
                env[m.group(1)] = m.group(2).strip('"\'')
    return env


def credentials(env):
    try:
        return env['R2_ACCESS_KEY_ID'], env['R2_SECRET_ACCESS_KEY']
    except KeyError as e:
        raise SystemExit('env file is missing %s (needs R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_ENDPOINT, R2_BUCKET_NAME)' % e.args[0])


def make_client(env):
    import boto3
    from botocore.config import Config
    key_id, secret = credentials(env)
    return boto3.client(
        's3', endpoint_url=env['R2_ENDPOINT'], region_name='auto',
        aws_access_key_id=key_id, aws_secret_access_key=secret,
        # R2 rejects the newer default checksum headers.
        config=Config(request_checksum_calculation='when_required', response_checksum_validation='when_required',
                      retries={'max_attempts': 5, 'mode': 'standard'}),
    )


def list_video_keys(s3, bucket):
    keys = []
    for page in s3.get_paginator('list_objects_v2').paginate(Bucket=bucket, Prefix='training/'):
        for o in page.get('Contents', []):
            k = o['Key']
            if not k.startswith(ABR_ROOT) and k.lower().endswith('.mp4'):
                keys.append(k)
    return sorted(keys)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--env-file', required=True, help='a NIETE-Rumi .env.* with R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME')
    ap.add_argument('--key', action='append', default=[], help='an original training video key (repeatable)')
    ap.add_argument('--all', action='store_true', help='every .mp4 under training/ (not training/abr/)')
    ap.add_argument('--apply', action='store_true', help='really encode and upload (default: dry run)')
    ap.add_argument('--workdir', default='/tmp/training-abr')
    ap.add_argument('--ffmpeg', default='ffmpeg')
    ap.add_argument('--ffprobe', default='ffprobe')
    ap.add_argument('--out', help='write the manifest JSON here too')
    args = ap.parse_args(argv)

    env = load_env(args.env_file)
    bucket = env['R2_BUCKET_NAME']
    s3 = make_client(env)
    keys = list(args.key)
    if args.all:
        keys += list_video_keys(s3, bucket)
    if not keys:
        ap.error('give --key or --all')
    os.makedirs(args.workdir, exist_ok=True)

    results = run(s3, bucket, keys, args.workdir, args.ffmpeg, args.ffprobe, apply=args.apply)
    manifest = {
        'bucket': bucket, 'generated_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
        'applied': args.apply, 'videos': results,
    }
    text = json.dumps(manifest, indent=2, sort_keys=True)
    if args.out:
        with open(args.out, 'w') as f:
            f.write(text)
    if args.apply:
        mkey = ABR_ROOT + 'manifest-%s.json' % datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
        put_new(s3, bucket, mkey, text.encode(), 'application/json')
        print('manifest ->', mkey)
    else:
        print(text)
    return 0


if __name__ == '__main__':
    sys.exit(main())
