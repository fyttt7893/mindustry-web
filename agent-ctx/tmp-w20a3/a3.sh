#!/bin/bash
# W20-A3 browser verification: ?mdtx=true feature pass + vanilla no-param control.
export AGENT_BROWSER_EXECUTABLE_PATH=/home/z/.hbw/hbw-main
A="agent-browser --session W20-A3"
R=/home/z/my-project/agent-ctx
shot() { $A screenshot "$R/W20-A3-$1.png" >/dev/null 2>&1; }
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
waitplay() { for i in $(seq 1 20); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
  for i in $(seq 1 30); do sleep 1.5; U=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit();
  return u && !g.control.input.locked() ? "READY" : "w"; })()'); [ "$U" = '"READY"' ] && break; done; }
launchgz() { probe "(() => { const g=window.__game; const d=g.UI.campaign;
  const gz=(d.planet.sectors||[]).find(s=>s.preset && s.preset.name==='groundZero');
  if(!gz) return 'NO-GZ';
  d.selectSector(gz); d.playSelected(); return 'ok'; })()" >/dev/null; }

echo "=== PHASE A: ?mdtx=true ==="
$A set viewport 800 450 >/dev/null 2>&1
$A open 'http://localhost:3000/?mdtx=true' >/dev/null 2>&1
S=none
for i in $(seq 1 45); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
echo "[A1] state=$S"
[ "$S" != '"MENU"' ] && [ "$S" != '"PLAY"' ] && { shot 01-mdtx-boot-fail; echo BOOT-FAIL; exit 2; }
shot 01-mdtx-menu

echo "[A2] MDTX strip present in scene (menu, invisible)?"
STRIP=$(probe '(() => { const g=window.__game; const out=[];
  const walk=(e,d)=>{ if(d>12) return;
    if(e && typeof e.getText==="function"){ const t=String(e.getText()); if(t.indexOf("MDTX")>=0) out.push(t); }
    (e&&e.children||[]).forEach(c=>walk(c,d+1)); };
  walk(g.scene.root,0); return JSON.stringify(out); })()')
echo "  menu-mdtx-labels=$STRIP"

echo "[A3] launch GZ campaign"
launchgz; waitplay
echo "  state=$(state) unit=$U"
sleep 4
shot 02-mdtx-toolbar-waveinfo

echo "[A4] strip inventory: buttons text/coords/checked + wave panel visible"
INV=$(probe '(() => { const g=window.__game; const out=[];
  const isBtn=e=>e && typeof e.getText==="function" && typeof e.isChecked==="boolean" && e.children && e.children.some(c=>c&&typeof c.getText==="function");
  const walk=(e,d)=>{ if(d>12) return;
    if(e && typeof e.getText==="function"){ const t=String(e.getText()); if(t.indexOf("MDTX")>=0) out.push({row:e.parent}); }
    (e&&e.children||[]).forEach(c=>walk(c,d+1)); };
  walk(g.scene.root,0);
  if(out.length===0) return "NO-STRIP";
  const row=out[0].row; const btns=[];
  for(const c of row.children||[]){ if(isBtn(c)){ const p={x:c.width/2,y:c.height/2}; c.localToStageCoordinates(p);
    btns.push({t:String(c.getText()),x:Math.round(p.x),y:Math.round(p.y),chk:!!c.isChecked}); } }
  return JSON.stringify({btns}); })()')
echo "  strip=$INV"
# wave panel probe: separate (visible table under strip)
WP=$(probe '(() => { const g=window.__game; const s=g.state;
  const txts=[]; const walk=(e,d)=>{ if(d>12) return;
    if(e && typeof e.getText==="function"){ const t=String(e.getText()); if(/^[0-9]+$/.test(t)||t.indexOf("HP")>=0||t.indexOf("血量")>=0) txts.push(t); }
    (e&&e.children||[]).forEach(c=>walk(c,d+1)); };
  walk(g.scene.root,0);
  return JSON.stringify({wave:s.wave, wavesOn:s.rules.waves, txts:txts.slice(0,10)}); })()')
echo "  wavepanel=$WP"

echo "[A5] mouseinfo: move cursor to canvas center"
moveto 400 225
MW=$(probe '(() => { const g=window.__game; const i=g.control.input; const m=i.mouseWorld();
  return JSON.stringify({tile:[Math.floor(m.x/8),Math.floor(m.y/8)], mouseX:i.mouseX, mouseY:i.mouseY}); })()')
echo "  cursor=$MW"
shot 03-mdtx-mouseinfo

