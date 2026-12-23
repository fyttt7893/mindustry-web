#!/bin/bash
# W23-I E2E round 1: browser JS client -> mdnet-bridge(:3030) -> local v160.8
# Mindustry server (:6568, Ancient Caldera). Fast-join path (W21-A8d e2e5
# methodology): memory-capped chrome + programmatic join via the __game.net
# debug surface (W23-I: setBridgePort(3030) + UI.join.connect).
# Usage: bash e2e1.sh 2>&1 | tee run1.log
set -u
export AGENT_BROWSER_ARGS="--disable-gpu --disable-dev-shm-usage --js-flags=--max-old-space-size=700"
R=/home/z/my-project/agent-ctx
LOCK=$R/W19-browser.lock
A="agent-browser --session W23-I"
T0=$(date +%s)
SHOTP=$R/W23-I-

log() { echo "[$(date +%H:%M:%S) +$(( $(date +%s) - T0 ))s] $*"; }
mem() { free -m | awk '/Mem:/{print $7}'; }
st() { $A eval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : (document.getElementById('prejs-splash')?'SPLASH':'none')" 2>/dev/null | rg '.' | tail -1; }
ev() { $A eval "$1" 2>/dev/null | rg '.' | tail -1; }
shot() { $A screenshot "${SHOTP}$1.png" >/dev/null 2>&1; log "shot $1 ($(du -h "${SHOTP}$1.png" 2>/dev/null | cut -f1)) mem=$(mem)MB"; }
conet() { $A console 2>/dev/null | rg -i "net-rx|worldstream|world loaded|join|kick|closed|RegisterUDP|RegisterTCP|unhandled" | tail -25; }
coerr() { $A console 2>/dev/null | rg -i "error|warn|fail|uncaught" | tail -10; }

HOLDSTART=$(date +%s); CLEANED=0
cleanup() { [ $CLEANED -eq 1 ] && return; CLEANED=1; local RC=$?; $A close >/dev/null 2>&1
  if [ -d "$LOCK" ] && rg -q "W23-I" "$LOCK/owner" 2>/dev/null; then rm -rf "$LOCK"; log "lock released (held $(( $(date +%s) - HOLDSTART ))s)"; fi
  log "round exit rc=$RC"; }
trap cleanup EXIT
trap 'cleanup; exit 15' TERM INT

# ---------- boot (memory-gated) ----------
for i in $(seq 1 12); do AV=$(mem); [ "$AV" -ge 1000 ] && break; log "  pre-gate ${AV}MB <1000, wait 10s"; sleep 10; done
log "[1] start (available $(mem)MB)"
$A close >/dev/null 2>&1; sleep 1
$A set viewport 800 600 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 40); do sleep 3; S=$(st); [ $((i % 2)) -eq 0 ] && log "  boot t=$((i*3))s state=$S mem=$(mem)MB"; [ "$S" = '"MENU"' ] && break; done
[ "$S" != '"MENU"' ] && { shot 01-bootfail; log "BOOT-FAIL"; $A errors 2>/dev/null | head -6; exit 2; }
log "  MENU at $(mem)MB"
shot 01-menu
$A console --clear >/dev/null 2>&1

# ---------- fast join through mdnet-bridge :3030 ----------
log "[2] __game.net.setBridgePort(3030) + UI.join.connect('127.0.0.1', 6568) at $(mem)MB"
ev "(() => { window.__game.net.setBridgePort(3030); return 'bridge=' + window.__game.net.bridgePort(); })()"
ev "() => { window.__game.UI.join.connect('127.0.0.1', 6568); return 'CONNECTING-via-3030'; })()" 2>/dev/null || \
ev "(() => { window.__game.UI.join.connect('127.0.0.1', 6568); return 'CONNECTING-via-3030'; })()"
PLAYED=0
for i in $(seq 1 60); do sleep 2; S=$(st); [ $((i % 3)) -eq 0 ] && log "  t=$((i*2))s state=$S mem=$(mem)MB"; [ "$S" = '"PLAY"' ] && { PLAYED=1; log "  PLAY at t=$((i*2))s"; break; }; [ "$S" = '"none"' ] && { log "  PAGE-DEAD"; break; }; done
if [ $PLAYED -eq 0 ]; then
  shot 02-connect-fail
  log "console (net):"; conet
  log "console (errors):"; coerr
  log "bridge log tail:"; tail -25 /home/z/my-project/mini-services/mdnet-bridge/mdnet-bridge.log
  log "server log tail:"; tail -8 /home/z/mindustry-ref/mdserver/server.log
  log "E2E_RESULT=FAIL-NOT-IN-GAME"
  exit 3
fi
shot 02-connecting 2>/dev/null

# ---------- evidence ----------
shot 03-ingame
ev "JSON.stringify({isNetClient: __game.state.isNetClient, netActive: __game.net.netActive(), clientLoaded: __game.net.netClientLoaded(), map: __game.state.map ? __game.state.map.name : null, wave: __game.state.wave, tiles: __game.world.tiles.width+'x'+__game.world.tiles.height, cam: [Math.round(__game.renderer.camera.position.x), Math.round(__game.renderer.camera.position.y)]})"

log "[3] camera pan — CDP middle-mouse drag (inputhandler L835-863)"
C0=$(ev "JSON.stringify([Math.round(__game.renderer.camera.position.x), Math.round(__game.renderer.camera.position.y)])")
log "  cam before: $C0"
$A mouse move 300 300 >/dev/null 2>&1; sleep 0.15; $A mouse down middle >/dev/null 2>&1; sleep 0.25
for x in 280 260 240 220 200 180 160 140 120; do $A mouse move $x 300 >/dev/null 2>&1; sleep 0.12; done
$A mouse up middle >/dev/null 2>&1; sleep 1.5
C1=$(ev "JSON.stringify([Math.round(__game.renderer.camera.position.x), Math.round(__game.renderer.camera.position.y)])")
log "  cam after drag: $C1"
shot 04-cammoved

log "[4] dumps"
log "console (net):"; conet
log "console (errors):"; coerr
log "bridge log (join window):"
rg "arcnet|session|c2s tcp" /home/z/my-project/mini-services/mdnet-bridge/mdnet-bridge.log | tail -12
log "server log tail:"; tail -6 /home/z/mindustry-ref/mdserver/server.log | cat -v | sed 's/\^\[\[[0-9;]*m//g'
log "E2E_RESULT=PASS-IN-GAME"
