#!/bin/bash
# W21-V2 shared helpers — browser lock + session W21-V2 (e2e5.sh battle pattern).
unset AGENT_BROWSER_EXECUTABLE_PATH
export AGENT_BROWSER_ARGS="--disable-gpu --disable-dev-shm-usage --js-flags=--max-old-space-size=900"
A="agent-browser --session W21-V2"
R=/home/z/my-project/agent-ctx
LOCK=$R/W21-browser.lock
T0=$(date +%s)
WHO="W21-V2"

log() { echo "[$(date +%H:%M:%S) +$(( $(date +%s) - T0 ))s] $*"; }
mem() { free -m | awk '/Mem:/{print $7}'; }
st() { $A eval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : (document.getElementById('prejs-splash')?'SPLASH':'none')" 2>/dev/null | rg '.' | tail -1; }
# raw eval output (agent-browser prints JSON-encoded results)
ev() { $A eval "$1" 2>/dev/null | rg '.' | tail -1; }
# clean-decoded eval result (unwraps "\"...\"" / ["..."] wrappers)
evc() { ev "$1" | python3 -c "
import json,sys
s=sys.stdin.read().strip()
for _ in range(4):
    try: v=json.loads(s)
    except Exception: break
    if isinstance(v,str): s=v
    elif isinstance(v,list) and v and isinstance(v[-1],str): s=v[-1]
    else: s=json.dumps(v); break
print(s)"; }
shot() { $A screenshot "$R/W21-V2-$1.png" >/dev/null 2>&1; log "shot $1 (mem=$(mem)MB)"; }

# ---------- browser lock ----------
HAVELOCK=0
lock_take() {
  if mkdir "$LOCK" 2>/dev/null; then echo "$WHO $(date +%s)" > "$LOCK/owner"; HAVELOCK=1; log "lock acquired (free)"; return 0; fi
  local OWNER OEPOCH AGE WAITED=0
  OWNER=$(cat "$LOCK/owner" 2>/dev/null || echo "?"); OEPOCH=$(echo "$OWNER" | rg -o '[0-9]+' | tail -1); OEPOCH=${OEPOCH:-0}
  AGE=$(( $(date +%s) - OEPOCH )); log "lock held by '$OWNER' age ${AGE}s — waiting (cap ${1:-720}s)"
  while [ $WAITED -lt ${1:-720} ]; do
    if mkdir "$LOCK" 2>/dev/null; then echo "$WHO $(date +%s)" > "$LOCK/owner"; HAVELOCK=1; log "lock acquired after ${WAITED}s"; return 0; fi
    sleep 15; WAITED=$((WAITED+15))
    OEPOCH=$(cat "$LOCK/owner" 2>/dev/null | rg -o '[0-9]+' | tail -1); OEPOCH=${OEPOCH:-0}
    if [ $(( $(date +%s) - OEPOCH )) -ge 1180 ]; then log "holder expired — takeover"; rm -rf "$LOCK"; mkdir "$LOCK"; echo "$WHO takeover $(date +%s)" > "$LOCK/owner"; HAVELOCK=1; return 0; fi
  done
  log "LOCK-TIMEOUT"; return 9
}
HOLDSTART=$(date +%s); CLEANED=0
cleanup() { [ $CLEANED -eq 1 ] && return; CLEANED=1; local RC=$?; $A close >/dev/null 2>&1
  if [ -d "$LOCK" ] && rg -q "$WHO" "$LOCK/owner" 2>/dev/null; then rm -rf "$LOCK"; log "lock released (held $(( $(date +%s) - HOLDSTART ))s)"; fi
  log "exit rc=$RC"; }
lock_arm() { trap cleanup EXIT; trap 'cleanup; exit 15' TERM INT
  ( sleep ${1:-1140}; [ -d "$LOCK" ] && rg -q "$WHO" "$LOCK/owner" 2>/dev/null && kill -TERM $$ 2>/dev/null ) >/dev/null 2>&1 & disown; }

# ---------- input helpers (synthetic events; window key / canvas pointer) ----------
keydown() { $A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'$1',code:'$2',bubbles:true,cancelable:true}))" >/dev/null 2>&1; }
keyup()   { $A eval "window.dispatchEvent(new KeyboardEvent('keyup',{key:'$1',code:'$2',bubbles:true,cancelable:true}))" >/dev/null 2>&1; }
kshift()  { keydown Shift ShiftLeft; }
kushift() { keyup Shift ShiftLeft; }
kctrl()   { keydown Control ControlLeft; }
kuctrl()  { keyup Control ControlLeft; }
kv()      { keydown v KeyV; sleep 0.12; keyup v KeyV; }
pev() { $A eval "(() => { const c=document.querySelector('canvas'); if(!c) return 0;
  c.dispatchEvent(new PointerEvent('$1',{bubbles:true,cancelable:true,clientX:$2,clientY:$3,button:$4,buttons:$5,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1; }
cmove()   { pev pointermove "$1" "$2" 0 0; sleep 0.25; }
cpress()  { pev pointerdown "$1" "$2" 0 1; }
crelease(){ pev pointerup "$1" "$2" 0 0; }
rpress()  { pev pointerdown "$1" "$2" 2 2; }
rrelease(){ pev pointerup "$1" "$2" 2 0; }
rclick() { $A mouse move "$1" "$2" >/dev/null 2>&1; sleep 0.2; $A mouse down left >/dev/null 2>&1; sleep 0.1; $A mouse up left >/dev/null 2>&1; sleep 0.4; }

# ---------- UI walker ----------
walkui() { $A eval "(() => {const out=[];const walk=(el,inDlg)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}
  const dlg=inDlg||/Dialog/.test(el.constructor?.name||'');
  if(vis&&/^(TextButton|ImageButton|TextField|Label|CheckBox)$/.test(el.constructor?.name||'')){
    const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});
    const t=String(el.getText?.()??el.text??'').trim();
    const tip=String(el.tooltipText??'').trim();
    out.push(el.constructor.name+'|'+t.slice(0,30)+'|'+Math.round(c.x)+','+Math.round(c.y)+'|'+(dlg?'dlg':'hud')+'|'+(el.isChecked?'chk':'')+'|'+tip.slice(0,26));}
  (el.children||[]).forEach(ch=>walk(ch,dlg));};walk(window.__game.scene.root,false);return out.join('\n')})()" 2>/dev/null | rg '.'; }
