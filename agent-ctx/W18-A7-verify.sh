#!/bin/bash
# W18-A7: enter Erekir The Onset sector; robust to page reloads (HMR).
# Polls until in-game. Prints JSON state.
S=W18-A7
AB="agent-browser --session $S"
click() { $AB mouse move $1 $2 >/dev/null 2>&1 && $AB mouse down left >/dev/null 2>&1 && $AB mouse up left >/dev/null 2>&1; }
ingame() { $AB eval "(() => {try{const g=__game; if(!g||g.state.isMenu) return 'no'; const u=g.control.input.playerUnit(); return u?'yes':'no';}catch(e){return 'err:'+e.message}})()" 2>/dev/null | tr -d '"'; }

# 1. ensure page loaded & at menu
for i in $(seq 1 6); do
  ST=$($AB eval "typeof __game !== 'undefined' && __game.state ? 'm:'+__game.state.isMenu : 'booting'" 2>/dev/null | head -1)
  echo "probe$i: $ST"
  if [ "$ST" = '"m:true"' ]; then break; fi
  if [ "$ST" = '"m:false"' ]; then G=$(ingame); if [ "$G" = "yes" ]; then echo "already in game"; exit 0; fi; fi
  sleep 15
done

# 2. menu -> play -> campaign -> sector -> go
click 211 95; sleep 1.5
click 441 95; sleep 2
click 480 268; sleep 1.5
click 480 507; sleep 3

# 3. wait until in game
for i in $(seq 1 12); do
  G=$(ingame)
  echo "ingame$i: $G"
  if [ "$G" = "yes" ]; then exit 0; fi
  # if page died (eval error / __game undefined), re-open and restart
  ST=$($AB eval "typeof __game" 2>/dev/null | head -1)
  if [ "$ST" != '"object"' ] && [ "$ST" != "object" ]; then
    echo "page reloaded; re-entering"
    $AB open http://localhost:3000/ >/dev/null 2>&1
    sleep 40
    click 211 95; sleep 1.5
    click 441 95; sleep 2
    click 480 268; sleep 1.5
    click 480 507; sleep 5
  else
    sleep 8
  fi
done
echo "FAILED to enter game"; exit 1
