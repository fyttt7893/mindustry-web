#!/bin/bash
# W20-A1 r1: live repro of mine/build mutual exclusion — API-inject path first
unset AGENT_BROWSER_EXECUTABLE_PATH
A="agent-browser --session W20-A1"
R=/home/z/my-project/agent-ctx
shot() { $A screenshot "$R/W20-A1i-$1.png" >/dev/null 2>&1; }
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

echo "[1] boot"
$A set viewport 800 450 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 45); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && [ "$S" != '"PLAY"' ] && { shot 01-boot-fail; echo BOOT-FAIL; exit 2; }

echo "[2] custom game entry"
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
  # open the map (needs 2 clicks: select card then play)
  $A eval "(() => { const c=document.querySelector('canvas');
    c.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:$CCX,clientY:$CCY,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1; sleep 0.3
  $A eval "(() => { const c=document.querySelector('canvas');
    c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:$CCX,clientY:$CCY,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1
  sleep 0.15
  $A eval "(() => { const c=document.querySelector('canvas');
    c.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,clientX:$CCX,clientY:$CCY,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1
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
    $A eval "(() => { const c=document.querySelector('canvas');
    c.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:$PX,clientY:$PY,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1; sleep 0.3
    $A eval "(() => { const c=document.querySelector('canvas');
    c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:$PX,clientY:$PY,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1
    sleep 0.15
    $A eval "(() => { const c=document.querySelector('canvas');
    c.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,clientX:$PX,clientY:$PY,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1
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

echo "[3] geometry: ore + build spot + resource check (NO infiniteResources)"
GEO=$(probe '(() => { const g=window.__game; const w=g.world; const i=g.control.input;
  const u=g.control.playerUnit(); if(!u) return "NO-UNIT";
  const conv=g.content.getByName(1,"conveyor");
  const copper=g.content.getByName(0,"copper");
  const core=u.team.data().core();
  // ensure core has copper for the conveyor site (does NOT touch rules)
  try { core.items.add(copper, 200); } catch(e) { return "NO-CORE:"+e; }
  try { g.research.unlockContent(conv); } catch(e) {}
  const ux=Math.round(u.x/8), uy=Math.round(u.y/8);
  let ore=null, spot=null;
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
      if(!i.validPlace(x,y,conv,0,null,true)) continue;
      spot={x,y}; break;
    }
  }
  if(!ore) return "NO-ORE";
  if(!spot) return "NO-SPOT";
  const d=Math.hypot((spot.x-ux)*8,(spot.y-uy)*8);
  return JSON.stringify({ore, spot, unitTile:[ux,uy], dist:d.toFixed(0),
    buildRange:u.type.buildRange, mineRange:u.type.mineRange,
    rules:{inf:!!g.state.rules.infiniteResources, instant:!!g.state.rules.instantBuild, editor:!!g.state.rules.editor},
    utype:u.type.name}); })()')
echo "  geo=$GEO"
ORET=$(jget "$GEO" "d['ore']['x']+','+d['ore']['y']")
SPOTT=$(jget "$GEO" "d['spot']['x']+','+d['spot']['y']")
if [ -z "$SPOTT" ]; then echo "  GEO-FAIL"; $A close >/dev/null 2>&1; exit 4; fi

echo "[4] PHASE A — API inject: begin mining, then queue a plan"
# 4a. begin mining via the REAL input API
M0=$(probe "(() => { const g=window.__game; const w=g.world; const i=g.control.input; const u=g.control.playerUnit();
  const [ox,oy]=[$ORET].map(s=>s.split(',').map(Number))[0];
  const tile=w.tile(ox,oy);
  const ok=i.tryBeginMine(tile);
  return JSON.stringify({ok, mineTile:u.mineTile?[u.mineTile.x,u.mineTile.y]:null}); })()")
echo "  begin-mine=$M0"
sleep 1.2
M1=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input;
  return JSON.stringify({t1:u.mineTimer.toFixed(2), mining:u.mining(), actively:u.activelyBuilding(), pab:i.playerActivelyBuilding(), plans:i.plans.length}); })()')
sleep 1.2
M2=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input;
  return JSON.stringify({t2:u.mineTimer.toFixed(2), mining:u.mining()}); })()')
