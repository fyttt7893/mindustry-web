#!/bin/bash
# W19-I1 final #6 verification (H1 h1i.sh plan, GZ API-launch variant proven in
# h1b-h1f: no 3D planet render, memory-safe). Calibrated VALID-TILE build chain
# while mining: queue -> construct site -> conveyor done -> mining resumed.
export AGENT_BROWSER_EXECUTABLE_PATH=/home/z/.hbw/hbw-main
A="agent-browser --session W19-I1"
R=/home/z/my-project/agent-ctx
shot() { $A screenshot "$R/W19-I1-$1.png" >/dev/null 2>&1; }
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
  c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true}));
  return 1; })()" >/dev/null 2>&1
  sleep 0.15
  release $1 $2
  sleep 0.7; }
cleanup() { $A close >/dev/null 2>&1; }
trap cleanup EXIT

echo "[1] boot (800x450)"
$A set viewport 800 450 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 60); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && [ "$S" != '"PLAY"' ] && { shot 01-boot-fail; echo BOOT-FAIL; exit 2; }

echo "[2] launch GZ (planet API, no 3D render) + unit"
probe '(() => { const g=window.__game; const d=g.UI.campaign;
  const gz=(d.planet.sectors||[]).find(s=>s.preset && s.preset.name==="groundZero");
  if(!gz) return "NO-GZ";
  d.selectSector(gz); d.playSelected(); return "LAUNCHING"; })()' >/dev/null
S=none
for i in $(seq 1 30); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"PLAY"' ] && { shot 02-launch-fail; echo LAUNCH-FAIL; exit 3; }
U=w
for i in $(seq 1 30); do sleep 1.5; U=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit();
  return u && !g.control.input.locked() ? "READY" : "w"; })()'); [ "$U" = '"READY"' ] && break; done
echo "  unit=$U"

echo "[3] geometry + calibration (mouseWorldAt round-trip)"
probe '(() => { const g=window.__game; g.state.rules.infiniteResources=true;
  const conv=g.content.getByName(1,"conveyor");
  try { g.research.unlockContent(conv); } catch(e) {}
  return "ok"; })()' >/dev/null
moveto 300 200
P2=$(probe '(() => { try{ const g=window.__game; const w=g.world; const s=g.scene; const i=g.control.input;
  const u=g.control.playerUnit(); if(!u) return "NO-UNIT";
  const conv=g.content.getByName(1,"conveyor");
  const c=document.querySelector("canvas"); const rct=c.getBoundingClientRect();
  const scr=(tx,ty)=>{ const v=g.renderer.worldToScreen((tx+0.5)*8,(ty+0.5)*8);
    return [Math.round(v.x*rct.width/c.width), Math.round(v.y*rct.height/c.height)]; };
  const tileAt=(px,py)=>{ const m=i.mouseWorldAt(px,py); return [Math.round(m.x/8), Math.round(m.y/8)]; };
  const calib=(tx,ty)=>{ const base=scr(tx,ty);
    for(const dx of [0,-8,8,-16,16,-24,24,-32,32]) for(const dy of [0,-8,8,-16,16,-24,24,-32,32]){
      const p=[base[0]+dx, base[1]+dy]; if(p[0]<5||p[1]<5||p[0]>rct.width-5||p[1]>rct.height-5) continue;
      const t=tileAt(p[0],p[1]); if(t[0]===tx&&t[1]===ty) return p;
    } return null; };
  const uiAt=(p)=>{ const el=s.hit(p[0], p[1], true); return el ? ((el.constructor&&el.constructor.name)||"?") : null; };
  const ux=Math.round(u.x/8), uy=Math.round(u.y/8);
  const ores=[];
  for(let rad=1; rad<14 && ores.length<3; rad++){
    for(let dx=-rad; dx<=rad; dx++) for(let dy=-rad; dy<=rad; dy++){
      const t=w.tile(ux+dx,uy+dy);
      if(t && t.overlay && t.overlay.itemDrop && u.validMine(t)){
        const p=calib(ux+dx,uy+dy);
        if(p && uiAt(p)==null && !(ores.some(o=>o.x===ux+dx&&o.y===uy+dy))) ores.push({x:ux+dx,y:uy+dy,pt:p});
        if(ores.length>=3) break;
      }
    }
  }
  let spot=null, spotPt=null;
  for(let rad=1; rad<10 && !spot; rad++){
    for(let dx=-rad; dx<=rad; dx++) for(let dy=-rad; dy<=rad; dy++){
      const x=ux+dx, y=uy+dy;
      if(ores.some(o=>o.x===x&&o.y===y)) continue;
      if(Math.abs(dx)+Math.abs(dy)<2) continue;
      if(!i.validPlace(x,y,conv,0,null,true)) continue;
      const p=calib(x,y); if(!p) continue;
      if(p[0]<10||p[0]>rct.width-10||p[1]<10||p[1]>rct.height-10) continue;
      if(uiAt(p)!=null) continue;
      const tt=w.tile(x,y);
      spot={x,y, block:tt.block?tt.block.name:null, floor:tt.floor?tt.floor.name:null};
      spotPt=p; break;
    }
  }
  if(ores.length===0) return "NO-ORE";
  if(!spot) return "NO-SPOT";
  return JSON.stringify({spot, spotPt, ores, unit:[ux,uy]}); }
  catch(e){ return "ERR:"+String(e&&e.message||e); } })()')
