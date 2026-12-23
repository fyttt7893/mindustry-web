#!/bin/bash
# W19-H1 single session: emoji announce + #6 mine-build + #8 wheel sweep (REAL CDP mouse)
export AGENT_BROWSER_EXECUTABLE_PATH=/home/z/.hbw/hbw-main
A="agent-browser --session W19-H1"
R=/home/z/my-project/agent-ctx
shot() { $A screenshot "$R/W19-H1-$1.png" >/dev/null 2>&1; }
probe() { $A eval "$1" 2>/dev/null | rg '.' | tail -1; }
state() { $A eval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : 'none'" 2>/dev/null | rg '.' | tail -1; }

echo "[1] boot"
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 45); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && [ "$S" != '"PLAY"' ] && { shot 01-boot-fail; echo BOOT-FAIL; exit 2; }
shot 01-menu

echo "[2] probe launch GZ (campaign)"
R1=$(probe "(() => { const g=window.__game; const d=g.UI.campaign;
  if(!d || !d.planet) return 'NO-DIALOG';
  const gz=(d.planet.sectors||[]).find(s=>s.preset && s.preset.name==='groundZero');
  if(!gz) return 'NO-GZ';
  d.selectSector(gz); d.playSelected(); return 'LAUNCHING'; })()")
echo "  probe=$R1"
for i in $(seq 1 20); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"PLAY"' ] && { shot 02-launch-fail; echo LAUNCH-FAIL; exit 3; }

echo "[3] landing + announce (emoji fix evidence)"
sleep 3; shot 03-announce-a
sleep 4; shot 03-announce-b
sleep 3
ANN=$(probe '(() => { const g=window.__game; const out=[];
  const walk=(e,d)=>{ if(d>7) return;
    const t=(e as any).text;
    if(typeof t==="string" && t.length>3 && (t.indexOf("Resources")>=0 || t.indexOf("资源")>=0 || t.indexOf("Ground Zero")>=0 || t.indexOf("groundZero")>=0)) out.push(t.slice(0,140));
    (e.children||[]).forEach(c=>walk(c,d+1)); };
  walk(g.scene.root,0); return JSON.stringify(out); })()')
echo "  announce-label=$ANN"
ERR=$($A errors 2>/dev/null | rg -i "emoji|TypeError" | head -3)
echo "  emoji-errors=[${ERR:-none}]"

echo "[4] #6 setup (rules + unlock + geometry)"
P=$(probe '(() => { const g=window.__game;
  g.state.rules.infiniteResources=true;
  const r=g.research; const c=g.content;
  const conv=c.getByName(1,"conveyor");
  if(!conv) return "NO-CONV";
  try { r.unlockContent(conv); } catch(e) { return "UNLOCK-ERR:"+e.message; }
  const u=g.control.playerUnit();
  if(!u) return "NO-UNIT";
  return JSON.stringify({unit:u.type.name, x:Math.round(u.x/8), y:Math.round(u.y/8),
    unlocked:r.placementUnlocked(conv), mineRange:u.type.mineRange, buildRange:u.type.buildRange}); })()')
echo "  setup=$P"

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
  if(!ore) return "NO-VALID-ORE-near-unit";
  if(!spot) return "NO-SPOT";
  const scr=(tx,ty)=>{ const v=g.renderer.worldToScreen((tx+0.5)*8,(ty+0.5)*8);
    const c=document.querySelector("canvas"); const rct=c.getBoundingClientRect();
    return [Math.round(v.x*rct.width/c.width), Math.round(v.y*rct.height/c.height)]; };
  return JSON.stringify({unit:[ux,uy], ore, oreScreen:scr(ore.x,ore.y), spot, spotScreen:scr(spot.x,spot.y)}); })()')
echo "  geo=$P2"

