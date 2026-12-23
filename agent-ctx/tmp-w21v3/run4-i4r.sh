#!/bin/bash
# W21-V3 run4-i4r.sh — i4 retry for the steps that failed in run3 (per task: 记录+重试一次):
#   A) risso chain (run3 eval used broken getByName(15) team — never spawned)
#   B) T2 command-bar buttons (run3 selection missed poly: stale calib → empty bar)
#   C) T3 attack damage (run3 wall placed across water — daggers stopped at shore; wall now ON the island)
#   D) AI crux tracking E1/E2 (run3 evals still had broken team lookup)
# Evidence: W21-V2-i4r-*.png + W21-V2-i4-retry-result.json
set -u
source /home/z/my-project/agent-ctx/tmp-w21v2/lib.sh
JSON=$R/W21-V2-i4-retry-result.json
TXT=$R/tmp-w21v2
echo "{" > "$JSON.tmp"; JFIRST=1
jrec() { [ $JFIRST -eq 1 ] && JFIRST=0 || echo "," >> "$JSON.tmp"; printf '"%s": %s' "$1" "$2" >> "$JSON.tmp"; }
TS=8
SH='(C.getByName(15,"sharded")||g.state.rules.defaultTeam)'
CR='(C.getByName(15,"crux")||g.state.rules.waveTeam)'

# ============ [1] boot + nav ============
for i in $(seq 1 12); do AV=$(mem); [ "$AV" -ge 850 ] && break; log "  pre-gate ${AV}MB"; sleep 10; done
log "[1] boot (avail $(mem)MB)"
$A close >/dev/null 2>&1; sleep 1
$A set viewport 900 650 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 40); do sleep 3; S=$(st); [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
[ "$S" != '"MENU"' ] && [ "$S" != '"PLAY"' ] && { shot i4r-00-bootfail; log "BOOT-FAIL"; exit 2; }
log "[2] custom game (islands, sandbox)"
MAPINFO=$(evc "(() => { const g=window.__game; const cands=['islands','archipelago','mud','glacier','lagoon','lake'];
  let pick=null,used=null;
  for(const c of cands){ const m=g.maps.all.find(m=>!m.custom && m.plainName().toLowerCase().includes(c)); if(m){pick=m;used=c;break;} }
  if(!pick){ const d=g.maps.all.filter(m=>!m.custom); pick=d[0]; used='first'; }
  window.__pickmap=pick; return JSON.stringify({pick:pick.plainName(),via:used}); })()")
log "  map: $MAPINFO"
ev "window.__game.UI.custom.showMap(window.__pickmap)" >/dev/null; sleep 1.4
nav_sandbox_play
S2=none
for i in $(seq 1 40); do sleep 2; S2=$(st); [ "$S2" = '"PLAY"' ] && break; done
[ "$S2" != '"PLAY"' ] && { shot i4r-01-loadfail; log "LOAD-FAIL ($S2)"; exit 3; }
sleep 2.5
log "  PLAY (mem=$(mem)MB)"

# ============ [3] layout ============
log "[3] layout"
CORE=$(evc "(() => { const t=window.__game.world.tiles;
  for(let y=0;y<t.height;y++)for(let x=0;x<t.width;x++){const bl=t.get(x,y)&&t.get(x,y).build;
    if(bl&&bl.block&&/core/.test(bl.block.name))return x+','+y;} return 'none'; })()")