echo "  geo=$P2"
SPX=$(jget "$P2" "d['spotPt'][0]"); SPY=$(jget "$P2" "d['spotPt'][1]")
SPOT=$(jget "$P2" "'(%s,%s) blk=%s flr=%s' % (d['spot']['x'],d['spot']['y'],d['spot']['block'],d['spot']['floor'])")
echo "  spot=$SPOT click@($SPX,$SPY)"
if [ -z "$SPX" ]; then shot 03-geo-fail; echo GEO-FAIL; exit 4; fi

echo "[3a] tap ore (calibrated, up to 3 candidates) -> mine"
MINED=0
for oi in 0 1 2; do
  OX=$(jget "$P2" "d['ores'][$oi]['pt'][0]"); OY=$(jget "$P2" "d['ores'][$oi]['pt'][1]")
  OT=$(jget "$P2" "'(%s,%s)' % (d['ores'][$oi]['x'],d['ores'][$oi]['y'])")
  [ -z "$OX" ] && break
  echo "  try ore#$oi tile=$OT tap@($OX,$OY)"
  tapxy $OX $OY
  M1=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit();
    return JSON.stringify({mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null}); })()')
  echo "  after-tap=$M1"
  MT=$(jget "$M1" "d['mining']")
  [ "$MT" = "True" ] && { MINED=1; break; }
done
echo "  mined=$MINED"
shot 04-mining
[ "$MINED" = "1" ] || { echo MINE-FAIL; exit 5; }

echo "[3b] pick conveyor via REAL menu buttons"
CX2=$(probe '(() => { const g=window.__game; const s=g.scene;
  const cat=s.find("category-distribution"); if(!cat) return "null";
  const p={x:cat.width/2,y:cat.height/2}; cat.localToStageCoordinates(p);
  return JSON.stringify([Math.round(p.x),Math.round(p.y)]); })()')
CX=$(jget "$CX2" "d[0]"); CY=$(jget "$CX2" "d[1]")
if [ -n "$CX" ]; then
  clickxy $CX $CY
  BX2=$(probe '(() => { const g=window.__game; const s=g.scene;
    const b=s.find("block-conveyor"); if(!b) return "null";
    const p={x:b.width/2,y:b.height/2}; b.localToStageCoordinates(p);
    return JSON.stringify([Math.round(p.x),Math.round(p.y)]); })()')
  BX=$(jget "$BX2" "d[0]"); BY=$(jget "$BX2" "d[1]")
  if [ -n "$BX" ]; then clickxy $BX $BY
  else probe '(() => { const g=window.__game; g.control.pickBlock(g.content.getByName(1,"conveyor")); return "ok"; })()' >/dev/null; fi
