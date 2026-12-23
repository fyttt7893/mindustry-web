#!/bin/bash
# W18-A4: navigate to a custom game (Ancient Caldera) — retry-tolerant. v2
S="agent-browser --session W18-A4"
r() { for i in $(seq 1 8); do out=$("$@" 2>&1) && { echo "$out"; return 0; }; sleep 4; done; echo "RETRYFAIL"; return 1; }

# 1. open + wait for boot (page may reset to about:blank periodically — re-open)
for attempt in 1 2 3; do
  $S open http://localhost:3000/ >/dev/null 2>&1
  ok=""
  for i in $(seq 1 14); do
    res=$(r $S eval "typeof __game==='object'&&__game.state&&__game.state.isMenu===true?'MENU':'NO'")
    case "$res" in *MENU*) ok=1; break;; esac
    sleep 3
  done
  [ -n "$ok" ] && break
done
echo "boot: ${ok:-FAIL}"

# 2. click Play → Custom Game → first map → Play
r $S mouse move 211 95 >/dev/null && r $S mouse down left >/dev/null && r $S mouse up left >/dev/null; sleep 1.5
r $S mouse move 441 235 >/dev/null && r $S mouse down left >/dev/null && r $S mouse up left >/dev/null; sleep 2
r $S mouse move 151 232 >/dev/null && r $S mouse down left >/dev/null && r $S mouse up left >/dev/null; sleep 2
r $S mouse move 588 538 >/dev/null && r $S mouse down left >/dev/null && r $S mouse up left >/dev/null; sleep 6

# 3. wait until in game
game=""
for i in $(seq 1 14); do
  res=$(r $S eval "typeof __game==='object'&&__game.state&&__game.state.isMenu===false?'GAME':'NO'")
  case "$res" in *GAME*) game=1; break;; esac
  sleep 3
done
echo "game: ${game:-FAIL}"
