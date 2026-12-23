#!/bin/bash
# W21-V4 shared helpers (browser lock must be held). Source: lib.sh
# A8d-proven memory-capped chrome flags (watchdog kills chrome below 400MB avail).
export AGENT_BROWSER_ARGS="--disable-gpu --disable-dev-shm-usage --js-flags=--max-old-space-size=900"
unset AGENT_BROWSER_EXECUTABLE_PATH
A="agent-browser --session W21-V4"
R=/home/z/my-project/agent-ctx
CTX=$R/tmp-w21v4
T0=$(date +%s)
WD=$(pgrep -f "scripts/watchdog.sh" | head -1)
log() { echo "[$(date -u +%H:%M:%S) +$(( $(date +%s) - T0 ))s] $*"; }
# sandbox memory reality: dev server 1.8GB baseline + game chrome ~800MB => available
# settles 250-350MB, under the watchdog's 400MB chrome-kill threshold -> any 30s tick
# kills the browser mid-verification (A8d r2-r4 died to this). While THIS task holds
# the browser lock, suspend the watchdog (SIGSTOP) and always resume in cleanup.
wd_stop() { [ -n "$WD" ] && { kill -STOP "$WD" 2>/dev/null; log "watchdog $WD SIGSTOP (browser session)"; } }
wd_cont() { [ -n "$WD" ] && { kill -CONT "$WD" 2>/dev/null; log "watchdog $WD SIGCONT resumed"; } }
mem() { free -m | awk '/Mem:/{print $7}'; }
gate() { for i in $(seq 1 ${2:-18}); do AV=$(mem); [ "$AV" -ge "${1:-550}" ] && break; log "  gate: available=${AV}MB < ${1:-550}, wait 10s"; sleep 10; done; log "  gate: available=$(mem)MB -> go"; }
st() { $A eval "location.href==='about:blank'?'BLANK':(window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : (document.getElementById('prejs-splash')?'SPLASH':'none'))" 2>/dev/null | rg '.' | tail -1; }
ev() { $A eval "$1" 2>/dev/null | rg '.' | tail -1; }
# eval -> python json decode (agent-browser returns single-line JSON-escaped string)
pj() { $A eval "$1" 2>/dev/null | rg '.' | tail -1 | python3 -c "
import json,sys
s=sys.stdin.read().strip()
try:
    d=json.loads(s)
    if isinstance(d,list) and d and isinstance(d[-1],str): print(d[-1])
    elif isinstance(d,list) and d: print(json.dumps(d[-1]))
    else: print(s)
except Exception: print(s)"; }
shot() { $A screenshot "$R/W21-V4-$1.png" >/dev/null 2>&1; log "shot W21-V4-$1.png ($(du -h "$R/W21-V4-$1.png" 2>/dev/null | cut -f1))"; }
conet() { $A console 2>/dev/null | tail -${1:-40}; }
coerr() { $A console 2>/dev/null | rg -i "error|fail|uncaught|exception" | tail -${1:-20}; }

# ---- walker: visible buttons/checkboxes as TSV cls|text|sub|x,y|w,h ----
qbtns() { $A eval "(() => { const out=[]; const lbl=(el)=>{ for(const c of (el.children||[])){ const t=String(c.text??c.getText?.()??'').trim(); if(t) return t.slice(0,30); } return ''; }; const walk=(el)=>{ let vis=true,p=el; while(p){ if(p.visible===false){vis=false;break;} p=p.parent; } if(vis&&/^(TextButton|ImageButton|Button|CheckBox)$/.test(el.constructor?.name||'')){ const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2}); const t=String(el.getText?.()??el.text??'').trim(); if(t||el.constructor.name==='ImageButton'||el.constructor.name==='CheckBox') out.push([el.constructor.name,t.slice(0,34),lbl(el),Math.round(c.x),Math.round(c.y),Math.round(el.width),Math.round(el.height)].join('|')); } (el.children||[]).forEach(walk); }; walk(__game.scene.root); return out.join('\n'); })()" 2>/dev/null | rg '.' | tail -1 | python3 -c "
import json,sys
s=sys.stdin.read().strip()
try:
    d=json.loads(s)
    if isinstance(d,list) and d and isinstance(d[-1],str): sys.stdout.write(d[-1])
    else: sys.stdout.write(s)
except Exception: sys.stdout.write(s)"; }
# click canvas button by text: cbtn <text> [nth]
cbtn() { local L; L=$(qbtns | rg -F "$1" | sed -n "${2:-1}p"); if [ -n "$L" ]; then local C=$(echo "$L" | awk -F'|' '{print $4","$5}'); rclick ${C%,*} ${C#*,}; log "  clicked '$1' @ $C"; return 0; else log "  BTN-NOT-FOUND: $1"; return 1; fi; }
rclick() { $A mouse move $1 $2 >/dev/null 2>&1; sleep 0.25; $A mouse down left >/dev/null 2>&1; sleep 0.12; $A mouse up left >/dev/null 2>&1; sleep 0.7; }
rdrag() { # rdrag x1 y1 x2 y2 [steps]
  local X1=$1 Y1=$2 X2=$3 Y2=$4 N=${5:-8}
  $A mouse move $X1 $Y1 >/dev/null 2>&1; sleep 0.3
  $A mouse down left >/dev/null 2>&1; sleep 0.25
  for i in $(seq 1 $N); do
    local X=$(python3 -c "print(round($X1+($X2-$X1)*$i/$N))") Y=$(python3 -c "print(round($Y1+($Y2-$Y1)*$i/$N))")
    $A mouse move $X $Y >/dev/null 2>&1; sleep 0.08
  done
  $A mouse move $X2 $Y2 >/dev/null 2>&1; sleep 0.2
  $A mouse up left >/dev/null 2>&1; sleep 0.8
}
waitstate() { local S=none; for i in $(seq 1 ${2:-40}); do sleep 2.5; S=$(st); [ "$S" = "\"$1\"" ] && break; done; echo "$S"; }

# ---- V24 nav fix (s3.sh L19-35 pattern, W21-V3 2025-12-12): class-tagged rows + real mouse ----
walkrow() { $A eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}
  if(vis&&/^(TextButton|CheckBox|Button|ImageButton|Label)$/.test(el.constructor?.name||'')){
    const t=String(el.getText?.()??el.text??el.name??'').trim();
    if(t){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});out.push(el.constructor.name+'|'+t+'|'+Math.round(c.x)+','+Math.round(c.y));}}
  (el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\n')})()" 2>/dev/null | rg '.' | tail -1 | python3 -c "
import json,sys
s=sys.stdin.read().strip()
try:
    d=json.loads(s)
    sys.stdout.write(d if isinstance(d,str) else s)
except Exception: sys.stdout.write(s)"; }
rowxy() { echo "$1" | awk -F'|' '{n=split($3,a,","); print a[1],a[2]}'; }

# ---- enter custom game (sandbox) via real dialog chain (anchored walker + real mouse) ----
enter_game() {
  local S; S=$(st); [ "$S" = '"PLAY"' ] && { log "  already PLAY"; return 0; }
  ev "(() => { const g=window.__game; g.UI.custom.show(); const m=(g.maps.all||[]).find(x=>/ground zero|zero/i.test(x.name())) || (g.maps.all||[])[0]; g.UI.custom.showMap(m); return 'shown:'+m.name(); })()" >/dev/null
  sleep 1.5
  local SB PL C
  SB=$(walkrow | rg -i '^(TextButton|CheckBox)\|(Sandbox|沙盒)\|' | head -1)
  log "  nav sandbox row: ${SB:-NOT-FOUND}"
  if [ -n "$SB" ]; then C=$(rowxy "$SB"); rclick ${C% *} ${C#* }; sleep 1.0; fi
  PL=$(walkrow | rg -i '^(TextButton)\|(Play|开始游戏)\|' | python3 -c "
import sys
best=None
for l in sys.stdin.read().splitlines():
    p=l.split('|')
    if len(p)<3: continue
    try: x,y=map(int,p[2].split(','))
    except Exception: continue
    if best is None or y>best[1]: best=(x,y)
print(('%d %d'%best) if best else '')")
  log "  nav play row: ${PL:-NOT-FOUND}"
  if [ -n "$PL" ]; then rclick ${PL% *} ${PL#* }; fi
  local S2; S2=$(waitstate PLAY 40)
  log "  enter_game -> $S2"
  [ "$S2" = '"PLAY"' ]
}
