#!/usr/bin/env bash
# w24-6r-repro2.sh — port-side repro matrix driver v2 (900x700 window, mdtx=true).
# Usage: bash w24-6r-repro2.sh <map-name-sans-.msav> <tag>
set -uo pipefail
LOCK=/home/z/my-project/agent-ctx/W24-browser.lock
OUT=/home/z/my-project/agent-ctx
MAP="${1%.msav}"
TAG="${2:-$MAP}"

probe() {
  flock -w 900 "$LOCK" agent-browser eval "JSON.stringify({isGame:!!(window.__game&&window.__game.state&&window.__game.state.isGame),fog:window.__game&&window.__game.state&&window.__game.state.rules?window.__game.state.rules.fog:'x',sf:window.__game&&window.__game.state&&window.__game.state.rules?window.__game.state.rules.staticFog:'x',bd:window.__game&&window.__game.state&&window.__game.state.rules?window.__game.state.rules.borderDarkness:'x',camx:Math.round(window.__game.renderer.camera.position.x),camy:Math.round(window.__game.renderer.camera.position.y),mw:window.__game.world.width(),mh:window.__game.world.height()})" 2>/dev/null | head -1
}

flock -w 900 "$LOCK" agent-browser eval "window.__game.startGame(window.__game.maps.all.find(m=>m.fi.name()==='${MAP}.msav'),{}); 'started-${MAP}'" 2>/dev/null | head -1
sleep 5
flock -w 900 "$LOCK" agent-browser screenshot "$OUT/W24-6-${TAG}-t5.png" >/dev/null 2>&1
P5=$(probe)
sleep 10
flock -w 900 "$LOCK" agent-browser screenshot "$OUT/W24-6-${TAG}-t15.png" >/dev/null 2>&1
P15=$(probe)
echo "T5  $P5"
echo "T15 $P15"
