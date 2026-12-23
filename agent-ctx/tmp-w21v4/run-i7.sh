#!/bin/bash
# W21-V4 Issue 7 — MindustryX UI (?mdtx=true) validation, A7 §5 ten-item checklist.
# Usage: bash run-i7.sh 2>&1 | tee i7.log
set -u
cd /home/z/my-project/agent-ctx
source tmp-w21v4/lib.sh
LOG=$CTX/i7-probe.txt
: > "$LOG"

# mdtx structural probe: gear button, bg add/exit, windows+header buttons
mprobe() { pj "(() => { const root=__game.scene.root; const res={gear:null,add:null,exit:null,windows:[]};
  const walk=(el)=>{ if(el.name==='toggle'){ const b=(el.children||[]).find(c=>c.constructor?.name==='ImageButton'); if(b){const c=b.localToStageCoordinates({x:b.width/2,y:b.height/2}); res.gear={x:Math.round(c.x),y:Math.round(c.y)};} }
    if(el.name==='overlayUI-bg'){ const bs=(el.children||[]).filter(c=>c.constructor?.name==='ImageButton');
      if(bs[0]){const c=bs[0].localToStageCoordinates({x:bs[0].width/2,y:bs[0].height/2}); res.add={x:Math.round(c.x),y:Math.round(c.y)};}
      if(bs[1]){const c=bs[1].localToStageCoordinates({x:bs[1].width/2,y:bs[1].height/2}); res.exit={x:Math.round(c.x),y:Math.round(c.y)};} }
    if(el.constructor?.name==='OverlayWindow'){ const hdr=(el.children||[])[0]; const hb=[];
      if(hdr&&(hdr.children||[]).length){ for(const b of hdr.children){ if(b.constructor?.name==='ImageButton'){ const c=b.localToStageCoordinates({x:b.width/2,y:b.height/2}); hb.push({x:Math.round(c.x),y:Math.round(c.y)}); } } }
      res.windows.push({name:el.name,title:String(el.title),visible:!!el.visible,enabled:el.isEnabled(),pinned:el.isPinned(),x:Math.round(el.x),y:Math.round(el.y),w:Math.round(el.width),h:Math.round(el.height),hb}); }
    (el.children||[]).forEach(walk); };
  walk(root); return JSON.stringify(res); })()"; }

wloc() { pj "(() => { const root=__game.scene.root; let w=null; const walk=(el)=>{ if(el.constructor?.name==='OverlayWindow' && el.name==='$1') w=el; (el.children||[]).forEach(walk); }; walk(root);
  if(!w) return 'null'; const hdr=(w.children||[])[0]; const hb=[]; if(hdr&&(hdr.children||[]).length){ for(const b of hdr.children){ if(b.constructor?.name==='ImageButton'){ const c=b.localToStageCoordinates({x:b.width/2,y:b.height/2}); hb.push([Math.round(c.x),Math.round(c.y)]); } } }
  return JSON.stringify({visible:!!w.visible,enabled:w.isEnabled(),pinned:w.isPinned(),x:Math.round(w.x),y:Math.round(w.y),w:Math.round(w.width),h:Math.round(w.height),hb}); })()"; }

# last float panel (scene.add) — return coords of child index range buttons
fpanel() { pj "(() => { const root=__game.scene.root; const ch=(root.children||[]).filter(c=>c.constructor?.name!=='OverlayWindow'); const p=ch[ch.length-1];
  if(!p||!p.getChildren) return 'null'; const bs=[]; const walk=(el)=>{ if(el.constructor?.name==='ImageButton'||el.constructor?.name==='TextButton'){ const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2}); bs.push({t:String(el.getText?.()??'').slice(0,20),x:Math.round(c.x),y:Math.round(c.y)}); } (el.children||[]).forEach(walk); }; walk(p);
  return JSON.stringify(bs); })()"; }

CLEANED=0
cleanup() { [ "$CLEANED" = 1 ] && return; CLEANED=1
  agent-browser --session W21-V4 close >/dev/null 2>&1
  wd_cont; log "run-i7 cleanup done"; }
