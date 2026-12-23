#!/bin/bash
# W21-V3 i9c: full chain in ONE session: import -> reload -> loaded -> game -> place
cd /home/z/my-project/agent-ctx/tmp-w21v4
source ./lib.sh
A="agent-browser --session W21-i9c"
shot() { $A screenshot "/home/z/my-project/agent-ctx/$1.png" >/dev/null 2>&1; log "shot $1"; }
pj2() { $A eval "$1" 2>/dev/null | python3 -c "
import json,sys
s=sys.stdin.read().strip()
try: d=json.loads(s); print(d if isinstance(d,str) else s)
except Exception: print(s)"; }

MOD="${1:-adamlolgaming-erekir-junctions}"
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
pj2 "fetch('http://localhost:3009/$MOD.zip').then(r=>r.arrayBuffer()).then(b=>{window.__modbytes=new Uint8Array(b);return 'ok';})" >/dev/null
sleep 3
MB=$(walkrow | rg -i '^(TextButton)\|(Mods|模组)\|' | head -1); C=$(rowxy "$MB"); rclick ${C% *} ${C#* }; sleep 1.6
IB=$(walkrow | rg -i '^(TextButton)\|(Import Mod|导入模组)\|' | head -1)
if [ -n "$IB" ]; then C=$(rowxy "$IB"); rclick ${C% *} ${C#* }; sleep 1.2; fi
FB=$(walkrow | rg -i '^(TextButton)\|(Import File|导入文件)\|' | head -1)
if [ -n "$FB" ]; then C=$(rowxy "$FB"); rclick ${C% *} ${C#* }; sleep 2.5; fi
log "injected: $(pj2 "String(window.__modinjected)")"
# close mods dialog (Back)
BB=$(walkrow | rg -i '^(TextButton)\|(Back|返回)\|' | head -1)
if [ -n "$BB" ]; then C=$(rowxy "$BB"); rclick ${C% *} ${C#* }; sleep 1; fi
# reload same page
$A open "http://localhost:3000/" >/dev/null 2>&1
sleep 26
log "reload boot: $(st)"
ML=$($A console 2>/dev/null | grep -iE "\[mods\] loaded" | head -2)
log "mods console: $ML"
shot W21-V4-i9-full-01-loaded
# enter game (same session)
$A eval "(() => { const g=window.__game; g.UI.custom.show(); const m=(g.maps.all||[]).find(x=>/zero/i.test(x.name())) || (g.maps.all||[])[0]; g.UI.custom.showMap(m); return 'ok'; })()" >/dev/null 2>&1
sleep 2
SB=$(walkrow | rg -i '^(TextButton|CheckBox)\|(Sandbox)\|' | head -1); C=$(rowxy "$SB"); rclick ${C% *} ${C#* }; sleep 1
PL=$(walkrow | rg -i '^(TextButton)\|(Play)\|' | tail -1); C2=$(rowxy "$PL"); rclick ${C2% *} ${C2#* }
for i in $(seq 1 16); do sleep 2.5; S=$(st 2>/dev/null); [ "$S" = '"PLAY"' ] && break; done
log "ingame: $S"
BLOCKS=$(pj2 "(() => { const b=(window.__game.content.blocks()).filter(x=>String(x.name).includes('erekir-junction')); return b.length? b.map(x=>x.name+'('+ (x.localizedName||'?')+')').join(', ') : 'NONE'; })()")
log "mod blocks in content: $BLOCKS"
PLACE=$(pj2 "(() => { const g=window.__game; const blk=g.content.byType(1).find(x=>String(x.name).includes("erekir-junction")); if(!blk) return 'NO-BLOCK'; const w=g.world; const cx=w.width()>>1, cy=w.height()>>1; let t=null; for(let r=0;r<20&&!t;r++){ for(let dx=-r;dx<=r&&!t;dx++) for(let dy=-r;dy<=r&&!t;dy++){ const c=w.tile(cx+dx,cy+dy); if(c&&!c.block()) t=c; } } if(!t) return 'NO-TILE'; t.setBlock(blk, g.state.rules.defaultTeam, 0); return 'placed tile='+t.x+','+t.y+' block='+(t.build?t.build.block.name:'?'); })()")
log "place: $PLACE"
sleep 1.2
# camera to placed tile
pj2 "(() => { const g=window.__game; const cx=g.world.width()>>1; return 'ok'; })()" >/dev/null
shot W21-V4-i9-full-02-ingame
log "I9C-DONE"
