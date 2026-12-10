#!/bin/bash
# W19-H1 round 8: CUSTOM GAME entry (no planet 3D = low memory) + calibrated #6 + blockPane focus
export AGENT_BROWSER_EXECUTABLE_PATH=/home/z/.hbw/hbw-main
A="agent-browser --session W19-H1i"
R=/home/z/my-project/agent-ctx
shot() { $A screenshot "$R/W19-H1i-$1.png" >/dev/null 2>&1; }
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

echo "[2] custom game: show dialog -> click first map card -> click Play"
probe '(() => { const g=window.__game; g.UI.custom.show(); return "shown"; })()' >/dev/null
sleep 1.2
CARD=$(probe '(() => { const g=window.__game; const d=g.UI.custom;
  const mt=d.mapTable || (d as any)["mapTable"]; if(!mt) return "NO-MAPTABLE";
  const kids=mt.children.filter(c=>c.width>50&&c.height>50);
  if(kids.length===0) return "NO-CARDS";
  const card=kids[0]; const p={x:card.width/2,y:card.height/2}; card.localToStageCoordinates(p);
  return JSON.stringify([Math.round(p.x),Math.round(p.y)]); })()')
echo "  first-map-card@$CARD"
CCX=$(jget "$CARD" "d[0]"); CCY=$(jget "$CARD" "d[1]")
if [ -n "$CCX" ]; then
  clickxy $CCX $CCY
  sleep 1.2
  PLAYBTN=$(probe '(() => { const g=window.__game; let out=null;
    const walk=(e)=>{ if(out) return;
      const t=e.text;
      if(typeof t==="string" && (t==="Play"||t==="开始"||t==="游玩") && e.width>30 && e.height>20){
        const p={x:e.width/2,y:e.height/2}; e.localToStageCoordinates(p); out=[Math.round(p.x),Math.round(p.y)]; return; }
      (e.children||[]).forEach(walk); };
    walk(g.scene.root); return JSON.stringify(out); })()')
  echo "  play-btn@$PLAYBTN"
  PX=$(jget "$PLAYBTN" "d[0]"); PY=$(jget "$PLAYBTN" "d[1]")
  if [ -n "$PX" ]; then
    clickxy $PX $PY
  else
    echo "  PLAY-BTN-MISS"
  fi
else
  echo "  CARD-MISS"
fi
S=none
for i in $(seq 1 24); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"PLAY"' ] && { shot 02-launch-fail; echo LAUNCH-FAIL; exit 3; }
for i in $(seq 1 20); do sleep 1.5; U=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit();
  return u && !g.control.input.locked() ? "READY" : "w"; })()'); [ "$U" = '"READY"' ] && break; done
echo "  unit=$U"

echo "[3] geometry + calibration"
probe '(() => { const g=window.__game; g.state.rules.infiniteResources=true;
  const conv=g.content.getByName(1,"conveyor");
  try { g.research.unlockContent(conv); } catch(e) {}
  return "ok"; })()' >/dev/null
moveto 300 200
P2=$(probe '(() => { const g=window.__game; const w=g.world; const s=g.scene; const i=g.control.input;
  const u=g.control.playerUnit(); if(!u) return "NO-UNIT";
  const conv=g.content.getByName(1,"conveyor");
  const c=document.querySelector("canvas"); const rct=c.getBoundingClientRect();
  const scr=(tx,ty)=>{ const v=g.renderer.worldToScreen((tx+0.5)*8,(ty+0.5)*8);
    return [Math.round(v.x*rct.width/c.width), Math.round(v.y*rct.height/c.height)]; };
  const tileAt=(px,py)=>{ const m=i.mouseWorldAt(px,py); return [Math.floor(m.x/8), Math.floor(m.y/8)]; };
  const calib=(tx,ty)=>{ const base=scr(tx,ty);
    for(const dx of [0,-8,8,-16,16,-24,24]) for(const dy of [0,-8,8,-16,16,-24,24]){
      const p=[base[0]+dx, base[1]+dy]; if(p[0]<5||p[1]<5||p[0]>rct.width-5||p[1]>rct.height-5) continue;
      const t=tileAt(p[0],p[1]); if(t[0]===tx&&t[1]===ty) return p;
    } return null; };
  const uiAt=(p)=>{ const el=s.hit(p[0], p[1], true); return el ? ((el.constructor&&el.constructor.name)||"?")+(el.name?("/"+el.name):"") : null; };
  const ux=Math.round(u.x/8), uy=Math.round(u.y/8);
  let ore=null, spot=null, orePt=null, spotPt=null;
  for(let rad=1; rad<14 && !ore; rad++){
    for(let dx=-rad; dx<=rad; dx++) for(let dy=-rad; dy<=rad; dy++){
      const t=w.tile(ux+dx,uy+dy);
      if(t && t.overlay && t.overlay.itemDrop && u.validMine(t)){ ore={x:ux+dx,y:uy+dy}; break; }
    }
  }
  for(let rad=1; rad<8 && !spot; rad++){
    for(let dx=-rad; dx<=rad; dx++) for(let dy=-rad; dy<=rad; dy++){
      const x=ux+dx, y=uy+dy;
      if(ore && x===ore.x && y===ore.y) continue;
      if(Math.abs(dx)+Math.abs(dy)<2) continue;
      if(!i.validPlace(x,y,conv,0,null,true)) continue;
      const p=calib(x,y); if(!p) continue;
      if(p[0]<10||p[0]>rct.width-10||p[1]<10||p[1]>rct.height-10) continue;
      if(uiAt(p)!=null) continue;
      spot={x,y}; spotPt=p; break;
    }
  }
  if(!ore) return "NO-ORE";
  orePt=calib(ore.x,ore.y);
  if(!spot) return "NO-SPOT";
  if(!orePt) return "NO-ORE-PT";
  return JSON.stringify({ore, orePt, spot, spotPt, map:w.worldWidth()+"x"+w.worldHeight()}); })()')