trap cleanup EXIT
trap 'cleanup; exit 15' TERM INT
log "=== [1] boot ?mdtx=true ==="
wd_stop
gate 550 12
$A close >/dev/null 2>&1; sleep 1
$A set viewport 960 640 >/dev/null 2>&1
$A open "http://localhost:3000/?mdtx=true" >/dev/null 2>&1
S=none; for i in $(seq 1 60); do sleep 3; S=$(st); [ $((i % 5)) -eq 0 ] && log "  boot t=$((i*3))s state=$S mem=$(mem)MB"; { [ "$S" = '"MENU"' ] || [ "$S" = '"PLAY"' ] || [ "$S" = "BLANK" ]; } && break; done
log "boot state=$S mem=$(mem)MB"
[ "$S" = '"MENU"' ] || { shot i7-bootfail; $A errors 2>/dev/null | head -6; exit 2; }
M=$(mprobe); echo "MENU mprobe: $M" >> "$LOG"
log "menu mprobe gear: $(echo "$M" | python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d.get("gear"))' 2>/dev/null)"
shot i7-00-menu-entry

log "=== [2] enter custom game (sandbox) ==="
enter_game || { shot i7-enterfail; exit 3; }
sleep 3
shot i7-01-ingame-default
M=$(mprobe); echo "INGAME mprobe: $M" >> "$LOG"; log "in-game gear: $(echo "$M" | python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d.get("gear"))' 2>/dev/null)"

log "=== [3] toggle edit mode via Z key ==="
$A eval "(() => { document.querySelector('canvas')?.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); return 1; })()" >/dev/null 2>&1
$A press z >/dev/null 2>&1; sleep 1
OPEN=$(pj "(() => { const root=__game.scene.root; let g=null; const walk=(el)=>{ if(el.name==='overlayUI-bg') g=el; (el.children||[]).forEach(walk); }; walk(root); return g?String(g.visible):'no-bg'; })()")
log "after Z: overlay bg visible=$OPEN"
if [ "$OPEN" != "true" ]; then
  log "Z failed — fallback: click gear"
  G=$(mprobe | python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d["gear"]["x"],d["gear"]["y"])' 2>/dev/null)
  [ -n "$G" ] && rclick $G
  sleep 1; OPEN=$(pj "(() => { const root=__game.scene.root; let g=null; const walk=(el)=>{ if(el.name==='overlayUI-bg') g=el; (el.children||[]).forEach(walk); }; walk(root); return g?String(g.visible):'no-bg'; })()")
fi
shot i7-02-editmode

log "=== [4] add panel (+ button) ==="
AD=$(mprobe | python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d["add"]["x"],d["add"]["y"])' 2>/dev/null)
log "add btn: $AD"
rclick $AD; sleep 0.8
FP=$(fpanel); echo "addpanel buttons: $FP" >> "$LOG"; log "add panel: $FP"
shot i7-03-addpanel

