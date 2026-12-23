#!/usr/bin/env bash
# w24-6r-seq.sh — one-boot evidence capture: start caldera, capture t-series +
# toggle A/B (borderDarkness / darkness overlay / fog) in a single browser lock
# run so an HMR storm can't wedge the boot mid-sequence.
set -uo pipefail
LOCK=/home/z/my-project/agent-ctx/W24-browser.lock
OUT=/home/z/my-project/agent-ctx
E() { flock -w 900 "$LOCK" agent-browser eval "$1" 2>/dev/null | head -1; }
S() { flock -w 900 "$LOCK" agent-browser screenshot "$OUT/$1" >/dev/null 2>&1; }

MAP=caldera
echo "[1] start ${MAP}"
E "window.__game.startGame(window.__game.maps.all.find(m=>m.fi.name()==='${MAP}.msav'),{}); 'go'"
sleep 3; S "W24-6-R4-${MAP}-t3.png"
sleep 2; S "W24-6-R4-${MAP}-t5.png"
sleep 5; S "W24-6-R4-${MAP}-t10.png"
sleep 5; S "W24-6-R4-${MAP}-t15.png"
echo "state t15: $(E 'JSON.stringify({fog:window.__game.state.rules.fog,sf:window.__game.state.rules.staticFog,bd:window.__game.state.rules.borderDarkness,camw:window.__game.renderer.camera.width})')"

echo "[2] A: borderDarkness=false"
E "window.__game.state.rules.borderDarkness=false; 'bd-off'"
sleep 1.5; S "W24-6-R4-${MAP}-bdoff.png"
echo "[3] B: restore borderDarkness, patch darkness overlay off"
E "window.__game.state.rules.borderDarkness=true; window.__game.__od=window.__game.renderer.blocks.drawDarkness; window.__game.renderer.blocks.drawDarkness=function(){}; 'dark-off'"
sleep 1.5; S "W24-6-R4-${MAP}-darkoff.png"
echo "[4] C: restore darkness, fog ON (staticFog true) — what real fog looks like"
E "window.__game.renderer.blocks.drawDarkness=window.__game.__od; window.__game.state.rules.fog=true; window.__game.state.rules.staticFog=true; 'fog-on'"
sleep 2; S "W24-6-R4-${MAP}-fogon.png"
echo "[5] D: fog on + staticFog OFF (dynamic only)"
E "window.__game.state.rules.staticFog=false; 'sf-off'"
sleep 2; S "W24-6-R4-${MAP}-fogdyn.png"
echo "[6] restore all"
E "window.__game.state.rules.fog=false; window.__game.state.rules.staticFog=true; window.__game.state.rules.borderDarkness=true; 'restored'"
sleep 1.5; S "W24-6-R4-${MAP}-restored.png"
echo "[7] animatedwater OFF"
E "window.__game.core.settings.putBool('animatedwater',false); 'aw-off'"
sleep 2; S "W24-6-R4-${MAP}-awoff.png"
echo "[8] restore animatedwater"
E "window.__game.core.settings.putBool('animatedwater',true); 'aw-on'"
sleep 2; S "W24-6-R4-${MAP}-awon.png"
echo done
