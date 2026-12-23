#!/usr/bin/env bash
# w24-6r-lake.sh — lake map (rules.fog=true, staticFog=true) fog A/B evidence.
set -uo pipefail
LOCK=/home/z/my-project/agent-ctx/W24-browser.lock
OUT=/home/z/my-project/agent-ctx
E() { flock -w 900 "$LOCK" agent-browser eval "$1" 2>/dev/null | head -1; }
alive() { [ "$(E 'String(!!(window.__game&&window.__game.state))' | tr -d '"')" = "true" ]; }
S() { flock -w 900 "$LOCK" agent-browser screenshot "$OUT/$1" >/dev/null 2>&1; }

flock -w 900 "$LOCK" agent-browser open "http://localhost:3000/?mdtx=true" >/dev/null 2>&1
for i in $(seq 1 16); do sleep 2; alive && break; done
alive || { echo "BOOT-FAIL"; exit 1; }
E "window.__game.startGame(window.__game.maps.all.find(m=>m.fi.name()==='lake.msav'),{}); 'go'"
sleep 13
S "W24-6-R8-lake-fog-on.png"
echo "state: $(E 'JSON.stringify({fog:window.__game.state.rules.fog,sf:window.__game.state.rules.staticFog,camw:Math.round(window.__game.renderer.camera.width)})')"
echo "[A] rules.fog=false → fog pass must stop (Java Renderer L419 gate)"
E "window.__game.state.rules.fog=false; 'fog-off'"
sleep 1.5; S "W24-6-R8-lake-fog-off.png"
echo "[B] fog back on, staticFog=false → static layer stops (Java FogRenderer L115/L56 gates)"
E "window.__game.state.rules.fog=true; window.__game.state.rules.staticFog=false; 'sf-off'"
sleep 1.5; S "W24-6-R8-lake-sf-off.png"
echo "[C] restore"
E "window.__game.state.rules.staticFog=true; 'restored'"
sleep 1.5; S "W24-6-R8-lake-restored.png"
echo done
