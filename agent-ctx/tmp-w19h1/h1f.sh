#!/bin/bash
# W19-H1 round 6 (surgical): #6 with frame-separated move->press->release + blockPane hover/leave
export AGENT_BROWSER_EXECUTABLE_PATH=/home/z/.hbw/hbw-main
A="agent-browser --session W19-H1f"
R=/home/z/my-project/agent-ctx
shot() { $A screenshot "$R/W19-H1f-$1.png" >/dev/null 2>&1; }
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
  c.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1; sleep 0.3; }
press() { $A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1; }
release() { $A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1; }
clickxy() { moveto $1 $2; press $1 $2; sleep 0.15; release $1 $2; sleep 0.6; }

echo "[1] boot"
$A set viewport 800 450 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 45); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && [ "$S" != '"PLAY"' ] && { shot 01-boot-fail; echo BOOT-FAIL; exit 2; }

echo "[2] launch + unit"
probe "(() => { const g=window.__game; const d=g.UI.campaign;
  const gz=(d.planet.sectors||[]).find(s=>s.preset && s.preset.name==='groundZero');
  if(!gz) return 'NO-GZ';
  d.selectSector(gz); d.playSelected(); return 'ok'; })()" >/dev/null
for i in $(seq 1 20); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
[ "$S" != '"PLAY"' ] && { echo LAUNCH-FAIL; exit 3; }
for i in $(seq 1 30); do sleep 1.5; U=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit();
  return u && !g.control.input.locked() ? "READY" : "w"; })()'); [ "$U" = '"READY"' ] && break; done
echo "  state=$S unit=$U"

echo "[3] geometry"
probe '(() => { const g=window.__game; g.state.rules.infiniteResources=true;
  const conv=g.content.getByName(1,"conveyor");
  try { g.research.unlockContent(conv); } catch(e) {}
  return "ok"; })()' >/dev/null
moveto 300 200
P2=$(probe '(() => { const g=window.__game; const w=g.world; const s=g.scene;
  const u=g.control.playerUnit(); if(!u) return "NO-UNIT";
  const conv=g.content.getByName(1,"conveyor"); const i=g.control.input;
  const c=document.querySelector("canvas"); const rct=c.getBoundingClientRect();
  const scr=(tx,ty)=>{ const v=g.renderer.worldToScreen((tx+0.5)*8,(ty+0.5)*8);
    return [Math.round(v.x*rct.width/c.width), Math.round(v.y*rct.height/c.height)]; };
  const uiAt=(p)=>{ const el=s.hit(p[0], p[1], true); return el ? ((el.constructor&&el.constructor.name)||"?")+(el.name?("/"+el.name):"") : null; };
  const ux=Math.round(u.x/8), uy=Math.round(u.y/8);
  let ore=null, spot=null, oreScreen=null, spotScreen=null;
  for(let rad=1; rad<14 && !ore; rad++){
    for(let dx=-rad; dx<=rad; dx++) for(let dy=-rad; dy<=rad; dy++){
      const t=w.tile(ux+dx,uy+dy);
      if(t && t.overlay && t.overlay.itemDrop && t.overlay.itemDrop.name==="copper" && u.validMine(t)){ ore={x:ux+dx,y:uy+dy}; oreScreen=scr(ore.x,ore.y); break; }
    }
  }
  for(let rad=1; rad<8 && !spot; rad++){
    for(let dx=-rad; dx<=rad; dx++) for(let dy=-rad; dy<=rad; dy++){
      const x=ux+dx, y=uy+dy;
      if(ore && x===ore.x && y===ore.y) continue;
      if(Math.abs(dx)+Math.abs(dy)<2) continue;
      if(!i.validPlace(x,y,conv,0,null,true)) continue;
      const sp=scr(x,y);
      if(sp[0]<10||sp[0]>rct.width-10||sp[1]<10||sp[1]>rct.height-10) continue;
      if(uiAt(sp)!=null) continue;
      spot={x,y}; spotScreen=sp; break;
    }
  }
  if(!ore) return "NO-ORE";
  if(!spot) return "NO-SPOT";
  return JSON.stringify({ore, oreScreen, spot, spotScreen}); })()')
OREX=$(jget "$P2" "d['oreScreen'][0]"); OREY=$(jget "$P2" "d['oreScreen'][1]")
SPX=$(jget "$P2" "d['spotScreen'][0]"); SPY=$(jget "$P2" "d['spotScreen'][1]")
echo "  geo=$P2"
echo "  ore@($OREX,$OREY) spot@($SPX,$SPY)"

