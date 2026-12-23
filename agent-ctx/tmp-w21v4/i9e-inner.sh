#!/bin/bash
# W21-V3 i9e: single-run full chain (no double reload; wait for dialog auto-reload)
cd /home/z/my-project/agent-ctx/tmp-w21v4
source ./lib.sh
A="agent-browser --session W21-i9e"
shot() { $A screenshot "/home/z/my-project/agent-ctx/$1.png" >/dev/null 2>&1; log "shot $1"; }
pj2() { $A eval "$1" 2>/dev/null | python3 -c "
import json,sys
s=sys.stdin.read().strip()
try: d=json.loads(s); print(d if isinstance(d,str) else s)
except Exception: print(s)"; }

$A open "http://localhost:3000/" >/dev/null 2>&1
sleep 24
log "boot: $(st)"
pj2 "(() => {
  window.__modinjected = false;
  const orig = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function() {
    if(this.type==='file' && window.__modbytes && !window.__modinjected){
      const f = new File([window.__modbytes], 'mod.zip', {type:'application/zip'});
      const dt = new DataTransfer(); dt.items.add(f);
      this.files = dt.files; window.__modinjected = true;
      this.dispatchEvent(new Event('change', {bubbles:true})); return;
    }
    return orig.call(this);
  }; return 'patched'; })()" >/dev/null
pj2 "fetch('http://localhost:3009/adamlolgaming-erekir-junctions.zip').then(r=>r.arrayBuffer()).then(b=>{window.__modbytes=new Uint8Array(b);return 'ok';})" >/dev/null
sleep 3
MB=$(walkrow | rg -i '^(TextButton)\|(Mods|模组)\|' | head -1); C=$(rowxy "$MB"); rclick ${C% *} ${C#* }; sleep 1.6
IB=$(walkrow | rg -i '^(TextButton)\|(Import Mod|导入模组)\|' | head -1)
if [ -n "$IB" ]; then C=$(rowxy "$IB"); rclick ${C% *} ${C#* }; sleep 1.2; fi
FB=$(walkrow | rg -i '^(TextButton)\|(Import File|导入文件)\|' | head -1)
if [ -n "$FB" ]; then C=$(rowxy "$FB"); rclick ${C% *} ${C#* }; sleep 3; fi
log "injected: $(pj2 "String(window.__modinjected)")"
shot W21-V4-i9e-01-imported
# the dialog prompts reload; click any Reload/OK confirm, else Back then reload
RB=$(walkrow | rg -i '^(TextButton)\|(Reload Now|重新加载|OK|确定)\|' | head -1)
if [ -n "$RB" ]; then C=$(rowxy "$RB"); rclick ${C% *} ${C#* }; log "clicked reload-confirm"; sleep 5; fi
# wait for boot to complete (poll up to 40s)
for i in $(seq 1 16); do sleep 2.5; S=$(st 2>/dev/null); [ "$S" = '"MENU"' ] && break; done
log "post-reload: $S"
# if not reloaded yet (still same page), do explicit reload
if [ "$(pj2 "String(window.__modinjected)")" = "true" ]; then
  $A open "http://localhost:3000/" >/dev/null 2>&1
  for i in $(seq 1 16); do sleep 2.5; S=$(st 2>/dev/null); [ "$S" = '"MENU"' ] && break; done
  log "explicit-reload: $S"
fi
ML=$($A console 2>/dev/null | grep -iE "\[mods\] loaded" | tail -1)
log "mods: $ML"
PROBE=$(pj2 "(() => { try { const c=window.__game.content; const b=c.byType(1).filter(x=>String(x.name).includes('erekir-junction')); return b.length? 'MOD-BLOCKS: '+b.map(x=>x.name).join(',') : 'NONE total='+c.byType(1).length; } catch(e) { return 'ERR '+e.message; } })()")
log "content: $PROBE"
# enter game
$A eval "(() => { const g=window.__game; g.UI.custom.show(); const m=(g.maps.all||[]).find(x=>/zero/i.test(x.name())) || (g.maps.all||[])[0]; g.UI.custom.showMap(m); return 'ok'; })()" >/dev/null 2>&1
sleep 2
SB=$(walkrow | rg -i '^(TextButton|CheckBox)\|(Sandbox)\|' | head -1); C=$(rowxy "$SB"); rclick ${C% *} ${C#* }; sleep 1
PL=$(walkrow | rg -i '^(TextButton)\|(Play)\|' | tail -1); C2=$(rowxy "$PL"); rclick ${C2% *} ${C2#* }
for i in $(seq 1 14); do sleep 2.5; S=$(st 2>/dev/null); [ "$S" = '"PLAY"' ] && break; done
log "ingame: $S"
PLACE=$(pj2 "(() => { try { const g=window.__game; const blk=g.content.byType(1).find(x=>String(x.name).includes('erekir-junction')); if(!blk) return 'NO-BLOCK'; const w=g.world; const cx=w.width()>>1, cy=w.height()>>1; let t=null; for(let r=0;r<25&&!t;r++){ for(let dx=-r;dx<=r&&!t;dx++) for(let dy=-r;dy<=r&&!t;dy++){ const c=w.tile(cx+dx,cy+dy); if(c&&!c.block()) t=c; } } if(!t) return 'NO-TILE'; t.setBlock(blk, g.state.rules.defaultTeam, 0); g.renderer.camera.position.set(t.x*8,t.y*8,0); g.renderer.camera.zoom=2.5; return 'PLACED '+t.x+','+t.y+' -> '+(t.build?t.build.block.name:'?')+' ['+(blk.localizedName||'?')+']'; } catch(e) { return 'ERR '+e.message; } })()")
log "place: $PLACE"
sleep 1.5
shot W21-V4-i9e-02-placed
$A console 2>/dev/null | grep -iE "error|uncaught" | head -3
log "I9E-DONE"
