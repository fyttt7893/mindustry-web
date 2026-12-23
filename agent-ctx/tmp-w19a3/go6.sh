#!/bin/bash
# W19-A3 game-entry v6: retry loop around boot; on MENU → Play → Custom Game → map → play; offline at end.
cd /home/z/my-project
A="agent-browser --session W19-A3"
UIDUMP=agent-ctx/tmp-w19a3/uidump.js
P=agent-ctx/tmp-w19a3

dump() {
  timeout 30 $A eval "$(cat $UIDUMP)" 2>/dev/null | tail -1 > $P/$1.json
  python3 - "$P/$1.json" "${2:-30}" <<'EOF' 2>/dev/null || echo "DUMP-FAIL $1"
import json,sys
raw=open(sys.argv[1]).read().strip()
d=json.loads(json.loads(raw))
for e in d[:int(sys.argv[2])]: print(f"{e['t'][:38]!r} ({e['x']},{e['y']}) {e['w']}x{e['h']}")
EOF
}
btn() {
  python3 - "$P/$2.json" "$1" <<'EOF'
import json,sys,re
raw=open(sys.argv[1]).read().strip()
d=json.loads(json.loads(raw))
for e in d:
    if re.search(sys.argv[2], e['t'], re.I): print(e['x'], e['y']); break
EOF
}
clickxy() {
  timeout 15 $A mouse move $1 $2 >/dev/null 2>&1; sleep 0.07
  timeout 15 $A mouse down left >/dev/null 2>&1; sleep 0.05
  timeout 15 $A mouse up left >/dev/null 2>&1; sleep 0.3
}
state() {
  timeout 20 $A eval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : 'none'" 2>/dev/null | tail -1
}

S=none
for attempt in 1 2 3 4; do
  echo "-- attempt $attempt"
  timeout 30 $A close >/dev/null 2>&1; sleep 1
  timeout 60 $A open http://localhost:3000 >/dev/null 2>&1
  for i in $(seq 1 18); do
    sleep 2
    S=$(state)
    [ "$S" = '"MENU"' ] && break 2
    [ "$S" = '"PLAY"' ] && break 2
    [ "$S" = '"other"' ] && break  # in-game-ish transitional? keep polling
  done
  echo "   boot ended: $S"
done
echo "== final boot state: $S"
[ "$S" != '"MENU"' ] && [ "$S" != '"PLAY"' ] && exit 1

if [ "$S" = '"MENU"' ]; then
  dump s1
  XY=$(btn '^Play$' s1.json); XY=${XY:-$(btn 'play' s1.json)}
  echo "click Play @ $XY"; clickxy $XY; sleep 1.1
  dump s2
fi