if echo "$P2" | rg -q '"oreScreen"'; then
  OREX=$(echo "$P2" | python3 -c "import json,sys; d=json.loads(json.loads(sys.stdin.read().strip())); print(d['oreScreen'][0])")
  OREY=$(echo "$P2" | python3 -c "import json,sys; d=json.loads(json.loads(sys.stdin.read().strip())); print(d['oreScreen'][1])")
  SPX=$(echo "$P2" | python3 -c "import json,sys; d=json.loads(json.loads(sys.stdin.read().strip())); print(d['spotScreen'][0])")
  SPY=$(echo "$P2" | python3 -c "import json,sys; d=json.loads(json.loads(sys.stdin.read().strip())); print(d['spotScreen'][1])")
  echo "  ore@screen=($OREX,$OREY) spot@screen=($SPX,$SPY)"

  echo "[4a] tap ore -> mine (DOM PointerEvent, 150ms hold)"
  $A eval "(() => { const c=document.querySelector('canvas');
    const fire=(t,x,y,extra)=>c.dispatchEvent(new PointerEvent(t,Object.assign({bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true},extra||{})));
    fire('pointermove',$OREX,$OREY,{buttons:0}); fire('pointerdown',$OREX,$OREY); return 'down'; })()" >/dev/null 2>&1
  sleep 0.15
  $A eval "(() => { const c=document.querySelector('canvas');
    c.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,clientX:$OREX,clientY:$OREY,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 'up'; })()" >/dev/null 2>&1
  sleep 1.0
  M1=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit();
    return JSON.stringify({mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null}); })()')
  echo "  after-tap=$M1"
  if ! echo "$M1" | rg -q '"mineTile":\['; then
    echo "  TAP-CHAIN-MINING-FAILED — direct tryBeginMine fallback"
    FB=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input;
      const w=g.world; const ux=Math.round(u.x/8), uy=Math.round(u.y/8); let ore=null;
      outer: for(let rad=1; rad<14; rad++){ for(let dx=-rad; dx<=rad; dx++) for(let dy=-rad; dy<=rad; dy++){
        const t=w.tile(ux+dx,uy+dy); if(t && t.overlay && t.overlay.itemDrop && t.overlay.itemDrop.name==="copper" && u.validMine(t)){ ore=t; break outer; } } }
      if(!ore) return "NO-ORE";
      const ok=i.tryBeginMine(ore);
      return JSON.stringify({tryBeginMine:ok, mineTile:u.mineTile?[u.mineTile.x,u.mineTile.y]:null}); })()')
    echo "  fallback=$FB"
  fi
  shot 04-mining

  echo "[4b] REAL UI flow: category-distribution -> block-conveyor"
  UIBTN=$(probe '(() => { const g=window.__game; const s=g.scene;
    const cat=s.find("category-distribution"); if(!cat) return "NO-CAT-BTN";
    const p={x:cat.width/2,y:cat.height/2}; cat.localToStageCoordinates(p);
    return JSON.stringify([Math.round(p.x),Math.round(p.y)]); })()')
  echo "  category-btn@$UIBTN"
  if echo "$UIBTN" | rg -q '^\['; then
    CX=$(echo "$UIBTN" | python3 -c "import json,sys; print(json.loads(json.loads(sys.stdin.read().strip()))[0])")
    CY=$(echo "$UIBTN" | python3 -c "import json,sys; print(json.loads(json.loads(sys.stdin.read().strip()))[1])")
    $A eval "(() => { const c=document.querySelector('canvas');
      const fire=(t,x,y,extra)=>c.dispatchEvent(new PointerEvent(t,Object.assign({bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true},extra||{})));
      fire('pointermove',$CX,$CY,{buttons:0}); fire('pointerdown',$CX,$CY); return 1; })()" >/dev/null 2>&1
    sleep 0.15
    $A eval "(() => { const c=document.querySelector('canvas');
      c.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,clientX:$CX,clientY:$CY,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1
    sleep 0.8
    BLKBTN=$(probe '(() => { const g=window.__game; const s=g.scene;
      const b=s.find("block-conveyor"); if(!b) return "NO-BLOCK-BTN";
      const p={x:b.width/2,y:b.height/2}; b.localToStageCoordinates(p);
      return JSON.stringify([Math.round(p.x),Math.round(p.y)]); })()')
    echo "  block-btn@$BLKBTN"
    if echo "$BLKBTN" | rg -q '^\['; then
      BX=$(echo "$BLKBTN" | python3 -c "import json,sys; print(json.loads(json.loads(sys.stdin.read().strip()))[0])")
      BY=$(echo "$BLKBTN" | python3 -c "import json,sys; print(json.loads(json.loads(sys.stdin.read().strip()))[1])")
      $A eval "(() => { const c=document.querySelector('canvas');
        const fire=(t,x,y,extra)=>c.dispatchEvent(new PointerEvent(t,Object.assign({bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true},extra||{})));
        fire('pointermove',$BX,$BY,{buttons:0}); fire('pointerdown',$BX,$BY); return 1; })()" >/dev/null 2>&1
      sleep 0.15
      $A eval "(() => { const c=document.querySelector('canvas');
        c.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,clientX:$BX,clientY:$BY,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1
      sleep 0.8
      PK=$(probe '(() => { const g=window.__game;
        return JSON.stringify({placing:g.control.isPlacing(), block:g.control.selectedBlock()?g.control.selectedBlock().name:null}); })()')
      echo "  after-menu=$PK (REAL-UI)"
      shot 04b-menu-picked
    else
      echo "  BLOCK-BTN-MISS — API fallback pickBlock"
      PF=$(probe '(() => { const g=window.__game; const conv=g.content.getByName(1,"conveyor");
        g.control.pickBlock(conv); return JSON.stringify({placing:g.control.isPlacing()}); })()')
      echo "  api-pick=$PF"
    fi
  else
    echo "  CAT-BTN-MISS — API fallback pickBlock"
    PF=$(probe '(() => { const g=window.__game; const conv=g.content.getByName(1,"conveyor");
      g.control.pickBlock(conv); return JSON.stringify({placing:g.control.isPlacing()}); })()')
    echo "  api-pick=$PF"
  fi

  echo "[4c] WHILE MINING: click build spot (DOM PointerEvent, 150ms hold)"
  $A eval "(() => { const c=document.querySelector('canvas');
    const fire=(t,x,y,extra)=>c.dispatchEvent(new PointerEvent(t,Object.assign({bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true},extra||{})));
    fire('pointermove',$SPX,$SPY,{buttons:0}); fire('pointerdown',$SPX,$SPY); return 1; })()" >/dev/null 2>&1
  sleep 0.15
  $A eval "(() => { const c=document.querySelector('canvas');
    c.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,clientX:$SPX,clientY:$SPY,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1
  sleep 1.0
  B1=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input;
    return JSON.stringify({plans:i.plans.length, plan0:i.plans[0]?[i.plans[0].x,i.plans[0].y,i.plans[0].block?i.plans[0].block.name:null]:null,
      mode:i.mode, mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null, actively:u?u.activelyBuilding():null}); })()')
  echo "  after-click=$B1"
  sleep 3
  B2=$(probe '(() => { const g=window.__game; const w=g.world; const u=g.control.playerUnit(); const i=g.control.input;
    const i0=i.plans[0]; const site=i0?w.tile(i0.x,i0.y):null; const sb=site?site.block():null;
    return JSON.stringify({plans:i.plans.length, siteBlock:sb?sb.name:null, progress:i0?i0.progress:null,
      mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null, actively:u?u.activelyBuilding():null}); })()')
  echo "  after-4s=$B2"
  sleep 5
  B3=$(probe '(() => { const g=window.__game; const w=g.world; const u=g.control.playerUnit(); const i=g.control.input;
    const i0=i.plans[0]; const site=i0?w.tile(i0.x,i0.y):null; const sb=site?site.block():null;
    return JSON.stringify({plans:i.plans.length, siteBlock:sb?sb.name:null, progress:i0?i0.progress:null,
      mining:u?u.mining():null, actively:u?u.activelyBuilding():null}); })()')
  echo "  after-9s=$B3"
  shot 05-build-while-mining
  sleep 6
  B4=$(probe '(() => { const g=window.__game; const w=g.world; const u=g.control.playerUnit(); const i=g.control.input;
    const i0=i.plans[0]; const site=i0?w.tile(i0.x,i0.y):null; const sb=site?site.block():null;
    return JSON.stringify({plans:i.plans.length, siteBlock:sb?sb.name:null, progress:i0?i0.progress:null,
      mineTile:u&&u.mineTile?[u.mineTile.x,u.mineTile.y]:null, mining:u?u.mining():null}); })()')
  echo "  after-15s=$B4"
  shot 06-build-done
