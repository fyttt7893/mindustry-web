#!/bin/bash
# W21-V1 — Issue 1/2/3 render acceptance (browser screenshots for VLM).
# Lock: queue <=12min; holder cap 20min (takeover); self-timeout 19min.
set -u
R=/home/z/my-project/agent-ctx
CTX=$R/tmp-w21v1
LOCK=$R/W21-browser.lock
source $CTX/libv1.sh
T0=$(date +%s)
LOGF=$CTX/v1-run.log

# ---------------- [0] lock ----------------
HAVELOCK=0
trylock() {
  if mkdir "$LOCK" 2>/dev/null; then echo "W21-V1 verify $(date +%s)" > "$LOCK/owner"; HAVELOCK=1; return 0; fi
  return 1
}
if trylock; then log "lock acquired (was free)";
else
  OWNER=$(cat "$LOCK/owner" 2>/dev/null || echo unknown); OE=$(echo "$OWNER" | rg -o '[0-9]+' | tail -1); OE=${OE:-0}
  AGE=$(( $(date +%s) - OE )); log "lock held by '$OWNER' age=${AGE}s — queueing (cap 12min)"
  W=0
  while [ $W -lt 720 ]; do
    sleep 15; W=$((W+15))
    if trylock; then log "lock acquired after ${W}s"; break; fi
    OE=$(cat "$LOCK/owner" 2>/dev/null | rg -o '[0-9]+' | tail -1); OE=${OE:-0}
    AGE=$(( $(date +%s) - OE ))
    if [ $AGE -ge 1180 ]; then log "TAKEOVER (age ${AGE}s > 20min cap)"; rm -rf "$LOCK"; trylock && break; fi
  done
fi
[ $HAVELOCK -eq 1 ] || { log "lock unavailable — abort"; exit 9; }
HOLDSTART=$(date +%s); CLEANED=0
cleanup() {
  [ $CLEANED -eq 1 ] && return; CLEANED=1
  local RC=$?
  $A close >/dev/null 2>&1
  if [ -d "$LOCK" ] && rg -q "W21-V1" "$LOCK/owner" 2>/dev/null; then rm -rf "$LOCK"; log "lock released (held $(( $(date +%s) - HOLDSTART ))s)"; fi
  log "v1.sh exit rc=$RC"
}
trap cleanup EXIT
trap 'cleanup; exit 15' TERM INT
( sleep 1130; if [ -d "$LOCK" ] && rg -q "W21-V1" "$LOCK/owner" 2>/dev/null; then log "SELF-TIMEOUT ~19min — releasing"; kill -TERM $$ 2>/dev/null; fi ) &
disown

# ---------------- shared JS builders ----------------
findarea() { # $1 W $2 H -> "x=<tile>;y=<tile>" (top-left center basis) | no-open-area
  ev "(() => { const g=window.__game, w=g.world; const W=w.tiles.width, H=w.tiles.height;
   let best=null;
   for(let y=6; y+$2<H-6 && !best; y+=2) for(let x=6; x+$1<W-6 && !best; x+=2){
     let ok=true;
     for(let dy=0; dy<$2 && ok; dy++) for(let dx=0; dx<$1 && ok; dx++){
       const t=w.tile(x+dx,y+dy); if(!t||t.solid()||t.build!=null||!t.floor) ok=false; }
     if(ok) best={x:x,y:y};
   }
   return best?('x='+best.x+';y='+best.y):'no-open-area'; })()"
}
census() {
  ev "(() => { const g=window.__game, w=g.world; const cf={}, co={};
   for(let y=0;y<w.tiles.height;y++) for(let x=0;x<w.tiles.width;x++){
     const t=w.tile(x,y); if(!t) continue;
     if(t.floor) cf[t.floor.name]=(cf[t.floor.name]||0)+1;
     if(t.overlay) co[t.overlay.name]=(co[t.overlay.name]||0)+1; }
   const top=(o)=>Object.entries(o).sort((a,b)=>b[1]-a[1]).slice(0,6).map(e=>e[0]+':'+e[1]).join(',');
   return 'size='+w.tiles.width+'x'+w.tiles.height+'|floors='+top(cf)+'|ores='+top(co); })()"
}
topfloor() { echo "$1" | sed 's/.*|floors=//' | cut -d, -f1 | cut -d: -f1; }
edgespot() { # $1 floorName -> "x=<wu>;y=<wu>" | none
  ev "(() => { const g=window.__game, w=g.world; const W=w.tiles.width, H=w.tiles.height;
   const cx=(W/2)*8, cy=(H/2)*8; let best=null, bd=1e18; const F='$1';
   for(let y=1;y<H-1;y++) for(let x=1;x<W-1;x++){
     const t=w.tile(x,y); if(!t||!t.floor||t.floor.name!==F) continue;
     let edge=false;
     const n4=[[1,0],[-1,0],[0,1],[0,-1]];
     for(const d of n4){ const o=w.tile(x+d[0],y+d[1]); if(o&&o.floor&&o.floor.name!==t.floor.name){edge=true;break;} }
     if(!edge) continue;
     const dd=(x*8+4-cx)*(x*8+4-cx)+(y*8+4-cy)*(y*8+4-cy);
     if(dd<bd){bd=dd;best={x:x*8+4,y:y*8+4};}
   }
   return best?('x='+best.x+';y='+best.y):'none'; })()"
}
orespot() {
  ev "(() => { const g=window.__game, w=g.world; const W=w.tiles.width, H=w.tiles.height;
   const cx=(W/2)*8, cy=(H/2)*8; let best=null, bd=1e18;
   for(let y=1;y<H-1;y++) for(let x=1;x<W-1;x++){
     const t=w.tile(x,y); if(!t||!t.overlay) continue;
     let edge=false; const n4=[[1,0],[-1,0],[0,1],[0,-1]];
     for(const d of n4){ const o=w.tile(x+d[0],y+d[1]);
       if(o&&(!o.overlay||o.overlay.name!==t.overlay.name)){edge=true;break;} }
     if(!edge) continue;
     const dd=(x*8+4-cx)*(x*8+4-cx)+(y*8+4-cy)*(y*8+4-cy);
     if(dd<bd){bd=dd;best={x:x*8+4,y:y*8+4};}
   }
   return best?('x='+best.x+';y='+best.y):'none'; })()"
}
mapcenter() { ev "(() => { const w=window.__game.world; return 'x='+Math.round(w.tiles.width*4)+';y='+Math.round(w.tiles.height*4); })()"; }

