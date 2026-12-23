#!/usr/bin/env bash
# w24-6r-lakezoom.sh — boot lake + zoom-out-to-min + fog A/B in one sequence.
set -uo pipefail
LOCK=/home/z/my-project/agent-ctx/W24-browser.lock
OUT=/home/z/my-project/agent-ctx
E() { flock -w 900 "$LOCK" agent-browser eval "$1" 2>/dev/null | head -1; }
S() { flock -w 900 "$LOCK" agent-browser screenshot "$OUT/$1" >/dev/null 2>&1; }
W() { flock -w 900 "$LOCK" agent-browser mouse wheel "$1" 2>/dev/null >/dev/null; }

flock -w 900 "$LOCK" agent-browser open "http://localhost:3000/?mdtx=true" >/dev/null 2>&1
ok=""
for i in $(seq 1 20); do sleep 2; [ "$(E 'String(!!window.__game)' | tr -d '"')" = "true" ] && { ok=1; break; }; done
[ -z "$ok" ] && { echo BOOT-FAIL; exit 1; }
E "window.__game.startGame(window.__game.maps.all.find(m=>m.fi.name()==='lake.msav'),{}); 'go'"
sleep 12
ingame=""
for i in $(seq 1 6); do [ "$(E 'String(!!window.__game.state.isGame)' | tr -d '"')" = "true" ] && { ingame=1; break; }; sleep 1; done
[ -z "$ingame" ] && { echo "not in game"; exit 1; }
echo "st: $(E 'JSON.stringify({fog:window.__game.state.rules.fog,sf:window.__game.state.rules.staticFog,camw:Math.round(window.__game.renderer.camera.width)})')"
flock -w 900 "$LOCK" agent-browser mouse move 450 350 >/dev/null 2>&1
for i in 1 2 3 4 5 6 7 8 10 12 14; do W 120; done
sleep 2
echo "zoomed: $(E 'JSON.stringify({camw:Math.round(window.__game.renderer.camera.width)})')"
S "W24-6-R10-lake-zoomout-fog-on.png"
E "window.__game.state.rules.staticFog=false; 'sf-off'"
sleep 1.5; S "W24-6-R10-lake-zoomout-sf-off.png"
E "window.__game.state.rules.fog=false; 'fog-off'"
sleep 1.5; S "W24-6-R10-lake-zoomout-fog-off.png"
E "window.__game.state.rules.fog=true; window.__game.state.rules.staticFog=true; 'restored'"
sleep 1.5; S "W24-6-R10-lake-zoomout-restored.png"
echo "end st: $(E 'JSON.stringify({fog:window.__game.state.rules.fog,sf:window.__game.state.rules.staticFog,camw:Math.round(window.__game.renderer.camera.width)})')"
