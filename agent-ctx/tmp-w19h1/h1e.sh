#!/bin/bash
# W19-H1 round 5 (definitive #6 + #8 leftovers): UI-hit-verified build spot, Enter chat, blockpane hover/leave
export AGENT_BROWSER_EXECUTABLE_PATH=/home/z/.hbw/hbw-main
A="agent-browser --session W19-H1e"
R=/home/z/my-project/agent-ctx
shot() { $A screenshot "$R/W19-H1e-$1.png" >/dev/null 2>&1; }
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
tapxy() {
  $A eval "(() => { const c=document.querySelector('canvas');
    c.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true}));
    c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true}));
    return 1; })()" >/dev/null 2>&1
  sleep 0.15
  $A eval "(() => { const c=document.querySelector('canvas');
    c.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1
  sleep 0.6
}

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
echo "  state=$S"
[ "$S" != '"PLAY"' ] && { echo LAUNCH-FAIL; exit 3; }
for i in $(seq 1 30); do sleep 1.5; U=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit();
  return u && !g.control.input.locked() ? "READY" : "w"; })()'); [ "$U" = '"READY"' ] && break; done
echo "  unit=$U"

echo "[3] #6 geometry (UI-hit-verified spot)"
probe '(() => { const g=window.__game; g.state.rules.infiniteResources=true;
  const conv=g.content.getByName(1,"conveyor");
  try { g.research.unlockContent(conv); } catch(e) {}
  return "ok"; })()' >/dev/null
$A mouse move 300 200 >/dev/null 2>&1; sleep 0.4
P2=$(probe '(() => { const g=window.__game; const w=g.world; const s=g.scene;
  const u=g.control.playerUnit(); if(!u) return "NO-UNIT";
  const conv=g.content.getByName(1,"conveyor"); const i=g.control.input;
  const c=document.querySelector("canvas"); const rct=c.getBoundingClientRect();
  const scr=(tx,ty)=>{ const v=g.renderer.worldToScreen((tx+0.5)*8,(ty+0.5)*8);
    return [Math.round(v.x*rct.width/c.width), Math.round(v.y*rct.height/c.height)]; };
  const uiAt=(p)=>{ const el=s.hit(p[0], p[1], true); return el ? ((el.constructor&&el.constructor.name)||"?")+(el.name?("/"+el.name):"") : null; };
  const ux=Math.round(u.x/8), uy=Math.round(u.y/8);
  let ore=null, spot=null, oreScreen=null, spotScreen=null, spotUI=null;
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
      // must be inside canvas AND not over any UI element
      if(sp[0]<10||sp[0]>rct.width-10||sp[1]<10||sp[1]>rct.height-10) continue;
      if(uiAt(sp)!=null) continue;
      spot={x,y}; spotScreen=sp; spotUI=null; break;
    }
  }
  if(!ore) return "NO-ORE";
  if(!spot) return "NO-SPOT-UI-FREE";
  return JSON.stringify({ore, oreScreen, spot, spotScreen, spotUIhit:uiAt(spotScreen)}); })()')
echo "  geo=$P2"
OREX=$(jget "$P2" "d['oreScreen'][0]"); OREY=$(jget "$P2" "d['oreScreen'][1]")
SPX=$(jget "$P2" "d['spotScreen'][0]"); SPY=$(jget "$P2" "d['spotScreen'][1]")
echo "  ore@($OREX,$OREY) spot@($SPX,$SPY)"

