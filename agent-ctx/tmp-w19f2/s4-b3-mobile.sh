#!/bin/bash
# W19-F2 session4: B3-#32-36 mobile (iPhone 14 device emulation)
source /home/z/my-project/agent-ctx/tmp-w19f2/lib.sh
IB() { probe '(() => { const g=window.__game; if(!g) return "dead"; let out=[];
  const walk=(el)=>{ let vis=true,p=el; while(p){ if(p.visible===false){vis=false;break;} p=p.parent; }
    if(vis && el.constructor && /ImageButton|Button/.test(el.constructor.name)){
      const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});
      out.push(Math.round(c.x)+","+Math.round(c.y)+" "+Math.round(el.width)+"x"+Math.round(el.height)); }
    (el.children||[]).forEach(walk); };
  walk(g.scene.root); return out.slice(0,40).join(" "); })()'; }

echo "[1] device iPhone 14 + boot (?device=mobile forces mobile mode at module load)"
$A set device "iPhone 14" >/dev/null 2>&1
sleep 1
$A open "http://localhost:3000/?device=mobile" >/dev/null 2>&1
S=none
for i in $(seq 1 25); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && { shot 22-mobile-boot-fail; echo "BOOT-FAIL"; exit 2; }
probe '(() => { const g=window.__game; return "vp:"+g.Core.graphics.width+"x"+g.Core.graphics.height; })()'
sleep 1; shot 22-mobile-menu

echo "[2] enter game via probe launch GZ"
probe "(() => { const g=window.__game; const d=g.UI.campaign;
  const gz=d.planet.sectors.find(s=>s.preset && s.preset.name==='groundZero');
  if(!gz) return 'NO-GZ';
  d.selectSector(gz); d.playSelected(); return 'LAUNCHING'; })()" >/dev/null
for i in $(seq 1 16); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"PLAY"' ] && { shot 23-mobile-launch-fail; echo "LAUNCH-FAIL"; exit 3; }
sleep 3.5
shot 23-mobile-ingame
dumpq u1
echo "  buttons(top): $(IB | head -c 400)"

echo "[3] #32 pause button tap test"
# pause = top-right ImageButton (mobile HUD). Try candidates in top-right quadrant
PXY=$(probe '(() => { const g=window.__game; let out=[];
  const walk=(el)=>{ let vis=true,p=el; while(p){ if(p.visible===false){vis=false;break;} p=p.parent; }
    if(vis && el.constructor && el.constructor.name==="ImageButton"){
      const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});
      if(c.y<100 && c.x>g.Core.graphics.width-200) out.push(Math.round(c.x)+","+Math.round(c.y)); }
    (el.children||[]).forEach(walk); };
  walk(g.scene.root); return out.slice(0,4).join(" "); })()')
echo "  pause-candidates=$PXY"
FIRST=$(echo "$PXY" | awk '{print $1}')
if [ -n "$FIRST" ] && [ "$FIRST" != "" ]; then
  PX=$(echo "$FIRST" | cut -d, -f1); PY=$(echo "$FIRST" | cut -d, -f2)
  echo "  tapping pause @ $PX,$PY"
  probeClick $PX $PY
  sleep 1.2
  PSTATE=$(probe '(() => { const g=window.__game; return g.state.isPaused?"PAUSED":"running"; })()')
  echo "  pause-state=$PSTATE"
  shot 24-mobile-pausemenu
  # unpause via menu Resume button if paused
  if [ "$PSTATE" = '"PAUSED"' ]; then
    dumpq u2
    RB=$(btn 'Resume|Back|继续|返回' u2)
    [ -n "$RB" ] && clickxy $RB >/dev/null; sleep 1.0
    probe '(() => { const g=window.__game; return g.state.isPaused?"still-paused":"resumed"; })()'
  fi
else
  echo "  no pause button found — screenshot for record"
  shot 24-mobile-nopausebtn
fi

echo "[4] #33 item bar categories"
shot 25-mobile-itembar
# zoom into bottom strip
probe '(() => { const g=window.__game; return "ok"; })()' >/dev/null
sleep 0.5