CX=${CORE%,*}; CY=${CORE#*,}; log "  core: $CORE"
WATER=$(evc "(() => { const g=window.__game,t=g.world.tiles,cx=$CX,cy=$CY;
  let best=null,bd=1e9;
  for(let y=0;y<t.height;y++)for(let x=0;x<t.width;x++){const tl=t.get(x,y);
    if(tl&&tl.floor&&tl.floor.isLiquid&&!(tl.block&&tl.block.name!=='air')){const d=(x-cx)*(x-cx)+(y-cy)*(y-cy);
      if(d<bd){bd=d;best={x,y};}}
  return best? best.x+','+best.y : 'none'; })()")
log "  water: $WATER"; jrec layout "{\"core\":\"$CORE\",\"water\":\"$WATER\"}"

# wall spot: first land tile east of core with a clear land path from core (T3 fix)
WALLSPOT=$(evc "(() => { const g=window.__game,w=g.world;
  for(let dx=6;dx<40;dx++){ const x=$CX+dx,y=$CY; let ok=true;
    for(let k=0;k<=dx;k++){ const t=w.tile($CX+k,y); if(!t||t.solid()||(t.floor&&t.floor.isLiquid)){ok=false;break;} }
    const t2=w.tile(x,y);
    if(ok&&t2&&!t2.solid()&&!(t2.floor&&t2.floor.isLiquid)) return x+','+y; }
  return 'none'; })()")
log "  wallspot(land path): $WALLSPOT"; jrec wallspot "\"$WALLSPOT\""

# ============ [4] spawn cast (same as run3 + risso) ============
log "[4] spawns"
SPAWN=$(evc "(() => { const g=window.__game,C=g.content;
  const sh=${SH}; const out=[];
  const put=(name,tx,ty)=>{ const t=C.getByName(6,name); if(!t){out.push({name,err:'no-type'});return;}
    const u=t.spawn(sh,(tx+0.5)*$TS,(ty+0.5)*$TS); out.push({name,x:Math.round(u.x),y:Math.round(u.y)}); };
  put('dagger',$CX+6,$CY+4); put('dagger',$CX+8,$CY+4); put('dagger',$CX+6,$CY+6); put('dagger',$CX+8,$CY+6);
  put('flare',$CX+7,$CY-5); put('poly',$CX-9,$CY+2); put('mega',$CX-9,$CY-3);
  if('$WATER'!=='none'){ const wx=${WATER%,*},wy=${WATER#*,}; put('risso',wx,wy); }
  return JSON.stringify(out); })()")
log "  cast: $SPAWN"; jrec cast "$SPAWN"
CNT0=$(evc "(() => { const g=window.__game; const det={}; let tot=0;
  const list=(()=>{const byT=g.content.byType(15); if(byT&&byT.length)return byT; const T=Object.getPrototypeOf(g.state.rules.defaultTeam).constructor; return (T&&T.all)?T.all.filter(Boolean):[];})();
  for(const t of list){ const d=g.state.teams.get(t); if(d&&d.unitCount>0){det[t.name]=d.unitCount; tot+=d.unitCount;} }
  return JSON.stringify({total:tot,byTeam:det}); })()")
log "  counts: $CNT0"; jrec counts_initial "$CNT0"
shot i4r-01-cast

