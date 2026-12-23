#!/usr/bin/env bash
# W24-7 Java phase B — click Back in the settings dialog while ffmpeg x11grab
# captures 30fps video; then extract frames → per-frame gray means; final menu shot.
# Usage: W24-7-javaB.sh <BACK_X> <BACK_Y>   (screen coords, 1280x720 space)
set -u
BX="${1:?BACK_X}"; BY="${2:?BACK_Y}"
exec 9>/home/z/my-project/agent-ctx/W24-xvfb.lock
if ! flock -w 900 9; then echo "ERROR: xvfb lock busy"; exit 1; fi
pgrep -f 'Mindustry\.jar' >/dev/null || { echo "ERROR: no java client running"; exit 1; }

MP4=/home/z/my-project/agent-ctx/W24-7-java-back.mp4
RAW=/home/z/my-project/agent-ctx/W24-7-java-back-gray.raw

# 3.2s @30fps capture started ~0.7s BEFORE the Back click
DISPLAY=:99 ffmpeg -hide_banner -loglevel error -y \
  -f x11grab -framerate 30 -video_size 1280x720 -i :99 -t 3.2 \
  -c:v libx264 -preset ultrafast -pix_fmt yuv420p "$MP4" &
FFPID=$!
sleep 0.7
DISPLAY=:99 python3 /tmp/xlibs/xdo.py click "$BX" "$BY"
wait $FFPID
echo "capture done: $MP4"

# extract per-frame 64x36 gray of the 900x700 game window (190,10) → raw
ffmpeg -hide_banner -loglevel error -y -i "$MP4" \
  -vf "crop=900:700:190:10,scale=64:36" -f rawvideo -pix_fmt gray "$RAW"

# per-frame means
python3 - "$RAW" <<'PYEOF'
import sys
raw = open(sys.argv[1], 'rb').read()
F = 64 * 36
n = len(raw) // F
print('frames:', n)
print('frame  mean(0-255)')
for i in range(n):
    b = raw[i * F:(i + 1) * F]
    print(f'{i:3d}  {sum(b)/F:7.2f}')
PYEOF

# final menu steady shot
sleep 1.2
DISPLAY=:99 ffmpeg -hide_banner -loglevel error -y \
  -f x11grab -video_size 1280x720 -i :99 -frames:v 1 \
  /home/z/my-project/agent-ctx/W24-7-java-menu-after.png
echo "SCRIPT-B-DONE"