echo "  mine-progress=$M1 $M2 (mining should be true, timer rising)"

# 4b. queue a build plan while mining (pickBlock + placeAt = the end of the real UI chain)
SHOTDONE=1
spotx=$(echo "$SPOTT" | cut -d, -f1); spoty=$(echo "$SPOTT" | cut -d, -f2)
Q0=$(probe "(() => { const g=window.__game; const i=g.control.input;
  g.control.pickBlock(g.content.getByName(1,\"conveyor\"));
  g.control.placeAt($spotx, $spoty);
  return JSON.stringify({placing:g.control.isPlacing(), plans:i.plans.length, plan0:i.plans[0]?[i.plans[0].x,i.plans[0].y]:null}); })()")
echo "  queue-plan=$Q0"
sleep 0.6
S1=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input;
  const core=u.team.data().core();
  return JSON.stringify({mining:u.mining(), actively:u.activelyBuilding(), pab:i.playerActivelyBuilding(),
    plans:i.plans.length, site:i.activeSite?true:false, mineTile:u.mineTile?[u.mineTile.x,u.mineTile.y]:null,
    t:u.mineTimer.toFixed(2), cu:core.items.get(g.content.getByName(0,"copper"))}); })()')
echo "  +0.6s=$S1"
shot 10-queued
sleep 2
S2=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input; const w=g.world;
  const p=i.plans[0]; const tile=p?w.tile(p.x,p.y):null; const sb=tile?tile.block():null;
  return JSON.stringify({mining:u.mining(), actively:u.activelyBuilding(), pab:i.playerActivelyBuilding(),
    plans:i.plans.length, site:i.activeSite?true:false, siteBlock:sb?sb.name:null, prog:p?p.progress.toFixed(3):null,
    t:u.mineTimer.toFixed(2)}); })()')
echo "  +2.6s=$S2"
shot 11-building
sleep 3
S3=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input; const w=g.world;
  const p=i.plans[0]; const tile=p?w.tile(p.x,p.y):null; const sb=tile?tile.block():null;
  return JSON.stringify({mining:u.mining(), actively:u.activelyBuilding(), pab:i.playerActivelyBuilding(),
    plans:i.plans.length, siteBlock:sb?sb.name:null, prog:p?p.progress.toFixed(3):null,
    t:u.mineTimer.toFixed(2), mineTile:u.mineTile?[u.mineTile.x,u.mineTile.y]:null}); })()')
echo "  +5.6s=$S3 (Java: mining false while site progresses; resumes when plans empty)"

echo "[5] probe diagnostics (whichever branch)"
D=$(probe '(() => { const g=window.__game; const i=g.control.input; const u=g.control.playerUnit();
  const match=i.playerUnit()===u;
  let probeRef=null; try { probeRef=(require===undefined)?null:null; } catch(e){}
  // read the probe indirectly: u.activelyBuilding on a player unit goes through it
  const p=i.playerActivelyBuilding();
  return JSON.stringify({unitMatch:match, pab:p, isBuilding:i.isBuilding,
    plans:i.plans.length, site:i.activeSite?true:false, updateBuilding:u.updateBuilding,
    unitClass:u.constructor.name}); })()')
echo "  diag=$D"

echo "[6] finish building -> mining resume?"
probe '(() => { const g=window.__game; g.state.rules.infiniteResources=true; return "inf-on"; })()' >/dev/null
sleep 2.5
F1=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); const i=g.control.input;
  return JSON.stringify({mining:u.mining(), actively:u.activelyBuilding(), plans:i.plans.length,
    mineTile:u.mineTile?[u.mineTile.x,u.mineTile.y]:null, t:u.mineTimer.toFixed(2)}); })()')
echo "  after-finish=$F1"
sleep 1.5
F2=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit();
  return JSON.stringify({mining:u.mining(), t:u.mineTimer.toFixed(2)}); })()')
echo "  resume-check=$F2 (Java: mining resumes, timer rises again)"
shot 12-resumed

ERR=$($A errors 2>/dev/null | head -6)
echo "[7] errors=[${ERR:-none}]"
$A close >/dev/null 2>&1
echo DONE-A1R1
