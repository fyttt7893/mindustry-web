#!/bin/bash
# W19-H1 round 4 (final): correct JSON decode + proper key codes + clean zoom sweep
export AGENT_BROWSER_EXECUTABLE_PATH=/home/z/.hbw/hbw-main
A="agent-browser --session W19-H1d"
R=/home/z/my-project/agent-ctx
shot() { $A screenshot "$R/W19-H1d-$1.png" >/dev/null 2>&1; }
probe() { $A eval "$1" 2>/dev/null | rg '.' | tail -1; }
jget() { # $1=raw probe line, $2=python expr over d
  echo "$1" | python3 -c "import json,sys
s=sys.stdin.read().strip()
try:
  d=json.loads(json.loads(s))
except Exception:
  try: d=json.loads(s)
  except Exception: d=None
print($2 if d else '')"
}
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

echo "[1] boot (800x450)"
$A set viewport 800 450 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 45); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && [ "$S" != '"PLAY"' ] && { shot 01-boot-fail; echo BOOT-FAIL; exit 2; }

echo "[2] launch GZ + wait unit"
probe "(() => { const g=window.__game; const d=g.UI.campaign;
  const gz=(d.planet.sectors||[]).find(s=>s.preset && s.preset.name==='groundZero');
  if(!gz) return 'NO-GZ';
  d.selectSector(gz); d.playSelected(); return 'LAUNCHING'; })()" >/dev/null
S=none
for i in $(seq 1 20); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"PLAY"' ] && { shot 02-launch-fail; echo LAUNCH-FAIL; exit 3; }
for i in $(seq 1 30); do sleep 1.5; U=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit();
  return u && !g.control.input.locked() ? "READY" : "w"; })()'); [ "$U" = '"READY"' ] && break; done
echo "  unit=$U"

echo "[3] #6: geometry"
probe '(() => { const g=window.__game; g.state.rules.infiniteResources=true;
  const conv=g.content.getByName(1,"conveyor");
  try { g.research.unlockContent(conv); } catch(e) {}
  return "ok"; })()' >/dev/null
# move mouse to center first (off any HUD, for canMine hasMouse gate)
$A mouse move 400 225 >/dev/null 2>&1; sleep 0.5
P2=$(probe '(() => { const g=window.__game; const w=g.world;
  const u=g.control.playerUnit(); if(!u) return "NO-UNIT";
  const conv=g.content.getByName(1,"conveyor"); const i=g.control.input;
  const ux=Math.round(u.x/8), uy=Math.round(u.y/8);
  let ore=null, spot=null;
  for(let rad=1; rad<14 && (!ore||!spot); rad++){
    for(let dx=-rad; dx<=rad; dx++) for(let dy=-rad; dy<=rad; dy++){
      const x=ux+dx, y=uy+dy; const t=w.tile(x,y); if(!t) continue;
      if(!ore && t.overlay && t.overlay.itemDrop && t.overlay.itemDrop.name==="copper" && u.validMine(t)) ore={x,y};
      if(!spot && !(ore&&ore.x===x&&ore.y===y) && Math.abs(dx)+Math.abs(dy)>=2 && i.validPlace(x,y,conv,0,null,true)) spot={x,y};
    }
  }
  if(!ore) return "NO-VALID-ORE";
  if(!spot) return "NO-SPOT";
  const scr=(tx,ty)=>{ const v=g.renderer.worldToScreen((tx+0.5)*8,(ty+0.5)*8);
    const c=document.querySelector("canvas"); const rct=c.getBoundingClientRect();
    return [Math.round(v.x*rct.width/c.width), Math.round(v.y*rct.height/c.height)]; };
  return JSON.stringify({ore, oreScreen:scr(ore.x,ore.y), spot, spotScreen:scr(spot.x,spot.y)}); })()')
echo "  geo=$P2"
OREX=$(jget "$P2" "d['oreScreen'][0]"); OREY=$(jget "$P2" "d['oreScreen'][1]")
SPX=$(jget "$P2" "d['spotScreen'][0]"); SPY=$(jget "$P2" "d['spotScreen'][1]")
echo "  ore@($OREX,$OREY) spot@($SPX,$SPY)"