echo "  geo=$P2"
OREX=$(jget "$P2" "d['orePt'][0]"); OREY=$(jget "$P2" "d['orePt'][1]")
SPX=$(jget "$P2" "d['spotPt'][0]"); SPY=$(jget "$P2" "d['spotPt'][1]")
echo "  ore-click@($OREX,$OREY) spot-click@($SPX,$SPY)"

if [ -n "$SPX" ]; then
  echo "[3a] tap ore (calibrated) -> mine"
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
    if [ -n "$BX" ]; then clickxy $BX $BY
    else probe '(() => { const g=window.__game; g.control.pickBlock(g.content.getByName(1,"conveyor")); return "ok"; })()' >/dev/null; fi
  else
    probe '(() => { const g=window.__game; g.control.pickBlock(g.content.getByName(1,"conveyor")); return "ok"; })()' >/dev/null
  fi
  PK=$(probe '(() => { const g=window.__game;
    return JSON.stringify({placing:g.control.isPlacing(), block:g.control.selectedBlock()?g.control.selectedBlock().name:null}); })()')
  echo "  after-menu=$PK"

  echo "[3c] WHILE MINING: press+release at calibrated spot"
  moveto $SPX $SPY
  PRE=$(probe '(() => { const g=window.__game; const s=g.scene; const u=g.control.playerUnit(); const i=g.control.input;
    const m=i.mouseWorld(); const ct=[Math.floor(m.x/8),Math.floor(m.y/8)];
    return JSON.stringify({cursorTile:ct, uiHit:s.hit('"$SPX"','"$SPY"',true)?true:false,
      mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null}); })()')
  echo "  pre-press=$PRE (cursorTile==spot, mining true)"
  press $SPX $SPY
  sleep 0.35
  DUR=$(probe '(() => { const g=window.__game; const i=g.control.input;
    return JSON.stringify({mode:i.mode, linePlans:i.linePlans.length, plan0:i.linePlans[0]?[i.linePlans[0].x,i.linePlans[0].y]:null}); })()')
  echo "  during-hold=$DUR"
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
  echo "  after-12s=$B3 (expect plans 0, siteBlock conveyor, mining true resumed)"
  shot 04-build-done-mining-resumed
else
  echo "  GEO-FAIL"
fi

echo "[4] blockPane ScrollPane focus (menu open)"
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
  PANE=$(probe '(() => { const g=window.__game; const s=g.scene; let out=null;
    const walk=(e,d)=>{ if(out||d>8) return;
      if(e.constructor&&e.constructor.name==="ScrollPane"&&e.width>60&&e.height>60){
        const p={x:e.width/2,y:e.height/2}; e.localToStageCoordinates(p); out=[Math.round(p.x),Math.round(p.y),Math.round(e.width),Math.round(e.height),e.amountY]; return; }
      (e.children||[]).forEach(c=>walk(c,d+1)); };
    walk(s.root,0); return JSON.stringify(out); })()')
  echo "  scrollpane-center=$PANE"
  PCX=$(jget "$PANE" "d[0]"); PCY=$(jget "$PANE" "d[1]")
  if [ -n "$PCX" ]; then
    $A mouse move $PCX $PCY >/dev/null 2>&1; sleep 0.8
    GH=$(probe '(() => { const g=window.__game; const s=g.scene; const f=s.getScrollFocus();
      return JSON.stringify({hasScroll:s.hasScroll(), focus:f?((f.constructor&&f.constructor.name)||"?"):null}); })()')
    echo "  hover-pane-center=$GH"
    AY1=$(probe '(() => { let out=null; const walk=(e,d)=>{ if(out||d>8) return;
      if(e.constructor&&e.constructor.name==="ScrollPane"&&e.width>60&&e.height>60){ out=e.amountY; return; }
      (e.children||[]).forEach(c=>walk(c,d+1)); }; walk(window.__game.scene.root,0); return ""+out; })()')
    $A mouse wheel 120 >/dev/null 2>&1; sleep 0.5
    $A mouse wheel 120 >/dev/null 2>&1; sleep 0.5
    AY2=$(probe '(() => { let out=null; const walk=(e,d)=>{ if(out||d>8) return;
      if(e.constructor&&e.constructor.name==="ScrollPane"&&e.width>60&&e.height>60){ out=e.amountY; return; }
      (e.children||[]).forEach(c=>walk(c,d+1)); }; walk(window.__game.scene.root,0); return ""+out; })()')
    echo "  pane amountY: $AY1 -> $AY2 (list scrolls = arc parity)"
    $A mouse move 300 120 --duration 400 --steps 8 >/dev/null 2>&1; sleep 0.8
    GL=$(probe '(() => { const g=window.__game; const s=g.scene; const f=s.getScrollFocus();
      return JSON.stringify({hasScroll:s.hasScroll(), focus:f?((f.constructor&&f.constructor.name)||"?"):null}); })()')
    echo "  after-leave=$GL"
    for k in 1 2 3 4; do $A mouse wheel 120 >/dev/null 2>&1; done
    sleep 0.3
    T1=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
    $A mouse wheel -120 >/dev/null 2>&1
    sleep 0.3
    T2=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
    echo "  zoom-after-leave: $T1 -> $T2 zoomed=$([ -n "$T1" ] && [ "$T1" != "$T2" ] && echo YES || echo NO)"
    shot 05-buildmenu-pane
  fi
fi

echo "[5] final"
ERR2=$($A errors 2>/dev/null | head -8)
echo "  errors=[${ERR2:-none}]"
$A close >/dev/null 2>&1
echo DONE-H1i
