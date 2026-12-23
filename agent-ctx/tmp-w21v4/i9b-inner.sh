#!/bin/bash
# W21-V3 i9b: enter game with loaded mod, find mod block, place it
cd /home/z/my-project/agent-ctx/tmp-w21v4
source ./lib.sh
A="agent-browser --session W21-i9b"
shot() { $A screenshot "/home/z/my-project/agent-ctx/$1.png" >/dev/null 2>&1; log "shot $1"; }
pj2() { $A eval "$1" 2>/dev/null | python3 -c "
import json,sys
s=sys.stdin.read().strip()
try: d=json.loads(s); print(d if isinstance(d,str) else s)
except Exception: print(s)"; }

$A open "http://localhost:3000/" >/dev/null 2>&1
sleep 26
log "boot: $(st)"
pj2 "(() => { const m=(window).mods; return m ? 'mods-api-ok' : 'no-mods-global'; })()" >/dev/null
LOADED=$(pj2 "(() => { try { const ls=(window).modsLoaderStates || null; const c=(window.__game.content); const blocks=(c.blocks ? c.blocks() : []).map(b=>b.name).filter(n=>n && n.includes('erekir')); return 'erekir-blocks: '+blocks.join(','); } catch(e) { return 'ERR '+e.message; } })()")
log "content probe: $LOADED"
# enter custom game
$A eval "(() => { const g=window.__game; g.UI.custom.show(); const m=(g.maps.all||[]).find(x=>/zero/i.test(x.name())) || (g.maps.all||[])[0]; g.UI.custom.showMap(m); return 'ok'; })()" >/dev/null 2>&1
sleep 2
SB=$(walkrow | rg -i '^(TextButton|CheckBox)\|(Sandbox)\|' | head -1); C=$(rowxy "$SB"); rclick ${C% *} ${C#* }; sleep 1
PL=$(walkrow | rg -i '^(TextButton)\|(Play)\|' | tail -1); C2=$(rowxy "$PL"); rclick ${C2% *} ${C2#* }
for i in $(seq 1 16); do sleep 2.5; S=$(st 2>/dev/null); [ "$S" = '"PLAY"' ] && break; done
log "ingame: $S"
shot W21-V4-i9-04-ingame
# probe mod blocks in content
BLOCKS=$(pj2 "(() => { const b=(window.__game.content.blocks()).filter(x=>String(x.name).includes('erekir-junction')); return b.map(x=>x.name+'|'+(x.localizedName||'?')).join(','); })()")
log "mod blocks: $BLOCKS"
# programmatic pick + place a mod block (proven setBlock-style E2E from W20)
PLACE=$(pj2 "(() => { const g=window.__game; const blk=g.content.blocks().find(x=>String(x.name).includes('erekir-junction')); if(!blk) return 'NO-BLOCK'; const w=g.world; const t=w.tile(120,120) || w.tile(w.width()>>1, w.height()>>1); if(!t) return 'NO-TILE'; const ok=t.setBlock(blk, g.state.rules.defaultTeam, 0); const name=(t.build&&t.build.block)?t.build.block.name:'?'; return 'placed='+ok+' tile-block='+name+' localizedName='+(blk.localizedName||'?'); })()")
log "place result: $PLACE"
sleep 1
shot W21-V4-i9-05-modblock-placed
# center camera on the placed block & zoom
pj2 "(() => { const g=window.__game; const t=g.world.tile(120,120); if(!t) return 'notile'; g.renderer.camera.position.set(t.x*8, t.y*8, 0); g.renderer.camera.zoom=2; return 'cam'; })()" >/dev/null 2>&1 || true
sleep 1
shot W21-V4-i9-06-modblock-zoom
$A console 2>/dev/null | grep -iE "error|uncaught|mods" | head -8
log "I9B-DONE"
