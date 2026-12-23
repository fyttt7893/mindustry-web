#!/bin/bash
# W21-V3 run1-i2.sh — V1 i2 补拍：erekir 地形（crossroads 优先，karst 兜底）+ GZ metal-tiles。
# 产物：W21-V1-i2-5-erekir-{far,close}.png / W21-V1-i2-6-metal-{far,close,close11,walls}.png
# V1 失败修法：uq() 剥 JSON 引号；evr() 重试 eval；settle2() 等 600x600 jank 窗口。
set -u
R=/home/z/my-project/agent-ctx
source $R/tmp-w21v1/libv1.sh     # A=session W21-V1; shot()->W21-V1-*.png; pan/zoomto/rows/rclick/camlog
T0=$(date +%s)
CTX=$R/tmp-w21v3
TS=8

uq() { printf '%s' "$1" | sed -e 's/^ *"//' -e 's/" *$//' -e "s/^'//" -e "s/'$//"; }
# eval with retry (3x10s) — 600x600 maps time out agent-browser evals while janking
evr() { local V="" i; for i in 1 2 3; do V=$(ev "$1" 2>/dev/null | tail -1); [ -n "$V" ] && { printf '%s' "$V"; return 0; }; log "    eval empty ($i/3) — retry 10s"; sleep 10; done; printf '%s' "$V"; }
settle2() { local N=${1:-36} i T0 T1 V MS; for i in $(seq 1 $N); do
    T0=$(date +%s%N); V=$(ev '1+1' 2>/dev/null | tail -1); T1=$(date +%s%N); MS=$(( (T1-T0)/1000000 ))
    if [ "$V" = '2' ] && [ $MS -lt 2500 ]; then log "  settled (try $i, ${MS}ms)"; return 0; fi
    sleep 5
  done; log "  NOT-SETTLED after $((N*5))s"; return 1; }

