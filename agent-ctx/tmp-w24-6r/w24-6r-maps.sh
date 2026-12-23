#!/usr/bin/env bash
# w24-6r-maps.sh — robust map matrix runner: liveness-check + reboot + startGame.
set -uo pipefail
LOCK=/home/z/my-project/agent-ctx/W24-browser.lock
OUT=/home/z/my-project/agent-ctx
E() { flock -w 900 "$LOCK" agent-browser eval "$1" 2>/dev/null | head -1; }
alive() { [ "$(E 'String(!!(window.__game&&window.__game.state))' | tr -d '"')" = "true" ]; }
reboot() {
  flock -w 900 "$LOCK" agent-browser open "http://localhost:3000/?mdtx=true" >/dev/null 2>&1
  for i in $(seq 1 16); do
    sleep 2
    if alive; then return 0; fi
  done
  return 1
}

ensure() { alive || { echo "  [page dead — reboot]"; reboot; } ; alive; }

run_map() {
  local MAP="${1%.msav}" TAG="$2"
  ensure || { echo "$TAG SKIP (page dead)"; return; }
  flock -w 900 "$LOCK" agent-browser eval "window.__game.startGame(window.__game.maps.all.find(m=>m.fi.name()==='${MAP}.msav'),{}); 'started-${MAP}'" 2>/dev/null | head -1
  sleep 5
  flock -w 900 "$LOCK" agent-browser screenshot "$OUT/W24-6-${TAG}-t5.png" >/dev/null 2>&1
  sleep 10
  flock -w 900 "$LOCK" agent-browser screenshot "$OUT/W24-6-${TAG}-t15.png" >/dev/null 2>&1
  echo "  $TAG: $(E 'JSON.stringify({fog:window.__game.state.rules.fog,sf:window.__game.state.rules.staticFog,bd:window.__game.state.rules.borderDarkness,camw:Math.round(window.__game.renderer.camera.width),camx:Math.round(window.__game.renderer.camera.position.x),camy:Math.round(window.__game.renderer.camera.position.y),mw:window.__game.world.width(),mh:window.__game.world.height()})')"
}

for M in "$@"; do
  T="R6-$(echo "$M" | sed 's/-//g')"
  run_map "$M" "$T"
done