echo "[A6] spawnshow: move cursor near first spawn point"
SP=$(probe '(() => { const g=window.__game; const w=g.world; const sp=(g.state.rules.waves, g.world);
  const spawns=[]; const t=g.world.tiles; void t; void w;
  // waves module not on __game; use state rules spawn tiles via world scan for spawn blocks
  const out=[]; for(let x=0;x<g.world.width();x+=1){ for(let y=0;y<g.world.height();y+=1){ const tl=g.world.tile(x,y); if(tl&&tl.block&&tl.block.name==="spawn"){ out.push([x,y]); } } }
  if(out.length===0) return "NO-SPAWN-TILE";
  const t0=out[0]; const wx=(t0[0]+0.5)*8, wy=(t0[1]+0.5)*8;
  const v=g.renderer.worldToScreen(wx,wy); const c=document.querySelector("canvas"); const rct=c.getBoundingClientRect();
  return JSON.stringify({tile:t0, dropZone:g.state.rules.dropZoneRadius,
    css:[Math.round(v.x*rct.width/c.width), Math.round(v.y*rct.height/c.height)],
    camx:g.renderer.camera.position.x, camy:g.renderer.camera.position.y}); })()')
echo "  spawn=$SP"
if echo "$SP" | rg -q '"css"'; then
  SPX=$(jget "$SP" "d['css'][0]"); SPY=$(jget "$SP" "d['css'][1]")
  DZ=$(jget "$SP" "d['dropZone']")
  echo "  spawn css=($SPX,$SPY) dropZone=$DZ"
  # cursor must be within dropZone world units of spawn world pos; center cam on spawn first via keyboard? simpler: move mouse to spawn css (camera starts near core; spawn may be offscreen -> coords clamp)
  if [ -n "$SPX" ] && [ "$SPX" -ge 5 ] && [ "$SPX" -le 795 ] && [ "$SPY" -ge 5 ] && [ "$SPY" -le 445 ]; then
    moveto $SPX $SPY
    shot 04-mdtx-spawnshow
  else
    echo "  spawn offscreen ($SPX,$SPY) — panning camera via drag"
    # drag camera toward spawn: press at center, move toward spawn direction, release
    CX=$(jget "$SP" "d['camx']"); CY=$(jget "$SP" "d['camy']")
    WX=$(probe '(() => { const g=window.__game; const s=g.world; let out=null;
      for(let x=0;x<g.world.width();x++){ for(let y=0;y<g.world.height();y++){ const tl=g.world.tile(x,y); if(tl&&tl.block&&tl.block.name==="spawn"){ out=[x,y]; break; } } if(out) break; }
      return out?JSON.stringify([(out[0]+0.5)*8,(out[1]+0.5)*8]):"none"; })()')
    SWX=$(echo "$WX" | python3 -c "import json,sys; s=sys.stdin.read().strip();
try: d=json.loads(json.loads(s))
except Exception:
  try: d=json.loads(s)
  except Exception: d=None
print(d[0] if d else '')"); SWY=$(echo "$WX" | python3 -c "import json,sys; s=sys.stdin.read().strip();
try: d=json.loads(json.loads(s))
except Exception:
  try: d=json.loads(s)
  except Exception: d=None
print(d[1] if d else '')")
    echo "  spawn world=($SWX,$SWY) cam=($CX,$CY)"
    # pan: drag from (400,225) toward the opposite of spawn direction (camera drag moves world with cursor)
    python3 - "$CX" "$CY" "$SWX" "$SWY" <<'EOF' > /tmp/w20a3-drag.txt
import sys
cx,cy,sx,sy=[float(a) for a in sys.argv[1:5]]
dx=sx-cx; dy=sy-cy
import math
L=math.hypot(dx,dy)
# drag length in css px ~ world dist * zoom(4) * cssscale(1); cap 300px
drag=min(L*4,300)
ux,uy=(dx/L,dy/L) if L>1 else (0,0)
# camera drag: pointer moves from start toward OPPOSITE of spawn dir (grab world)
print(int(400-ux*drag), int(225-uy*drag))
EOF
    read -r TX TY < /tmp/w20a3-drag.txt
    echo "  drag release point=($TX,$TY)"
    moveto 400 225
    press 400 225
    $A eval "(() => { const c=document.querySelector('canvas');
  const steps=12; const sx=400,sy=225,tx=$TX,ty=$TY;
  for(let i=1;i<=steps;i++){ const x=sx+(tx-sx)*i/steps, y=sy+(ty-sy)*i/steps;
    c.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true})); }
  return 1; })()" >/dev/null 2>&1
    sleep 0.3
    release $TX $TY
    sleep 1
    # recompute spawn css
    SP2=$(probe '(() => { const g=window.__game; let out=null;
      for(let x=0;x<g.world.width();x++){ for(let y=0;y<g.world.height();y++){ const tl=g.world.tile(x,y); if(tl&&tl.block&&tl.block.name==="spawn"){ out=[x,y]; break; } } if(out) break; }
      if(!out) return "none"; const wx=(out[0]+0.5)*8, wy=(out[1]+0.5)*8;
      const v=g.renderer.worldToScreen(wx,wy); const c=document.querySelector("canvas"); const rct=c.getBoundingClientRect();
      return JSON.stringify([Math.round(v.x*rct.width/c.width), Math.round(v.y*rct.height/c.height)]); })()')
    echo "  spawn css after pan=$SP2"
    SPX=$(jget "$SP2" "d[0]"); SPY=$(jget "$SP2" "d[1]")
    if [ -n "$SPX" ] && [ "$SPX" -ge 5 ] && [ "$SPX" -le 795 ] && [ "$SPY" -ge 5 ] && [ "$SPY" -le 445 ]; then
      moveto $SPX $SPY
      shot 04-mdtx-spawnshow
    else
      echo "  STILL-OFFSCREEN — spawnshow screenshot skipped (probe-only)"
    fi
  fi
