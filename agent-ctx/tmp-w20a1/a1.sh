#!/bin/bash
# W20-A1 live repro: mine/build mutual exclusion (calibrated clicks + production telemetry)
export AGENT_BROWSER_EXECUTABLE_PATH=/home/z/.hbw/hbw-main
A="agent-browser --session W20-A1"
R=/home/z/my-project/agent-ctx
shot() { $A screenshot "$R/W20-A1-$1.png" >/dev/null 2>&1; }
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
clickxy() { moveto $1 $2; press $1 $2; sleep 0.2; release $1 $2; sleep 0.7; }

echo "[1] boot (800x450)"
$A set viewport 800 450 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 45); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && [ "$S" != '"PLAY"' ] && { shot 01-boot-fail; echo BOOT-FAIL; exit 2; }

echo "[2] launch GZ campaign + wait unit"
probe "(() => { const g=window.__game; const d=g.UI.campaign;
  const gz=(d.planet.sectors||[]).find(s=>s.preset && s.preset.name==='groundZero');
  if(!gz) return 'NO-GZ';
  d.selectSector(gz); d.playSelected(); return 'ok'; })()" >/dev/null
S=none
for i in $(seq 1 25); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
[ "$S" != '"PLAY"' ] && { shot 02-launch-fail; echo LAUNCH-FAIL; exit 3; }
for i in $(seq 1 30); do sleep 1.5; U=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit();
  return u && !g.control.input.locked() ? "READY" : "w"; })()'); [ "$U" = '"READY"' ] && break; done
echo "  state=$S unit=$U"

echo "[3] setup: infinite + unlock + pick ore/spot tiles + CALIBRATED screen coords"
probe '(() => { const g=window.__game; g.state.rules.infiniteResources=true;
  const conv=g.content.getByName(1,"conveyor");
  try { g.research.unlockContent(conv); } catch(e) {}
  return "ok"; })()' >/dev/null
moveto 400 225
GEO=$(probe '(() => { const g=window.__game; const w=g.world; const s=g.scene; const i=g.control.input;
  const u=g.control.playerUnit(); if(!u) return "NO-UNIT";
  const conv=g.content.getByName(1,"conveyor");
  const c=document.querySelector("canvas"); const rct=c.getBoundingClientRect();
  // calibrated screen pos: iterate mouseWorldAt round-trip until it lands on tile center
  const calib=(tx,ty)=>{ const v=g.renderer.worldToScreen((tx+0.5)*8,(ty+0.5)*8);
    let px=v.x*rct.width/c.width, py=v.y*rct.height/c.height;
    const scl=g.renderer.camera.width/rct.width;
    for(let k=0;k<8;k++){ const m=i.mouseWorldAt(px,py);
      const dx=(tx+0.5)*8-m.x, dy=(ty+0.5)*8-m.y;
      if(Math.abs(dx)<0.3&&Math.abs(dy)<0.3) break;
      px+=dx/scl; py+=dy/scl; }
    return [Math.round(Math.max(4,Math.min(rct.width-4,px))),Math.round(Math.max(4,Math.min(rct.height-4,py)))]; };
  const uiAt=(x,y)=>{ const el=s.hit(x,y,true); return el?((el.constructor&&el.constructor.name)||"?")+(el.name?("/"+el.name):""):null; };
  const ux=Math.round(u.x/8), uy=Math.round(u.y/8);
  let ore=null, spot=null, far=null;
  for(let rad=1; rad<16 && !(ore&&spot); rad++){
    for(let dx=-rad; dx<=rad; dx++) for(let dy=-rad; dy<=rad; dy++){
      const x=ux+dx, y=uy+dy; const t=w.tile(x,y); if(!t) continue;
      if(!ore && t.overlay && t.overlay.itemDrop && t.overlay.itemDrop.name==="copper" && u.validMine(t)) ore={x,y};
      if(!spot && ore && !(x===ore.x&&y===ore.y) && Math.abs(dx)+Math.abs(dy)>=3 && Math.abs(dx)+Math.abs(dy)<=6
        && i.validPlace(x,y,conv,0,null,true)) spot={x,y};
    }
  }
  if(!ore) return "NO-ORE"; if(!spot) return "NO-SPOT";
  const oreS=calib(ore.x,ore.y), spotS=calib(spot.x,spot.y);
  if(uiAt(spotS[0],spotS[1])) return "SPOT-UNDER-UI";
  return JSON.stringify({ore, spot, oreS, spotS, buildRange:u.type.buildRange, mineRange:u.type.mineRange,
    dstSpot:Math.hypot(u.x-(spot.x+0.5)*8,u.y-(spot.y+0.5)*8)}); })()')
