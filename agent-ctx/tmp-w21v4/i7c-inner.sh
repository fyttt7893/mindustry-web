#!/bin/bash
# W21-V3 i7c: mdtx UI capture (compact, coordinate-based from dump: add@576,533 gear@0,261 900x650)
cd /home/z/my-project/agent-ctx/tmp-w21v4
source ./lib.sh
A="agent-browser --session W21-i7c"
shot() { $A screenshot "/home/z/my-project/agent-ctx/$1.png" >/dev/null 2>&1; log "shot $1 ($(du -k /home/z/my-project/agent-ctx/$1.png 2>/dev/null | cut -f1)K)"; }
pj2() { $A eval "$1" 2>/dev/null | python3 -c "
import json,sys
s=sys.stdin.read().strip()
try: d=json.loads(s); print(d if isinstance(d,str) else s)
except Exception: print(s)"; }

$A open "http://localhost:3000/?mdtx=true" >/dev/null 2>&1
sleep 24
log "boot: $(st)"
shot W21-V4-i7-10-menu-mdtx
# enter game
$A eval "(() => { const g=window.__game; g.UI.custom.show(); const m=(g.maps.all||[]).find(x=>/zero/i.test(x.name())) || (g.maps.all||[])[0]; g.UI.custom.showMap(m); return 'ok'; })()" >/dev/null 2>&1
sleep 2
SB=$(walkrow | rg -i '^(TextButton|CheckBox)\|(Sandbox)\|' | head -1); C=$(rowxy "$SB"); rclick ${C% *} ${C#* }; sleep 1
PL=$(walkrow | rg -i '^(TextButton)\|(Play)\|' | tail -1); C2=$(rowxy "$PL"); rclick ${C2% *} ${C2#* }
for i in $(seq 1 16); do sleep 2.5; S=$(st 2>/dev/null); [ "$S" = '"PLAY"' ] && break; done
log "ingame: $S"
shot W21-V4-i7-11-ingame-default
# toggle edit mode with Z
$A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'z',code:'KeyZ',bubbles:true,cancelable:true}))" >/dev/null 2>&1
sleep 1.5
BGV=$(pj2 "(() => { const f=(el)=>{ if(el.name==='overlayUI-bg') return el; for(const c of (el.children||[])){const r=f(c); if(r) return r;} return null;}; const b=f(__game.scene.root); return b?String(b.isVisible()) : 'none'; })()")
log "editmode bg=$BGV"
shot W21-V4-i7-12-editmode
# open add panel (+ button @576,533)
rclick 576 533; sleep 1.2
shot W21-V4-i7-13-addpanel
# dump panel buttons
PANEL=$(pj2 "(() => { const out=[]; const top=[...(__game.scene.root.children||[])]; const last=top[top.length-1]; const walk=(el)=>{ if(/Button/.test(el.constructor?.name||'')){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2}); out.push(String(el.getText?.()??el.name??'icon')+'@'+Math.round(c.x)+','+Math.round(c.y));} (el.children||[]).forEach(walk);}; if(last) walk(last); return out.slice(0,20).join('|'); })()")
log "addpanel buttons: $PANEL"
# find quickTool/coreItems/mappingTool/waveInfo buttons and click each
for NAME in quickTool mappingTool coreItems waveInfo; do
  COORD=$(echo "$PANEL" | tr '|' '\n' | rg -i "$NAME" | head -1 | rg -o '@[0-9]+,[0-9]+' | tr -d '@')
  if [ -n "$COORD" ]; then
    rclick ${COORD%,*} ${COORD#*,}; sleep 1.5
    shot W21-V4-i7-14-window-$NAME
    log "window $NAME opened @ $COORD"
  else
    log "window $NAME button NOT FOUND in panel"
  fi
done
# close add panel (Esc), open gear panel via gear button @0,261 (click at ~12,261)
rclick 12 261; sleep 1.5
shot W21-V4-i7-15-gearpanel
GEAR=$(pj2 "(() => { const out=[]; const walk=(el)=>{ if(/Button|Label/.test(el.constructor?.name||'')){const t=String(el.getText?.()??'').trim(); if(t) out.push(t);} (el.children||[]).forEach(walk);}; walk(__game.scene.root); return out.slice(-25).join('|'); })()")
log "gearpanel/last-dialog labels: $GEAR"
# persistence probe: localStorage
PERSIST=$(pj2 "(() => { const s=localStorage.getItem('arc-settings'); return s? String(s.length) : 'none'; })()")
log "settings size: $PERSIST"
$A console 2>/dev/null | grep -iE "error|uncaught" | head -5
log "I7C-DONE"
