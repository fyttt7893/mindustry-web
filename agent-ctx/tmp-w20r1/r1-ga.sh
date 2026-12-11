#!/bin/bash
# W20-GA live repro: mining/build mutual exclusion — fixed launch path.
# r1c.sh failed live: map-play dialog Play button was OFF-SCREEN at 800x450
# (y=493 > 450) and its Play search matched the hidden main-menu "Play"
# button first (tree-walk order) -> launch-fail for all 6 maps.
# GA fix: reuse the already-attached W20R-R1c browser session, launch maps
# PROGRAMMATICALLY: UI.custom.showMap(map) + traverse scene for the
# MapPlayDialogImpl's Play TextButton + Element.fire() (widgets.ts L652-663
# programmatic click idiom). Viewport stays 1280x800 (better geometry).
# Scenario matrix unchanged from r1c.sh: a -> a2 -> b -> g -> f -> d -> c -> e.
A="agent-browser --session W20R-R1c"
R=/home/z/my-project/agent-ctx
shot() { $A screenshot "$R/W20R-GA-r1-$1.png" >/dev/null 2>&1; }
probe() { $A eval "$1" 2>/dev/null | rg '.' | tail -1; }
jget() { echo "$1" | python3 -c "import json,sys
s=sys.stdin.read().strip()
try:
  d=json.loads(json.loads(s))
except Exception:
  try: d=json.loads(s)
  except Exception: d=None
print($2 if d else '')"; }
state() { $A eval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : 'none'" 2>/dev/null | rg '.' | tail -1; }
moveto() { $A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1; sleep 0.35; }
press() { $A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1; }
release() { $A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1; }
clickxy() { moveto $1 $2; press $1 $2; sleep 0.15; release $1 $2; sleep 0.7; }
tapxy() { $A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true}));
  c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1
  sleep 0.18; release $1 $2; sleep 0.8; }
keydown() { $A eval "(() => { window.dispatchEvent(new KeyboardEvent('keydown',{code:'$1',key:'$2',bubbles:true,cancelable:true})); return 1; })()" >/dev/null 2>&1; }
keyup()   { $A eval "(() => { window.dispatchEvent(new KeyboardEvent('keyup',{code:'$1',key:'$2',bubbles:true,cancelable:true})); return 1; })()" >/dev/null 2>&1; }
keytap()  { keydown "$1" "$2"; sleep 0.15; keyup "$1" "$2"; sleep 0.45; }
zoomout() { for k in 1 2 3 4 5 6; do $A mouse wheel -240 >/dev/null 2>&1; sleep 0.25; done; }

SNAP() { probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input; if(!u) return JSON.stringify({err:"NO-UNIT"}); const core=u.team.data().core(); const p0=i.plans[0]||null; const site=i.activeSite; const tAt=(x,y)=>{ const t=g.world.tile(x,y); return t?{blk:t.block?t.block.name:null,ovl:t.overlay?t.overlay.name:null}:null; }; const cop=(core&&core.items)?core.items.get(g.content.getByName(0,"copper")):null; const tr=(window.__minetrace||[]); const lastRow=tr.length?tr[tr.length-1]:null; const rowsMining=tr.filter(r=>r.mt).length; return JSON.stringify({ts:Date.now(),unit:{x:Math.round(u.x),y:Math.round(u.y),type:u.type?u.type.name:null,buildRange:u.type?u.type.buildRange:null,mineRange:u.type?u.type.mineRange:null,mineTile:u.mineTile?[u.mineTile.x,u.mineTile.y]:null,mineTimer:Math.round(u.mineTimer*10)/10,mining:u.mining(),activelyBuilding:u.activelyBuilding(),updateBuilding:u.updateBuilding,isPlayer:u.isPlayer(),playerOk:u.player!=null,varsPlayerUnitMatch:(g.control.player&&g.control.player.unit)?(g.control.player.unit===u):null},trace:{rows:tr.length,rowsWithMineTile:rowsMining,last:lastRow},input:{isBuilding:i.isBuilding,isPlacing:i.isPlacing(),block:i.block?i.block.name:null,mode:i.mode,plans:i.plans.length,plan0:p0?{x:p0.x,y:p0.y,progress:Math.round(p0.progress*100)/100}:null,plan0Tile:p0?tAt(p0.x,p0.y):null,activeSite:site?{x:Math.round(site.x/8),y:Math.round(site.y/8),progress:Math.round(site.progressv*100)/100,builders:site.builders?site.builders.length:null}:null,playerActivelyBuilding:i.playerActivelyBuilding()},coreCopper:cop}); })()'; }

