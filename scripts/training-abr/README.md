# Training video adaptive bitrate (bd-lbqlym, queue #425)

NIETE training videos are single 1080p MP4s (Restorative Practices: 390 MB, 7.3 Mbps). Rural GB teachers get a few Mbps,
so the video stalls and they skip to the quiz. This makes a 360p copy and a repackaged full-quality copy **beside** each
original, and lets the portal play them as one HLS stream that starts at 360p.

## The pieces

| Piece | Where |
|---|---|
| Encoder (dry-run by default, never overwrites or deletes) | `scripts/training-abr/encode.py` (tests: `test_encode.py`) |
| Per-video switch + token + playlist route | `dashboard/lib/training-abr.js`, route `GET /api/portal/training/abr/:token/:file` in `dashboard/routes/portal.routes.js` |
| Player (used by all four training pages) | `portal/src/portal/components/TrainingVideo.tsx` |
| Throttled-3G before/after | `portal/scripts/abr-bench/` |

## Keys on R2 (new keys only; the original is never touched)

`training/TALEEMABAD/128/<uuid>.mp4` (original) → `training/abr/TALEEMABAD/128/<uuid>/`:
`master.m3u8`, `360p.m3u8`, `full.m3u8`, `360p-hls.mp4`, `full-hls.mp4` (fMP4, read by byte range) and `360p.mp4`
(progressive, the player's first fallback). `master.m3u8` is uploaded last: its presence marks a video as done.

## The switch

`app_settings` key `training_video_abr`: `{"modules":[128]}`, `{"modules":"all"}` or `"all"`. No row, a bad value or a
failed read is OFF, and then the module routes add nothing: the page is exactly what it was. With it on,
`GET /training/module/:id` and the Training Library module route (`loadModule`) add `video_hls` (same-origin master playlist with an
HMAC token, 6 h) and `video_360p` (presigned progressive 360p). `video_url` (the original) stays as the last fallback.
The token secret is `TRAINING_ABR_SECRET`, else `SESSION_SECRET`. Where R2's CORS does not allow the portal's origin,
set `TRAINING_ABR_PROXY=1` and the media bytes are streamed through the backend.

## Run the encoder

```
python3 scripts/training-abr/encode.py --env-file NIETE-Rumi/.env.prod --key training/TALEEMABAD/128/<uuid>.mp4            # dry run
python3 scripts/training-abr/encode.py --env-file NIETE-Rumi/.env.prod --all --apply --ffmpeg <ffmpeg> --ffprobe <ffprobe> --out manifest.json
```

It needs a static ffmpeg with libx264 (no system install is needed). `--apply` lists every original under `training/`
before and after and fails if any ETag or size changed.

## Not covered

The 395 TALEEMABAD_LEGACY videos live on a third-party S3 we cannot write to. The bot still sends the original MP4 link
on WhatsApp (its viewer cannot play HLS).