if [ -n "$OREX" ] && [ -n "$SPX" ]; then
  echo "[3a] tap ore -> mine (REAL DOM events)"
  tapxy $OREX $OREY
  M1=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit();
    return JSON.stringify({mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null}); })()')
  echo "  after-tap=$M1"
  shot 03-mining

  echo "[3b] REAL UI: category-distribution -> block-conveyor"
  UIBTN=$(probe '(() => { const g=window.__game; const s=g.scene;
    const cat=s.find("category-distribution"); if(!cat) return "NO-CAT-BTN";
    const p={x:cat.width/2,y:cat.height/2}; cat.localToStageCoordinates(p);
    return JSON.stringify([Math.round(p.x),Math.round(p.y)]); })()')
  echo "  cat-btn@$UIBTN"
  CX=$(jget "$UIBTN" "d[0]"); CY=$(jget "$UIBTN" "d[1]")
  if [ -n "$CX" ]; then
    tapxy $CX $CY
    BLKBTN=$(probe '(() => { const g=window.__game; const s=g.scene;
      const b=s.find("block-conveyor"); if(!b) return "NO-BLOCK-BTN";
      const p={x:b.width/2,y:b.height/2}; b.localToStageCoordinates(p);
      return JSON.stringify([Math.round(p.x),Math.round(p.y)]); })()')
    echo "  blk-btn@$BLKBTN"
    BX=$(jget "$BLKBTN" "d[0]"); BY=$(jget "$BLKBTN" "d[1]")
    if [ -n "$BX" ]; then
      tapxy $BX $BY
      PK=$(probe '(() => { const g=window.__game;
        return JSON.stringify({placing:g.control.isPlacing(), block:g.control.selectedBlock()?g.control.selectedBlock().name:null}); })()')
      echo "  after-menu=$PK (REAL-UI)"
      shot 03b-menu-picked
    else
      echo "  BLK-MISS api-fallback"
      probe '(() => { const g=window.__game; g.control.pickBlock(g.content.getByName(1,"conveyor")); return "ok"; })()' >/dev/null
    fi
  else
    echo "  CAT-MISS api-fallback"
    probe '(() => { const g=window.__game; g.control.pickBlock(g.content.getByName(1,"conveyor")); return "ok"; })()' >/dev/null
  fi

  echo "[3c] WHILE MINING: click build spot"
  M2=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit();
    return JSON.stringify({mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null}); })()')
  echo "  still-mining-before-build-click=$M2"
  tapxy $SPX $SPY
  B1=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input;
    return JSON.stringify({plans:i.plans.length, plan0:i.plans[0]?[i.plans[0].x,i.plans[0].y,i.plans[0].block?i.plans[0].block.name:null]:null,
      mode:i.mode, mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null, actively:u?u.activelyBuilding():null}); })()')
  echo "  after-click=$B1"
  shot 04-build-clicked-while-mining
  sleep 3
  B2=$(probe '(() => { const g=window.__game; const w=g.world; const u=g.control.playerUnit(); const i=g.control.input;
    const i0=i.plans[0]; const site=i0?w.tile(i0.x,i0.y):null; const sb=site?site.block():null;
    return JSON.stringify({plans:i.plans.length, siteBlock:sb?sb.name:null, progress:i0?i0.progress:null,
      mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null, actively:u?u.activelyBuilding():null}); })()')
  echo "  after-4s=$B2"
  sleep 6
  B3=$(probe '(() => { const g=window.__game; const w=g.world; const u=g.control.playerUnit(); const i=g.control.input;
    const i0=i.plans[0]; const site=i0?w.tile(i0.x,i0.y):null; const sb=site?site.block():null;
    return JSON.stringify({plans:i.plans.length, siteBlock:sb?sb.name:null, progress:i0?i0.progress:null,
      mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null}); })()')
  echo "  after-10s=$B3"
  shot 05-build-while-mining
else
  echo "  GEO-FAIL"
fi

echo "[4] #8 CLEAN sweep (cancel placement first)"
probe '(() => { const g=window.__game; g.control.cancelPlace(); return "ok"; })()' >/dev/null
GATE='(() => { const g=window.__game; const i=g.control.input; const s=g.scene;
  const f=s.getScrollFocus();
  return JSON.stringify({hasScroll:s.hasScroll(),
    focus:f?(((f.constructor&&f.constructor.name)||"?")+(f.name?("/"+f.name):"")):null,
    hasDialog:s.hasDialog(), chat:(g.UI.chatfrag&&g.UI.chatfrag.shown())||false,
    placing:i.isPlacing(), mode:i.mode, selPlans:i.selectPlans.length, plans:i.plans.length}); })()'