# ============ [A] risso chain (retry) ============
log "[A] risso retry"
if [ "$WATER" != "none" ]; then
  RIS0=$(evc "(() => { const g=window.__game,C=g.content; const sh=${SH};
    const t=C.getByName(6,'risso'); if(!t) return '{\"err\":\"no-type\"}';
    const u=t.spawn(sh,(${WATER%,*}+0.5)*$TS,(${WATER#*,}+0.5)*$TS);
    const tl=g.world.tile(Math.floor(u.x/$TS),Math.floor(u.y/$TS));
    return JSON.stringify({x:Math.round(u.x),y:Math.round(u.y),floor:tl&&tl.floor?tl.floor.name:'?',liquid:!!(tl&&tl.floor&&tl.floor.isLiquid)}); })()")
  log "  risso spawn: $RIS0"; jrec risso_spawn "$RIS0"
  # select + water move: drag around risso with FRESH calib
  calib >/dev/null
  RI=$(evc "(() => { const g=window.__game,C=g.content; const us=g.state.teams.get(${SH}).units;
    const u=us.find(x=>x.type.name==='risso'); return u? Math.round(u.x)+','+Math.round(u.y):'none'; })()")
  if [ "$RI" != "none" ]; then
    RX=${RI%,*}; RY=${RI#*,}
    kshift; sleep 0.4
    wdrag "$(( RX-16 ))" "$(( RY-16 ))" "$(( RX+16 ))" "$(( RY+16 ))"
    RSEL=$(evc "(() => { const s=window.__game.control.input.selectedUnits; return JSON.stringify(s.map(u=>u.type.name)); })()")
    log "  risso selected(shift): $RSEL"
    # move 6 tiles +x along water
    wrclick "$(( ${WATER%,*}*TS + 6*TS + 4 ))" "$(( ${WATER#*,}*TS + 4 ))"
    sleep 3.5
    RIS1=$(evc "(() => { const g=window.__game; const us=g.state.teams.get(${SH}).units;
      const u=us.find(x=>x.type.name==='risso'); if(!u) return 'gone';
      const tl=g.world.tile(Math.floor(u.x/$TS),Math.floor(u.y/$TS));
      return JSON.stringify({x:Math.round(u.x),y:Math.round(u.y),floor:tl&&tl.floor?tl.floor.name:'?',liquid:!!(tl&&tl.floor&&tl.floor.isLiquid),dead:u.dead}); })()")
    log "  risso after move: $RIS1"; jrec risso_move "{\"selected\":$RSEL,\"after\":$RIS1}"
    pancam "$(( ${WATER%,*}*TS + 3*TS ))" "$(( ${WATER#*,}*TS ))"; shot i4r-02-risso
  fi
  kushift; sleep 0.3
fi

# ============ [B] T2 command bar retry (fresh calib per drag) ============
log "[B] T2 retry"
POLY=$(evc "(() => { const g=window.__game,C=g.content; const us=g.state.teams.get(${SH}).units;
  const u=us.find(u=>u.type.name==='poly'); return u? Math.round(u.x)+','+Math.round(u.y):'none'; })()")
log "  poly at: $POLY"
if [ "$POLY" != "none" ]; then
  PX=${POLY%,*}; PY=${POLY#*,}
  ev "window.__game.control.input.selectedUnits.length=0" >/dev/null 2>&1 || true
  calib >/dev/null
  kshift; sleep 0.4
  wdrag "$(( PX-14 ))" "$(( PY-14 ))" "$(( PX+14 ))" "$(( PY+14 ))"
  PSEL=$(evc "(() => { const s=window.__game.control.input.selectedUnits; return JSON.stringify({n:s.length,types:s.map(u=>u.type.name)}); })()")
  log "  poly selected: $PSEL"; jrec t2_poly_selected "$PSEL"
  walkrow > "$TXT/i4r-bar-rows.txt" 2>/dev/null || true
  log "  rows sample: $(head -c 200 "$TXT/i4r-bar-rows.txt" 2>/dev/null)"
  RB=$(imgbtn "Rebuild"); log "  Rebuild @ $RB"
  if [ "$RB" != "NOT-FOUND" ]; then rclick "${RB%,*}" "${RB#*,}"; sleep 0.9; CHK=$(checkedbtns); log "  checked(Rebuild): $CHK"; jrec t2_checked_rebuild "$CHK"; fi
  HP=$(imgbtn "Hold Position"); log "  HoldPosition @ $HP"
  if [ "$HP" != "NOT-FOUND" ]; then rclick "${HP%,*}" "${HP#*,}"; sleep 0.9; CHK2=$(checkedbtns); log "  checked(stance): $CHK2"; jrec t2_checked_stance "$CHK2"; fi
  shot i4r-03-commandbar
  # move order with command active
  wrclick "$(( (CX-14)*TS ))" "$(( (CY+8)*TS ))"; sleep 2.5
  POLY2=$(evc "(() => { const g=window.__game,C=g.content; const us=g.state.teams.get(${SH}).units;
    const u=us.find(u=>u.type.name==='poly'); return u? Math.round(u.x)+','+Math.round(u.y):'none'; })()")
  log "  poly after move: $POLY (from $POLY2)"; jrec t2_poly_move "{\"from\":\"$POLY\",\"to\":\"$POLY2\"}"
  kushift; sleep 0.3
