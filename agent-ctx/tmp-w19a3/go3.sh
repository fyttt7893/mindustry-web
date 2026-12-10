#!/bin/bash
# W19-A3 quick game-entry driver v3 — poll menu ignoring booting-none
cd /home/z/my-project
A="agent-browser --session W19-A3"
UIDUMP=agent-ctx/tmp-w19a3/uidump.js
P=agent-ctx/tmp-w19a3

dump() {
  timeout 30 $A eval "$(cat $UIDUMP)" 2>/dev/null | tail -1 > $P/$1.json
  python3 - "$P/$1.json" <<'EOF' 2>/dev/null || echo "DUMP-FAIL $1"
import json,sys
raw=open(sys.argv[1]).read().strip()
d=json.loads(json.loads(raw))
for e in d: print(f"{e['t'][:34]!r} ({e['x']},{e['y']}) {e['w']}x{e['h']}")
EOF
}

click() {
  timeout 15 $A mouse move $1 $2 >/dev/null 2>&1; sleep 0.1
  timeout 15 $A mouse down left >/dev/null 2>&1; sleep 0.06
  timeout 15 $A mouse up left >/dev/null 2>&1; sleep 0.35
}

state() {
  timeout 20 $A eval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : 'none'" 2>/dev/null | tail -1
}

timeout 60 $A open http://localhost:3000 >/dev/null 2>&1
MENU=no
for i in $(seq 1 16); do
  sleep 2.5
  S=$(state)
  echo "t=$((i*25/10))s state=$S"
  if [ "$S" = '"MENU"' ]; then MENU=OK; break; fi
  if [ "$S" = '"PLAY"' ]; then echo "already playing?!"; MENU=SKIP; break; fi
done
if [ "$MENU" = "OK" ]; then
  dump m-menu
elif [ "$MENU" != "SKIP" ]; then echo "FAIL: no menu"; exit 1; fi
