#!/bin/bash
# W19-A3 in-game repro driver — gets into an Erekir custom game via UI clicks.
# Robust to page wedges: every step re-checks; on wedge, full clean reopen.
cd /home/z/my-project
A="timeout 25 agent-browser --session W19-A3"
UIDUMP=agent-ctx/tmp-w19a3/uidump.js
P=agent-ctx/tmp-w19a3

open_clean() {
  $A open http://localhost:3000 >/dev/null 2>&1
  for i in $(seq 1 12); do
    sleep 2.5
    R=$($A eval "window.__game && window.__game.state.isMenu ? 'MENU' : 'no'" 2>/dev/null | tail -1)
    if [ "$R" = '"MENU"' ]; then return 0; fi
    # page wedge detection: eval error output
  done
  return 1
}

game_ok() {
  R=$($A eval "window.__game ? (window.__game.state.isPlaying ? 'PLAY' : (window.__game.state.isMenu ? 'MENU' : 'other')) : 'none'" 2>/dev/null | tail -1)
  echo "$R"
}

click() { # click <x> <y>
  $A mouse move $1 $2 >/dev/null 2>&1; sleep 0.12
  $A mouse down left >/dev/null 2>&1; sleep 0.08
  $A mouse up left >/dev/null 2>&1; sleep 0.3
}

dump() { # dump <out-name> — writes $P/<name>.json (array of {t,cls,x,y,w,h})
  $A eval "$(cat $UIDUMP)" 2>/dev/null | tail -1 > $P/$1.json
  python3 - "$P/$1.json" <<'EOF'
import json,sys
raw=open(sys.argv[1]).read().strip()
try:
    d=json.loads(json.loads(raw))
    for e in d: print(f"{e['t'][:30]!r} cls={e['cls'][:14]} ({e['x']},{e['y']}) {e['w']}x{e['h']}")
except Exception as ex:
    print("PARSE-FAIL:", raw[:120])
EOF
}

btnxy() { # btnxy <name> <file> — prints "x y" of first button whose text matches regex
  python3 - "$P/$2.json" "$1" <<'EOF'
import json,sys,re
raw=open(sys.argv[1]).read().strip()
d=json.loads(json.loads(raw))
pat=sys.argv[2]
for e in d:
    if re.search(pat, e['t'], re.I): print(e['x'], e['y']); break
EOF
}

# ── step 1: menu ─────────────────────────────────────────────
for attempt in 1 2 3 4 5; do
  if open_clean; then echo "MENU OK (attempt $attempt)"; break; fi
  echo "open_clean failed (attempt $attempt), retrying"
done
dump menu1