else
  echo "  NO-SPAWN-TILE — skipped"
fi

echo "[A7] damagepopup: damage player unit, quick screenshot"
probe '(() => { const g=window.__game; const u=g.control.playerUnit(); if(!u) return "NO-UNIT";
  u.damage(37); return JSON.stringify({hp:Math.round(u.health), max:Math.round(u.maxHealth)}); })()'
shot 05-mdtx-damagepopup
sleep 0.4
probe '(() => { const g=window.__game; const u=g.control.playerUnit(); u.damage(53); return "dmg2"; })()'
shot 05b-mdtx-damagepopup2

echo "[A8] timecontrol: baseline wavetime rate (1.5s), then x2, remeasure"
R1=$(probe '(() => { const g=window.__game; return JSON.stringify({t:Date.now(),w:g.state.wavetime}); })()')
sleep 1.5
R2=$(probe '(() => { const g=window.__game; return JSON.stringify({t:Date.now(),w:g.state.wavetime}); })()')
python3 - "$R1" "$R2" <<'EOF'
import json,sys
def dd(s):
    s=s.strip()
    try: return json.loads(json.loads(s))
    except Exception:
        try: return json.loads(s)
        except Exception: return None
a,b=dd(sys.argv[1]),dd(sys.argv[2])
if a and b:
    dt=(b['t']-a['t'])/1000.0
    rate=(a['w']-b['w'])/dt if dt>0 else 0
    print(f"  baseline rate={rate:.1f} ticks/s over {dt:.2f}s")
else:
    print("  baseline probe FAILED")
EOF
# click x2 button
X2=$(jget "$INV" "[b['t'] for b in d['btns'] if b['t'].endswith('2') and 'x' not in b['t']][0] if any(b['t'].endswith('2') and 'x' not in b['t'] for b in d['btns']) else ''")
# find button labeled exactly '×2' or 'x2'
X2X=$(jget "$INV" "next((b['x'] for b in d['btns'] if b['t'] in ('\u00d72','x2','\u00d7'+'2')), '')")
X2Y=$(jget "$INV" "next((b['y'] for b in d['btns'] if b['t'] in ('\u00d72','x2','\u00d7'+'2')), '')")
if [ -n "$X2X" ]; then
  clickxy $X2X $X2Y
  sleep 0.3
  shot 06-mdtx-speed2x-announce
  R3=$(probe '(() => { const g=window.__game; return JSON.stringify({t:Date.now(),w:g.state.wavetime}); })()')
  sleep 1.5
  R4=$(probe '(() => { const g=window.__game; return JSON.stringify({t:Date.now(),w:g.state.wavetime}); })()')
  python3 - "$R3" "$R4" <<'EOF'
import json,sys
def dd(s):
    s=s.strip()
    try: return json.loads(json.loads(s))
    except Exception:
        try: return json.loads(s)
        except Exception: return None
a,b=dd(sys.argv[1]),dd(sys.argv[2])
if a and b:
    dt=(b['t']-a['t'])/1000.0
    rate=(a['w']-b['w'])/dt if dt>0 else 0
    print(f"  x2 rate={rate:.1f} ticks/s over {dt:.2f}s")
