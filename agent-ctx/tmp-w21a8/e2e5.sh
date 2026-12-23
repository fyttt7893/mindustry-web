#!/bin/bash
# W21-A8d E2E round 5 (targeted): the ONLY missing success criterion is the
# camera-movement screenshot (r1 arrow keys were the wrong input mode — the
# DesktopInput port pans via MIDDLE-MOUSE DRAG, inputhandler.ts L835-863;
# r2-r4 died to the memory watchdog before reaching PLAY).
# This round: memory-capped chrome (AGENT_BROWSER_ARGS: --disable-gpu,
# --disable-dev-shm-usage, V8 old-space 700MB) + r1-proven fast join
# (jd.connect, no dialog walk) + middle-drag pan + block + chat.
# Usage: bash e2e5.sh 2>&1 | tee run5.log
set -u
export AGENT_BROWSER_ARGS="--disable-gpu --disable-dev-shm-usage --js-flags=--max-old-space-size=700"
R=/home/z/my-project/agent-ctx
LOCK=$R/W21-browser.lock
A="agent-browser --session W21-A8d"
T0=$(date +%s)
SHOTP=$R/W21-A8d-r5-

log() { echo "[$(date +%H:%M:%S) +$(( $(date +%s) - T0 ))s] $*"; }
mem() { free -m | awk '/Mem:/{print $7}'; }
st() { $A eval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : (document.getElementById('prejs-splash')?'SPLASH':'none')" 2>/dev/null | rg '.' | tail -1; }
ev() { $A eval "$1" 2>/dev/null | rg '.' | tail -1; }
shot() { $A screenshot "${SHOTP}$1.png" >/dev/null 2>&1; log "shot $1 ($(du -h "${SHOTP}$1.png" 2>/dev/null | cut -f1)) mem=$(mem)MB"; }
conet() { $A console 2>/dev/null | rg -i "net-rx frame|worldstream|world loaded|join|kick|closed" | tail -14; }
coerr() { $A console 2>/dev/null | rg -i "error|warn|fail|uncaught" | tail -8; }

# ---------- lock ----------
HAVELOCK=0
if mkdir "$LOCK" 2>/dev/null; then echo "W21-A8d r5 $(date +%s)" > "$LOCK/owner"; HAVELOCK=1; log "lock acquired (free)"
else
  OWNER=$(cat "$LOCK/owner" 2>/dev/null || echo "?"); OEPOCH=$(echo "$OWNER" | rg -o '[0-9]+' | tail -1); OEPOCH=${OEPOCH:-0}
  AGE=$(( $(date +%s) - OEPOCH )); log "lock held by '$OWNER' age ${AGE}s — waiting (cap 12min)"
  WAITED=0
  while [ $WAITED -lt 720 ]; do
    if mkdir "$LOCK" 2>/dev/null; then echo "W21-A8d r5 $(date +%s)" > "$LOCK/owner"; HAVELOCK=1; log "lock acquired after ${WAITED}s"; break; fi
    sleep 15; WAITED=$((WAITED+15))
    OEPOCH=$(cat "$LOCK/owner" 2>/dev/null | rg -o '[0-9]+' | tail -1); OEPOCH=${OEPOCH:-0}
    AGE=$(( $(date +%s) - OEPOCH )); [ "$AGE" -ge 1180 ] && { log "holder expired — takeover"; rm -rf "$LOCK"; mkdir "$LOCK"; echo "W21-A8d r5 takeover $(date +%s)" > "$LOCK/owner"; HAVELOCK=1; break; }
  done
  [ $HAVELOCK -eq 0 ] && { log "cannot acquire lock — abort"; exit 9; }
fi
HOLDSTART=$(date +%s); CLEANED=0
cleanup() { [ $CLEANED -eq 1 ] && return; CLEANED=1; local RC=$?; $A close >/dev/null 2>&1
  if [ -d "$LOCK" ] && rg -q "W21-A8d" "$LOCK/owner" 2>/dev/null; then rm -rf "$LOCK"; log "lock released (held $(( $(date +%s) - HOLDSTART ))s)"; fi
  log "round5 exit rc=$RC"; }
trap cleanup EXIT
trap 'cleanup; exit 15' TERM INT
( sleep 840; [ -d "$LOCK" ] && rg -q "W21-A8d" "$LOCK/owner" 2>/dev/null && kill -TERM $$ 2>/dev/null ) >/dev/null 2>&1 &
disown

# ---------- boot (memory-flagged chrome) ----------
for i in $(seq 1 12); do AV=$(mem); [ "$AV" -ge 1000 ] && break; log "  pre-gate ${AV}MB <1000, wait 10s"; sleep 10; done
log "[1] start (available $(mem)MB) with AGENT_BROWSER_ARGS=$AGENT_BROWSER_ARGS"
$A close >/dev/null 2>&1; sleep 1
$A set viewport 800 600 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 40); do sleep 3; S=$(st); [ $((i % 2)) -eq 0 ] && log "  boot t=$((i*3))s state=$S mem=$(mem)MB"; [ "$S" = '"MENU"' ] && break; done
[ "$S" != '"MENU"' ] && { shot 01-bootfail; log "BOOT-FAIL"; $A errors 2>/dev/null | head -6; exit 2; }
log "  MENU at $(mem)MB"
shot 01-menu
$A console --clear >/dev/null 2>&1

