#!/bin/bash
cd /home/z/my-project/agent-ctx/tmp-w21v4
source ./lib.sh
A="agent-browser --session W21-i7d"
shot() { $A screenshot "/home/z/my-project/agent-ctx/$1.png" >/dev/null 2>&1; log "shot $1"; }
pj2() { $A eval "$1" 2>/dev/null | python3 -c "
import json,sys
s=sys.stdin.read().strip()
try: d=json.loads(s); print(d if isinstance(d,str) else s)
except Exception: print(s)"; }
panel() { pj2 "(() => { const out=[]; const top=[...(__game.scene.root.children||[])]; const last=top[top.length-1]; const walk=(el)=>{ if(/Button/.test(el.constructor?.name||'')){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2}); out.push(String(el.getText?.()??el.name??'icon')+'@'+Math.round(c.x)+','+Math.round(c.y));} (el.children||[]).forEach(walk);}; if(last) walk(last); return out.slice(0,20).join('|'); })()"; }
winhdr() { pj2 "(() => { const out=[]; const walk=(el)=>{ if(el.constructor?.name==='OverlayWindow'){ const hdr=(el.children||[])[0]; const labels=[]; const w=(x)=>{ const t=String(x.getText?.()??'').trim(); if(t) labels.push(t.slice(0,24)); (x.children||[]).forEach(w); }; if(hdr) w(hdr); out.push(el.name+': '+labels.slice(0,8).join('/')); } (el.children||[]).forEach(walk); }; walk(__game.scene.root); return out.join(' || ') || 'no-windows'; })()"; }

$A open "http://localhost:3000/?mdtx=true" >/dev/null 2>&1
sleep 24
$A eval "(() => { const g=window.__game; g.UI.custom.show(); const m=(g.maps.all||[]).find(x=>/zero/i.test(x.name())) || (g.maps.all||[])[0]; g.UI.custom.showMap(m); return 'ok'; })()" >/dev/null 2>&1
sleep 2
SB=$(walkrow | rg -i '^(TextButton|CheckBox)\|(Sandbox)\|' | head -1); C=$(rowxy "$SB"); rclick ${C% *} ${C#* }; sleep 1
PL=$(walkrow | rg -i '^(TextButton)\|(Play)\|' | tail -1); C2=$(rowxy "$PL"); rclick ${C2% *} ${C2#* }
for i in $(seq 1 16); do sleep 2.5; S=$(st 2>/dev/null); [ "$S" = '"PLAY"' ] && break; done
log "ingame: $S"
$A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'z',code:'KeyZ',bubbles:true,cancelable:true}))" >/dev/null 2>&1
sleep 1.5
rclick 576 533; sleep 1.2
# open each window by label
for LBL in "Quick Settings" "Mapping Toolbox" "Team Resource Display" "New Wave Info Display"; do
  COORD=$(panel | tr '|' '\n' | rg -F "$LBL" | head -1 | rg -o '@[0-9]+,[0-9]+' | tr -d '@')
  if [ -n "$COORD" ]; then rclick ${COORD%,*} ${COORD#*,}; sleep 1.4; fi
done
sleep 1
shot W21-V4-i7-16-all-windows
log "windows: $(winhdr)"
# close panel (Close button)
CC=$(panel | tr '|' '\n' | rg -F "Close" | head -1 | rg -o '@[0-9]+,[0-9]+' | tr -d '@')
[ -n "$CC" ] && { rclick ${CC%,*} ${CC#*,}; sleep 1; }
shot W21-V4-i7-17-windows-open
# gear panel: click gear @ left edge
rclick 12 261; sleep 1.6
shot W21-V4-i7-18-gearpanel
GEAR=$(pj2 "(() => { const out=[]; const top=[...(__game.scene.root.children||[])]; const last=top[top.length-1]; const walk=(el)=>{ const t=String(el.getText?.()??'').trim(); if(t) out.push(t.slice(0,30)); (el.children||[]).forEach(walk);}; if(last) walk(last); return out.slice(0,25).join('|'); })()")
log "gearpanel labels: $GEAR"
# settings dialog with MindustryX section (menu path): quit to menu first
$A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}))" >/dev/null 2>&1; sleep 1.2
rclick 640 373 2>/dev/null; sleep 1; rclick 742 322 2>/dev/null; sleep 2
S=$(st); log "menu state: $S"
# open settings via menu walker
SZ=$(walkrow | rg -i '^(TextButton)\|(Settings)\|' | head -1); if [ -n "$SZ" ]; then C3=$(rowxy "$SZ"); rclick ${C3% *} ${C3#* }; sleep 1.5; shot W21-V4-i7-19-settings-dialog; fi
log "I7D-DONE"