loadmap() { # $1 mapFileName (fi.nameWithoutExtension) $2 displayNameFallback -> 0 ok
  # V1b root cause of V1's MAP-NOT-FOUND 'Onset'/'Islands': the Custom Game
  # grid lists ONLY the 18 maps/default/* names (dialogs.ts DEFAULT_MAP_NAMES
  # L271-281 filters defaultMapsJava()); onset/karst/crossroads/groundZero are
  # sector maps (maps/erekir|serpulo/*.msav) and never appear as grid rows.
  # W20R-R4 evidence: tmp-w20r4/u9.json grid = 18 default maps only; u10.json
  # search 'onset' -> "No maps found"; u11.json = MapPlayDialog('The Onset')
  # opened directly. Proven path: maps.all lookup (maps.ts loadDefaultMaps
  # L338-371 loads all 114 manifest maps, meta only) -> UI.custom.showMap(map)
  # (CustomGameDialogImpl.showMap dialogs.ts L1946, TS-private = runtime-public)
  # -> click 'Sandbox' (MapPlayDialog gamemode toggle) -> click 'Play'
  # (max-y disambiguation: menu Play at y~185 vs dialog Play at y~615).
  local S; S=$(st)
  if [ "$S" != '"MENU"' ]; then
    if [ "$S" = '"PLAY"' ] || [ "$S" = 'other' ] || [ "$S" = '"other"' ]; then
      ev '__game.logic.reset()' >/dev/null 2>&1; sleep 2.5; S=$(st)
    fi
  fi
  if [ "$S" != '"MENU"' ]; then
    $A open http://localhost:3000/ >/dev/null 2>&1
    for i in $(seq 1 30); do sleep 2; S=$(st); [ "$S" = '"MENU"' ] && break; done
  fi
  [ "$S" = '"MENU"' ] || { log "  loadmap: not at MENU ($S)"; return 1; }
  local SHOWN; SHOWN=$(ev "(() => { const g=window.__game; const tgt='$1'; let m=null; for (const x of g.maps.all) { if (x.fi && x.fi.nameWithoutExtension()===tgt) { m=x; break; } } if (!m) { const d=('$2'||'').toLowerCase(); if (d) { for (const x of g.maps.all) { if (x.name && String(x.name()).toLowerCase().includes(d)) { m=x; break; } } } } if (!m) return 'MAP-NOT-IN-REGISTRY:$1(n=' + g.maps.all.length + ')'; try { g.UI.custom.showMap(m); } catch(e) { return 'SHOWMAP-ERR:' + String((e&&e.message)||e); } return 'shown:' + m.name() + '|' + (m.fi ? m.fi.name() : '?') + '|' + m.width + 'x' + m.height; })()")
  if ! echo "$SHOWN" | rg -q '^"?shown:'; then log "  loadmap fail: $SHOWN"; shot "mapfail-$1"; return 1; fi
  log "  $SHOWN"
  sleep 1.6
  local SB; SB=$(rows | rg -i '^Sandbox\|' | head -1 | python3 -c "import sys; l=sys.stdin.read().strip(); print(l.split('|')[1]) if '|' in l else print('')")
  if [ -n "$SB" ]; then rclick ${SB%,*} ${SB#*,}; sleep 0.8; log "  sandbox @ $SB"; else log "  (Sandbox toggle not found — continuing)"; fi
  local PB; PB=$(rows | rg -i '^Play\|' | python3 -c "
import sys
best = None
for l in sys.stdin.read().splitlines():
    if '|' not in l: continue
    try:
        x, y = map(int, l.split('|')[1].split(','))
    except Exception:
        continue
    if best is None or y > best[1]: best = (x, y)
print(('%d,%d' % best) if best else '')")
  if [ -z "$PB" ]; then log "  Play button not found"; shot "mapfail-$1-playbtn"; return 1; fi
  log "  play @ $PB"; rclick ${PB%,*} ${PB#*,}
  local P2=none
  for i in $(seq 1 26); do sleep 2; P2=$(st); [ "$P2" = '"PLAY"' ] && break; done
  log "  after Play: state=$P2 map=$(ev 'window.__game.state.map?String(window.__game.state.map.name):"?"' 2>/dev/null | tail -1)"
  [ "$P2" = '"PLAY"' ] || { shot "mapfail-$1-load"; return 1; }
  # V1b: big maps (wasteland 300x300) jank the main thread ~30-60s after
  # load — every eval times out (v1-run.log 13:50:02->13:51:09, 67s gap,
  # empty paused=/census: on 300x300; islands 256x256 unaffected). Wait
  # until a trivial eval answers <2.5s again before cutscene/pause.
  local SETTLED=0 OKV MS T0 T1
  sleep 3
  for i in $(seq 1 5); do
    T0=$(date +%s%N); OKV=$(ev '1+1' 2>/dev/null | tail -1); T1=$(date +%s%N); MS=$(( (T1-T0)/1000000 ))
    if [ "$OKV" = '2' ] && [ "$MS" -lt 2500 ]; then SETTLED=1; break; fi
    log "  page busy after load (eval ${MS}ms ok='$OKV') — settling ($i/5)"; sleep 6
  done
  log "  settled=$SETTLED"
  # V1b: wait out the sector-landing cutscene BEFORE pausing — logic.ts
  # L102-104 auto-unpauses every frame while it plays ("cannot launch while
  # paused"), which is why V1's state.set(0) silently reverted (paused=false
  # in v1-run.log). ~10-15s after map load.
  local CS=unknown
  for i in $(seq 1 14); do CS=$(ev 'window.__game.renderer.isCutscene()' 2>/dev/null | tail -1); [ "$CS" = 'false' ] && break; sleep 1.5; done
  log "  cutscene=$CS"
  ev 'window.__game.state.set(0)' >/dev/null 2>&1; sleep 0.6   # State.paused=0 (state.ts L1655) — freeze sim; also stops player-follow cam (inputhandler L865)
  local PS; PS=$(ev 'window.__game.state.isPaused' 2>/dev/null | tail -1)
  if [ "$PS" != 'true' ]; then ev 'window.__game.state.set(0)' >/dev/null 2>&1; sleep 0.8; PS=$(ev 'window.__game.state.isPaused' 2>/dev/null | tail -1); fi
  log "  paused=$PS"
  return 0
}

# ---------------- [1] boot ----------------
log "[1] mem gate"; for i in $(seq 1 12); do AV=$(mem); [ "$AV" -ge 450 ] && break; log "  wait mem ${AV}MB"; sleep 10; done
$A close >/dev/null 2>&1; sleep 1
$A set viewport 1280 720 >/dev/null 2>&1
log "[2] open :3000 + wait MENU"
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 55); do sleep 3; S=$(st); [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
if [ "$S" != '"MENU"' ] && [ "$S" != '"PLAY"' ]; then
  shot 00-boot-fail; log "BOOT-FAIL"; $A errors 2>/dev/null | head -8; exit 2
fi
log "  booted state=$S"

# V1b resume mode: `v1.sh i2` skips Issue-1/Issue-3 (shots already good from
# the 13:48 run — camera on target + frozen-check passed) and goes straight
# to the terrain sets.
SKIP_I13=0; [ "${1:-}" = "i2" ] && SKIP_I13=1

# ---------------- [2] Issue 1: Onset sandbox, 10 combos ----------------
if [ $SKIP_I13 -eq 0 ]; then
log "[3] Issue 1 — load Onset (Sandbox)"
MAP1=onset
if ! loadmap "onset" "The Onset"; then
  log "  Onset failed — fallback Islands"
  loadmap "islands" "Islands" || { log "  no map for Issue1"; exit 3; }
fi
AR=$(findarea 40 26); log "  area=$AR"
if echo "$AR" | rg -q no-open-area; then
  log "  Onset too crowded — fallback Islands"
  loadmap "islands" "Islands" || exit 3
  AR=$(findarea 40 26); log "  area=$AR"
fi
BX=$(echo "$AR" | rg -o 'x=[0-9]+' | cut -d= -f2); BY=$(echo "$AR" | rg -o 'y=[0-9]+' | cut -d= -f2)
log "  Issue1 base BX=$BX BY=$BY"

cat > $CTX/i1.js <<EOF
(() => {
  const g = window.__game, w = g.world, c = g.content;
  const team = g.state.rules.defaultTeam;
  const place = (n, tx, ty, rot) => {
    const b = c.getByName(1, n); const t = w.tile(tx, ty);
    if (!b || !t) return 'no:'+n;
    t.setBlock(b, team, rot||0);
    if (t.build && t.build.placed) { try { t.build.placed(); } catch (e) { return 'placed-throws:'+n; } }
    return t.build ? 'ok' : 'fail:'+n;
  };
  const X = $BX, Y = $BY;
  const A0=X, A1=X+6, A2=X+12, A3=X+18, A4=X+24;
  const B0=X, B1=X+6, B2=X+12, B3=X+18, B4=X+24;
  const R2 = Y+7;
  const out = [];
  // c01 conduit -> liquid-router (conduit rot1/N faces router above)
  out.push('c01='+place('conduit',A0,Y,1)+'/'+place('liquid-router',A0,Y+1,0));
  // c02 conduit chain through liquid-junction
  out.push('c02='+place('conduit',A1,Y,1)+'/'+place('liquid-junction',A1,Y+1,0)+'/'+place('conduit',A1,Y+2,1));
  // c03 plated-conduit against tungsten walls
  out.push('c03='+place('plated-conduit',A2,Y,1)+'/'+place('tungsten-wall',A2,Y+1,0)+'/'+place('tungsten-wall',A2+1,Y+1,0));
  // c04 conveyor facing router
  out.push('c04='+place('conveyor',A3,Y,1)+'/'+place('router',A3,Y+1,0));
  // c05 duct -> duct-router
  out.push('c05='+place('duct',A4,Y,1)+'/'+place('duct-router',A4,Y+1,0));
  // c06 bridge-conduit spanning over a router (bridge deck z=70 > router z=30)
  out.push('c06='+place('bridge-conduit',B0,R2,1)+'/'+place('router',B0,R2+2,0)+'/'+place('bridge-conduit',B0,R2+4,1));
  try { const a=w.tile(B0,R2).build, b=w.tile(B0,R2+4).build; if(a&&b) a.link=b.pos(); out.push('c06link=ok'); } catch(e){ out.push('c06link=err:'+e.message); }
  // c07 duct-bridge span + power-node laser crossing over it (laser z=70 > deck z=69)
  out.push('c07='+place('duct-bridge',B1,R2,1)+'/'+place('duct-bridge',B1,R2+4,1)+'/'+place('power-source',B1-4,R2,0)+'/'+place('power-node',B1-3,R2,0)+'/'+place('power-node',B1+1,R2,0));
  try {
    const n1=w.tile(B1-3,R2).build, n2=w.tile(B1+1,R2).build;
    if(n1&&n1.placed){n1.placed();} if(n2&&n2.placed){n2.placed();}
    out.push('c07links='+((n1&&n1.power?n1.power.links.length:-1))+'/'+((n2&&n2.power?n2.power.links.length:-1)));
  } catch(e){ out.push('c07links=err:'+e.message); }
  // c08 plated-conduit chain through liquid-junction (armored vs junction)
  out.push('c08='+place('plated-conduit',B2,R2,1)+'/'+place('liquid-junction',B2,R2+1,0)+'/'+place('plated-conduit',B2,R2+2,1));
  // c09 conduit L-corner run ending in liquid-router
  out.push('c09='+place('conduit',B3,R2,1)+'/'+place('conduit',B3,R2+1,0)+'/'+place('conduit',B3+1,R2+1,0)+'/'+place('liquid-router',B3+2,R2+1,0));
  // c10 unit standing on conduit
  out.push('c10='+place('conduit',B4,R2,1)+'/'+place('conduit',B4,R2+1,1));
  try { const u=c.getByName(6,'dagger'); if(u&&u.spawn) { u.spawn(team, B4*8+4, (R2+1)*8+4, 0); out.push('c10unit=ok'); } else out.push('c10unit=no-dagger'); } catch(e){ out.push('c10unit=err:'+e.message); }
  // evidence: blend bits actually computed (onProximityUpdate ran)
  try {
    const cb=w.tile(A0,Y).build, db=w.tile(A4,Y).build, cv=w.tile(A3,Y).build;
    out.push('blend conduit='+cb.blendbits+' duct='+db.blendbits+' conv='+cv.blendbits);
    out.push('pos router='+w.tile(A0,Y+1).build.x+','+w.tile(A0,Y+1).build.y);
  } catch(e){ out.push('blend=err:'+e.message); }
  return out.join(' | ');
})()
EOF
RES1=$(ev "$(cat $CTX/i1.js)")
log "  i1 place: $RES1"
echo "$RES1" > $CTX/i1-place.txt

# per-combo camera (world coords) + shots, zoom 6, crop 480x300
i1shot() { # $1 name $2 wx $3 wy
  zoomto 6; pan $2 $3; camlog
  shot "i1-$1"; crop "i1-$1" 480 300
}
i1shot "01-conduit-router"        $((BX*8+4))   $(( (BY+1)*8 ))
i1shot "02-conduit-junction"      $(( (BX+6)*8+4 ))  $(( (BY+1)*8+4 ))
i1shot "03-platedconduit-wall"    $(( (BX+12+1)*8 )) $(( (BY+1)*8 ))
i1shot "04-conveyor-router"       $(( (BX+18)*8+4 )) $(( (BY+1)*8 ))
i1shot "05-duct-ductrouter"       $(( (BX+24)*8+4 )) $(( (BY+1)*8 ))
i1shot "06-bridgeconduit-router"  $(( BX*8+4 ))      $(( (BY+7+2)*8+4 ))
i1shot "07-ductbridge-laser"      $(( (BX+6)*8+4 ))  $(( (BY+9)*8+4 ))
i1shot "08-platedconduit-junction" $(( (BX+12)*8+4 )) $(( (BY+8)*8+4 ))
i1shot "09-conduit-corner"        $(( (BX+18)*8+12 )) $(( (BY+8)*8 ))
i1shot "10-unit-on-conduit"       $(( (BX+24)*8+4 )) $(( (BY+8)*8 ))

# ---------------- [3] Issue 3: conveyor/duct items (same map) ----------------
log "[4] Issue 3 — belt/duct item scenes"
AR3=$(findarea 20 14); log "  area3=$AR3"
if echo "$AR3" | rg -q no-open-area; then AR3=$(findarea 16 12); fi
IX=$(echo "$AR3" | rg -o 'x=[0-9]+' | cut -d= -f2); IY=$(echo "$AR3" | rg -o 'y=[0-9]+' | cut -d= -f2)
log "  Issue3 base IX=$IX IY=$IY"
cat > $CTX/i3.js <<EOF
(() => {
  const g = window.__game, w = g.world, c = g.content;
  const team = g.state.rules.defaultTeam;
  const copper = c.getByName(0,'copper');
  const place = (n, tx, ty, rot) => {
    const b = c.getByName(1, n); const t = w.tile(tx, ty);
    if (!b || !t) return 'no:'+n;
    t.setBlock(b, team, rot||0);
    if (t.build && t.build.placed) { try { t.build.placed(); } catch (e) {} }
    return t.build ? 'ok' : 'fail:'+n;
  };
  const fillBelt = (tx, ty, edge) => {
    const b = w.tile(tx,ty) ? w.tile(tx,ty).build : null;
    if (!b || !b.handleStack) return 'no';
    b.handleStack(copper, 3, null);
    if (edge) { b.ys[0]=0.15; b.ys[1]=0.55; b.ys[2]=0.97; }
    return 'full:'+b.len;
  };
  const ductItem = (tx, ty, p, rd) => {
    const b = w.tile(tx,ty) ? w.tile(tx,ty).build : null;
    if (!b) return 'no';
    b.items.add(copper,1); b.current=copper; b.progressv=p; b.recDir=rd;
    return 'item';
  };
  const X = $IX, Y = $IY;
  const out = [];
  // t1: 8-tile full belt chain (eastward) ending in router; leading item at 0.97 crossing tile edge
  const p1 = [];
  for (let k=0;k<8;k++) p1.push(place('conveyor', X+k, Y, 0));
  p1.push(place('router', X+8, Y, 0));
  let f1 = [];
  for (let k=0;k<7;k++) f1.push(fillBelt(X+k, Y, false));
  f1.push(fillBelt(X+7, Y, true));
  out.push('t1='+p1.join('/')+' fill='+f1.join('/'));
  // t2: L-turn belt (east 3 + corner facing north + 2 north)
  const Y2 = Y+3;
  const p2 = [];
  p2.push(place('conveyor', X, Y2, 0)); p2.push(place('conveyor', X+1, Y2, 0)); p2.push(place('conveyor', X+2, Y2, 0));
  p2.push(place('conveyor', X+3, Y2, 1));
  p2.push(place('conveyor', X+3, Y2+1, 1)); p2.push(place('conveyor', X+3, Y2+2, 1));
  const f2 = [];
  for (const pt of [[X,Y2],[X+1,Y2],[X+2,Y2],[X+3,Y2],[X+3,Y2+1],[X+3,Y2+2]]) f2.push(fillBelt(pt[0], pt[1], false));
  out.push('t2='+p2.join('/')+' fill='+f2.join('/'));
  // t3: belt -> router (item sinks under router rim at handoff)
  const Y3 = Y+7;
  const p3 = [];
  p3.push(place('conveyor', X, Y3, 0)); p3.push(place('conveyor', X+1, Y3, 0)); p3.push(place('conveyor', X+2, Y3, 0));
  p3.push(place('router', X+3, Y3, 0));
  const f3 = [];
  f3.push(fillBelt(X, Y3, false)); f3.push(fillBelt(X+1, Y3, false));
  f3.push(fillBelt(X+2, Y3, true));
  out.push('t3='+p3.join('/')+' fill='+f3.join('/'));
  // t4: duct chain + turn + duct-router; items at spread progress
  const Y4 = Y+10;
  const p4 = [];
  for (let k=0;k<5;k++) p4.push(place('duct', X+k, Y4, 0));
  p4.push(place('duct', X+4, Y4+1, 1)); p4.push(place('duct', X+4, Y4+2, 1));
  p4.push(place('duct-router', X+4, Y4+3, 0));
  const d4 = [];
  d4.push(ductItem(X, Y4, -0.5, 2)); d4.push(ductItem(X+1, Y4, -0.1, 2)); d4.push(ductItem(X+2, Y4, 0.4, 2));
  d4.push(ductItem(X+3, Y4, 0.7, 2)); d4.push(ductItem(X+4, Y4, 0.2, 2));
  d4.push(ductItem(X+4, Y4+1, -0.1, 3)); d4.push(ductItem(X+4, Y4+2, 0.55, 3));
  out.push('t4='+p4.join('/')+' items='+d4.join('/'));
  return out.join(' | ');
})()
EOF
RES3=$(ev "$(cat $CTX/i3.js)")
log "  i3 place: $RES3"
echo "$RES3" > $CTX/i3-place.txt
# frozen check: read last belt item pos twice
P1=$(ev "(() => { const b=window.__game.world.tile($((IX+7)), $IY).build; return b?('ys='+b.ys.join(',')):'none'; })()")
sleep 2
P2=$(ev "(() => { const b=window.__game.world.tile($((IX+7)), $IY).build; return b?('ys='+b.ys.join(',')):'none'; })()")
log "  frozen-check t1-last: $P1 -> $P2"

i3shot() { zoomto 6; pan $2 $3; camlog; shot "i3-$1"; crop "i3-$1" 480 300; }
i3shot "1-belt-full"       $(( (IX+4)*8+4 ))  $(( IY*8+4 ))
i3shot "2-belt-turn"       $(( (IX+1)*8+8 ))  $(( (IY+4)*8+4 ))
i3shot "3-belt-router"     $(( (IX+1)*8+8 ))  $(( (IY+7)*8+4 ))
i3shot "4-duct-chain"      $(( (IX+2)*8+4 ))  $(( (IY+11)*8+4 ))
fi  # end SKIP_I13 guard (Issue 1 + Issue 3)

# ---------------- [4] Issue 2: five terrains ----------------
log "[5] Issue 2 — terrain sets"
# --- i2-1 wasteland (serpulo sand) ---
if loadmap "wasteland" "Wasteland"; then
  CEN=$(census); log "  wasteland census: $CEN"; TF=$(topfloor "$CEN")
  log "  topfloor=$TF"
  MC=$(mapcenter); MCX=$(echo "$MC" | rg -o 'x=[0-9]+' | cut -d= -f2); MCY=$(echo "$MC" | rg -o 'y=[0-9]+' | cut -d= -f2)
  if [ -n "$MCX" ] && [ -n "$MCY" ]; then zoomto 0.8; pan $MCX $MCY; camlog; shot "i2-1-wasteland-far"; else log "  far-shot SKIPPED (no mapcenter — page jank)"; fi
  ES=$(edgespot "$TF"); log "  edge($TF)=$ES"
  if echo "$ES" | rg -q '^x='; then EX=$(echo "$ES" | rg -o 'x=[0-9]+' | cut -d= -f2); EY=$(echo "$ES" | rg -o 'y=[0-9]+' | cut -d= -f2)
    zoomto 6; pan $EX $EY; camlog; shot "i2-1-wasteland-close"; crop "i2-1-wasteland-close" 480 300
  else log "  no edge spot"; fi
else log "  wasteland FAILED"; fi

# --- i2-2 fork (serpulo grass; LINEAR 1.37x) ---
if loadmap "fork" "Fork"; then
  CEN=$(census); log "  fork census: $CEN"; TF=$(topfloor "$CEN")
  MC=$(mapcenter); MCX=$(echo "$MC" | rg -o 'x=[0-9]+' | cut -d= -f2); MCY=$(echo "$MC" | rg -o 'y=[0-9]+' | cut -d= -f2)
  if [ -n "$MCX" ] && [ -n "$MCY" ]; then zoomto 0.8; pan $MCX $MCY; camlog; shot "i2-2-fork-far"; else log "  far-shot SKIPPED (no mapcenter)"; fi
  ES=$(edgespot "$TF"); log "  edge($TF)=$ES"
  if echo "$ES" | rg -q '^x='; then EX=$(echo "$ES" | rg -o 'x=[0-9]+' | cut -d= -f2); EY=$(echo "$ES" | rg -o 'y=[0-9]+' | cut -d= -f2)
    zoomto 6; pan $EX $EY; camlog; shot "i2-2-fork-close"; crop "i2-2-fork-close" 480 300
    zoomto 5.48; log "  LINEAR check zoom=1.37x (5.48 px/wu)"; shot "i2-2-fork-linear137"; crop "i2-2-fork-linear137" 480 300
  else log "  no edge spot"; fi
else log "  fork FAILED"; fi

# --- i2-3 erekir (karst | crossroads) ---
MK=""
if loadmap "karst" "Karst"; then MK=karst
elif loadmap "crossroads" "Crossroads"; then MK=crossroads
else log "  erekir maps FAILED"; fi
if [ -n "$MK" ]; then
  CEN=$(census); log "  $MK census: $CEN"; TF=$(topfloor "$CEN")
  MC=$(mapcenter); MCX=$(echo "$MC" | rg -o 'x=[0-9]+' | cut -d= -f2); MCY=$(echo "$MC" | rg -o 'y=[0-9]+' | cut -d= -f2)
  if [ -n "$MCX" ] && [ -n "$MCY" ]; then zoomto 0.8; pan $MCX $MCY; camlog; shot "i2-3-erekir-far"; else log "  far-shot SKIPPED (no mapcenter)"; fi
  ES=$(edgespot "$TF"); log "  edge($TF)=$ES"
  if echo "$ES" | rg -q '^x='; then EX=$(echo "$ES" | rg -o 'x=[0-9]+' | cut -d= -f2); EY=$(echo "$ES" | rg -o 'y=[0-9]+' | cut -d= -f2)
    zoomto 6; pan $EX $EY; camlog; shot "i2-3-erekir-close"; crop "i2-3-erekir-close" 480 300
  fi
fi

# --- i2-4 ground zero (ore mix) + i2-5 painted metal-tiles ---
if loadmap "groundZero" "Ground Zero"; then
  CEN=$(census); log "  gz census: $CEN"
  MC=$(mapcenter); MCX=$(echo "$MC" | rg -o 'x=[0-9]+' | cut -d= -f2); MCY=$(echo "$MC" | rg -o 'y=[0-9]+' | cut -d= -f2)
  if [ -n "$MCX" ] && [ -n "$MCY" ]; then zoomto 0.8; pan $MCX $MCY; camlog; shot "i2-4-gz-ore-far"; else log "  far-shot SKIPPED (no mapcenter)"; fi
  ES=$(orespot); log "  orespot=$ES"
  if echo "$ES" | rg -q '^x='; then EX=$(echo "$ES" | rg -o 'x=[0-9]+' | cut -d= -f2); EY=$(echo "$ES" | rg -o 'y=[0-9]+' | cut -d= -f2)
    zoomto 6; pan $EX $EY; camlog; shot "i2-4-gz-ore-close"; crop "i2-4-gz-ore-close" 480 300
  fi
  # i2-5: paint metal-tiles / metal-wall / colored-* patch (autotile main field)
  AR5=$(findarea 18 14); log "  metal area=$AR5"
  if echo "$AR5" | rg -q '^x='; then
    PX=$(echo "$AR5" | rg -o 'x=[0-9]+' | cut -d= -f2); PY=$(echo "$AR5" | rg -o 'y=[0-9]+' | cut -d= -f2)
    log "  metal base PX=$PX PY=$PY"
    cat > $CTX/metal.js <<EOF
(() => {
  const g = window.__game, w = g.world, c = g.content, team = g.state.rules.defaultTeam;
  const setF = (n, tx, ty) => { const b = c.getByName(1, n); const t = w.tile(tx,ty); if(!b||!t) return 0; t.setFloor(b); return 1; };
  const setW = (n, tx, ty) => { const b = c.getByName(1, n); const t = w.tile(tx,ty); if(!b||!t) return 0; t.setBlock(b, team, 0); return 1; };
  const X = $PX, Y = $PY; let nf = 0, nw = 0;
  for (let dx=0; dx<4; dx++) for (let dy=0; dy<4; dy++) nf += setF('metal-tiles-7', X+dx, Y+dy);
  for (let dx=0; dx<4; dx++) for (let dy=0; dy<4; dy++) nf += setF('metal-tiles-11', X+5+dx, Y+dy);
  for (let dx=0; dx<4; dx++) for (let dy=0; dy<4; dy++) nf += setF('metal-tiles-12', X+10+dx, Y+dy);
  for (let dx=0; dx<4; dx++) for (let dy=0; dy<4; dy++) nf += setF('metal-tiles-1', X+dx, Y+5+dy);
  for (let dx=0; dx<4; dx++) for (let dy=0; dy<4; dy++) nf += setF('colored-floor', X+5+dx, Y+5+dy);
  for (let dx=0; dx<4; dx++) { nw += setW('metal-wall-1', X+dx, Y+10); nw += setW('metal-wall-1', X+dx, Y+11); }
  for (let dx=0; dx<4; dx++) { nw += setW('metal-wall-2', X+5+dx, Y+10); nw += setW('metal-wall-2', X+5+dx, Y+11); }
  for (let dx=0; dx<4; dx++) { nw += setW('colored-wall', X+10+dx, Y+10); nw += setW('colored-wall', X+10+dx, Y+11); }
  return 'floors='+nf+' walls='+nw;
})()
EOF
    log "  paint: $(ev "$(cat $CTX/metal.js)")"
    sleep 1.2
    zoomto 3; pan $(( (PX+7)*8 )) $(( (PY+6)*8 )); camlog; shot "i2-5-metaltiles-far"
    zoomto 6; pan $(( (PX+2)*8 )) $(( (PY+2)*8 )); camlog; shot "i2-5-metaltiles-close7"; crop "i2-5-metaltiles-close7" 480 300
    pan $(( (PX+7)*8 )) $(( (PY+2)*8 )); shot "i2-5-metaltiles-close11"; crop "i2-5-metaltiles-close11" 480 300
    pan $(( (PX+12)*8 )) $(( (PY+2)*8 )); shot "i2-5-metaltiles-close12"; crop "i2-5-metaltiles-close12" 480 300
    pan $(( (PX+7)*8 )) $(( (PY+11)*8 )); shot "i2-5-metaltiles-walls"; crop "i2-5-metaltiles-walls" 480 300
  else log "  no open area for metal patch"; fi
else log "  gz FAILED"; fi

# ---------------- [5] wrap up ----------------
log "[6] final state + errors"
ev 'JSON.stringify({map:window.__game.state.map?String(window.__game.state.map.name()):null, paused:window.__game.state.isPaused, cam:[Math.round(window.__game.renderer.camera.position.x),Math.round(window.__game.renderer.camera.position.y)], zoom:Math.round(window.__game.renderer.camerascale*100)/100})'
$A errors 2>/dev/null | head -8
log "console errors:"; $A console 2>/dev/null | rg -i "error|uncaught|fail" | tail -10
log "DONE — shots:"; ls -la ${R}/W21-V1-*.png 2>/dev/null | wc -l
log "V1_SCRIPT_RESULT=COMPLETE"