else
  probe '(() => { const g=window.__game; g.control.pickBlock(g.content.getByName(1,"conveyor")); return "ok"; })()' >/dev/null
fi
PK=$(probe '(() => { const g=window.__game;
  return JSON.stringify({placing:g.control.isPlacing(), block:g.control.selectedBlock()?g.control.selectedBlock().name:null}); })()')
echo "  after-menu=$PK"

echo "[3c] WHILE MINING: frame-separated press at calibrated valid spot"
moveto $SPX $SPY
PRE=$(probe '(() => { const g=window.__game; const s=g.scene; const u=g.control.playerUnit(); const i=g.control.input;
  const m=i.mouseWorld(); const ct=[Math.round(m.x/8),Math.round(m.y/8)];
  return JSON.stringify({cursorTile:ct, uiHit:s.hit($SPX,$SPY,true)?true:false,
    mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null}); })()')
echo "  pre-press=$PRE (cursorTile==spot, mining true)"
press $SPX $SPY
sleep 0.4
DUR=$(probe '(() => { const g=window.__game; const i=g.control.input;
  return JSON.stringify({mode:i.mode, selectX:i.selectX, selectY:i.selectY,
    linePlans:i.linePlans.length, plan0:i.linePlans[0]?[i.linePlans[0].x,i.linePlans[0].y]:null}); })()')
echo "  during-hold=$DUR (mode=1 placing, select==spot)"
release $SPX $SPY
sleep 1.0
B1=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input; const w=g.world;
  const i0=i.plans[0]; const tb=i0?w.tile(i0.x,i0.y).block:null; const sb=tb?tb.name:null;
  return JSON.stringify({plans:i.plans.length, plan0:i0?[i0.x,i0.y]:null, siteBlock:sb,
    mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null, actively:u?u.activelyBuilding():null}); })()')
echo "  after-release=$B1 (plans>=1 = queued WHILE mining)"
shot 05-build-queued-while-mining

echo "[3d] build progress -> completion -> mining resumed"
SHOT4=0
for k in $(seq 1 10); do
  sleep 2
  B2=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input; const w=g.world;
    const i0=i.plans[0]; const site=i.activeSite; const tb=i0?w.tile(i0.x,i0.y).block:((site&&site.tile)?site.tile.block:null);
    return JSON.stringify({plans:i.plans.length, plan0:i0?[i0.x,i0.y]:null,
      siteBlock:tb?tb.name:null, progress:site?Number(site.progressv.toFixed(2)):null,
      mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null, actively:u?u.activelyBuilding():null}); })()')
  echo "  t+$((k*2))s=$B2"
  SB=$(jget "$B2" "d['siteBlock']")
  if [ "$SB" = "build1" ] || [ "$SB" = "build2" ] || [ "$SB" = "build3" ] || [ "$SB" = "build4" ]; then
    [ "$SHOT4" = "0" ] && { shot 06-build-site-progress; SHOT4=1; }
  fi
  [ "$SB" = "conveyor" ] && break
done
shot 07-build-done-mining-resumed
SXX=$(jget "$P2" "d['spot']['x']"); SYY=$(jget "$P2" "d['spot']['y']")
B3=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input; const w=g.world;
  const tb=w.tile('"$SXX"','"$SYY"').block;
  return JSON.stringify({plans:i.plans.length, spotBlock:tb?tb.name:null,
    mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null}); })()')
echo "  final=$B3 (spotBlock conveyor, plans 0, mining true = RESUMED)"

echo "[4] final"
ERR2=$($A errors 2>/dev/null | head -8)
echo "  errors=[${ERR2:-none}]"
echo DONE-I1