echo "[5] #34/35/36 build preview phase"
# tap build menu category (bottom-right cluster) — find the category icon buttons
CB=$(probe '(() => { const g=window.__game; const W=g.Core.graphics.width, H=g.Core.graphics.height;
  let out=[];
  const walk=(el)=>{ let vis=true,p=el; while(p){ if(p.visible===false){vis=false;break;} p=p.parent; }
    if(vis && el.constructor && el.constructor.name==="ImageButton"){
      const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});
      if(c.x>W-120 && c.y>H-400) out.push(Math.round(c.x)+","+Math.round(c.y)); }
    (el.children||[]).forEach(walk); };
  walk(g.scene.root); return out.slice(0,10).join(" "); })()')
echo "  category-btns=$CB"
FIRSTC=$(echo "$CB" | awk '{print $1}')
if [ -n "$FIRSTC" ] && [ "$FIRSTC" != "" ]; then
  CX=$(echo "$FIRSTC" | cut -d, -f1); CY=$(echo "$FIRSTC" | cut -d, -f2)
  probeClick $CX $CY; sleep 1.2
  shot 26-mobile-blockmenu
  # tap first block in the grid (center-right area) — use a block button probe
  BB=$(probe '(() => { const g=window.__game; const W=g.Core.graphics.width, H=g.Core.graphics.height;
    let out=[];
    const walk=(el)=>{ let vis=true,p=el; while(p){ if(p.visible===false){vis=false;break;} p=p.parent; }
      if(vis && el.constructor && /Button/.test(el.constructor.name) && el.width>40 && el.width<120){
        const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});
        if(c.x>W-260 && c.y>H-300) out.push(Math.round(c.x)+","+Math.round(c.y)); }
      (el.children||[]).forEach(walk); };
    walk(g.scene.root); return out.slice(0,10).join(" "); })()')
  echo "  block-btns=$BB"
  FIRSTB=$(echo "$BB" | awk '{print $1}')
  if [ -n "$FIRSTB" ] && [ "$FIRSTB" != "" ]; then
    BX=$(echo "$FIRSTB" | cut -d, -f1); BY=$(echo "$FIRSTB" | cut -d, -f2)
    probeClick $BX $BY; sleep 1.0
    shot 27-mobile-buildpreview
    # tap world to place a plan -> mobile preview stage (confirm/cancel UI)
    probeClick 250 300; sleep 1.2
    shot 28-mobile-preview-stage
    # preview-stage buttons (bottom area ImageButtons/Buttons)
    PB2=$(probe '(() => { const g=window.__game; const W=g.Core.graphics.width, H=g.Core.graphics.height;
      let out=[];
      const walk=(el)=>{ let vis=true,p=el; while(p){ if(p.visible===false){vis=false;break;} p=p.parent; }
        if(vis && el.constructor && /Button/.test(el.constructor.name)){
          const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});
          if(c.y>H-160) out.push(Math.round(c.x)+","+Math.round(c.y)); }
        (el.children||[]).forEach(walk); };
      walk(g.scene.root); return out.slice(0,12).join(" "); })()')
    echo "  preview-btns=$PB2"
    # #36 swipe: shift preview position — mouse drag on world
    $A mouse move 250 300 >/dev/null 2>&1; sleep 0.3
    $A mouse down left >/dev/null 2>&1; sleep 0.2
    $A mouse move 320 340 >/dev/null 2>&1; sleep 0.4
    shot 29-mobile-swipe-mid
    $A mouse up left >/dev/null 2>&1; sleep 0.6
    shot 29-mobile-swipe-after
    # cancel the placement (tap first preview button — typically checkmark/cancel pair)
    FIRSTP=$(echo "$PB2" | awk '{print $1}')
    if [ -n "$FIRSTP" ] && [ "$FIRSTP" != "" ]; then
      PX2=$(echo "$FIRSTP" | cut -d, -f1); PY2=$(echo "$FIRSTP" | cut -d, -f2)
      probeClick $PX2 $PY2; sleep 0.8
      shot 30-mobile-preview-cancel
    fi
  fi
fi
echo DONE-S4
