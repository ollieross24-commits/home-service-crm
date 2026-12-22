#!/usr/bin/env bash
# Renders one film and puts its poster in as the first frame. Usage: render.sh <name> <poster second>
set -e
cd "$(dirname "$0")/$1"
DO_NOT_TRACK=1 npx -y hyperframes@0.10.59 render -o raw.mp4
ffmpeg -v error -y -ss "$2" -i raw.mp4 -frames:v 1 -q:v 2 "../squall-$1.jpg"
ffmpeg -v error -y -i raw.mp4 -i "../squall-$1.jpg" -filter_complex "[0:v][1:v]overlay=0:0:enable='eq(n,0)'[v]" -map "[v]" -map 0:a -c:v libx264 -crf 18 -preset medium -pix_fmt yuv420p -c:a copy -movflags +faststart "../squall-$1.mp4"
rm raw.mp4