if [ -n "$SPX" ]; then
  echo "[3a] tap ore -> mine"
  tapxy $OREX $OREY
  M1=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit();
    return JSON.stringify({mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null}); })()')
  echo "  after-tap=$M1"
  shot 02-mining

  echo "[3b] REAL UI: pick conveyor via menu buttons"
  UIBTN=$(probe '(() => { const g=window.__game; const s=g.scene;
    const cat=s.find("category-distribution"); if(!cat) return "null";
    const p={x:cat.width/2,y:cat.height/2}; cat.localToStageCoordinates(p);
    return JSON.stringify([Math.round(p.x),Math.round(p.y)]); })()')
  CX=$(jget "$UIBTN" "d[0]"); CY=$(jget "$UIBTN" "d[1]")
  echo "  cat-btn@($CX,$CY)"
  if [ -n "$CX" ]; then
    tapxy $CX $CY
    BLKBTN=$(probe '(() => { const g=window.__game; const s=g.scene;
      const b=s.find("block-conveyor"); if(!b) return "null";
      const p={x:b.width/2,y:b.height/2}; b.localToStageCoordinates(p);
      return JSON.stringify([Math.round(p.x),Math.round(p.y)]); })()')
    BX=$(jget "$BLKBTN" "d[0]"); BY=$(jget "$BLKBTN" "d[1]")
    echo "  blk-btn@($BX,$BY)"
    if [ -n "$BX" ]; then
      tapxy $BX $BY
      PK=$(probe '(() => { const g=window.__game;
        return JSON.stringify({placing:g.control.isPlacing(), block:g.control.selectedBlock()?g.control.selectedBlock().name:null}); })()')
      echo "  after-menu=$PK (REAL-UI)"
    else
      echo "  BLK-MISS api-fallback"; probe '(() => { const g=window.__game; g.control.pickBlock(g.content.getByName(1,"conveyor")); return "ok"; })()' >/dev/null
    fi
  else
    echo "  CAT-MISS api-fallback"; probe '(() => { const g=window.__game; g.control.pickBlock(g.content.getByName(1,"conveyor")); return "ok"; })()' >/dev/null
  fi

  echo "[3c] pre-click state at spot"
  PRE=$(probe "(() => { const g=window.__game; const s=g.scene;
    const el=s.hit($SPX,$SPY,true);
    const u=g.control.playerUnit();
    return JSON.stringify({uiHit:el?((el.constructor&&el.constructor.name)||'?')+(el.name?('/'+el.name):''):null,
      hasMouse:s.hasMouse(), mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null}); })()")
  echo "  pre-click=$PRE (uiHit must be null)"

  echo "[3d] WHILE MINING: click build spot"
  tapxy $SPX $SPY
  B1=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input; const w=g.world;
    const i0=i.plans[0]; const site=i0?w.tile(i0.x,i0.y):null; const sb=site?site.block():null;
    return JSON.stringify({plans:i.plans.length, plan0:i0?[i0.x,i0.y]:null,
      linePlans:i.linePlans.length, mode:i.mode, siteBlock:sb?sb.name:null,
      mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null, actively:u?u.activelyBuilding():null}); })()')
  echo "  after-click=$B1"
  shot 03-build-clicked-while-mining
  sleep 2.5
  B2=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input; const w=g.world;
    const i0=i.plans[0]; const site=i0?w.tile(i0.x,i0.y):null; const sb=site?site.block():null;
    return JSON.stringify({plans:i.plans.length, siteBlock:sb?sb.name:null, progress:i0?i0.progress:null,
      mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null, actively:u?u.activelyBuilding():null}); })()')
  echo "  after-3s=$B2"
  sleep 6
  B3=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input; const w=g.world;
    const i0=i.plans[0]; const site=i0?w.tile(i0.x,i0.y):null; const sb=site?site.block():null;
    return JSON.stringify({plans:i.plans.length, siteBlock:sb?sb.name:null, progress:i0?i0.progress:null,
      mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null}); })()')
  echo "  after-9s=$B3"
  shot 04-build-while-mining
else
  echo "  GEO-FAIL (no UI-free spot near unit)"
fi