else
  echo "  GEO-FAIL — cannot test #6 flow"
fi

echo "[4d] DOM overlay audit"
DOM=$(probe '(() => { const pts=[[640,288],[100,500],[1230,530],[40,40]];
  return JSON.stringify(pts.map(p=>{ const els=document.elementsFromPoint(p[0],p[1]).slice(0,3).map(e=>e.tagName+"."+(e.id||e.className||"").toString().slice(0,24)); return {p:p, els:els}; })); })()')
echo "  dom=$DOM"

echo "[5] #8 wheel zoom sweep (REAL CDP mouse wheel)"
GATE='(() => { const g=window.__game; const i=g.control.input; const s=g.scene;
  const f=s.getScrollFocus();
  return JSON.stringify({hasScroll:s.hasScroll(),
    focus:f?(((f.constructor&&f.constructor.name)||"?")+(f.name?("/"+f.name):"")+"@"+[Math.round(f.x),Math.round(f.y),Math.round(f.width),Math.round(f.height)]):null,
    hasDialog:s.hasDialog(), chat:(g.UI.chatfrag&&g.UI.chatfrag.shown())||false,
    placing:i.isPlacing(), block:i.selectedBlock?null:null, mode:i.mode, selPlans:i.selectPlans.length, plans:i.plans.length}); })()'