# ---------- loadmap + probes: verbatim from tmp-w21v1/v1.sh (proven chain) ----------
findarea() {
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
edgespot() {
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
mapcenter() { ev "(() => { const w=window.__game.world; return 'x='+Math.round(w.tiles.width*4)+';y='+Math.round(w.tiles.height*4); })()"; }

loadmap() { # $1 mapFileName $2 displayNameFallback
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
  sleep 3
  local SETTLED=0 OKV MS T0 T1
  for i in $(seq 1 5); do
    T0=$(date +%s%N); OKV=$(ev '1+1' 2>/dev/null | tail -1); T1=$(date +%s%N); MS=$(( (T1-T0)/1000000 ))
    if [ "$OKV" = '2' ] && [ $MS -lt 2500 ]; then SETTLED=1; break; fi
    log "  page busy after load (eval ${MS}ms ok='$OKV') — settling ($i/5)"; sleep 6
  done
  log "  settled=$SETTLED"
  local CS=unknown
  for i in $(seq 1 14); do CS=$(ev 'window.__game.renderer.isCutscene()' 2>/dev/null | tail -1); [ "$CS" = 'false' ] && break; sleep 1.5; done
  log "  cutscene=$CS"
  ev 'window.__game.state.set(0)' >/dev/null 2>&1; sleep 0.6
  local PS; PS=$(ev 'window.__game.state.isPaused' 2>/dev/null | tail -1)
  if [ "$PS" != 'true' ]; then ev 'window.__game.state.set(0)' >/dev/null 2>&1; sleep 0.8; PS=$(ev 'window.__game.state.isPaused' 2>/dev/null | tail -1); fi
  log "  paused=$PS"
  return 0
}

# ---------- [1] boot ----------
log "[1] mem gate"; for i in $(seq 1 12); do AV=$(mem); [ "$AV" -ge 450 ] && break; log "  wait mem ${AV}MB"; sleep 10; done
$A close >/dev/null 2>&1; sleep 1
$A set viewport 1280 720 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 55); do sleep 3; S=$(st); [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
[ "$S" != '"MENU"' ] && [ "$S" != '"PLAY"' ] && { shot i2-00-boot-fail; log "BOOT-FAIL ($S)"; exit 2; }
log "  booted state=$S"

# ---------- [2] i2-5 erekir terrain (crossroads first — karst 600x600 janks ~100s) ----------
log "[2] i2-5 erekir"
MK=""
if loadmap "crossroads" "Crossroads"; then MK=crossroads
elif loadmap "karst" "Karst"; then MK=karst
else log "  erekir maps FAILED (both)"; fi
if [ -n "$MK" ]; then
  log "  map=$MK — settle2 (up to 180s for 600x600 jank)"
  settle2 36 || log "  settle2 incomplete — trying probes anyway"
  CEN=$(uq "$(evr "$(census)")"); log "  $MK census: $CEN"
  TF=$(topfloor "$CEN"); log "  topfloor=$TF"
  MC=$(uq "$(evr "$(mapcenter)")"); log "  mapcenter=$MC"
  MCX=$(echo "$MC" | rg -o 'x=[0-9]+' | cut -d= -f2); MCY=$(echo "$MC" | rg -o 'y=[0-9]+' | cut -d= -f2)
  if [ -n "$MCX" ] && [ -n "$MCY" ]; then
    zoomto 0.8; pan "$MCX" "$MCY"; camlog; shot "i2-5-erekir-far"
  else log "  far-shot SKIPPED (mapcenter unavailable)"; fi
  if [ -n "$TF" ] && [ "$TF" != "?" ] && [ "$TF" != "" ] && [ "$CEN" != "" ]; then
    ES=$(uq "$(evr "$(edgespot "$TF")")"); log "  edge($TF)=$ES"
    if echo "$ES" | rg -q '^x='; then
      EX=$(echo "$ES" | rg -o 'x=[0-9]+' | cut -d= -f2); EY=$(echo "$ES" | rg -o 'y=[0-9]+' | cut -d= -f2)
      zoomto 6; pan "$EX" "$EY"; camlog; shot "i2-5-erekir-close"
    else log "  close-shot SKIPPED (no edge spot)"; fi
  else log "  close-shot SKIPPED (no topfloor)"; fi
else
  shot i2-5-erekir-fail
fi

# ---------- [3] i2-6 metal-tiles patch on GZ ----------
log "[3] i2-6 metal"
if loadmap "groundZero" "Ground Zero"; then
  CEN=$(uq "$(evr "$(census)")"); log "  gz census: $CEN"
  AR5=$(uq "$(evr "$(findarea 18 14)")"); log "  metal area=$AR5"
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
    log "  paint: $(uq "$(evr "$(cat $CTX/metal.js)")")"
    sleep 1.2
    zoomto 3;  pan $(( (PX+7)*8 ))  $(( (PY+6)*8 )); camlog; shot "i2-6-metal-far"
    zoomto 6;  pan $(( (PX+2)*8 ))  $(( (PY+2)*8 )); camlog; shot "i2-6-metal-close"
    pan $(( (PX+7)*8 ))  $(( (PY+2)*8 )); camlog; shot "i2-6-metal-close11"
    pan $(( (PX+12)*8 )) $(( (PY+2)*8 )); camlog; shot "i2-6-metal-close12"
    pan $(( (PX+7)*8 ))  $(( (PY+11)*8 )); camlog; shot "i2-6-metal-walls"
    # evidence: floors really set (tiles7 / tiles11 / tiles12 / tiles1 / wall)
    log "  verify: $(uq "$(evr "(() => { const w=window.__game.world; const f=(x,y)=>{const t=w.tile(x,y); return (t&&t.floor)?t.floor.name:'?';};
      const g=(x,y)=>{const t=w.tile(x,y); return (t&&t.build)?t.build.block.name:'?';};
      return [f($PX+1,$PY+1), f($PX+7,$PY+1), f($PX+12,$PY+1), f($PX+1,$PY+6), f($PX+6,$PY+6), g($PX+1,$PY+10)].join(','); })()")")"
  else
    log "  no open area — fallback: paint near core"
    CORE=$(uq "$(evr "(() => { const t=window.__game.world.tiles; for(let y=0;y<t.height;y++)for(let x=0;x<t.width;x++){const bl=t.get(x,y)&&t.get(x,y).build; if(bl&&bl.block&&/core/.test(bl.block.name))return x+','+y;} return 'none'; })()")")
    log "  core=$CORE — see report (recorded as FAIL)"
    shot i2-6-metal-fail
  fi
else
  log "  gz FAILED"; shot i2-6-metal-fail
fi

# ---------- [4] wrap ----------
log "[4] final"
evr 'JSON.stringify({map:window.__game.state.map?String(window.__game.state.map.name):null, paused:window.__game.state.isPaused})' | tail -1
log "console errors:"; $A console 2>/dev/null | rg -i "error|uncaught|fail" | tail -6
log "I2 shots:"; ls ${R}/W21-V1-i2-5-* ${R}/W21-V1-i2-6-* 2>/dev/null
log "I2_SCRIPT_RESULT=COMPLETE"
