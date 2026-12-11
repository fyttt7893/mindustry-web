#!/bin/bash
# W20R-R3c S8+S12: #8 wheel zoom burst + #12 conduit drag + #14 router preview + #31 conduit preview
source /home/z/my-project/agent-ctx/tmp-w20r3c/lib.sh W20R-R3c

pyget() { python3 -c "import json,sys; s=sys.stdin.read().strip(); d=None
for _ in range(3):
    try:
        d=json.loads(s)
        if isinstance(d,str): s=d; continue
        break
    except Exception: break
print($1 if isinstance(d,dict) else '')"; }

ZOOM='(() => { const g=window.__game; const r=g.renderer; return JSON.stringify({target:Math.round(r.targetscale*1000)/1000}); })()'
wheel() { $A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:$1,deltaMode:0,clientX:400,clientY:225}));
  return 1; })()" >/dev/null 2>&1; }

$A set viewport 800 450 >/dev/null 2>&1
$A open "http://localhost:3000/" >/dev/null 2>&1
S=$(waitmenu 60); echo "boot=$S"
[ "$S" != "MENU" ] && { echo ABORT; exit 1; }

echo "=== enter custom game (UI.custom -> Islands -> Play) ==="
pval '(() => { window.__game.UI.custom.show(); return "shown"; })()' >/dev/null; sleep 1.5
CARD=$(pval '(() => { const g=window.__game; const out=[];
  const walk=(el)=>{ let vis=true,p=el; while(p){ if(p.visible===false){vis=false;break;} p=p.parent; }
    if(vis&&el.constructor&&/^(TextButton|ImageButton|Label)$/.test(el.constructor.name||"")){ const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});
      const t=String(el.getText?el.getText():(el.text||"")).trim(); if(t) out.push({t:t.slice(0,30),x:Math.round(c.x),y:Math.round(c.y)}); }
    (el.children||[]).forEach(walk); };
  walk(g.scene.root); return JSON.stringify(out); })()' | pyget "next((e['x'],e['y']) for e in d if 'Islands' in e.get('t','')))")
CX=${CARD% *}; CY=${CARD#* }
echo "card=($CX,$CY)"
if [ -n "$CX" ]; then clickxy $CX $CY; sleep 1.5
  PB=$(pval '(() => { const g=window.__game; const out=[];
    const walk=(el)=>{ let vis=true,p=el; while(p){ if(p.visible===false){vis=false;break;} p=p.parent; }
      if(vis&&el.constructor&&el.constructor.name==="TextButton"){ const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});
        const t=String(el.getText?el.getText():"").trim(); if(t) out.push({t:t.slice(0,20),x:Math.round(c.x),y:Math.round(c.y)}); }
      (el.children||[]).forEach(walk); };
    walk(g.scene.root); return JSON.stringify(out); })()' | pyget "next((e['x'],e['y']) for e in d if e.get('t','')=='Play')")
  echo "play=($PB)"
  if [ -n "$PB" ]; then clickxy ${PB% *} ${PB#* }; fi
fi
S=none; for i in $(seq 1 40); do sleep 2; S=$(state); [ "$S" = "PLAY" ] && break; done
echo "game=$S"
[ "$S" != "PLAY" ] && { shot 08-enter-fail; echo GAME-FAIL; exit 1; }
for i in $(seq 1 20); do sleep 1.5; U=$(pval '(() => { const g=window.__game; const u=g.control.playerUnit(); return u&&!g.control.input.locked()?"READY":"w"; })()'); [ "$U" = '"READY"' ] && break; done
echo "unit=$U"
$A eval "(() => { window.__game.state.rules.infiniteResources=true; return 1; })()" >/dev/null 2>&1
sleep 0.5

echo "=== #16 HUD normal render check (screenshot) ==="
shot 16-00-hud-normal

echo "=== #8 wheel zoom burst ==="
$A eval "(() => { window.__game.renderer.setScale(3); return 1; })()" >/dev/null 2>&1; sleep 0.4
echo "zoom-base=$(pval "$ZOOM")"
shot 08-00-zoom-base
ZL=""
for i in 1 2 3 4 5 6 7 8; do wheel -120; sleep 0.06; ZL="$ZL $(pval "$ZOOM" | pyget "d['target']")"; done
echo "zoom-in-burst:$ZL"
shot 08-01-zoom-after-in
ZL2=""
for i in 1 2 3 4 5 6 7 8; do wheel 120; sleep 0.06; ZL2="$ZL2 $(pval "$ZOOM" | pyget "d['target']")"; done
echo "zoom-out-burst:$ZL2"
$A eval "(() => { const c=document.querySelector('canvas');
  for(let i=0;i<8;i++) c.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:-120,deltaMode:0,clientX:400,clientY:225}));
  return 1; })()" >/dev/null 2>&1
sleep 0.6
echo "zoom-sametick8=$(pval "$ZOOM")"
shot 08-02-zoom-sametick

echo "=== #12 conduit drag line (from liquid-source anchor) ==="
# move to center, read cursor tile
$A mouse move 400 225 >/dev/null 2>&1; sleep 0.5
CT=$(pval '(() => { const g=window.__game; const ih=g.control.input; const w=ih.mouseWorldAt(400,225);
  return JSON.stringify({tx:Math.floor(w.x/8), ty:Math.floor(w.y/8), zoom:Math.round(g.renderer.camera.zoom*100)/100}); })()')