echo "[1] boot (fresh load; viewport 1280x800)"
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 60); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && [ "$S" != '"PLAY"' ] && { shot 01-boot-fail; echo BOOT-FAIL; exit 2; }

echo "[2] programmatic launch per candidate map (showMap + Play fire)"
GOTMAP=0
for MAPNAME in "Islands" "Glacier" "Veins" "Wasteland" "Fork" "Maze" "Mud Flats" "Passage" "Triad" "Shattered" "Tendrils" "Fortress" "Domain" "Debris Field" "Ancient Caldera" "Labyrinth" "Archipelago"; do
  R1=$(probe "(() => { const g=window.__game; const m=g.maps.byName('$MAPNAME'); if(!m) return 'NO-MAP';
    try{ g.UI.custom.hide(); }catch(e){}
    try{ g.UI.custom.show(); }catch(e){}
    try{ g.UI.custom.showMap(m); }catch(e){ return 'ERR:'+String(e&&e.message||e); }
    return 'ok'; })()")
  echo "  showMap[$MAPNAME]=$R1"
  [ "$R1" != '"ok"' ] && continue
  sleep 1.3
  MODE=$(probe '(() => { const g=window.__game; const s=g.scene; let d=null;
    const walk=(el)=>{ if(d||!el) return; if(el.constructor&&el.constructor.name==="MapPlayDialogImpl"){d=el;return;} for(const c of (el.children||[])) walk(c); };
    walk(s.root); if(!d) return "NO-DIALOG";
    const before=Number(d.selectedGamemode);
    if(before!==0){ let btn=null;
      const walk2=(el)=>{ if(btn||!el) return; if(el.constructor&&el.constructor.name==="TextButton"){ const t=typeof el.getText==="function"?String(el.getText()):""; if(t==="Survival"){ btn=el; } } for(const c of (el.children||[])) walk2(c); };
      walk2(d);
      if(btn && !(btn.isDisabled&&btn.isDisabled())){ btn.fire(); } }
    const after=Number(d.selectedGamemode);
    return JSON.stringify({before,after,needSurvival:0}); })()')
  echo "  mode[$MAPNAME]=$MODE (0=survival 1=sandbox)"
  FIRE=$(probe '(() => { const g=window.__game; const s=g.scene; let hit=null;
    const walk=(el)=>{ if(!el||hit) return;
      if(el.constructor&&el.constructor.name==="TextButton"){
        const t=typeof el.getText==="function"?String(el.getText()):"";
        if(t==="Play"){ let p=el.parent, ok=false, d=0;
          while(p&&d<12){ if(p.constructor&&p.constructor.name==="MapPlayDialogImpl"){ok=true;break;} p=p.parent; d++; }
          if(ok) hit=el; } }
      for(const c of (el.children||[])) walk(c); };
    walk(s.root);
    if(!hit) return "NO-BTN";
    if(hit.isDisabled&&hit.isDisabled()) return "DISABLED";
    hit.fire(); return "FIRED"; })()')
  echo "  firePlay=$FIRE"
  [ "$FIRE" != '"FIRED"' ] && { probe '(() => { try{ window.__game.UI.custom.hide(); }catch(e){} return 1; })()' >/dev/null 2>&1; continue; }
  S=none
  for i in $(seq 1 20); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
  if [ "$S" != '"PLAY"' ]; then echo "  launch-fail($MAPNAME)"; continue; fi
  RULES=$(probe '(() => { const g=window.__game; const r=g.state.rules; return JSON.stringify({inf:!!r.infiniteResources, waves:!!r.waves}); })()')
  INF=$(jget "$RULES" "d['inf']")
  echo "  rules[$MAPNAME]=$RULES"
  if [ "$INF" != "False" ]; then echo "  [$MAPNAME] sandbox/instant-build -> unusable for exclusion test -> next map"; probe '(() => { window.__game.logic.reset(); window.__game.UI.showMenu(); return 1; })()' >/dev/null 2>&1; sleep 1.5; continue; fi
  U=w
  for i in $(seq 1 26); do sleep 1.5; U=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); return u && !g.control.input.locked() ? "READY" : "w"; })()'); [ "$U" = '"READY"' ] && break; done
  echo "  [$MAPNAME] unit=$U"
  [ "$U" != '"READY"' ] && { echo "  unit-not-ready -> next map"; probe '(() => { window.__game.logic.reset(); window.__game.UI.showMenu(); return 1; })()' >/dev/null 2>&1; sleep 1.5; continue; }
  OREJSON=$(probe '(() => { const g=window.__game; const w=g.world; const u=g.control.playerUnit();
    if(!u) return "NO-UNIT";
    const ux=Math.round(u.x/8), uy=Math.round(u.y/8);
    let best=null, bestd=1e9;
    for(let dx=-14;dx<=14;dx++)for(let dy=-14;dy<=14;dy++){
      const t=w.tile(ux+dx,uy+dy);
      if(!t||!t.overlay||!t.overlay.itemDrop) continue;
      if(!u.validMine(t)) continue;
      const d=dx*dx+dy*dy; if(d<bestd){bestd=d;best={x:ux+dx,y:uy+dy,d:Math.round(Math.sqrt(d)*10)/10,name:t.overlay.itemDrop.name};}
    }
    return best?JSON.stringify(best):"NO-ORE"; })()')
  echo "  [$MAPNAME] ore=$OREJSON"
  if [ "$OREJSON" = '"NO-ORE"' ] || [ "$OREJSON" = "NO-ORE" ] || [ -z "$OREJSON" ] || [ "$OREJSON" = '""' ]; then
    echo "  [$MAPNAME] no minable ore near spawn -> next map"
    probe '(() => { window.__game.logic.reset(); window.__game.UI.showMenu(); return 1; })()' >/dev/null 2>&1; sleep 1.5
    continue
  fi
  GOTMAP=1; MAPUSED=$MAPNAME; break