uibtn() { # uibtn <label> [dlg|hud] -> fireClick last match
  evc "(() => {const want='$1';const where='${2:-}';const out=[];
  const walk=(el,inDlg)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}
    const dlg=inDlg||/Dialog/.test(el.constructor?.name||'');
    if(vis&&el.constructor?.name==='TextButton'){const t=String(el.getText?.()??'').trim();
      if(t===want){if(!where||(where==='dlg'&&dlg)||(where==='hud'&&!dlg))out.push({t,c:el.localToStageCoordinates({x:el.width/2,y:el.height/2}),el});}}
    (el.children||[]).forEach(ch=>walk(ch,dlg));};
  walk(window.__game.scene.root,false);
  if(out.length===0) return 'NOT-FOUND';
  const b=out[out.length-1]; b.el.fireClick(); return 'FIRED '+b.t+' @'+Math.round(b.c.x)+','+Math.round(b.c.y); })()"; }
imgbtn() { # imgbtn <tooltip-substr> -> "x,y" or NOT-FOUND
  evc "(() => {const want='$1';let hit=null;
  const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}
    if(vis&&el.constructor?.name==='ImageButton'){const tip=String(el.tooltipText??'');
      if(tip.includes(want))hit=el;}
    (el.children||[]).forEach(walk);};walk(window.__game.scene.root,false);
  if(!hit) return 'NOT-FOUND';
  const c=hit.localToStageCoordinates({x:hit.width/2,y:hit.height/2});
  return Math.round(c.x)+','+Math.round(c.y); })()"; }
checkedbtns() { evc "(() => {let out=[]; const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}
  if(vis&&el.constructor?.name==='ImageButton'&&el.isChecked)out.push(String(el.tooltipText??'').slice(0,22));
  (el.children||[]).forEach(walk);};walk(window.__game.scene.root,false); return JSON.stringify(out); })()"; }

