#!/bin/bash
# W19-A3 quick game-entry driver (compact, single pass, verbose dumps)
cd /home/z/my-project
A="agent-browser --session W19-A3"
UIDUMP=agent-ctx/tmp-w19a3/uidump.js
P=agent-ctx/tmp-w19a3

dump() {
  $A eval "$(cat $UIDUMP)" 2>/dev/null | tail -1 > $P/$1.json
  python3 - "$P/$1.json" <<'EOF' 2>/dev/null || echo "DUMP-FAIL $1"
import json,sys
raw=open(sys.argv[1]).read().strip()
d=json.loads(json.loads(raw))
for e in d: print(f"{e['t'][:34]!r} ({e['x']},{e['y']}) {e['w']}x{e['h']}")
EOF
}

click() {
  $A mouse move $1 $2 >/dev/null 2>&1; sleep 0.1
  $A mouse down left >/dev/null 2>&1; sleep 0.06
  $A mouse up left >/dev/null 2>&1; sleep 0.35
}

state() {
  $A eval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : 'none'" 2>/dev/null | tail -1
}

# 1. fresh open + menu wait (max ~35s)
$A open http://localhost:3000 >/dev/null 2>&1
MENU=none
for i in $(seq 1 14); do
  sleep 2.5
  S=$(state)
  if [ "$S" = '"MENU"' ]; then MENU=OK; echo "MENU at t=$((i*25/10))s"; break; fi
  [ "$S" = '"none"' ] && { echo "dead at t=$((i*25/10))s"; break; }
done
[ "$MENU" != "OK" ] && { echo "FAIL: no menu (state=$S)"; exit 1; }

dump m-menu