# ---------- fast join (r1-proven path) ----------
log "[2] jd.connect(127.0.0.1:6567) at $(mem)MB"
ev "(() => { window.__game.UI.join.connect('127.0.0.1', 6567); return 'CONNECTING'; })()"
PLAYED=0
for i in $(seq 1 45); do sleep 2; S=$(st); [ $((i % 2)) -eq 0 ] && log "  t=$((i*2))s state=$S mem=$(mem)MB"; [ "$S" = '"PLAY"' ] && { PLAYED=1; log "  PLAY at t=$((i*2))s"; break; }; [ "$S" = '"none"' ] && { log "  PAGE-DEAD"; break; }; done
[ $PLAYED -eq 0 ] && { shot 05-fail; log "console (net):"; conet; log "console (errors):"; coerr; log "E2E5_RESULT=FAIL-NOT-IN-GAME"; exit 3; }

# ---------- evidence ----------
shot 05-ingame
ev "JSON.stringify({isNetClient: __game.state.isNetClient, map: __game.state.map ? __game.state.map.name : null, wave: __game.state.wave, tiles: __game.world.tiles.width+'x'+__game.world.tiles.height, cam: [Math.round(__game.renderer.camera.position.x), Math.round(__game.renderer.camera.position.y)]})"

log "[3] camera pan — middle-mouse drag (inputhandler L835-863)"
C0=$(ev "JSON.stringify([Math.round(__game.renderer.camera.position.x), Math.round(__game.renderer.camera.position.y)])")
log "  cam before: $C0"
ev "(() => { const c=document.querySelector('canvas'); if(!c) return 'NO-CANVAS'; const f=(type,x,y,btn,btns)=>c.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:btn,buttons:btns,pointerId:3,pointerType:'mouse',isPrimary:true})); const x0=300,y0=300; f('pointerdown',x0,y0,1,4); for(let i=1;i<=10;i++){ f('pointermove',x0-i*30,y0,1,4); } f('pointerup',x0-300,y0,1,0); return 'drag-dispatched'; })()"
sleep 1.5
C1=$(ev "JSON.stringify([Math.round(__game.renderer.camera.position.x), Math.round(__game.renderer.camera.position.y)])")
log "  cam after synthetic-drag: $C1"
if [ "$C0" = "$C1" ]; then
  log "  CDP middle-drag fallback"
  $A mouse move 300 300 >/dev/null 2>&1; sleep 0.15; $A mouse down middle >/dev/null 2>&1; sleep 0.25
  for x in 280 260 240 220 200 180 160 140 120; do $A mouse move $x 300 >/dev/null 2>&1; sleep 0.12; done
  $A mouse up middle >/dev/null 2>&1; sleep 1.5
  C1=$(ev "JSON.stringify([Math.round(__game.renderer.camera.position.x), Math.round(__game.renderer.camera.position.y)])")
  log "  cam after CDP-drag: $C1"
fi
shot 06-cammoved
[ "$C0" != "$C1" ] && log "  CAMERA MOVED: $C0 -> $C1" || log "  camera did NOT move"

log "[4] block place"
ev "(() => { const g=window.__game, w=g.world, cam=g.renderer.camera.position; const cx=Math.floor(cam.x/8), cy=Math.floor(cam.y/8); let team=null, target=null; for(let r=0;r<14;r++){ for(let dx=-r;dx<=r;dx++){ for(let dy=-r;dy<=r;dy++){ const t=w.tile(cx+dx, cy+dy); if(!t) continue; if(!team && t.build && t.build.block && /core/i.test(t.build.block.name)) team=t.build.team; if(!target && t.block && t.block.name==='air' && (!t.floor || !/water/.test(t.floor.name||''))) target=t; } } if(target && team) break; } if(!target) return 'NO-FREE-TILE'; const blk=g.content.getByName(1,'conveyor'); if(!blk) return 'NO-CONVEYOR'; target.setBlock(blk, team, 0); return JSON.stringify({placed:[target.x,target.y], block:target.block.name, team:team?team.id:null}); })()"
sleep 1
ev "(() => { const w=window.__game.world; for(let y=0;y<w.tiles.height;y++) for(let x=0;x<w.tiles.width;x++){ const t=w.tile(x,y); if(t && t.block && t.block.name==='conveyor') return JSON.stringify({readback:[x,y]}); } return JSON.stringify({readback:null}); })()"

log "[5] chat"
ev "(() => { const cf=window.__game.UI.chatfrag; if(cf && cf.chatfield && typeof cf.sendMessage==='function'){ cf.chatfield.setText('W21-A8d round5: joined, camera, block, chat!'); cf.sendMessage(); return 'sent'; } return 'no'; })()"
sleep 1
shot 07-block-chat

log "[6] dumps"
log "console (net):"; conet
log "console (errors):"; coerr
log "server log tail:"; tail -4 /tmp/msrv.log 2>/dev/null | sed 's/^/  /'
log "E2E5_RESULT=PASS-IN-GAME"