fi

# ============ [C] T3 attack retry (wall on same landmass) ============
log "[C] T3 retry (wall on land)"
if [ "$WALLSPOT" != "none" ]; then
  WX=${WALLSPOT%,*}; WY=${WALLSPOT#*,}
  WALL=$(evc "(() => { const g=window.__game,C=g.content; const crux=${CR};
    const b=C.getByName(1,'copper-wall'); const t=g.world.tiles;
    const tl=t.get($WX,$WY); tl.setBlock(b,crux,0); const bl=tl.build;
    return JSON.stringify({tile:'$WALLSPOT',x:(($WX)+0.5)*8,y:(($WY)+0.5)*8,hp:bl?Math.round(bl.health):null,team:bl?bl.team.name:'?'}); })()")
  log "  wall: $WALL"; jrec t3_wall "$WALL"
  # daggers near core -> select with FRESH calib -> right-click wall
  BBOX=$(evc "(() => { const g=window.__game,C=g.content; const ds=g.state.teams.get(${SH}).units.filter(u=>u.type.name==='dagger');
    if(!ds.length) return 'none';
    const xs=ds.map(u=>u.x), ys=ds.map(u=>u.y);
    return [Math.min(...xs)-28,Math.min(...ys)-28,Math.max(...xs)+28,Math.max(...ys)+28].map(Math.round).join(','); })()")
  log "  dagger bbox: $BBOX"
  if [ "$BBOX" != "none" ]; then
    B1=$(echo "$BBOX" | cut -d, -f1); B2=$(echo "$BBOX" | cut -d, -f2); B3=$(echo "$BBOX" | cut -d, -f3); B4=$(echo "$BBOX" | cut -d, -f4)
    calib >/dev/null
    kshift; sleep 0.4
    wdrag "$B1" "$B2" "$B3" "$B4"
    SEL2=$(evc "(() => { const s=window.__game.control.input.selectedUnits; return JSON.stringify({n:s.length,types:s.map(u=>u.type.name)}); })()")
    log "  attack-group: $SEL2"; jrec t3_selected "$SEL2"
    WP0=$(evc "(() => { const bl=window.__game.world.tiles.get($WX,$WY).build; return bl?Math.round(bl.health):'gone'; })()")
    log "  wall hp before: $WP0"
    wrclick "$(( WX*TS + 4 ))" "$(( WY*TS + 4 ))"
    PREVT=0
    for T in 3 6 10 14; do
      sleep $(( T - PREVT )); PREVT=$T
      WPT=$(evc "(() => { const g=window.__game; const bl=g.world.tiles.get($WX,$WY).build;
        const ds=g.state.teams.get(${SH}).units.filter(u=>u.type.name==='dagger');
        const blts=(g.world.bullets)?g.world.bullets.count??-1:-2;
        return JSON.stringify({t:$T,hp:bl?Math.round(bl.health):'gone',dag:ds.map(u=>({x:Math.round(u.x),y:Math.round(u.y)})).slice(0,4),bullets:blts}); })()")
      log "  wall @${T}s: $WPT"
    done
    jrec t3_wallhp_track "\"$WPT\""
    pancam "$(( (WX-4)*TS ))" "$(( WY*TS ))"; shot i4r-04-attack
    kushift; sleep 0.3
  fi
  # auto-engage: 2 idle daggers 12 tiles from wall (no command)
  IDLE=$(evc "(() => { const g=window.__game,C=g.content; const sh=${SH};
    const t=C.getByName(6,'dagger');
    const u1=t.spawn(sh,($WX-12+0.5)*$TS,($WY-3+0.5)*$TS), u2=t.spawn(sh,($WX-12+0.5)*$TS,($WY+3+0.5)*$TS);
    return JSON.stringify([{x:Math.round(u1.x),y:Math.round(u1.y)},{x:Math.round(u2.x),y:Math.round(u2.y)}]); })()")
  log "  idle daggers: $IDLE"; jrec t3_idle_spawn "$IDLE"
  WI0=$(evc "(() => { const bl=window.__game.world.tiles.get($WX,$WY).build; return bl?Math.round(bl.health):'gone'; })()")
  sleep 8
  WI1=$(evc "(() => { const g=window.__game; const bl=g.world.tiles.get($WX,$WY).build;
    const ids=g.state.teams.get(${SH}).units.filter(u=>u.type.name==='dagger');
    return JSON.stringify({hp:bl?Math.round(bl.health):'gone',idleDag:ids.length}); })()")
  log "  auto-engage hp $WI0 -> $WI1"; jrec t3_autoengage "{\"hp0\":$WI0,\"hp8s\":$WI1}"
