#!/bin/sh
# Assemble « RideDash Secours » (ridedash-secours.zip), à flasher dans TWRP en cas de boot loop.
# Usage : scripts/build-secours.sh <sortie.zip>
set -eu
OUT=$1
ROOT=$(cd "$(dirname "$0")/.." && pwd)
case "$OUT" in /*) ;; *) OUT=$(pwd)/$OUT ;; esac
chmod 0755 "$ROOT/secours/META-INF/com/google/android/update-binary"
rm -f "$OUT"
(cd "$ROOT/secours" && zip -r -9 -X -q "$OUT" META-INF)
echo "$OUT ($(($(wc -c < "$OUT") / 1024)) Ko)"