done
[ "$GOTMAP" = "1" ] || { echo NO-USABLE-MAP; exit 3; }
echo "  map=$MAPUSED"
shot 02-ingame

echo "[4] geometry + calibration (mouseWorldAt round-trip) + BLK choice"
probe '(() => { const g=window.__game; const wall=g.content.getByName(1,"copper-wall");
  const conv=g.content.getByName(1,"conveyor");
  try { g.research.unlockContent(wall); g.research.unlockContent(conv); } catch(e) {}
  return "ok"; })()' >/dev/null
moveto 640 400
GEO=$(probe '(() => { try{ const g=window.__game; const w=g.world; const s=g.scene; const i=g.control.input;
  const u=g.control.playerUnit(); if(!u) return "NO-UNIT";
  const wall=g.content.getByName(1,"copper-wall"); const conv=g.content.getByName(1,"conveyor");
  const blk=(wall&&wall.buildTime>=2)?wall:conv;
  const c=document.querySelector("canvas"); const rct=c.getBoundingClientRect();
  const scr=(tx,ty)=>{ const v=g.renderer.worldToScreen((tx+0.5)*8,(ty+0.5)*8);
    return [Math.round(v.x*rct.width/c.width), Math.round(v.y*rct.height/c.height)]; };
  const tileAt=(px,py)=>{ const m=i.mouseWorldAt(px,py); return [Math.round(m.x/8), Math.round(m.y/8)]; };
  const calib=(tx,ty)=>{ const base=scr(tx,ty);
    for(const dx of [0,-8,8,-16,16,-24,24,-32,32,-48,48]) for(const dy of [0,-8,8,-16,16,-24,24,-32,32,-48,48]){
      const p=[base[0]+dx, base[1]+dy]; if(p[0]<5||p[1]<5||p[0]>rct.width-5||p[1]>rct.height-5) continue;
      const t=tileAt(p[0],p[1]); if(t[0]===tx&&t[1]===ty) return p;
    } return null; };
  const uiAt=(p)=>{ const el=s.hit(p[0], p[1], true); return el ? ((el.constructor&&el.constructor.name)||"?") : null; };
  const ux=Math.round(u.x/8), uy=Math.round(u.y/8);
  const brT=u.type.buildRange/8;
  const ores=[];
  for(let rad=1; rad<10 && ores.length<2; rad++){
    for(let dx=-rad; dx<=rad; dx++) for(let dy=-rad; dy<=rad; dy++){
      const t=w.tile(ux+dx,uy+dy);
      if(t && t.overlay && t.overlay.itemDrop && u.validMine(t)){
        const p=calib(ux+dx,uy+dy);
        if(p && uiAt(p)==null && !ores.some(o=>o.x===ux+dx&&o.y===uy+dy)) ores.push({x:ux+dx,y:uy+dy,pt:p});
      }
    }
  }
  if(ores.length===0) return "NO-ORE-IN-RANGE";
  let near=null;
  for(let rad=3; rad<=Math.floor(brT-3) && !near; rad++){
    for(let dx=-rad; dx<=rad; dx++) for(let dy=-rad; dy<=rad; dy++){
      if(Math.max(Math.abs(dx),Math.abs(dy))!==rad) continue;
      const x=ux+dx, y=uy+dy;
      if(ores.some(o=>o.x===x&&o.y===y)) continue;
      if(!i.validPlace(x,y,blk,0,null,true)) continue;
      const p=calib(x,y); if(!p) continue;
      if(p[0]<10||p[0]>rct.width-10||p[1]<10||p[1]>rct.height-10) continue;
      if(uiAt(p)!=null) continue;
      near={x,y,pt:p,d:Math.round(Math.hypot(dx,dy)*10)/10};
    }
  }
  let far=null;
  for(let rad=Math.ceil(brT+4); rad<=Math.ceil(brT+40) && !far; rad++){
    for(let dx=-rad; dx<=rad; dx++) for(let dy=-rad; dy<=rad; dy++){
      if(Math.max(Math.abs(dx),Math.abs(dy))!==rad) continue;
      const x=ux+dx, y=uy+dy;
      if(ores.some(o=>o.x===x&&o.y===y)) continue;
      if(near&&near.x===x&&near.y===y) continue;
      if(!i.validPlace(x,y,blk,0,null,true)) continue;
      const p=calib(x,y); if(!p) continue;
      if(p[0]<10||p[0]>rct.width-10||p[1]<10||p[1]>rct.height-10) continue;
      if(uiAt(p)!=null) continue;
      far={x,y,pt:p,d:Math.round(Math.hypot(dx,dy)*10)/10};
    }
  }
  return JSON.stringify({blkName:blk.name, blkBuildTime:blk.buildTime, ores, near, far, unit:[ux,uy], brT, mrT:u.type.mineRange/8});
  }catch(e){ return "ERR:"+String(e&&e.message||e); } })()')
