#!/usr/bin/env bash
# w24-6r-zoom.sh — lake (fog map): zoom-out to min, staticFog/fog A/B at extreme zoom.
set -uo pipefail
LOCK=/home/z/my-project/agent-ctx/W24-browser.lock
OUT=/home/z/my-project/agent-ctx
E() { flock -w 900 "$LOCK" agent-browser eval "$1" 2>/dev/null | head -1; }
alive() { [ "$(E 'String(!!(window.__game&&window.__game.state&&window.__game.state.isGame))' | tr -d '"')" = "true" ]; }
S() { flock -w 900 "$LOCK" agent-browser screenshot "$OUT/$1" >/dev/null 2>&1; }
W() { flock -w 900 "$LOCK" agent-browser mouse wheel "$1" 2>/dev/null >/dev/null; }

alive || { echo "not in game — start lake first"; exit 1; }
echo "cam: $(E 'JSON.stringify({camw:Math.round(window.__game.renderer.camera.width),fog:window.__game.state.rules.fog,sf:window.__game.state.rules.staticFog)})')"
flock -w 900 "$LOCK" agent-browser mouse move 450 350 >/dev/null 2>&1
for i in 1 2 3 4 5 6 8 10 12; do W 120; done
sleep 1.5
echo "cam zoomed: $(E 'JSON.stringify({camw:Math.round(window.__game.renderer.camera.width)})')"
S "W24-6-R10-lake-zoomout-fog-on.png"
E "window.__game.state.rules.staticFog=false; 'sf-off'"
sleep 1.5; S "W24-6-R10-lake-zoomout-sf-off.png"
E "window.__game.state.rules.fog=false; 'fog-off'"
sleep 1.5; S "W24-6-R10-lake-zoomout-fog-off.png"
E "window.__game.state.rules.fog=true; window.__game.state.rules.staticFog=true; 'restored'"
sleep 1.5; S "W24-6-R10-lake-zoomout-restored.png"
echo done
