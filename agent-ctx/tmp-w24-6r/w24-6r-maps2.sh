#!/usr/bin/env bash
# forced-reboot-per-map runner (HMR ChunkLoadError resilience)
set -uo pipefail
LOCK=/home/z/my-project/agent-ctx/W24-browser.lock
OUT=/home/z/my-project/agent-ctx
E() { flock -w 900 "$LOCK" agent-browser eval "$1" 2>/dev/null | head -1; }
alive() { [ "$(E 'String(!!(window.__game&&window.__game.state&&window.__game.state.isMenu!==undefined))' | tr -d '"')" = "true" ]; }
for M in "$@"; do
  T="R7-$(echo "$M" | sed 's/-//g')"
  flock -w 900 "$LOCK" agent-browser open "http://localhost:3000/?mdtx=true" >/dev/null 2>&1
  ok=""
  for i in $(seq 1 16); do sleep 2; if alive; then ok=1; break; fi; done
  [ -z "$ok" ] && { echo "$T BOOT-FAIL"; continue; }
  echo "$T boot ok"
  flock -w 900 "$LOCK" agent-browser eval "window.__game.startGame(window.__game.maps.all.find(m=>m.fi.name()==='${M%.msav}.msav'),{}); 'go'" 2>/dev/null | head -1
  sleep 5
  flock -w 900 "$LOCK" agent-browser screenshot "$OUT/W24-6-${T}-t5.png" >/dev/null 2>&1
  P5=$(E 'JSON.stringify({fog:window.__game.state.rules.fog,sf:window.__game.state.rules.staticFog,bd:window.__game.state.rules.borderDarkness,camw:Math.round(window.__game.renderer.camera.width)})')
  sleep 10
  flock -w 900 "$LOCK" agent-browser screenshot "$OUT/W24-6-${T}-t15.png" >/dev/null 2>&1
  echo "  $T: t5=$P5 t15=$(E 'JSON.stringify({camw:Math.round(window.__game.renderer.camera.width),isGame:window.__game.state.isGame})')"
done
