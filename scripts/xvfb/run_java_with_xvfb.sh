#!/bin/bash
# W22 Task 0.3: run Java Mindustry inside Xvfb with software GL, screenshot it.
# Baseline environment for pixel-level acceptance (Issue 6):
#   Java Mindustry v146 + Xvfb :99 (1280x720x24) + Mesa llvmpipe software GL.
#
# Subcommands:
#   start [wait_s]   - ensure Xvfb + Mindustry running; wait for boot
#   shot <name>      - ffmpeg x11grab screenshot -> /home/z/java-mindustry/shots/<name>.png
#   stop             - kill Mindustry (keeps Xvfb alive; use stopx to kill both)
#   stopx            - kill both Xvfb and Mindustry
#   status           - show processes
#   run <seconds>    - full lifecycle: start -> wait -> screenshot menu -> stop
set -u
DISPLAY_ID=":99"
W=1280; H=720
JAVA_DIR=/home/z/java-mindustry
JAR="$JAVA_DIR/Mindustry.jar"
SHOTS="$JAVA_DIR/shots"
LOG="$JAVA_DIR/last-run.log"
PIDFILE="$JAVA_DIR/mindustry.pid"
XVFB_PIDFILE="$JAVA_DIR/xvfb.pid"

ts() { date '+%m-%d %H:%M:%S'; }

xvfb_up() { pgrep -f "Xvfb $DISPLAY_ID" >/dev/null 2>&1; }
game_up() { pgrep -f "java -jar $JAR" >/dev/null 2>&1; }

start_xvfb() {
  if xvfb_up; then echo "$(ts) xvfb already up"; return 0; fi
  Xvfb $DISPLAY_ID -screen 0 ${W}x${H}x24 +extension GLX -noreset >/dev/null 2>&1 &
  echo $! > "$XVFB_PIDFILE"
  sleep 2
  xvfb_up && echo "$(ts) Xvfb up pid=$(cat $XVFB_PIDFILE)"
}

start_game() {
  if game_up; then echo "$(ts) game already up"; return 0; fi
  cd "$JAVA_DIR"
  DISPLAY=$DISPLAY_ID LIBGL_ALWAYS_SOFTWARE=1 SDL_AUDIODRIVER=dummy \
    nohup java -jar "$JAR" > "$LOG" 2>&1 &
  echo $! > "$PIDFILE"
  echo "$(ts) game launched pid=$(cat $PIDFILE)"
}

wait_boot() {
  local waited=0 max=${1:-60}
  while [ $waited -lt $max ]; do
    if rg -q "Total time to load" "$LOG" 2>/dev/null; then
      echo "$(ts) game booted after ${waited}s"; return 0
    fi
    sleep 2; waited=$((waited+2))
  done
  echo "$(ts) WARN: boot not confirmed in ${max}s (check $LOG)"; return 1
}

shot() {
  mkdir -p "$SHOTS"
  local name="${1:-shot}"
  ffmpeg -y -loglevel error -f x11grab -video_size ${W}x${H} -i $DISPLAY_ID \
    -frames:v 1 "$SHOTS/${name}.png" 2>/dev/null
  if [ -s "$SHOTS/${name}.png" ]; then
    echo "$(ts) saved $SHOTS/${name}.png ($(stat -c%s "$SHOTS/${name}.png") bytes)"
  else
    echo "$(ts) FAILED to capture $name"; return 1
  fi
}

case "${1:-}" in
  start) start_xvfb; start_game; wait_boot "${2:-60}" ;;
  shot) shot "${2:-shot}" ;;
  stop) pkill -f "java -jar $JAR" 2>/dev/null; echo "$(ts) game stopped" ;;
  stopx) pkill -f "java -jar $JAR" 2>/dev/null; pkill -f "Xvfb $DISPLAY_ID" 2>/dev/null; echo "$(ts) all stopped" ;;
  status) xvfb_up && echo "xvfb: UP" || echo "xvfb: DOWN"; game_up && echo "game: UP" || echo "game: DOWN" ;;
  run)
    start_xvfb; start_game; wait_boot "${2:-60}"
    sleep 8; shot "menu"
    ;;
  *) echo "usage: $0 {start|shot|stop|stopx|status|run} [args]"; exit 1 ;;
esac