echo "cursor-tile=$CT"
TX=$(echo "$CT" | pyget "d['tx']"); TY=$(echo "$CT" | pyget "d['ty']")
TPX=$(echo "$CT" | pyget "Math.round(d['zoom']*8)")
echo "tile=($TX,$TY) tpx=$TPX"
# place liquid-source 2 tiles LEFT of drag start as the anchor (test setup)
$A eval "(() => { const g=window.__game; const t=g.world.tiles; const b=g.content.getByName(1,'liquid-source'); const team=g.content.getByName(15,'sharded');
  const tile=t.get($TX-2,$TY); if(!tile||!b) return JSON.stringify({err:!tile?'no-tile':'no-block'});
  tile.setBlock(b, team, 0); return JSON.stringify({anchor:'liquid-source', at:($TX-2)+','+$TY}); })()" 2>/dev/null | rg '.' | tail -1
sleep 0.5
# pick conduit via inputhandler.pickBlock (build-menu equivalent)
$A eval "(() => { const g=window.__game; const b=g.content.getByName(1,'conduit'); if(!b) return 'no-conduit';
  g.control.input.pickBlock(b); return JSON.stringify({picked:g.control.input.block.name, placing:g.control.input.isPlacing()}); })()" 2>/dev/null | rg '.' | tail -1
sleep 0.5
# CDP drag: press at center, drag right ~6 tiles
$A mouse down left >/dev/null 2>&1; sleep 0.3
$A mouse move $((400+2*TPX)) 225 >/dev/null 2>&1; sleep 0.35
shot 12-00-drag-preview-mid
echo "lineplans-mid=$(pval '(() => { const g=window.__game; const ip=g.control.input; return JSON.stringify({lineN: ip.linePlans? ip.linePlans.length : -1, mode: ip.mode, selectX: ip.selectX, cursor: ip.cursorTileX()+\",\"+ip.cursorTileY()}); })()' | sed 's/\\\"/\"/g')"
$A mouse move $((400+4*TPX)) 225 >/dev/null 2>&1; sleep 0.35
$A mouse move $((400+6*TPX)) 225 >/dev/null 2>&1; sleep 0.35
shot 12-01-drag-preview-end
echo "lineplans-end=$(pval '(() => { const g=window.__game; const ip=g.control.input; return JSON.stringify({lineN: ip.linePlans? ip.linePlans.length : -1}); })()')"
$A mouse up left >/dev/null 2>&1; sleep 1.5
echo "tiles-after-drag=$(pval '(() => { const g=window.__game; const t=g.world.tiles; const out=[];
  for(let dx=-2;dx<9;dx++){ const tl=t.get($TX+dx,$TY); const b=tl&&tl.build&&tl.build.block; out.push((dx<0?"":(dx-0)+"=")+(b?b.name:"-")); }
  return JSON.stringify({row: out}); })()')"
shot 12-02-after-drag-placed

echo "=== #14 router placement preview (ghost follows cursor) ==="
$A eval "(() => { const g=window.__game; const b=g.content.getByName(1,'router'); if(!b) return 'no-router';
  g.control.input.pickBlock(b); return JSON.stringify({picked:g.control.input.block.name, placing:g.control.input.isPlacing()}); })()" 2>/dev/null | rg '.' | tail -1
sleep 0.4
$A mouse move 500 240 >/dev/null 2>&1; sleep 0.6
shot 14-00-router-ghost-a
$A mouse move 580 260 >/dev/null 2>&1; sleep 0.6
shot 14-01-router-ghost-b

echo "=== #31 conduit drag preview connection (re-drag, hold for shot) ==="
$A eval "(() => { const g=window.__game; const b=g.content.getByName(1,'conduit'); g.control.input.pickBlock(b); return 1; })()" >/dev/null 2>&1
sleep 0.3
$A mouse move 400 300 >/dev/null 2>&1; sleep 0.4
CT2=$(pval '(() => { const g=window.__game; const ih=g.control.input; const w=ih.mouseWorldAt(400,300);
  return JSON.stringify({tx:Math.floor(w.x/8), ty:Math.floor(w.y/8)}); })()')
TX2=$(echo "$CT2" | pyget "d['tx']"); TY2=$(echo "$CT2" | pyget "d['ty']")
$A mouse down left >/dev/null 2>&1; sleep 0.3
$A mouse move $((400+3*TPX)) 300 >/dev/null 2>&1; sleep 0.5
shot 31-00-conduit-drag-preview
echo "preview-31=$(pval '(() => { const g=window.__game; const ip=g.control.input; return JSON.stringify({lineN: ip.linePlans? ip.linePlans.length : -1, selPlacing: ip.isPlacing()}); })()')"
$A mouse up left >/dev/null 2>&1; sleep 1.2
echo "tiles-31=$(pval '(() => { const g=window.__game; const t=g.world.tiles; const out=[];
  for(let dx=0;dx<6;dx++){ const tl=t.get($TX2+dx,$TY2); const b=tl&&tl.build&&tl.build.block; out.push(b?b.name:"-"); }
  return JSON.stringify({row: out}); })()')"
shot 31-01-after-place
ERR=$($A errors 2>/dev/null | head -5)
echo "errors=[${ERR:-none}]"
echo DONE-S8C12C