zoomcheck() {
  LBL=$1; X=$2; Y=$3
  $A mouse move $X $Y >/dev/null 2>&1; sleep 0.6
  # wheel OUT x4 (reach min clamp), then IN x1 -> must change unless gated
  for k in 1 2 3 4; do $A mouse wheel 120 >/dev/null 2>&1; done
  sleep 0.4
  T1=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
  $A mouse wheel -120 >/dev/null 2>&1
  sleep 0.4
  T2=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
  G=$(probe "$GATE")
  ZOOMED=$([ "$T1" != "$T2" ] && echo YES || echo NO)
  echo "  $LBL ($X,$Y): ts $T1 -> $T2 zoomed=$ZOOMED  gate=$G"
}
zoomcheck center-map 640 288
zoomcheck blockpane-1 100 500
zoomcheck blockpane-2 160 460
zoomcheck category-area 250 470
zoomcheck minimap-tr 1230 60
zoomcheck itembar-br 1230 530
zoomcheck hud-top-left 60 30
zoomcheck hud-top-right 1240 25
zoomcheck chat-bl 80 560
zoomcheck back-center 640 288

echo "[6] dialog cycle zoom checks"
keycycle() {
  K=$1; N=$2
  $A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'$K',bubbles:true})); window.dispatchEvent(new KeyboardEvent('keyup',{key:'$K',bubbles:true}))" >/dev/null 2>&1
  sleep 1.2
  RD=$(probe '(() => { const g=window.__game; return JSON.stringify({isGame:g.state.isGame, hasDialog:g.scene.hasDialog(), hasScroll:g.scene.hasScroll()}); })()')
  echo "  $N open -> $RD"
  $A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); window.dispatchEvent(new KeyboardEvent('keyup',{key:'Escape',bubbles:true}))" >/dev/null 2>&1
  sleep 1.2
  $A mouse move 640 288 >/dev/null 2>&1; sleep 0.3
  for k in 1 2 3 4; do $A mouse wheel 120 >/dev/null 2>&1; done
  sleep 0.3
  T1=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
  $A mouse wheel -120 >/dev/null 2>&1
  sleep 0.3
  T2=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
  G=$(probe "$GATE")
  echo "  $N closed: ts $T1 -> $T2 zoomed=$([ "$T1" != "$T2" ] && echo YES || echo NO)  gate=$G"
}
$A mouse move 640 288 >/dev/null 2>&1
keycycle m minimap
keycycle j research
keycycle n planet
keycycle Escape pause

echo "[7] chat open/close zoom"
$A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); window.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true}))" >/dev/null 2>&1
sleep 1.0
CH=$(probe '(() => { const g=window.__game; return JSON.stringify({chat:g.UI.chatfrag.shown(), hasField:g.scene.hasField()}); })()')
echo "  chat open -> $CH"
$A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); window.dispatchEvent(new KeyboardEvent('keyup',{key:'Escape',bubbles:true}))" >/dev/null 2>&1
sleep 1.0
CH2=$(probe '(() => { const g=window.__game; return JSON.stringify({chat:g.UI.chatfrag.shown(), hasField:g.scene.hasField()}); })()')
echo "  chat close -> $CH2"
for k in 1 2 3 4; do $A mouse wheel 120 >/dev/null 2>&1; done
sleep 0.3
T1=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
$A mouse wheel -120 >/dev/null 2>&1
sleep 0.3
T2=$(probe '(() => { return ""+window.__game.renderer.targetscale; })()')
echo "  after-chat zoom: ts $T1 -> $T2 zoomed=$([ "$T1" != "$T2" ] && echo YES || echo NO)"

echo "[8] final errors + close"
ERR2=$($A errors 2>/dev/null | head -8)
echo "  errors=[${ERR2:-none}]"
shot 07-final
$A close >/dev/null 2>&1
echo DONE-H1