echo "  geo=$GEO"
OREX=$(jget "$GEO" "d['oreS'][0]"); OREY=$(jget "$GEO" "d['oreS'][1]")
SPX=$(jget "$GEO" "d['spotS'][0]"); SPY=$(jget "$GEO" "d['spotS'][1]")
if [ -z "$SPX" ]; then shot 03-geo-fail; echo GEO-FAIL; $A close; exit 4; fi

echo "[4] tap ore -> start mining (verify + cursor check)"
clickxy $OREX $OREY
M1=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input;
  return JSON.stringify({mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null,
    cursor:[i.getMouseX?0:0,i.cursorTileX,i.cursorTileY]}); })()')
echo "  after-tap=$M1"
shot 04-mining-start

echo "[5] mining production baseline (3 samples, 1.2s apart)"
for n in 1 2 3; do
  sleep 1.2
  P=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit();
    let cu=0; for(const c of u.team.data().cores) cu+=c.items.get(1);
    return JSON.stringify({cu:cu, stack:u.item()?u.stack.amount:0, mineTimer:Math.round(u.mineTimer*10)/10, mining:u.mining()}); })()')
  echo "  t$n=$P"
done

echo "[6] pick conveyor + place plan WHILE mining"
probe '(() => { const g=window.__game; g.control.pickBlock(g.content.getByName(1,"conveyor")); return "ok"; })()' >/dev/null
sleep 0.5
clickxy $SPX $SPY
B1=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input; const w=g.world;
  const i0=i.plans[0]; const t=i0?w.tile(i0.x,i0.y):null; const sb=t?t.block():null;
  return JSON.stringify({placing:i.isPlacing(), plans:i.plans.length, plan0:i0?[i0.x,i0.y,i0.block?i0.block.name:null]:null,
    siteBlock:sb?sb.name:null, mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null,
    mining:u?u.mining():null, actively:u?u.activelyBuilding():null}); })()')
echo "  after-place=$B1"
shot 05-plan-placed-while-mining

echo "[7] mutual-exclusion telemetry (8 samples, 1.2s apart: production vs build progress)"
for n in 1 2 3 4 5 6 7 8; do
  sleep 1.2
  P=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input; const w=g.world;
    let cu=0; for(const c of u.team.data().cores) cu+=c.items.get(1);
    const i0=i.plans[0]; const t=i0?w.tile(i0.x,i0.y):null; const sb=t?t.block():null;
    return JSON.stringify({cu:cu, stack:u.item()?u.stack.amount:0, mining:u.mining(), actively:u.activelyBuilding(),
      plans:i.plans.length, site:sb?sb.name:null, prog:i0?Math.round(i0.progress*100)/100:null,
      siteProg:t&&t.build&&t.build.progressv!==undefined?Math.round(t.build.progressv*100)/100:null}); })()')
  echo "  s$n=$P"
done
shot 06-during-build

echo "[8] post-build resume check (6 samples)"
for n in 1 2 3; do
  sleep 1.5
  P=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input; const w=g.world;
    let cu=0; for(const c of u.team.data().cores) cu+=c.items.get(1);
    const i0=i.plans[0]; const t=i0?w.tile(i0.x,i0.y):null; const sb=t?t.block():null;
    return JSON.stringify({cu:cu, stack:u.item()?u.stack.amount:0, mining:u.mining(), actively:u.activelyBuilding(),
      plans:i.plans.length, site:sb?sb.name:null}); })()')
  echo "  r$n=$P"
done
shot 07-post-build

echo "[9] errors + close"
ERR=$($A errors 2>/dev/null | head -6)
echo "  errors=[${ERR:-none}]"
$A close >/dev/null 2>&1
echo DONE-W20A1
