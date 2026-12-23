#!/bin/bash
# W21-V3 i9d: session W21-i9c profile has the mod in IndexedDB. Boot -> probe -> game -> place.
cd /home/z/my-project/agent-ctx/tmp-w21v4
source ./lib.sh
A="agent-browser --session W21-i9c"
shot() { $A screenshot "/home/z/my-project/agent-ctx/$1.png" >/dev/null 2>&1; log "shot $1"; }
pj2() { $A eval "$1" 2>/dev/null | python3 -c "
import json,sys
s=sys.stdin.read().strip()
try: d=json.loads(s); print(d if isinstance(d,str) else s)
except Exception: print(s)"; }

$A open "http://localhost:3000/" >/dev/null 2>&1
sleep 27
log "boot: $(st)"
ML=$($A console 2>/dev/null | grep -iE "\[mods\] loaded" | tail -1)
log "mods console: $ML"
PROBE=$(pj2 "(() => { try { const c=window.__game.content; const b=c.byType(1).filter(x=>String(x.name).includes('erekir-junction')); return b.length? 'MOD-BLOCKS: '+b.map(x=>x.name).join(',') : 'NONE (total='+c.byType(1).length+')'; } catch(e) { return 'ERR '+e.message; } })()")
log "content: $PROBE"
# enter game
$A eval "(() => { const g=window.__game; g.UI.custom.show(); const m=(g.maps.all||[]).find(x=>/zero/i.test(x.name())) || (g.maps.all||[])[0]; g.UI.custom.showMap(m); return 'ok'; })()" >/dev/null 2>&1
sleep 2
SB=$(walkrow | rg -i '^(TextButton|CheckBox)\|(Sandbox)\|' | head -1); C=$(rowxy "$SB"); rclick ${C% *} ${C#* }; sleep 1
PL=$(walkrow | rg -i '^(TextButton)\|(Play)\|' | tail -1); C2=$(rowxy "$PL"); rclick ${C2% *} ${C2#* }
for i in $(seq 1 14); do sleep 2.5; S=$(st 2>/dev/null); [ "$S" = '"PLAY"' ] && break; done
log "ingame: $S"
PLACE=$(pj2 "(() => { try { const g=window.__game; const blk=g.content.byType(1).find(x=>String(x.name).includes('erekir-junction')); if(!blk) return 'NO-BLOCK'; const w=g.world; const cx=w.width()>>1, cy=w.height()>>1; let t=null; for(let r=0;r<25&&!t;r++){ for(let dx=-r;dx<=r&&!t;dx++) for(let dy=-r;dy<=r&&!t;dy++){ const c=w.tile(cx+dx,cy+dy); if(c&&!c.block()) t=c; } } if(!t) return 'NO-TILE'; t.setBlock(blk, g.state.rules.defaultTeam, 0); return 'PLACED tile='+t.x+','+t.y+' block='+(t.build?t.build.block.name:'?')+' local='+(blk.localizedName||'?'); } catch(e) { return 'ERR '+e.message; } })()")
log "place: $PLACE"
sleep 1.5
# camera onto the block
pj2 "(() => { const g=window.__game; const w=g.world; const cx=w.width()>>1, cy=w.height()>>1; for(let r=0;r<25;r++){ for(let dx=-r;dx<=r;dx++) for(let dy=-r;dy<=r;dy++){ const c=w.tile(cx+dx,cy+dy); if(c&&c.build&&String(c.build.block.name).includes('erekir')){ g.renderer.camera.position.set(c.x*8,c.y*8,0); g.renderer.camera.zoom=2.5; return 'cam@'+c.x+','+c.y; } } } return 'nofound'; })()" | head -1
sleep 1.2
shot W21-V4-i9-full-03-modblock-placed
$A console 2>/dev/null | grep -iE "error|uncaught" | head -4
log "I9D-DONE"
