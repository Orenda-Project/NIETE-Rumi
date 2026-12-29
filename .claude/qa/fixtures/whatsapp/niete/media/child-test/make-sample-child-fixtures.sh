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
K=sample/real/e2e-child-01; mkdir -p "$K" sample/strips
T=$(mktemp -d)
say -v Lekha -o "$T/urdu.aiff"    "Ammi ghar aayi. Ali ne kitaab parhi. Bachay school jaatay hain. Main chai peeta hoon."
say -v Aman  -o "$T/english.aiff" "The cat is on the mat. I can run. We go to school. Sam has a red ball."
say -v Aman  -o "$T/maths.aiff"   "Seven. Twelve. Five plus three is eight. Nine minus four is five. Forty two."
for b in urdu english maths; do ffmpeg -loglevel error -y -i "$T/$b.aiff" -ac 1 -ar 16000 -c:a libopus -b:a 16k -map_metadata -1 -fflags +bitexact "$K/$b.ogg"; done
cp strip-no-1.jpg sample/strips/strip-no-1.jpg
rm -rf "$T"; ls -l "$K" sample/strips