else:
    print("  x2 probe FAILED")
EOF
  # restore N
  NX=$(jget "$INV" "next((b['x'] for b in d['btns'] if b['t'].endswith('N')), '')")
  NY=$(jget "$INV" "next((b['y'] for b in d['btns'] if b['t'].endswith('N')), '')")
  [ -n "$NX" ] && clickxy $NX $NY && echo "  speed restored via N"
else
  echo "  x2 button not found: $INV"
fi

echo "[A9] toggles: waveInfo off -> panel hidden; mouseInfo off -> label gone"
# toggle buttons are indexes 4..7 in btns (after /2 x2 S N). Identify by checked+order.
TG1X=$(jget "$INV" "d['btns'][5]['x'] if len(d['btns'])>5 else ''")
TG1Y=$(jget "$INV" "d['btns'][5]['y'] if len(d['btns'])>5 else ''")
if [ -n "$TG1X" ]; then
  clickxy $TG1X $TG1Y
  sleep 0.3
  VP=$(probe '(() => { const g=window.__game; let strip=null;
    const walk=(e,d)=>{ if(d>12||strip!==null) return;
      if(e && typeof e.getText==="function"){ const t=String(e.getText()); if(t.indexOf("MDTX")>=0){ strip=e.parent.parent; } }
      (e&&e.children||[]).forEach(c=>walk(c,d+1)); };
    walk(g.scene.root,0);
    if(strip===null) return "NO-STRIP";
    const holder=(strip.children||[])[1]||null;
    return JSON.stringify({holderVisible: holder? !!holder.visible : null}); })()')
  echo "  waveInfo toggled -> holderVisible should be false: $VP"
  shot 07-mdtx-waveinfo-off
  # toggle back on
  clickxy $TG1X $TG1Y
  echo "  waveInfo toggled back on"
else
  echo "  toggle btn index missing"
fi

echo "[A10] console errors (phase A)"
$A errors 2>/dev/null | head -8
echo "  --- end phase A errors ---"

echo "=== PHASE B: vanilla (no param) ==="
$A open 'http://localhost:3000/' >/dev/null 2>&1
S=none
for i in $(seq 1 45); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
echo "[B1] state=$S"
shot 08-vanilla-menu
VSTRIP=$(probe '(() => { const g=window.__game; const out=[];
  const walk=(e,d)=>{ if(d>12) return;
    if(e && typeof e.getText==="function"){ const t=String(e.getText()); if(t.indexOf("MDTX")>=0) out.push(t); }
    (e&&e.children||[]).forEach(c=>walk(c,d+1)); };
  walk(g.scene.root,0); return JSON.stringify(out); })()')
echo "  vanilla menu mdtx-labels=$VSTRIP (expect [])"

launchgz; waitplay
echo "[B2] state=$(state) unit=$U"
sleep 4
moveto 400 225
shot 09-vanilla-game-nostrip
VSTRIP2=$(probe '(() => { const g=window.__game; const out=[];
  const walk=(e,d)=>{ if(d>12) return;
    if(e && typeof e.getText==="function"){ const t=String(e.getText()); if(t.indexOf("MDTX")>=0) out.push(t); }
    (e&&e.children||[]).forEach(c=>walk(c,d+1)); };
  walk(g.scene.root,0); return JSON.stringify(out); })()')
echo "  vanilla game mdtx-labels=$VSTRIP2 (expect [])"

echo "[B3] vanilla wavetime rate (should be ~60/s, unaffected)"
R5=$(probe '(() => { const g=window.__game; return JSON.stringify({t:Date.now(),w:g.state.wavetime}); })()')
sleep 1.5
R6=$(probe '(() => { const g=window.__game; return JSON.stringify({t:Date.now(),w:g.state.wavetime}); })()')
python3 - "$R5" "$R6" <<'EOF'
import json,sys
def dd(s):
    s=s.strip()
    try: return json.loads(json.loads(s))
    except Exception:
        try: return json.loads(s)
        except Exception: return None
a,b=dd(sys.argv[1]),dd(sys.argv[2])
if a and b:
    dt=(b['t']-a['t'])/1000.0
    rate=(a['w']-b['w'])/dt if dt>0 else 0
    print(f"  vanilla rate={rate:.1f} ticks/s over {dt:.2f}s")
else:
    print("  vanilla probe FAILED")
EOF

echo "[B4] console errors (phase B)"
$A errors 2>/dev/null | head -8
echo "  --- end phase B errors ---"

echo "=== DONE ==="