fi

# ============ [D] AI crux tracking retry (E1/E2 with fixed lookup) ============
log "[D] E1/E2 retry"
ENEMY=$(evc "(() => { const g=window.__game,C=g.content; const cx=${CR}; const t=C.getByName(6,'dagger');
  const u1=t.spawn(cx,($CX+10+0.5)*$TS,($CY-6+0.5)*$TS), u2=t.spawn(cx,($CX+12+0.5)*$TS,($CY-8+0.5)*$TS);
  return JSON.stringify([{x:Math.round(u1.x),y:Math.round(u1.y),hp:Math.round(u1.health)},{x:Math.round(u2.x),y:Math.round(u2.y),hp:Math.round(u2.health)}]); })()")
log "  crux daggers: $ENEMY"; jrec ai_crux_spawn "$ENEMY"
E1=$(evc "(() => { const g=window.__game,C=g.content; const es=g.state.teams.get(${CR}).units;
  return JSON.stringify(es.map(u=>({x:Math.round(u.x),y:Math.round(u.y),hp:Math.round(u.health),ctrl:u.controller?u.controller().constructor.name:'?'}))); })()")
log "  crux @0s: $E1"
sleep 8
E2=$(evc "(() => { const g=window.__game,C=g.content; const es=g.state.teams.get(${CR}).units;
  const shd=g.state.teams.get(${SH});
  const dmgB=[]; if(shd&&shd.buildings) for(const b of shd.buildings){ if(b.health<b.block.health) dmgB.push({b:b.block.name,hp:Math.round(b.health),max:b.block.health}); }
  const shdUnits=(shd&&shd.units)?shd.units.filter(u=>u.health<u.type.health).map(u=>({t:u.type.name,hp:Math.round(u.health),max:u.type.health})): [];
  return JSON.stringify({crux:es.map(u=>({x:Math.round(u.x),y:Math.round(u.y),hp:Math.round(u.health)})),damagedBuildings:dmgB.slice(0,5),damagedUnits:shdUnits.slice(0,5)}); })()")
log "  crux @8s + damage: $E2"
jrec ai_crux_track "{\"at0s\":$E1,\"at8s\":$E2}"
pancam "$(( (CX+8)*TS ))" "$(( (CY-6)*TS ))"; shot i4r-05-ai-crux

# ============ done ============
CNTF=$(evc "(() => { const g=window.__game; const det={}; let tot=0;
  const list=(()=>{const byT=g.content.byType(15); if(byT&&byT.length)return byT; const T=Object.getPrototypeOf(g.state.rules.defaultTeam).constructor; return (T&&T.all)?T.all.filter(Boolean):[];})();
  for(const t of list){ const d=g.state.teams.get(t); if(d&&d.unitCount>0){det[t.name]=d.unitCount; tot+=d.unitCount;} }
  return JSON.stringify({total:tot,byTeam:det}); })()")
log "  final counts: $CNTF"; jrec counts_final "$CNTF"
echo "}" >> "$JSON.tmp"
python3 -c "
import json
raw=open('$JSON.tmp').read()
try:
    json.loads(raw); open('$JSON','w').write(raw); print('json-ok')
except Exception as e:
    open('$JSON','w').write(raw); print('JSON-WARN', e)"
log "I4R-DONE — $JSON"
