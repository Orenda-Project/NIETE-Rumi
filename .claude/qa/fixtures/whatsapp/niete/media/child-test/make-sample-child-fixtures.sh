#!/usr/bin/env bash
# make-sample-child-fixtures.sh — a SYNTHETIC child's three voice notes and a strip photo, so the child-test
# scenarios that need marks can run on the mock lane (CHILD_TEST_FIXTURES_DIR=<this dir>/sample).
#
# No child's voice: the notes are macOS text-to-speech reading made-up answers. What a scorer would hear in
# them is answered by hand-written cassettes (.claude/qa/fixtures/cassettes, kind asr + llm), keyed on these
# exact bytes, so the lane checks what the product DOES with marks (results, doubtful answers, review), never
# whether a model marks well. Regenerating changes the bytes, so the cassettes must be re-keyed after.
#
#   bash .claude/qa/fixtures/whatsapp/niete/media/child-test/make-sample-child-fixtures.sh
set -euo pipefail
cd "$(dirname "$0")"
# 26 synthetic children: 01 takes the v1 (Grade 3) visit; 02-06, 07-11 and 12-16 one v2 Grade 5 visit each, and
# 17-21 / 22-26 are 07-11 / 12-16's Grade 3 twins (a visit's grade alternates with the school's visits that day). Each reads a different made-up line, so each note has its own bytes and its own hand-written
# transcript. A child whose notes exist is left alone (its transcripts are keyed on those bytes); FORCE=1 remakes all.
mkdir -p sample/strips
T=$(mktemp -d)
for n in $(seq -w 1 26 | sed 's/^/0/; s/^0\(..\)$/\1/'); do
  K=sample/real/e2e-child-$n
  [ -f "$K/maths.ogg" ] && [ -z "${FORCE:-}" ] && continue
  mkdir -p "$K"
  say -v Lekha -o "$T/urdu.aiff"    "Bachcha number $n. Ammi ghar aayi. Ali ne kitaab parhi. Bachay school jaatay hain."
  say -v Aman  -o "$T/english.aiff" "Child number $n. The cat is on the mat. I can run. We go to school."
  say -v Aman  -o "$T/maths.aiff"   "Child number $n. Seven. Twelve. Five plus three is eight. Forty two."
  # Padded with silence to a real block's length (urdu/english 150 s, maths 180 s): the scorer reads per-minute
  # rates off the transcript's timings, which make-sample-child-cassettes.js lays out inside these lengths.
  for b in urdu:150 english:150 maths:180; do m=${b%%:*}; d=${b##*:}
    ffmpeg -loglevel error -y -i "$T/$m.aiff" -af "apad=whole_dur=$d" -ac 1 -ar 16000 -c:a libopus -b:a 16k -map_metadata -1 -fflags +bitexact "$K/$m.ogg"; done
done
cp strip-no-1.jpg sample/strips/strip-no-1.jpg
rm -rf "$T"; ls -l sample/real/* sample/strips
