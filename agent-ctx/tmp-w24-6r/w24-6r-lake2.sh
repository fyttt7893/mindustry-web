#!/usr/bin/env bash
# w24-6r-lake2.sh — lake fog A/B with crash-resilient one-shot sequence.
set -uo pipefail
LOCK=/home/z/my-project/agent-ctx/W24-browser.lock
OUT=/home/z/my-project/agent-ctx
E() { flock -w 900 "$LOCK" agent-browser eval "$1" 2>/dev/null | head -1; }
alive() { [ "$(E 'String(!!(window.__game&&window.__game.state&&window.__game.state.isGame))' | tr -d '"')" = "true" ]; }
S() { flock -w 900 "$LOCK" agent-browser screenshot "$OUT/$1" >/dev/null 2>&1; }

flock -w 900 "$LOCK" agent-browser open "http://localhost:3000/?mdtx=true" >/dev/null 2>&1
ok=""
for i in $(seq 1 20); do sleep 2; alive && { ok=1; break; }; done
# alive() false at menu (isGame false) — check __game instead
[ -z "$ok" ] && { ok=$(E 'String(!!window.__game)' | tr -d '"'); }
[ "$ok" != "true" ] && { echo BOOT-FAIL; exit 1; }
E "window.__game.startGame(window.__game.maps.all.find(m=>m.fi.name()==='lake.msav'),{}); 'go'"
sleep 12
alive || { echo "died at start"; exit 1; }
S "W24-6-R9-lake-fog-on.png"
echo "st: $(E 'JSON.stringify({fog:window.__game.state.rules.fog,sf:window.__game.state.rules.staticFog})')"
E "window.__game.state.rules.staticFog=false; 'sf-off'"
sleep 1.2; S "W24-6-R9-lake-sf-off.png"
E "window.__game.state.rules.staticFog=true; 'sf-back'"
sleep 1.2; S "W24-6-R9-lake-sf-back.png"
E "window.__game.state.rules.fog=false; 'fog-off'"
sleep 1.2; S "W24-6-R9-lake-fog-off.png"
E "window.__game.state.rules.fog=true; 'fog-back'"
sleep 1.2; S "W24-6-R9-lake-fog-back.png"
echo "end: $(E 'JSON.stringify({fog:window.__game.state.rules.fog,sf:window.__game.state.rules.staticFog})')"