zoomcheck() {
  LBL=$1; X=$2; Y=$3
  $A mouse move $X $Y >/dev/null 2>&1; sleep 0.6
  for k in 1 2 3 4; do $A mouse wheel 120 >/dev/null 2>&1; done
  sleep 0.4
  T1=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
  $A mouse wheel -120 >/dev/null 2>&1
  sleep 0.4
  T2=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
  G=$(probe "$GATE")
  ZOOMED=$([ -n "$T1" ] && [ "$T1" != "$T2" ] && echo YES || echo NO)
  echo "  $LBL ($X,$Y): ts $T1 -> $T2 zoomed=$ZOOMED  gate=$G"
}
DIMS=$(probe '(() => { const c=document.querySelector("canvas"); return JSON.stringify([c.clientWidth,c.clientHeight]); })()')
CW=$(jget "$DIMS" "d[0]"); CH=$(jget "$DIMS" "d[1]")
echo "  canvas=($CW,$CH) placing=$(probe '(() => { return ""+window.__game.control.isPlacing(); })()')"
if [ -n "$CW" ]; then
  zoomcheck center-map $((CW/2)) $((CH/2))
  zoomcheck blockpane-bl $((CW/8)) $((CH*86/100))
  zoomcheck cat-area $((CW*22/100)) $((CH*84/100))
  zoomcheck minimap-tr $((CW*93/100)) $((CH*14/100))
  zoomcheck itembar-br $((CW*93/100)) $((CH*92/100))
  zoomcheck topleft $((CW/12)) $((CH/8))
  zoomcheck chat-bl $((CW/16)) $((CH*3/5))
  zoomcheck back-center $((CW/2)) $((CH/2))
fi

echo "[5] minimap fullscreen cycle (click minimap @725,75-ish)"
MMX=$((CW*91/100)); MMY=$((CH*17/100))
tapxy $MMX $MMY
sleep 1.0
MS=$(probe '(() => { const g=window.__game; return JSON.stringify({hasScroll:g.scene.hasScroll(), hasDialog:g.scene.hasDialog(),
  focus:(()=>{const f=g.scene.getScrollFocus(); return f?((f.constructor&&f.constructor.name)||"?"):null;})()}); })()')
echo "  minimap-open gate=$MS"
shot 06-minimap-fullscreen
TZ1=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
$A mouse move $((CW/2)) $((CH/2)) >/dev/null 2>&1; sleep 0.4
$A mouse wheel 120 >/dev/null 2>&1; sleep 0.5
TZ2=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
echo "  wheel-while-open: ts $TZ1 -> $TZ2 (expect same: wheel goes to fullscreen map, not camera)"
$A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true})); window.dispatchEvent(new KeyboardEvent('keyup',{key:'Escape',code:'Escape',bubbles:true}))" >/dev/null 2>&1
sleep 1.2
MS2=$(probe '(() => { const g=window.__game; return JSON.stringify({hasScroll:g.scene.hasScroll()}); })()')
echo "  minimap-closed hasScroll=$MS2"
for k in 1 2 3 4; do $A mouse wheel 120 >/dev/null 2>&1; done
sleep 0.3
T1=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
$A mouse wheel -120 >/dev/null 2>&1
sleep 0.3
T2=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
echo "  zoom-after-close: $T1 -> $T2 zoomed=$([ -n "$T1" ] && [ "$T1" != "$T2" ] && echo YES || echo NO)  gate=$(probe "$GATE")"

echo "[6] chat cycle (code:KeyC)"
$A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'c',code:'KeyC',bubbles:true})); window.dispatchEvent(new KeyboardEvent('keyup',{key:'c',code:'KeyC',bubbles:true}))" >/dev/null 2>&1
sleep 1.0
CH1=$(probe '(() => { const g=window.__game; return JSON.stringify({chat:g.UI.chatfrag.shown(), hasField:g.scene.hasField(), hasKeyboard:g.scene.hasKeyboard()}); })()')
echo "  chat open -> $CH1"
$A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true})); window.dispatchEvent(new KeyboardEvent('keyup',{key:'Escape',code:'Escape',bubbles:true}))" >/dev/null 2>&1
sleep 1.0
CH2=$(probe '(() => { const g=window.__game; return JSON.stringify({chat:g.UI.chatfrag.shown(), hasDialog:g.scene.hasDialog()}); })()')
echo "  chat close -> $CH2"
for k in 1 2 3 4; do $A mouse wheel 120 >/dev/null 2>&1; done
sleep 0.3
T1=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
$A mouse wheel -120 >/dev/null 2>&1
sleep 0.3
T2=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
echo "  after-chat zoom: $T1 -> $T2 zoomed=$([ -n "$T1" ] && [ "$T1" != "$T2" ] && echo YES || echo NO)  gate=$(probe "$GATE")"

