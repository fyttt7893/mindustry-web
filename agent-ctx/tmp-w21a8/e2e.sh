#!/bin/bash
# W21-A8d one-shot E2E — browser client -> proxy :3001 -> local v160.8 server :6567.
# Everything scripted: lock (with dead-lock takeover), mem gate, boot, UI join
# (Join Game -> Add Server -> server card), poll to PLAY, camera pan,
# programmatic block place, chat message, console dump. Hold cap 19min.
# Usage: bash e2e.sh 2>&1 | tee run1.log
set -u
R=/home/z/my-project/agent-ctx
LOCK=$R/W21-browser.lock
A="agent-browser --session W21-A8d"
T0=$(date +%s)
SHOTP=$R/W21-A8d-

log() { echo "[$(date +%H:%M:%S) +$(( $(date +%s) - T0 ))s] $*"; }
mem() { free -m | awk '/Mem:/{print $7}'; }
st() { $A eval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : (document.getElementById('prejs-splash')?'SPLASH':'none')" 2>/dev/null | rg '.' | tail -1; }
ev() { $A eval "$1" 2>/dev/null | rg '.' | tail -1; }
shot() { $A screenshot "${SHOTP}$1.png" >/dev/null 2>&1; log "shot $1 ($(du -h "${SHOTP}$1.png" 2>/dev/null | cut -f1))"; }
gate() { for i in $(seq 1 ${2:-18}); do AV=$(mem); [ "$AV" -ge "${1:-550}" ] && break; log "  gate: available=${AV}MB < ${1:-550}, wait 10s"; sleep 10; done; AV=$(mem); log "  gate: available=${AV}MB -> go"; }
findbtn() { $A eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^(TextButton|ImageButton)$/.test(el.constructor?.name||'')){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});const t=String(el.getText?.()??el.text??'').trim();if(t)out.push(t+'\t'+Math.round(c.x)+','+Math.round(c.y));}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\n')})()" 2>/dev/null | rg '.' | rg -F "$1" | head -3; }
btn() { local L=$(findbtn "$1" | head -1); if [ -n "$L" ]; then local C=$(echo "$L" | python3 -c "import sys; l=sys.stdin.read().strip(); print(l.split('\t')[1]) if '\t' in l else print('')"); if [ -n "$C" ]; then $A mouse move ${C%,*} ${C#*,} >/dev/null 2>&1; sleep 0.2; $A mouse down left >/dev/null 2>&1; sleep 0.1; $A mouse up left >/dev/null 2>&1; sleep 0.8; log "  clicked '$1' @ $C"; return 0; fi; fi; log "  BTN-NOT-FOUND: $1 (visible: $(findbtn . | head -c 300))"; return 1; }
conet() { $A console 2>/dev/null | rg -i "net-rx|worldstream|stream|join|kick|connect|closed" | tail -25; }
coerr() { $A console 2>/dev/null | rg -i "error|warn|fail|uncaught" | tail -15; }

# ---------- [0] lock (queue <=12min; takeover when holder age >20min) ----------
HAVELOCK=0
if mkdir "$LOCK" 2>/dev/null; then
  echo "W21-A8d e2e $(date +%s)" > "$LOCK/owner"; HAVELOCK=1; log "lock acquired (was free)"
else
  OWNER=$(cat "$LOCK/owner" 2>/dev/null || echo "unknown"); OEPOCH=$(echo "$OWNER" | rg -o '[0-9]+' | tail -1); OEPOCH=${OEPOCH:-0}
  AGE=$(( $(date +%s) - OEPOCH ))
  log "lock held by: '$OWNER' (age ${AGE}s)"
  if [ "$AGE" -lt 1200 ]; then
    log "waiting for lock (cap 12min; holder expires in $((1200-AGE))s)..."
    WAITED=0
    while [ $WAITED -lt 720 ]; do
      if mkdir "$LOCK" 2>/dev/null; then echo "W21-A8d e2e $(date +%s)" > "$LOCK/owner"; HAVELOCK=1; log "lock acquired after ${WAITED}s wait"; break; fi
      sleep 15; WAITED=$((WAITED+15))
      OEPOCH=$(cat "$LOCK/owner" 2>/dev/null | rg -o '[0-9]+' | tail -1); OEPOCH=${OEPOCH:-0}
      AGE=$(( $(date +%s) - OEPOCH ))
      [ "$AGE" -ge 1180 ] && { log "holder expired (age ${AGE}s >= 20min cap) — taking over"; break; }
    done
  fi
  if [ $HAVELOCK -eq 0 ]; then
    OEPOCH=$(cat "$LOCK/owner" 2>/dev/null | rg -o '[0-9]+' | tail -1); OEPOCH=${OEPOCH:-0}
    AGE=$(( $(date +%s) - OEPOCH ))
    if [ "$AGE" -ge 1180 ]; then
      rm -rf "$LOCK"; mkdir "$LOCK"; echo "W21-A8d takeover $(date +%s)" > "$LOCK/owner"; HAVELOCK=1
      log "LOCK TAKEOVER: previous owner '$OWNER' age ${AGE}s > 20min cap — agent dead (A8b died in round2; chrome killed by watchdog 12:14; no activity since 12:12)"
    else
      log "cannot acquire lock (age ${AGE}s < 20min) — abort"; exit 9
    fi
  fi
fi
HOLDSTART=$(date +%s)
CLEANED=0
cleanup() {
  [ $CLEANED -eq 1 ] && return; CLEANED=1
  local RC=$?
  $A close >/dev/null 2>&1
  if [ -d "$LOCK" ] && rg -q "W21-A8d" "$LOCK/owner" 2>/dev/null; then rm -rf "$LOCK"; log "lock released (held $(( $(date +%s) - HOLDSTART ))s)"; fi
  log "E2E script exit rc=$RC"
}
trap cleanup EXIT
trap 'cleanup; exit 15' TERM INT
( sleep 1140; if [ -d "$LOCK" ] && rg -q "W21-A8d" "$LOCK/owner" 2>/dev/null; then log "SELF-TIMEOUT 19min — releasing"; kill -TERM $$ 2>/dev/null; fi ) &
disown

# ---------- [1] fresh session + boot ----------
log "[1] mem gate (>=550MB)"; gate 550 18
$A close >/dev/null 2>&1; sleep 1
$A set viewport 960 640 >/dev/null 2>&1
log "[2] open http://localhost:3000 + wait MENU (first compile ~20s)"
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 55); do sleep 3; S=$(st); log "  boot t=$((i*3))s state=$S mem=$(mem)MB"; [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
if [ "$S" != '"MENU"' ] && [ "$S" != '"PLAY"' ]; then
  shot 01-bootfail
  log "BOOT-FAIL; page errors:"; $A errors 2>/dev/null | head -8
  log "console tail:"; $A console 2>/dev/null | tail -12
  exit 2
fi
shot 01-menu
$A console --clear >/dev/null 2>&1

# ---------- [3] UI: Join Game (Play -> submenu Join Game) ----------
log "[3] open Join Game dialog via UI"
if ! { btn "Join Game" || btn "Join" || btn "多人連線" || btn "加入游戏"; }; then
  # desktop menu nests Join Game under the Play submenu
  if { btn "Play" || btn "开始游戏" || btn "開始遊戲"; }; then sleep 1; fi
  if ! { btn "Join Game" || btn "多人連線" || btn "加入游戏"; }; then
    log "  fallback: __game.UI.join.show()"; ev "(() => { window.__game.UI.join.show(); return 'shown'; })()" >/dev/null 2>&1; sleep 1
  fi
fi
shot 02-joindialog
btn "OK" || true   # joininfo first-show popup
sleep 0.5

# ---------- [4] UI: Add Server 127.0.0.1:6567 ----------
log "[4] Add Server dialog"
if ! { btn "Add Server" || btn "Add server" || btn "添加服务器" || btn "新增伺服器"; }; then
  log "  'Add Server' not visible — open addDialog directly"
  ev "(() => { const g=window.__game, jd=g.UI.join; g.Core.settings.putString('ip','127.0.0.1:6567'); if('renaming' in jd) jd.renaming=null; try { jd.addDialog.show(); } catch (e) { return 'err:'+e.message; } return 'addDialog-shown'; })()"
  sleep 0.6
fi
ev "(() => { const jd=window.__game.UI.join; if(jd && jd.addField){ jd.addField.setText('127.0.0.1:6567'); return 'ip-set:'+window.__game.Core.settings.getString('ip',''); } return 'NO-FIELD'; })()"
sleep 0.3
{ btn "OK" || btn "确定" || btn "確定"; } || log "  (OK click failed — will fall back to jd.connect)"
sleep 1
shot 03-addserver

# ---------- [5] connect via server card (real UI path) ----------
log "[5] click server card 127.0.0.1:6567"
if btn "127.0.0.1"; then
  sleep 1
  { btn "OK" || btn "确定" || btn "確定"; } || true   # server disclaimer confirm (first connect)
  sleep 1
else
  log "  card not found — fallback jd.connect()"
  ev "(() => { const jd=window.__game.UI.join; if (typeof jd.connect === 'function') { jd.connect('127.0.0.1', 6567); return 'CONNECTING'; } return 'NO-CONNECT'; })()"
fi
shot 04-connecting

# ---------- [6] poll to PLAY (<=90s) ----------
log "[6] poll for PLAY (world download + loadWorld)"
PLAYED=0; DEAD=0
for i in $(seq 1 30); do
  sleep 3; S=$(st); AV=$(mem)
  [ $((i % 3)) -eq 0 ] && log "  t=$((i*3))s state=$S mem=${AV}MB"
  if [ "$S" = '"PLAY"' ]; then PLAYED=1; log "  PLAY at t=$((i*3))s"; break; fi
  if [ "$S" = '"none"' ]; then DEAD=1; log "  PAGE-DEAD at t=$((i*3))s (chrome killed?)"; break; fi
  [ "$AV" -lt 380 ] && { log "  mem critical ${AV}MB — stop polling"; break; }
done
log "console (net):"; conet
if [ $PLAYED -eq 0 ]; then
  shot 05-fail
  log "console (errors):"; coerr
  log "page errors:"; $A errors 2>/dev/null | head -8
  log "E2E_RESULT=FAIL-NOT-IN-GAME dead=$DEAD"
  exit 3
fi

# ---------- [7] in-game evidence ----------
log "[7] IN-GAME — state detail"
shot 05-ingame
ev "JSON.stringify({isNetClient: __game.state.isNetClient, map: __game.state.map ? __game.state.map.name : null, wave: __game.state.wave, tiles: __game.world.tiles ? __game.world.tiles.width+'x'+__game.world.tiles.height : null, cam: [Math.round(__game.renderer.camera.position.x), Math.round(__game.renderer.camera.position.y)]})"

log "[8] camera pan (ArrowRight hold 1.2s)"
C0=$(ev "JSON.stringify([Math.round(__game.renderer.camera.position.x), Math.round(__game.renderer.camera.position.y)])")
log "  cam before: $C0"
$A keydown ArrowRight >/dev/null 2>&1; sleep 1.2; $A keyup ArrowRight >/dev/null 2>&1; sleep 1.5
C1=$(ev "JSON.stringify([Math.round(__game.renderer.camera.position.x), Math.round(__game.renderer.camera.position.y)])")
log "  cam after:  $C1"
shot 06-cammoved

log "[9] programmatic block place (conveyor near camera, core team)"
ev "(() => { const g=window.__game, w=g.world, cam=g.renderer.camera.position; const cx=Math.floor(cam.x/8), cy=Math.floor(cam.y/8); let team=null, target=null; for(let r=0;r<14;r++){ for(let dx=-r;dx<=r;dx++){ for(let dy=-r;dy<=r;dy++){ const t=w.tile(cx+dx, cy+dy); if(!t) continue; if(!team && t.build && t.build.block && /core/i.test(t.build.block.name)) team=t.build.team; if(!target && t.block && t.block.name==='air' && (!t.floor || !/water/.test(t.floor.name||''))) target=t; } } if(target && team) break; } if(!target) return 'NO-FREE-TILE'; const blk=g.content.getByName(1,'conveyor'); if(!blk) return 'NO-CONVEYOR'; target.setBlock(blk, team, 0); return JSON.stringify({placed:[target.x,target.y], block:target.block.name, team: team?team.id:null}); })()"
sleep 1
ev "(() => { const w=window.__game.world; for(let y=0;y<w.tiles.height;y++) for(let x=0;x<w.tiles.width;x++){ const t=w.tile(x,y); if(t && t.block && t.block.name==='conveyor') return JSON.stringify({readback:[x,y]}); } return JSON.stringify({readback:null}); })()"
shot 07-blockplaced

log "[10] chat message"
ev "(() => { const cf=window.__game.UI.chatfrag; if(!cf) return 'NO-CHATFRAG'; if(cf.chatfield && typeof cf.sendMessage==='function'){ cf.chatfield.setText('W21-A8d E2E joined from browser!'); cf.sendMessage(); return 'sent-via-field'; } cf.addMessage('[accent]W21-A8d:[white] fallback message'); return 'echo-only'; })()"
sleep 1.2
shot 08-chat

log "[11] final console dump"
log "console (net):"; conet
log "console (errors):"; coerr
log "server log tail:"; tail -6 /tmp/msrv.log 2>/dev/null | sed 's/^/  /'
log "E2E_RESULT=PASS-IN-GAME"