echo "  geo=$GEO"
OXP=$(jget "$GEO" "d['ores'][0]['pt'][0]"); OYP=$(jget "$GEO" "d['ores'][0]['pt'][1]")
OXT=$(jget "$GEO" "d['ores'][0]['x']"); OYT=$(jget "$GEO" "d['ores'][0]['y']")
NPX=$(jget "$GEO" "d['near']['pt'][0]"); NPY=$(jget "$GEO" "d['near']['pt'][1]")
NXT=$(jget "$GEO" "d['near']['x']"); NYT=$(jget "$GEO" "d['near']['y']")
FPX=$(jget "$GEO" "d['far']['pt'][0]"); FPY=$(jget "$GEO" "d['far']['pt'][1]")
BLK=$(jget "$GEO" "d['blkName']")
if [ -z "$OXP" ] || [ -z "$NPX" ] || [ -z "$BLK" ]; then echo GEO-FAIL; shot 03-geo-fail; exit 4; fi
if [ -z "$FPX" ]; then
  echo "  no far spot in view -> zoom out and FULL re-probe (GA fix: stale coords after zoom made taps land on the core)"
  zoomout
  moveto 640 400
  GEO=$(probe '(() => { try{ const g=window.__game; const w=g.world; const s=g.scene; const i=g.control.input;
    const u=g.control.playerUnit(); if(!u) return "NO-UNIT";
    const wall=g.content.getByName(1,"copper-wall"); const conv=g.content.getByName(1,"conveyor");
    const blk=(wall&&wall.buildTime>=2)?wall:conv;
    const c=document.querySelector("canvas"); const rct=c.getBoundingClientRect();
    const scr=(tx,ty)=>{ const v=g.renderer.worldToScreen((tx+0.5)*8,(ty+0.5)*8);
      return [Math.round(v.x*rct.width/c.width), Math.round(v.y*rct.height/c.height)]; };
    const tileAt=(px,py)=>{ const m=i.mouseWorldAt(px,py); return [Math.round(m.x/8), Math.round(m.y/8)]; };
    const calib=(tx,ty)=>{ const base=scr(tx,ty);
      for(const dx of [0,-8,8,-16,16,-24,24,-32,32,-48,48,-64,64,-96,96]) for(const dy of [0,-8,8,-16,16,-24,24,-32,32,-48,48,-64,64,-96,96]){
        const p=[base[0]+dx, base[1]+dy]; if(p[0]<5||p[1]<5||p[0]>rct.width-5||p[1]>rct.height-5) continue;
        const t=tileAt(p[0],p[1]); if(t[0]===tx&&t[1]===ty) return p;
      } return null; };
    const uiAt=(p)=>{ const el=s.hit(p[0], p[1], true); return el ? ((el.constructor&&el.constructor.name)||"?") : null; };
    const ux=Math.round(u.x/8), uy=Math.round(u.y/8);
    const brT=u.type.buildRange/8;
    const ores=[];
    for(let rad=1; rad<10 && ores.length<2; rad++){
      for(let dx=-rad; dx<=rad; dx++) for(let dy=-rad; dy<=rad; dy++){
        const t=w.tile(ux+dx,uy+dy);
        if(t && t.overlay && t.overlay.itemDrop && u.validMine(t)){
          const p=calib(ux+dx,uy+dy);
          if(p && uiAt(p)==null && !ores.some(o=>o.x===ux+dx&&o.y===uy+dy)) ores.push({x:ux+dx,y:uy+dy,pt:p});
        }
      }
    }
    if(ores.length===0) return "NO-ORE-IN-RANGE";
    let near=null;
    for(let rad=3; rad<=Math.floor(brT-3) && !near; rad++){
      for(let dx=-rad; dx<=rad; dx++) for(let dy=-rad; dy<=rad; dy++){
        if(Math.max(Math.abs(dx),Math.abs(dy))!==rad) continue;
        const x=ux+dx, y=uy+dy;
        if(ores.some(o=>o.x===x&&o.y===y)) continue;
        if(!i.validPlace(x,y,blk,0,null,true)) continue;
        const p=calib(x,y); if(!p) continue;
        if(p[0]<10||p[0]>rct.width-10||p[1]<10||p[1]>rct.height-10) continue;
        if(uiAt(p)!=null) continue;
        near={x,y,pt:p,d:Math.round(Math.hypot(dx,dy)*10)/10};
      }
    }
    let far=null;
    for(let rad=Math.ceil(brT+4); rad<=Math.ceil(brT+50) && !far; rad++){
      for(let dx=-rad; dx<=rad; dx++) for(let dy=-rad; dy<=rad; dy++){
        if(Math.max(Math.abs(dx),Math.abs(dy))!==rad) continue;
        const x=ux+dx, y=uy+dy;
        if(ores.some(o=>o.x===x&&o.y===y)) continue;
        if(near&&near.x===x&&near.y===y) continue;
        if(!i.validPlace(x,y,blk,0,null,true)) continue;
        const p=calib(x,y); if(!p) continue;
        if(p[0]<10||p[0]>rct.width-10||p[1]<10||p[1]>rct.height-10) continue;
        if(uiAt(p)!=null) continue;
        far={x,y,pt:p,d:Math.round(Math.hypot(dx,dy)*10)/10};
      }
    }
    return JSON.stringify({blkName:blk.name, blkBuildTime:blk.buildTime, ores, near, far, unit:[ux,uy], brT, mrT:u.type.mineRange/8});
    }catch(e){ return "ERR:"+String(e&&e.message||e); } })()')
  echo "  geo-after-zoom=$GEO"
  OXP=$(jget "$GEO" "d['ores'][0]['pt'][0]"); OYP=$(jget "$GEO" "d['ores'][0]['pt'][1]")
  OXT=$(jget "$GEO" "d['ores'][0]['x']"); OYT=$(jget "$GEO" "d['ores'][0]['y']")
  NPX=$(jget "$GEO" "d['near']['pt'][0]"); NPY=$(jget "$GEO" "d['near']['pt'][1]")
  NXT=$(jget "$GEO" "d['near']['x']"); NYT=$(jget "$GEO" "d['near']['y']")
  FPX=$(jget "$GEO" "d['far']['pt'][0]"); FPY=$(jget "$GEO" "d['far']['pt'][1]")
  BLK=$(jget "$GEO" "d['blkName']")
  if [ -z "$OXP" ] || [ -z "$NPX" ] || [ -z "$BLK" ]; then echo GEO-FAIL-AFTER-ZOOM; shot 03-geo-fail; exit 4; fi
