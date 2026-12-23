#!/bin/bash
# W21-A8d E2E round 3 — fixes from round 2 postmortem:
#  - dumpui JSON-decoded (agent-browser eval returns ONE JSON-escaped line;
#    round-2 btn2 split on literal '\t' -> always empty coords)
#  - communityservers=false + server-disclaimer=true presets (the rendered
#    community list spiked memory 1305->322MB -> watchdog killed chrome at
#    12:45:38 mid-join)
#  - mem gate >=650MB right before the join
# Usage: bash e2e3.sh 2>&1 | tee run3.log
set -u
R=/home/z/my-project/agent-ctx
LOCK=$R/W21-browser.lock
A="agent-browser --session W21-A8d"
T0=$(date +%s)
SHOTP=$R/W21-A8d-r3-

log() { echo "[$(date +%H:%M:%S) +$(( $(date +%s) - T0 ))s] $*"; }
mem() { free -m | awk '/Mem:/{print $7}'; }
st() { $A eval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : (document.getElementById('prejs-splash')?'SPLASH':'none')" 2>/dev/null | rg '.' | tail -1; }
ev() { $A eval "$1" 2>/dev/null | rg '.' | tail -1; }
shot() { $A screenshot "${SHOTP}$1.png" >/dev/null 2>&1; log "shot $1 ($(du -h "${SHOTP}$1.png" 2>/dev/null | cut -f1))"; }
gate() { for i in $(seq 1 ${2:-18}); do AV=$(mem); [ "$AV" -ge "${1:-650}" ] && break; log "  gate: available=${AV}MB < ${1:-650}, wait 10s"; sleep 10; done; AV=$(mem); log "  gate: available=${AV}MB -> go"; }

WALKJS="(() => { const out=[]; const walk=(el)=>{ let vis=true,p=el; while(p){ if(p.visible===false){vis=false;break;} p=p.parent; } if(vis && el && typeof el.localToStageCoordinates==='function' && el.width>0){ const t=typeof el.getText==='function'?String(el.getText()):''; const lt=(typeof el.text==='string'||typeof el.text==='number')?String(el.text):''; const lbl=t||lt; if(lbl) { const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2}); out.push((el.constructor?el.constructor.name:'?')+'\t'+lbl.replace(/\t|\n/g,' ').slice(0,40)+'\t'+Math.round(c.x)+','+Math.round(c.y)); } } (el.children||[]).forEach(walk); }; walk(__game.scene.root); return out.slice(0,80).join('\n'); })()"
# dumpui: decode the single JSON-escaped line agent-browser returns
dumpui() { $A eval "$WALKJS" 2>/dev/null | rg '.' | tail -1 | python3 -c "
import json,sys
s=sys.stdin.read().rstrip('\n')
try:
    v=json.loads(s)
    if isinstance(v,list): v=v[0] if v and isinstance(v[0],str) else str(v)
    print(v)
except Exception:
    print(s)"; }
btn2() { local L=$(dumpui | rg -F "$1" | rg -i "button" | head -1); [ -z "$L" ] && L=$(dumpui | rg -F "$1" | head -1)
  if [ -n "$L" ]; then local C=$(echo "$L" | python3 -c "import sys; l=sys.stdin.read().strip(); p=l.split('\t'); print(p[-1]) if len(p)>=3 else print('')")
    if echo "$C" | rg -q '^[0-9]+,[0-9]+$'; then
      $A mouse move ${C%,*} ${C#*,} >/dev/null 2>&1; sleep 0.2; $A mouse down left >/dev/null 2>&1; sleep 0.1; $A mouse up left >/dev/null 2>&1; sleep 0.9
      log "  clicked '$1' @ $C ($(echo "$L" | cut -f1))"; return 0
    fi
  fi
  log "  BTN2-NOT-FOUND: $1 (ui: $(dumpui | head -c 220))"; return 1; }
conet() { $A console 2>/dev/null | rg -i "net-rx frame|worldstream|world loaded|join|kick|closed" | tail -18; }
coerr() { $A console 2>/dev/null | rg -i "error|warn|fail|uncaught" | tail -10; }

# ---------- [0] lock ----------
HAVELOCK=0
if mkdir "$LOCK" 2>/dev/null; then echo "W21-A8d r3 $(date +%s)" > "$LOCK/owner"; HAVELOCK=1; log "lock acquired (free)"
else
  OWNER=$(cat "$LOCK/owner" 2>/dev/null || echo "?"); OEPOCH=$(echo "$OWNER" | rg -o '[0-9]+' | tail -1); OEPOCH=${OEPOCH:-0}
  AGE=$(( $(date +%s) - OEPOCH )); log "lock held by '$OWNER' age ${AGE}s — waiting (cap 12min)"
  WAITED=0
  while [ $WAITED -lt 720 ]; do
    if mkdir "$LOCK" 2>/dev/null; then echo "W21-A8d r3 $(date +%s)" > "$LOCK/owner"; HAVELOCK=1; log "lock acquired after ${WAITED}s"; break; fi
    sleep 15; WAITED=$((WAITED+15))
    OEPOCH=$(cat "$LOCK/owner" 2>/dev/null | rg -o '[0-9]+' | tail -1); OEPOCH=${OEPOCH:-0}
    AGE=$(( $(date +%s) - OEPOCH )); [ "$AGE" -ge 1180 ] && { log "holder expired — takeover"; rm -rf "$LOCK"; mkdir "$LOCK"; echo "W21-A8d r3 takeover $(date +%s)" > "$LOCK/owner"; HAVELOCK=1; break; }
  done
  [ $HAVELOCK -eq 0 ] && { log "cannot acquire lock — abort"; exit 9; }
fi
HOLDSTART=$(date +%s); CLEANED=0
cleanup() { [ $CLEANED -eq 1 ] && return; CLEANED=1; local RC=$?; $A close >/dev/null 2>&1
  if [ -d "$LOCK" ] && rg -q "W21-A8d" "$LOCK/owner" 2>/dev/null; then rm -rf "$LOCK"; log "lock released (held $(( $(date +%s) - HOLDSTART ))s)"; fi
  log "round3 exit rc=$RC"; }
trap cleanup EXIT
trap 'cleanup; exit 15' TERM INT
( sleep 1020; [ -d "$LOCK" ] && rg -q "W21-A8d" "$LOCK/owner" 2>/dev/null && kill -TERM $$ 2>/dev/null ) >/dev/null 2>&1 &
disown

# ---------- [1] boot ----------
log "[1] mem gate"; gate 650 12
$A close >/dev/null 2>&1; sleep 1
$A set viewport 800 600 >/dev/null 2>&1
log "[2] open + wait MENU"
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 40); do sleep 3; S=$(st); [ $((i % 3)) -eq 0 ] && log "  boot t=$((i*3))s state=$S mem=$(mem)MB"; [ "$S" = '"MENU"' ] && break; done
[ "$S" != '"MENU"' ] && { shot 01-bootfail; log "BOOT-FAIL"; $A errors 2>/dev/null | head -6; exit 2; }
log "  MENU reached (mem $(mem)MB)"; shot 01-menu
# presets BEFORE opening JoinGame: community list OFF (memory), disclaimer pre-accepted
ev "(() => { const s=window.__game.Core.settings; s.putBool('communityservers', false); s.putBool('server-disclaimer', true); return 'presets:' + s.getBool('communityservers', true) + '/' + s.getBool('server-disclaimer', false); })()"
$A console --clear >/dev/null 2>&1

# ---------- [3] UI join ----------
log "[3] UI: Play -> Join Game"
btn2 "Play" || true
sleep 1
log "[diag] ui after Play:"; dumpui | head -12
if ! btn2 "Join Game"; then
  log "  fallback join.show()"; ev "window.__game.UI.join.show()" >/dev/null 2>&1; sleep 1
fi
sleep 0.6
shot 02-joindialog
log "[diag] ui (joindialog):"; dumpui | head -18
btn2 "OK" || true   # joininfo first-show popup
sleep 0.5

log "[4] UI: Add Server 127.0.0.1:6567"
if btn2 "Add Server"; then sleep 0.6; else
  ev "(() => { const g=window.__game, jd=g.UI.join; g.Core.settings.putString('ip','127.0.0.1:6567'); if('renaming' in jd) jd.renaming=null; try { jd.addDialog.show(); } catch(e) { return 'err'; } return 'addDialog-shown'; })()"; sleep 0.8
fi
ev "(() => { const jd=window.__game.UI.join; if(jd && jd.addField){ jd.addField.setText('127.0.0.1:6567'); return 'ip-set'; } return 'NO-FIELD'; })()"
sleep 0.4
log "[diag] ui (adddialog):"; dumpui | rg -i "ok|cancel|ip" | head -6
btn2 "OK" || log "  (OK not clicked — fallback connect)"
sleep 1; shot 03-addserver

# ---------- [5] join ----------
gate 600 6
log "[5] UI: click server card 127.0.0.1:6567"
if btn2 "127.0.0.1"; then sleep 1.2; else log "  card not found — fallback jd.connect()"; ev "(() => { window.__game.UI.join.connect('127.0.0.1', 6567); return 'CONNECTING'; })()"; fi
shot 04-connecting

log "[6] poll for PLAY"
PLAYED=0
for i in $(seq 1 30); do sleep 3; S=$(st); [ $((i % 2)) -eq 0 ] && log "  t=$((i*3))s state=$S mem=$(mem)MB"; [ "$S" = '"PLAY"' ] && { PLAYED=1; log "  PLAY at t=$((i*3))s"; break; }; [ "$S" = '"none"' ] && { log "  PAGE-DEAD"; break; }; done
log "console (net):"; conet
[ $PLAYED -eq 0 ] && { shot 05-fail; log "console (errors):"; coerr; $A errors 2>/dev/null | head -6; log "E2E3_RESULT=FAIL-NOT-IN-GAME"; exit 3; }

# ---------- [7] in-game ----------
log "[7] IN-GAME state"
shot 05-ingame
ev "JSON.stringify({isNetClient: __game.state.isNetClient, map: __game.state.map ? __game.state.map.name : null, wave: __game.state.wave, tiles: __game.world.tiles.width+'x'+__game.world.tiles.height, cam: [Math.round(__game.renderer.camera.position.x), Math.round(__game.renderer.camera.position.y)]})"

log "[8] camera pan — middle-mouse drag"
C0=$(ev "JSON.stringify([Math.round(__game.renderer.camera.position.x), Math.round(__game.renderer.camera.position.y)])")
log "  cam before: $C0"
ev "(() => { const c=document.querySelector('canvas'); if(!c) return 'NO-CANVAS'; const f=(type,x,y,btn,btns)=>c.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:btn,buttons:btns,pointerId:3,pointerType:'mouse',isPrimary:true})); const x0=300,y0=300; f('pointerdown',x0,y0,1,4); for(let i=1;i<=10;i++){ f('pointermove',x0-i*30,y0,1,4); } f('pointerup',x0-300,y0,1,0); return 'drag-dispatched'; })()"
sleep 2
C1=$(ev "JSON.stringify([Math.round(__game.renderer.camera.position.x), Math.round(__game.renderer.camera.position.y)])")
log "  cam after synthetic-drag: $C1"
if [ "$C0" = "$C1" ]; then
  log "  CDP middle-drag fallback"
  $A mouse move 300 300 >/dev/null 2>&1; sleep 0.2; $A mouse down middle >/dev/null 2>&1; sleep 0.3
  for x in 280 260 240 220 200 180 160 140 120; do $A mouse move $x 300 >/dev/null 2>&1; sleep 0.15; done
  $A mouse up middle >/dev/null 2>&1; sleep 2
  C1=$(ev "JSON.stringify([Math.round(__game.renderer.camera.position.x), Math.round(__game.renderer.camera.position.y)])")
  log "  cam after CDP-drag: $C1"
fi
shot 06-cammoved
[ "$C0" != "$C1" ] && log "  CAMERA MOVED: $C0 -> $C1" || log "  camera did NOT move"

log "[9] block place (conveyor)"
ev "(() => { const g=window.__game, w=g.world, cam=g.renderer.camera.position; const cx=Math.floor(cam.x/8), cy=Math.floor(cam.y/8); let team=null, target=null; for(let r=0;r<14;r++){ for(let dx=-r;dx<=r;dx++){ for(let dy=-r;dy<=r;dy++){ const t=w.tile(cx+dx, cy+dy); if(!t) continue; if(!team && t.build && t.build.block && /core/i.test(t.build.block.name)) team=t.build.team; if(!target && t.block && t.block.name==='air' && (!t.floor || !/water/.test(t.floor.name||''))) target=t; } } if(target && team) break; } if(!target) return 'NO-FREE-TILE'; const blk=g.content.getByName(1,'conveyor'); if(!blk) return 'NO-CONVEYOR'; target.setBlock(blk, team, 0); return JSON.stringify({placed:[target.x,target.y], block:target.block.name, team:team?team.id:null}); })()"
sleep 1
ev "(() => { const w=window.__game.world; for(let y=0;y<w.tiles.height;y++) for(let x=0;x<w.tiles.width;x++){ const t=w.tile(x,y); if(t && t.block && t.block.name==='conveyor') return JSON.stringify({readback:[x,y]}); } return JSON.stringify({readback:null}); })()"

log "[10] chat"
ev "(() => { const cf=window.__game.UI.chatfrag; if(cf && cf.chatfield && typeof cf.sendMessage==='function'){ cf.chatfield.setText('W21-A8d round3: UI join + camera + block + chat!'); cf.sendMessage(); return 'sent'; } return 'no'; })()"
sleep 1.2
shot 07-block-chat

log "[11] final dumps"
log "console (net):"; conet
log "console (errors):"; coerr
log "server log tail:"; tail -4 /tmp/msrv.log 2>/dev/null | sed 's/^/  /'
log "E2E3_RESULT=PASS-IN-GAME"
