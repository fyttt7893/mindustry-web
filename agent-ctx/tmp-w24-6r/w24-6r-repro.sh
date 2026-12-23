#!/usr/bin/env bash
# w24-6r-repro.sh — port-side repro matrix driver (shared 900x700 browser window).
# Usage: bash w24-6r-repro.sh <map-name-sans-.msav> <tag>
# Boots the map via __game.startGame, takes t5/t15 screenshots + state probe.
set -uo pipefail
LOCK=/home/z/my-project/agent-ctx/W24-browser.lock
OUT=/home/z/my-project/agent-ctx
MAP="${1%.msav}"
TAG="${2:-$MAP}"

probe() {
  flock -w 900 "$LOCK" agent-browser eval "JSON.stringify({map:window.__game.state?.rules?.limitMapArea===undefined?'':'',isGame:window.__game.state.isGame,fog:window.__game.state.rules.fog,staticFog:window.__game.state.rules.staticFog,borderDarkness:window.__game.state.rules.borderDarkness,zoom:window.__game.renderer.camera.zoom,camx:Math.round(window.__game.renderer.camera.position.x),camy:Math.round(window.__game.renderer.camera.position.y),w:window.__game.core.graphics.width,h:window.__game.core.graphics.height,aw:window.__game.core.settings.getBool('animatedwater',true),awd:window.__game.core.settings.getBool('animatedwater',true)})" 2>/dev/null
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