fi
echo "  BLK=$BLK ore=($OXT,$OYT)@($OXP,$OYP) near=($NXT,$NYT)@($NPX,$NPY) far@($FPX,$FPY)"

echo "=== S0 sanity: pixel->tile mapping check ==="
SAN=$(probe '(() => { const g=window.__game; const i=g.control.input; const w=g.world;
  const t=(px,py)=>{ const m=i.mouseWorldAt(px,py); return [Math.round(m.x/8),Math.round(m.y/8)]; };
  return JSON.stringify({ore:t('"$OXP"','"$OYP"'), wantOre:['"$OXT"','"$OYT"'], near:t('"$NPX"','"$NPY"'), wantNear:['"$NXT"','"$NYT"']}); })()')
echo "  sanity=$SAN"
case "$SAN" in *"$OXT,$OYT"*|*'["'"$OXT"'","'"$OYT"'"]'*) : ;; *) echo "SANITY-FAIL: ore px mismatch"; shot 03b-sanity-fail; exit 5;; esac

echo "=== S0 baseline (install minetrace first) ==="
probe '(() => { const g=window.__game; const u=g.control.playerUnit(); if(!u) return "NO-UNIT";
  if(window.__minetrace) return "already";
  const P=Object.getPrototypeOf(u); const om=P.updateMining; if(typeof om!=="function") return "NO-METHOD";
  window.__minetrace=[]; let n=0;
  P.updateMining=function(){ try{ const tr=window.__minetrace; if(tr){
      tr.push({n:n++, pl:this.isPlayer(), ref:(window.__game&&window.__game.control.playerUnit()===this),
        mt:this.mineTile!=null, min:this.mineTile!=null&&this.mining(), act:this.activelyBuilding(),
        tmr:Math.round(this.mineTimer)}); if(tr.length>4000) tr.splice(0,2000);} }catch(e){}
    return om.call(this); };
  return "patched:"+P.constructor.name; })()'