if [ -n "$SPX" ]; then
  echo "[3a] tap ore -> mine (frame-separated)"
  clickxy $OREX $OREY
  M1=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit();
    return JSON.stringify({mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null}); })()')
  echo "  after-tap=$M1"
  shot 02-mining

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
    if [ -n "$BX" ]; then
      clickxy $BX $BY
    else
      probe '(() => { const g=window.__game; g.control.pickBlock(g.content.getByName(1,"conveyor")); return "ok"; })()' >/dev/null
    fi
  else
    probe '(() => { const g=window.__game; g.control.pickBlock(g.content.getByName(1,"conveyor")); return "ok"; })()' >/dev/null
  fi
  PK=$(probe '(() => { const g=window.__game;
    return JSON.stringify({placing:g.control.isPlacing(), block:g.control.selectedBlock()?g.control.selectedBlock().name:null}); })()')
  echo "  after-menu=$PK"

  echo "[3c] WHILE MINING: click build spot (frame-separated press)"
  moveto $SPX $SPY
  HOLD=$(probe '(() => { const g=window.__game; const s=g.scene; const u=g.control.playerUnit();
    return JSON.stringify({uiHit:s.hit('"$SPX"','"$SPY"',true)?true:false, hasMouse:s.hasMouse(),
      mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null}); })()')
  echo "  pre-press=$HOLD (uiHit false, mining true expected)"
  press $SPX $SPY
  sleep 0.35
  DURING=$(probe '(() => { const g=window.__game; const i=g.control.input;
    return JSON.stringify({mode:i.mode, selectX:i.selectX, selectY:i.selectY, linePlans:i.linePlans.length,
      plans:i.plans.length}); })()')
  echo "  during-hold=$DURING (mode=1 placing, linePlans>=1 expected)"
  release $SPX $SPY
  sleep 0.8
  B1=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input; const w=g.world;
    const i0=i.plans[0]; const site=i0?w.tile(i0.x,i0.y):null; const sb=site?site.block():null;
    return JSON.stringify({plans:i.plans.length, plan0:i0?[i0.x,i0.y]:null, mode:i.mode, siteBlock:sb?sb.name:null,
      mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null, actively:u?u.activelyBuilding():null}); })()')
  echo "  after-release=$B1"
  shot 03-build-queued-while-mining
  sleep 3
  B2=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input; const w=g.world;
    const i0=i.plans[0]; const site=i0?w.tile(i0.x,i0.y):null; const sb=site?site.block():null;
    return JSON.stringify({plans:i.plans.length, siteBlock:sb?sb.name:null, progress:i0?i0.progress:null,
      mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null, actively:u?u.activelyBuilding():null}); })()')
  echo "  after-4s=$B2"
  sleep 8
  B3=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input; const w=g.world;
    const i0=i.plans[0]; const site=i0?w.tile(i0.x,i0.y):null; const sb=site?site.block():null;
    return JSON.stringify({plans:i.plans.length, siteBlock:sb?sb.name:null, progress:i0?i0.progress:null,
      mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null, actively:u?u.activelyBuilding():null}); })()')
  echo "  after-12s=$B3 (mining should resume: mining true, plans 0, siteBlock conveyor)"
  shot 04-build-done-mining-resumed
else
  echo "  GEO-FAIL"
fi

echo "[4] blockPane hover/leave (menu open, clean)"
probe '(() => { const g=window.__game; g.control.cancelPlace(); return "ok"; })()' >/dev/null
CX2=$(probe '(() => { const g=window.__game; const s=g.scene;
  const cat=s.find("category-distribution"); if(!cat) return "null";
  const p={x:cat.width/2,y:cat.height/2}; cat.localToStageCoordinates(p);
  return JSON.stringify([Math.round(p.x),Math.round(p.y)]); })()')
CX=$(jget "$CX2" "d[0]"); CY=$(jget "$CX2" "d[1]")
echo "  cat-btn@($CX,$CY)"
if [ -n "$CX" ]; then
  clickxy $CX $CY
  sleep 0.4
  $A mouse move 120 360 >/dev/null 2>&1; sleep 0.8
  GH=$(probe '(() => { const g=window.__game; const s=g.scene; const f=s.getScrollFocus();
    return JSON.stringify({hasScroll:s.hasScroll(), focus:f?((f.constructor&&f.constructor.name)||"?")+(f.name?("/"+f.name):""):null}); })()')
  echo "  hover-blockpane=$GH"
  for k in 1 2 3 4; do $A mouse wheel 120 >/dev/null 2>&1; done
  sleep 0.3
  T1=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
  $A mouse wheel -120 >/dev/null 2>&1
  sleep 0.3
  T2=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
  echo "  zoom-while-hover: $T1 -> $T2 zoomed=$([ -n "$T1" ] && [ "$T1" != "$T2" ] && echo YES || echo NO)"
  $A mouse move 300 120 --duration 400 --steps 8 >/dev/null 2>&1; sleep 0.8
  GL=$(probe '(() => { const g=window.__game; const s=g.scene; const f=s.getScrollFocus();
    return JSON.stringify({hasScroll:s.hasScroll(), focus:f?((f.constructor&&f.constructor.name)||"?")+(f.name?("/"+f.name):""):null}); })()')
  echo "  after-leave=$GL"
  for k in 1 2 3 4; do $A mouse wheel 120 >/dev/null 2>&1; done
  sleep 0.3
  T1=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
  $A mouse wheel -120 >/dev/null 2>&1
  sleep 0.3
  T2=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
  echo "  zoom-after-leave: $T1 -> $T2 zoomed=$([ -n "$T1" ] && [ "$T1" != "$T2" ] && echo YES || echo NO)"
  shot 05-buildmenu-hover
fi

echo "[5] final"
ERR2=$($A errors 2>/dev/null | head -8)
echo "  errors=[${ERR2:-none}]"
$A close >/dev/null 2>&1
echo DONE-H1f