# ---------- world helpers ----------
pancam() { ev "window.__game.control.panCamera($1,$2)" >/dev/null; sleep 0.7; }
calib() { evc "(() => { const g=window.__game; const c=document.querySelector('canvas');
  const r=c.getBoundingClientRect(); const mw=()=>{const p=g.control.input.mouseWorld();return [p.x,p.y];};
  const d=(x,y)=>c.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true}));
  d(r.left+100,r.top+100); const w1=mw();
  d(r.left+500,r.top+380); const w2=mw();
  const sx=(w2[0]-w1[0])/400, sy=(w2[1]-w1[1])/280;
  window.__cal={ax:w1[0]-sx*(r.left+100),ay:w1[1]-sy*(r.top+100),sx:sx,sy:sy};
  window.__w2c=(wx,wy)=>[Math.round((wx-window.__cal.ax)/window.__cal.sx),Math.round((wy-window.__cal.ay)/window.__cal.sy)];
  return JSON.stringify({zoom:g.renderer.camera.zoom,sx:Math.round(sx*1000)/1000,sy:Math.round(sy*1000)/1000}); })()"; }
wclient() { evc "JSON.stringify(window.__w2c($1,$2))" | tr -d '[] ' ; }
wclick() { local C; C=$(wclient "$1" "$2"); cmove "${C%,*}" "${C#*,}"; sleep 0.15; cpress "${C%,*}" "${C#*,}"; sleep 0.15; crelease "${C%,*}" "${C#*,}"; sleep 0.5; }
wrclick() { local C; C=$(wclient "$1" "$2"); cmove "${C%,*}" "${C#*,}"; sleep 0.15; rpress "${C%,*}" "${C#*,}"; sleep 0.15; rrelease "${C%,*}" "${C#*,}"; sleep 0.6; }
wdrag() { local P Q; P=$(wclient "$1" "$2"); Q=$(wclient "$3" "$4");
  cmove "${P%,*}" "${P#*,}"; sleep 0.2; cpress "${P%,*}" "${P#*,}"; sleep 0.25;
  cmove "${Q%,*}" "${Q#*,}"; sleep 0.3; cmove "${Q%,*}" "${Q#*,}"; sleep 0.3;
  crelease "${Q%,*}" "${Q#*,}"; sleep 0.6; }
esc() { $A eval "(() => { const c=document.querySelector('canvas')||document.body;
  c.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true})); return 1; })()" >/dev/null 2>&1; sleep 0.8
  $A eval "(() => { const c=document.querySelector('canvas')||document.body;
  c.dispatchEvent(new KeyboardEvent('keyup',{key:'Escape',code:'Escape',bubbles:true,cancelable:true})); return 1; })()" >/dev/null 2>&1; sleep 0.6; }
# wait until state = arg (quoted form), max ~Ns
waitst() { local W="${1:-60}" T="${2:-'\"MENU\"'}" S=none; for i in $(seq 1 $((W/2))); do sleep 2; S=$(st); [ "$S" = "$T" ] && break; done; echo "$S"; }

# ---------- V24 nav fix (s3.sh L19-35 pattern, W21-V3 2025-12-12) ----------
# class-tagged visible rows "cls|text|cx,cy" (JSON-decoded, real newlines)
walkrow() { $A eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}
  if(vis&&/^(TextButton|CheckBox|Button|ImageButton|Label)$/.test(el.constructor?.name||'')){
    const t=String(el.getText?.()??el.text??el.name??'').trim();
    if(t){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});out.push(el.constructor.name+'|'+t+'|'+Math.round(c.x)+','+Math.round(c.y));}}
  (el.children||[]).forEach(walk);};walk(window.__game.scene.root);return out.join('\n')})()" 2>/dev/null | rg '.' | tail -1 | python3 -c "
import json,sys
s=sys.stdin.read().strip()
try:
    d=json.loads(s)
    sys.stdout.write(d if isinstance(d,str) else s)
except Exception: sys.stdout.write(s)"; }
rowxy() { echo "$1" | awk -F'|' '{n=split($3,a,","); print a[1],a[2]}'; }
# after UI.custom.showMap(): real-mouse click Sandbox (TextButton|CheckBox) then anchored Play (TextButton only, dialog=max y)
nav_sandbox_play() {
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
}
