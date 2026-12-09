#!/bin/sh
# Turns a Remotion render (full-range H.264) into the three files the welcome page loads.
#   sh encode.sh [input.mp4] [output dir]     defaults: out/three-primaries.mp4, out/web
# Needs ffmpeg built with libsvtav1 and libx264, and cwebp.
#
# Both videos are re-encoded as limited-range BT.709. Remotion writes full-range YUV; browsers decode
# the web clips as limited range, which blows the paper out to near-white and shows the clip's edge
# against the page. The poster is the exact last frame.
set -eu
cd "$(dirname "$0")"
IN=${1:-out/three-primaries.mp4}
OUT=${2:-out/web}
mkdir -p "$OUT"
VF="scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p"
TAGS="-color_range tv -colorspace bt709 -color_primaries bt709 -color_trc iec61966-2-1"

# shellcheck disable=SC2086
ffmpeg -v error -y -i "$IN" -an -vf "$VF" $TAGS \
  -c:v libx264 -profile:v high -crf 20 -preset veryslow -movflags +faststart "$OUT/welcome-wordmark.mp4"
# shellcheck disable=SC2086
ffmpeg -v error -y -i "$IN" -an -vf "$VF" $TAGS \
  -c:v libsvtav1 -crf 34 -preset 4 \
  -svtav1-params "color-range=0:color-primaries=1:transfer-characteristics=13:matrix-coefficients=1" \
  "$OUT/welcome-wordmark.webm"

LAST=$(ffprobe -v error -count_frames -select_streams v -show_entries stream=nb_read_frames -of default=nw=1:nk=1 "$IN")
ffmpeg -v error -y -i "$IN" -vf "select=eq(n\,$((LAST - 1)))" -frames:v 1 "$OUT/last.png"
cwebp -quiet -q 88 "$OUT/last.png" -o "$OUT/welcome-wordmark-poster.webp"
rm "$OUT/last.png"

ls -l "$OUT"
echo "Review, then copy $OUT/* to ../../public/videos/"