echo "[4] wheel while placing rotatable block (Java parity: rotate ghost, no zoom)"
if [ -n "$SPX" ]; then
  $A mouse move 400 225 >/dev/null 2>&1; sleep 0.5
  R1=$(probe '(() => { const g=window.__game; return JSON.stringify({rot:g.control.input.rotation, placing:g.control.isPlacing()}); })()')
  $A mouse wheel -120 >/dev/null 2>&1; sleep 0.4
  R2=$(probe '(() => { const g=window.__game; return JSON.stringify({rot:g.control.input.rotation}); })()')
  echo "  placing+wheel: $R1 -> $R2 (rotation bump expected = Java L832-837)"
fi

echo "[5] clean blockPane hover/leave (menu open, no dialogs)"
probe '(() => { const g=window.__game; g.control.cancelPlace(); return "ok"; })()' >/dev/null
# ensure no dialog open
GD=$(probe '(() => { const g=window.__game; return JSON.stringify({hasDialog:g.scene.hasDialog()}); })()')
echo "  pre-state=$GD"
CX2=$(probe '(() => { const g=window.__game; const s=g.scene;
  const cat=s.find("category-distribution"); if(!cat) return "null";
  const p={x:cat.width/2,y:cat.height/2}; cat.localToStageCoordinates(p);
  return JSON.stringify([Math.round(p.x),Math.round(p.y)]); })()')
CX=$(jget "$CX2" "d[0]"); CY=$(jget "$CX2" "d[1]")
if [ -n "$CX" ]; then
  tapxy $CX $CY
  sleep 0.5
  $A mouse move $((CW_W:=0)) 0 >/dev/null 2>&1 || true
  # hover block pane (left part of the open build menu)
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
  shot 05-buildmenu-open
fi

echo "[6] chat (Enter with code)"
$A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true})); window.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',code:'Enter',bubbles:true}))" >/dev/null 2>&1
sleep 1.0
CH1=$(probe '(() => { const g=window.__game; return JSON.stringify({chat:g.UI.chatfrag.shown(), hasField:g.scene.hasField(), hasKeyboard:g.scene.hasKeyboard()}); })()')
echo "  chat open -> $CH1"
if echo "$CH1" | rg -q '"chat":true'; then
  $A mouse move 400 225 >/dev/null 2>&1
  for k in 1 2 3 4; do $A mouse wheel 120 >/dev/null 2>&1; done
  sleep 0.3
  T1=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
  $A mouse wheel -120 >/dev/null 2>&1
  sleep 0.3
  T2=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
  echo "  zoom-while-chat: $T1 -> $T2 zoomed=$([ -n "$T1" ] && [ "$T1" != "$T2" ] && echo YES || echo NO) (expect NO: Java gate)"
fi
$A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true})); window.dispatchEvent(new KeyboardEvent('keyup',{key:'Escape',code:'Escape',bubbles:true}))" >/dev/null 2>&1
sleep 1.0
CH2=$(probe '(() => { const g=window.__game; return JSON.stringify({chat:g.UI.chatfrag.shown(), hasDialog:g.scene.hasDialog()}); })()')
echo "  chat close -> $CH2"
# if pause menu opened by escape, close it
if echo "$CH2" | rg -q '"hasDialog":true'; then
  $A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true})); window.dispatchEvent(new KeyboardEvent('keyup',{key:'Escape',code:'Escape',bubbles:true}))" >/dev/null 2>&1
  sleep 1.0
fi
for k in 1 2 3 4; do $A mouse wheel 120 >/dev/null 2>&1; done
sleep 0.3
T1=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
$A mouse wheel -120 >/dev/null 2>&1
sleep 0.3
T2=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
echo "  after-chat zoom: $T1 -> $T2 zoomed=$([ -n "$T1" ] && [ "$T1" != "$T2" ] && echo YES || echo NO)"

echo "[7] final"
ERR2=$($A errors 2>/dev/null | head -8)
echo "  errors=[${ERR2:-none}]"
shot 06-final
$A close >/dev/null 2>&1
echo DONE-H1e