S0=$(SNAP); echo "  $S0"

echo "=== (a) empty-hand tap ore -> begin mining ==="
tapxy $OXP $OYP
SA1=$(SNAP); echo "  after-tap=$SA1"
shot 04-a-mining
sleep 1.5
SA2=$(SNAP); echo "  t+1.5s=$SA2 (timer+copper advancing expected)"

echo "=== (a2) select BLK via API, DO NOT place -> mining continues ==="
probe '(() => { const g=window.__game; g.control.pickBlock(g.content.getByName(1,"'"$BLK"'")); return "ok"; })()' >/dev/null
SA3=$(SNAP); echo "  holding-BLK=$SA3 (Java: mining STILL true — isPlacing!=activelyBuilding)"
shot 05-a2-block-selected-not-placed
sleep 1.5
SA4=$(SNAP); echo "  t+1.5s=$SA4 (timer+copper STILL advancing expected)"

echo "=== (b) hold BLK, tap NEAR spot (in buildRange) -> release -> plan queued: mining must suspend ==="
moveto $NPX $NPY
press $NPX $NPY
sleep 0.35
SBN1=$(probe '(() => { const g=window.__game; const i=g.control.input;
  return JSON.stringify({mode:i.mode, selectX:i.selectX, selectY:i.selectY,
    cursor:[i.cursorTileX(),i.cursorTileY()]}); })()')
echo "  during-hold=$SBN1 (mode=placing, select==near)"
release $NPX $NPY
sleep 1.2
SB1=$(SNAP); echo "  t+1.2s=$SB1 (mining=false, actively=true, timer FROZEN, copper FROZEN, site progressing)"
sleep 1.5
SB2=$(SNAP); echo "  t+2.7s=$SB2 (still frozen expected)"
shot 06-b-suspended

