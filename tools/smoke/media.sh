#!/usr/bin/env bash
# Puts sample songs and videos on the emulator: with and without artwork or tags.
set -euo pipefail
dir=$(mktemp -d)
ffmpeg -v error -f lavfi -i "gradients=s=600x600:c0=purple:c1=orange:d=1" -frames:v 1 "$dir/cover.jpg"
for n in 1 2 3; do
  ffmpeg -v error -f lavfi -i "sine=frequency=$((220 * n)):duration=120" -i "$dir/cover.jpg" -map 0 -map 1 -c:v copy -id3v2_version 3 \
    -metadata title="Song $n" -metadata artist="Test Band" -metadata album="Test Album" -metadata track="$n" "$dir/song$n.mp3"
done
ffmpeg -v error -f lavfi -i "sine=frequency=500:duration=90" "$dir/untagged.mp3"
ffmpeg -v error -f lavfi -i "testsrc2=size=1280x720:rate=30:duration=120" -f lavfi -i "sine=frequency=330:duration=120" -pix_fmt yuv420p -c:a aac "$dir/Clip wide.mp4"
ffmpeg -v error -f lavfi -i "testsrc2=size=720x1280:rate=30:duration=90" -f lavfi -i "sine=frequency=440:duration=90" -pix_fmt yuv420p -c:a aac "$dir/Clip tall.mp4"
# Like a phone held upright: landscape frames plus a rotation flag.
ffmpeg -v error -display_rotation 90 -i "$dir/Clip wide.mp4" -t 60 -c copy "$dir/Clip rotated.mp4"
adb shell mkdir -p /sdcard/Music /sdcard/Movies
for file in "$dir"/*.mp3; do adb push "$file" /sdcard/Music/; done
for file in "$dir"/*.mp4; do adb push "$file" /sdcard/Movies/; done
adb shell content call --uri content://media --method scan_volume --arg external_primary