echo "[7] pause cycle (Escape x2, proper code)"
$A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true})); window.dispatchEvent(new KeyboardEvent('keyup',{key:'Escape',code:'Escape',bubbles:true}))" >/dev/null 2>&1
sleep 1.2
P1=$(probe '(() => { const g=window.__game; return JSON.stringify({hasDialog:g.scene.hasDialog(), hasScroll:g.scene.hasScroll()}); })()')
echo "  pause open -> $P1"
$A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true})); window.dispatchEvent(new KeyboardEvent('keyup',{key:'Escape',code:'Escape',bubbles:true}))" >/dev/null 2>&1
sleep 1.2
P2S=$(probe '(() => { const g=window.__game; return JSON.stringify({hasDialog:g.scene.hasDialog(), hasScroll:g.scene.hasScroll()}); })()')
echo "  pause close -> $P2S"
for k in 1 2 3 4; do $A mouse wheel 120 >/dev/null 2>&1; done
sleep 0.3
T1=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
$A mouse wheel -120 >/dev/null 2>&1
sleep 0.3
T2=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
echo "  pause-closed zoom: $T1 -> $T2 zoomed=$([ -n "$T1" ] && [ "$T1" != "$T2" ] && echo YES || echo NO)  gate=$(probe "$GATE")"

echo "[8] build-menu-open + hover + leave (W17-A13 release path, REAL menu)"
probe '(() => { const g=window.__game; const s=g.scene;
  const cat=s.find("category-distribution"); if(!cat) return "NO-CAT";
  const p={x:cat.width/2,y:cat.height/2}; cat.localToStageCoordinates(p);
  return JSON.stringify([Math.round(p.x),Math.round(p.y)]); })()' >/dev/null
CX2=$(probe '(() => { const g=window.__game; const s=g.scene;
  const cat=s.find("category-distribution"); if(!cat) return "null";
  const p={x:cat.width/2,y:cat.height/2}; cat.localToStageCoordinates(p);
  return JSON.stringify([Math.round(p.x),Math.round(p.y)]); })()')
CX=$(jget "$CX2" "d[0]"); CY=$(jget "$CX2" "d[1]")
echo "  cat-btn@($CX,$CY)"
if [ -n "$CX" ]; then
  tapxy $CX $CY
  sleep 0.5
  # hover INSIDE the block pane list area (bottom-left region)
  $A mouse move $((CW/8)) $((CH*80/100)) >/dev/null 2>&1; sleep 0.8
  GH=$(probe "$GATE")
  echo "  hover-blockpane gate=$GH"
  for k in 1 2 3 4; do $A mouse wheel 120 >/dev/null 2>&1; done
  sleep 0.3
  T1=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
  $A mouse wheel -120 >/dev/null 2>&1
  sleep 0.3
  T2=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
  echo "  zoom-while-hover-pane: $T1 -> $T2 zoomed=$([ -n "$T1" ] && [ "$T1" != "$T2" ] && echo YES || echo NO) (expect NO if pane holds focus)"
  # leave to center
  $A mouse move $((CW/2)) $((CH/2)) --duration 400 --steps 8 >/dev/null 2>&1; sleep 0.8
  GL=$(probe "$GATE")
  echo "  after-leave gate=$GL"
  for k in 1 2 3 4; do $A mouse wheel 120 >/dev/null 2>&1; done
  sleep 0.3
  T1=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
  $A mouse wheel -120 >/dev/null 2>&1
  sleep 0.3
  T2=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
  echo "  zoom-after-leave: $T1 -> $T2 zoomed=$([ -n "$T1" ] && [ "$T1" != "$T2" ] && echo YES || echo NO)"
  shot 07-buildmenu-open
fi

echo "[9] final"
ERR2=$($A errors 2>/dev/null | head -8)
echo "  errors=[${ERR2:-none}]"
shot 08-final
$A close >/dev/null 2>&1
echo DONE-H1d
