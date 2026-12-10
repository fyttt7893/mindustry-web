#!/bin/bash
# W19-A3 full game-entry driver: menu → Play → Custom Game → Erekir map → in-game.
# All in ONE invocation for speed (HMR from other agents can kill the page anytime).
cd /home/z/my-project
A="agent-browser --session W19-A3"
UIDUMP=agent-ctx/tmp-w19a3/uidump.js
P=agent-ctx/tmp-w19a3

dump() { # dump <name> [maxlines]
  timeout 30 $A eval "$(cat $UIDUMP)" 2>/dev/null | tail -1 > $P/$1.json
  python3 - "$P/$1.json" "${2:-40}" <<'EOF' 2>/dev/null || echo "DUMP-FAIL $1"
import json,sys
raw=open(sys.argv[1]).read().strip()
d=json.loads(json.loads(raw))
for e in d[:int(sys.argv[2])]: print(f"{e['t'][:36]!r} ({e['x']},{e['y']}) {e['w']}x{e['h']}")
EOF
}

clickxy() {
  timeout 15 $A mouse move $1 $2 >/dev/null 2>&1; sleep 0.08
  timeout 15 $A mouse down left >/dev/null 2>&1; sleep 0.05
  timeout 15 $A mouse up left >/dev/null 2>&1; sleep 0.3
}

btn() { # btn <regex> <file> → prints x y
  python3 - "$P/$2.json" "$1" <<'EOF'
import json,sys,re
raw=open(sys.argv[1]).read().strip()
d=json.loads(json.loads(raw))
for e in d:
    if re.search(sys.argv[2], e['t'], re.I): print(e['x'], e['y']); break
EOF
}

state() {
  timeout 20 $A eval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : 'none'" 2>/dev/null | tail -1
}

# ── 1. fresh open, wait menu ──
timeout 60 $A open http://localhost:3000 >/dev/null 2>&1
MENU=no
for i in $(seq 1 18); do
  sleep 2
  S=$(state)
  if [ "$S" = '"MENU"' ]; then MENU=OK; echo "== MENU at $((i*2))s"; break; fi
  if [ "$S" = '"PLAY"' ]; then echo "== ALREADY PLAYING at $((i*2))s"; MENU=SKIP; break; fi
done
[ "$MENU" = "no" ] && { echo "FAIL boot (state=$S bodyLen=$(timeout 15 $A eval 'document.body.innerHTML.length' 2>/dev/null|tail -1))"; exit 1; }
[ "$MENU" = "SKIP" ] && exit 0

dump s1-menu 25
# ── 2. click Play ──
XY=$(btn '^(开始|Play|播放|游玩)' s1-menu.json)
[ -z "$XY" ] && XY=$(btn 'play' s1-menu.json)
echo "Play btn: $XY"
[ -n "$XY" ] && clickxy $XY
sleep 1.5
dump s2-playmenu 30
