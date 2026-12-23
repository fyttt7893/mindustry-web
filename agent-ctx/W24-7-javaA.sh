#!/usr/bin/env bash
# W24-7 Java phase A — fresh v160.8 client on xvfb :99, menu screenshot,
# click Settings (411,466), settings-open screenshot. Client KEEPS RUNNING
# (phase B clicks Back under a 30fps capture).
# Run under the xvfb lock: flock -w 900 agent-ctx/W24-xvfb.lock bash agent-ctx/W24-7-javaA.sh
set -u
exec 9>/home/z/my-project/agent-ctx/W24-xvfb.lock
if ! flock -w 900 9; then echo "ERROR: xvfb lock busy"; exit 1; fi

AVAIL=$(free -m | awk '/^Mem:/{print $7}')
if [ "${AVAIL:-0}" -le 1200 ]; then echo "MEM-GATE-FAIL avail=${AVAIL}MB (need >1200)"; exit 1; fi

pkill -f 'Mindustry\.jar' 2>/dev/null || true
sleep 2
pgrep -f 'Mindustry\.jar' >/dev/null && { echo "ERROR: old client survived"; exit 1; }

cd /home/z/mindustry-ref/xvfb
# 9>&- : do NOT let the client inherit the lock fd
DISPLAY=:99 nohup java -jar ../Mindustry.jar > java.log 2>&1 9>&- &
echo "java client pid $! — boot wait 15s"
sleep 15

DISPLAY=:99 ffmpeg -hide_banner -loglevel error -y \
  -f x11grab -video_size 1280x720 -i :99 -frames:v 1 \
  /home/z/my-project/agent-ctx/W24-7-java-menu.png
echo "menu shot done"

DISPLAY=:99 python3 /tmp/xlibs/xdo.py click 411 466
sleep 2.5

DISPLAY=:99 ffmpeg -hide_banner -loglevel error -y \
  -f x11grab -video_size 1280x720 -i :99 -frames:v 1 \
  /home/z/my-project/agent-ctx/W24-7-java-settings-open.png
echo "settings-open shot done — SCRIPT-A-DONE (client still running)"