log "=== [5] click quickTool in add panel ==="
QT=$(echo "$FP" | python3 -c "
import json,sys
try:
    bs=json.loads(sys.stdin.read())
    for b in bs:
        if '快速' in b['t'] or 'Quick' in b['t']: print(b['x'],b['y']); break
except Exception: pass")
if [ -n "$QT" ]; then rclick $QT; else log "quickTool btn not found in panel"; fi
sleep 1
W=$(wloc quickTool); echo "quickTool: $W" >> "$LOG"; log "quickTool window: $W"
shot i7-04-quicktool-chrome

log "=== [6] window gear panel (data row) ==="
GEARBTN=$(echo "$W" | python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d["hb"][0][0],d["hb"][0][1])' 2>/dev/null)
rclick $GEARBTN; sleep 0.6
FP2=$(fpanel); echo "gearpanel buttons: $FP2" >> "$LOG"; log "gear panel: $FP2"
shot i7-05-gearpanel

log "=== [7] eye toggle off/on ==="
EYE=$(echo "$FP2" | python3 -c "
import json,sys
try:
    bs=json.loads(sys.stdin.read())
    ibs=[b for b in bs if b['t']=='']
    if len(ibs)>=2: print(ibs[0]['x'],ibs[0]['y'])
except Exception: pass")
if [ -n "$EYE" ]; then rclick $EYE; sleep 0.8; W2=$(wloc quickTool); log "after eye-off: $W2"; echo "after eye-off quickTool: $W2" >> "$LOG"; shot i7-06-eye-off
  # re-enable via add panel
  AD=$(mprobe | python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d["add"]["x"],d["add"]["y"])' 2>/dev/null)
  rclick $AD; sleep 0.6; FP=$(fpanel)
  QT=$(echo "$FP" | python3 -c "
import json,sys
try:
    bs=json.loads(sys.stdin.read())
    for b in bs:
        if '快速' in b['t'] or 'Quick' in b['t']: print(b['x'],b['y']); break
except Exception: pass")
  [ -n "$QT" ] && rclick $QT; sleep 0.8
else log "eye button not found"; fi

log "=== [8] drag quickTool window + pin lock ==="
W=$(wloc quickTool)
DRAGFROM=$(echo "$W" | python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(round(d["x"]+d["w"]*0.3),round(d["y"]+14))')
rdrag $DRAGFROM 500 250 8
W=$(wloc quickTool); log "after drag: $W"; echo "after drag: $W" >> "$LOG"
LOCKBTN=$(echo "$W" | python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d["hb"][1][0],d["hb"][1][1])' 2>/dev/null)
rclick $LOCKBTN; sleep 0.5
log "pin via header lock clicked"

log "=== [9] add mappingTool + coreItems + waveInfo ==="
AD=$(mprobe | python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d["add"]["x"],d["add"]["y"])' 2>/dev/null)
rclick $AD; sleep 0.6; FP=$(fpanel)
for NAME in mappingTool coreItems waveInfo; do
  PAT=$(python3 -c "print({'mappingTool':'作图|Mapping','coreItems':'资源|Resources','waveInfo':'波次|Wave'}['$NAME'])")
  B=$(echo "$FP" | python3 -c "
import json,sys
try:
    bs=json.loads(sys.stdin.read())
    import re
    for b in bs:
        if re.search('$PAT',b['t']): print(b['x'],b['y']); break
except Exception: pass")
  if [ -n "$B" ]; then rclick $B; sleep 0.9; log "  added $NAME"; fi
  # reopen add panel for next
  AD=$(mprobe | python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d["add"]["x"],d["add"]["y"])' 2>/dev/null)
  rclick $AD; sleep 0.6; FP=$(fpanel)
done
shot i7-07-allwindows

log "=== [10] exit edit mode (Z) — pinned quickTool stays, others hidden ==="
$A press z >/dev/null 2>&1; sleep 1
ALLW=$(pj "(() => { const root=__game.scene.root; const out=[]; const walk=(el)=>{ if(el.constructor?.name==='OverlayWindow') out.push(el.name+':vis='+!!el.visible+',pin='+el.isPinned()); (el.children||[]).forEach(walk); }; walk(root); return out.join(' '); })()")
log "windows after exit: $ALLW"; echo "after exit: $ALLW" >> "$LOG"
shot i7-08-pinned

log "=== [11] quickTool settings dialog (reopen edit + quickTool gear->settings row2) ==="
$A press z >/dev/null 2>&1; sleep 0.8
W=$(wloc quickTool)
GEARBTN=$(echo "$W" | python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d["hb"][0][0],d["hb"][0][1])' 2>/dev/null)
# quickTool content: second-row settings gear button (iconLarge grid: row2)
QTSET=$(pj "(() => { const root=__game.scene.root; let w=null; const walk=(el)=>{ if(el.constructor?.name==='OverlayWindow'&&el.name==='quickTool') w=el; (el.children||[]).forEach(walk); }; walk(root); if(!w) return 'null'; const bs=[]; const w2=(el)=>{ if(el.constructor?.name==='ImageButton'){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2}); bs.push([Math.round(c.x),Math.round(c.y)]);} (el.children||[]).forEach(w2); }; w2(w); return JSON.stringify(bs); })()")
log "quickTool buttons: $QTSET"
SETBTN=$(echo "$QTSET" | python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d[-1][0],d[-1][1])' 2>/dev/null)
rclick $SETBTN; sleep 1
shot i7-09-settings-dialog
# search field: focus + type
pj "(() => { const root=__game.scene.root; let f=null; const walk=(el)=>{ if(el.constructor?.name==='TextField') f=el; (el.children||[]).forEach(walk); }; walk(root); if(f){ __game.scene.setKeyboardFocus(f); return 'focused'; } return 'no-field'; })()" >/dev/null
$A keyboard type "render" >/dev/null 2>&1; sleep 0.8
shot i7-09b-settings-search

log "=== [12] mappingTool x2 speed ==="
MT=$(pj "(() => { const root=__game.scene.root; let w=null; const walk=(el)=>{ if(el.constructor?.name==='OverlayWindow'&&el.name==='mappingTool') w=el; (el.children||[]).forEach(walk); }; walk(root); if(!w) return 'null'; const bs=[]; const w2=(el)=>{ if(el.constructor?.name==='TextButton'||el.constructor?.name==='Button'){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2}); const t=String(el.getText?.()??'').trim(); if(t) bs.push([t,Math.round(c.x),Math.round(c.y)]);} (el.children||[]).forEach(w2); }; w2(w); return JSON.stringify(bs); })()")
log "mappingTool buttons: $MT"
X2=$(echo "$MT" | python3 -c "
import json,sys
try:
    bs=json.loads(sys.stdin.read())
    for t,x,y in bs:
        if '×2' in t or 'x2' in t.lower(): print(x,y); break
except Exception: pass")
[ -n "$X2" ] && { rclick $X2; sleep 1; shot i7-10-mappingtool-x2; } || log "x2 btn not found"
ANN=$(pj "(() => { const root=__game.scene.root; const out=[]; const walk=(el)=>{ const t=String(el.text??'').trim(); if(t&&(t.includes('速度')||t.toLowerCase().includes('speed'))) out.push(t.slice(0,60)); (el.children||[]).forEach(walk); }; walk(root); return out.join('|'); })()")
log "announce/speed labels: $ANN"; echo "x2 announce: $ANN" >> "$LOG"

log "=== [13] coreItems + waveInfo shots (edit mode on, chrome) ==="
shot i7-11-coreitems
# waveInfo dialog (first button in waveInfo window = wave info dialog)
WI=$(pj "(() => { const root=__game.scene.root; let w=null; const walk=(el)=>{ if(el.constructor?.name==='OverlayWindow'&&el.name==='waveInfo') w=el; (el.children||[]).forEach(walk); }; walk(root); if(!w) return 'null'; const bs=[]; const w2=(el)=>{ if(el.constructor?.name==='ImageButton'||el.constructor?.name==='TextButton'){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2}); bs.push([Math.round(c.x),Math.round(c.y)]);} (el.children||[]).forEach(w2); }; w2(w); return JSON.stringify(bs); })()")
log "waveInfo buttons: $WI"
shot i7-12-waveinfo
WB=$(echo "$WI" | python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d[0][0],d[0][1])' 2>/dev/null)
if [ -n "$WB" ]; then rclick $WB; sleep 1; shot i7-13-waveinfo-dialog; fi

log "=== [14] persistence: reload ?mdtx=true ==="
LS=$(pj "(() => { const s=JSON.parse(localStorage.getItem('arc-settings')||'{}'); return JSON.stringify(Object.keys(s).filter(k=>k.startsWith('mdtx')).map(k=>k+'='+JSON.stringify(s[k]))); })()")
log "localStorage mdtx keys: $LS"; echo "localStorage: $LS" >> "$LOG"
$A reload >/dev/null 2>&1
S=none; for i in $(seq 1 60); do sleep 3; S=$(st); { [ "$S" = '"PLAY"' ] || [ "$S" = "BLANK" ]; } && break; done
log "after reload state=$S"
sleep 3
ALLW=$(pj "(() => { const root=__game.scene.root; const out=[]; const walk=(el)=>{ if(el.constructor?.name==='OverlayWindow') out.push(el.name+':vis='+!!el.visible+',en='+el.isEnabled()+',pin='+el.isPinned()+',c='+Math.round(el.getCenterX?.()??-1)+','+Math.round(el.getCenterY?.()??-1)); (el.children||[]).forEach(walk); }; walk(root); return out.join(' '); })()")
log "windows after reload: $ALLW"; echo "after reload: $ALLW" >> "$LOG"
shot i7-14-persist-after-reload

log "=== [15] console dump ==="
$A console 2>/dev/null > "$CTX/i7-console.txt"
log "errors:"; coerr 10 | sed 's/^/  /'
log "i7 DONE — probes in $LOG"