echo "=== (g) plans ACTIVE: deselect block, tap ORE -> guard must BLOCK begin-mine (Java DesktopInput L724) ==="
probe '(() => { const g=window.__game; g.control.pickBlock(null); return "ok"; })()' >/dev/null
tapxy $OXP $OYP
SG1=$(SNAP); echo "  tap-ore-while-building=$SG1 (mineTile MUST stay null; Java: L724 !activelyBuilding short-circuit)"
shot 07-g-guard-blocks-mine

echo "=== (f) E toggles isBuilding ==="
keytap KeyE e
SF1=$(SNAP); echo "  E-off=$SF1 (isBuilding=false: build frozen, mining RESUMED — Java BuilderComp L90)"
shot 08-f-e-off
sleep 1.5
SF2=$(SNAP); echo "  t+1.5s=$SF2 (timer+copper advancing, site progress FROZEN)"
keytap KeyE e
sleep 1.0
SF3=$(SNAP); echo "  E-on=$SF3 (isBuilding=true again: mining suspends again)"

echo "=== (d) wait for BLK done -> queue empty -> mining auto-resumes ==="
DONE=0
for k in $(seq 1 15); do
  sleep 2
  SD=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input;
    const t=g.world.tile('"$NXT"','"$NYT"'); return JSON.stringify({plans:i.plans.length,
      spotBlock:t&&t.block?t.block.name:null, mining:u.mining(), act:u.activelyBuilding()}); })()')
  echo "  t+$((k*2))s=$SD"
  SB=$(jget "$SD" "d['spotBlock']")
  if [ "$SB" = "$BLK" ]; then DONE=1; break; fi
done
SD2=$(SNAP); echo "  done=$SD2 (plans 0, mining true = RESUMED)"
shot 09-d-resumed
sleep 1.5
SD3=$(SNAP); echo "  t+1.5s=$SD3 (timer+copper advancing again expected)"

if [ -n "$FPX" ]; then
  echo "=== (c) far plan (out of buildRange) while mining: mining continues ==="
  PK=$(probe '(() => { const g=window.__game; return g.control.isPlacing()?"y":"n"; })()')
  if [ "$PK" != '"y"' ]; then
    probe '(() => { const g=window.__game; g.control.pickBlock(g.content.getByName(1,"'"$BLK"'")); return "ok"; })()' >/dev/null
  fi
  tapxy $FPX $FPY
  SC1=$(SNAP); echo "  after-far-place=$SC1 (plans>=1 out of range, mining STILL true, no activeSite)"
  sleep 1.5
  SC2=$(SNAP); echo "  t+1.5s=$SC2 (timer+copper advancing, build NOT progressing)"
  shot 10-c-far-plan
  keytap KeyQ q
  SC3=$(SNAP); echo "  after-Q=$SC3 (plans cleared, mining continues)"
else
  echo "=== (c) SKIPPED — no far spot (geo far empty)"
fi

echo "=== (e) holding BLK: tap the ORE tile -> placing branch, NOT the mining chain ==="
PK=$(probe '(() => { const g=window.__game; return g.control.isPlacing()?"y":"n"; })()')
if [ "$PK" != '"y"' ]; then
  probe '(() => { const g=window.__game; g.control.pickBlock(g.content.getByName(1,"'"$BLK"'")); return "ok"; })()' >/dev/null
fi
moveto $OXP $OYP
press $OXP $OYP
sleep 0.35
SE1=$(SNAP); echo "  during-hold=$SE1 (mode=placing, selectX/Y==ore, mineTile UNCHANGED, NO retarget/stop)"
shot 11-e-tap-ore-with-block
release $OXP $OYP
sleep 1.2
SE2=$(SNAP); echo "  after-release=$SE2 (plan queued at ore tile — b-style suspend)"

echo "[final] errors"
ERR2=$($A errors 2>/dev/null | head -8)
echo "  errors=[${ERR2:-none}]"
echo "=== [trace] last 12 updateMining rows for the PLAYER unit ==="
probe '(() => { const tr=(window.__minetrace||[]).filter(r=>r.mt||r.pl); return JSON.stringify(tr.slice(-12)); })()'
echo DONE-GA-R1-REPRO
