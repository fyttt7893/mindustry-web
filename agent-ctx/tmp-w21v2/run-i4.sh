#!/bin/bash
# W21-V2 Issue 4: 5 unit types command + possession + AI observation (Custom sandbox).
# source lib.sh first; lock must be held. Evidence: W21-V2-i4-*.png + W21-V2-i4-result.json
set -u
JSON=$R/W21-V2-i4-result.json
TXT=$R/tmp-w21v2
echo "{" > "$JSON.tmp"; JFIRST=1
jrec() { [ $JFIRST -eq 1 ] && JFIRST=0 || echo "," >> "$JSON.tmp"; printf '"%s": %s' "$1" "$2" >> "$JSON.tmp"; }
TS=8

# ============ [1] boot ============
for i in $(seq 1 12); do AV=$(mem); [ "$AV" -ge 850 ] && break; log "  pre-gate ${AV}MB <850, wait 10s"; sleep 10; done
log "[1] boot (avail $(mem)MB)"
$A close >/dev/null 2>&1; sleep 1
$A set viewport 900 650 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 40); do sleep 3; S=$(st); [ $((i % 3)) -eq 0 ] && log "  boot t=$((i*3))s state=$S mem=$(mem)MB"; [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
[ "$S" != '"MENU"' ] && [ "$S" != '"PLAY"' ] && { shot i4-00-bootfail; log "BOOT-FAIL ($S)"; exit 2; }
log "  state=$S"

# ============ [2] enter custom sandbox game on a water map ============
log "[2] custom game (sandbox, water map)"
MAPINFO=$(evc "(() => { const g=window.__game; const cands=['islands','archipelago','mud','glacier','caldera','lagoon','lake'];
  let pick=null,used=null;
  for(const c of cands){ const m=g.maps.all.find(m=>!m.custom && m.plainName().toLowerCase().includes(c)); if(m){pick=m;used=c;break;} }
  if(!pick){ const d=g.maps.all.filter(m=>!m.custom); pick=d[0]; used='first'; }
  window.__pickmap=pick;
  return JSON.stringify({pick:pick.plainName(),via:used,total:g.maps.all.length}); })()")
log "  map: $MAPINFO"
jrec map "$MAPINFO"
ev "window.__game.UI.custom.showMap(window.__pickmap)" >/dev/null; sleep 1.4
# V24 nav fix (W21-V3): anchored walker rows + real mouse (old uibtn fireClick hit main-menu elements)
nav_sandbox_play
S2=none
for i in $(seq 1 40); do sleep 2; S2=$(st); [ "$S2" = '"PLAY"' ] && break; [ "$S2" = '"none"' ] && break; done
[ "$S2" != '"PLAY"' ] && { shot i4-01-loadfail; log "CUSTOM-LOAD-FAIL ($S2)"; exit 3; }
sleep 2.5
log "  PLAY (mem=$(mem)MB)"
shot i4-01-sandbox-loaded

# ============ [3] layout ============
log "[3] layout"
CORE=$(evc "(() => { const g=window.__game,t=g.world.tiles;
  for(let y=0;y<t.height;y++)for(let x=0;x<t.width;x++){const bl=t.get(x,y)&&t.get(x,y).build;
    if(bl&&bl.block&&/core/.test(bl.block.name))return x+','+y;} return 'none'; })()")
CX=${CORE%,*}; CY=${CORE#*,}; log "  core tile: $CORE"
WATER=$(evc "(() => { const g=window.__game,t=g.world.tiles,cx=$CX,cy=$CY;
  let best=null,bd=1e9;
  for(let y=0;y<t.height;y++)for(let x=0;x<t.width;x++){const tl=t.get(x,y);
    if(tl&&tl.floor&&tl.floor.isLiquid&&!(tl.block&&tl.block.name!=='air')){const d=(x-cx)*(x-cx)+(y-cy)*(y-cy);
      if(d<bd){bd=d;best={x,y};}}}
  return best? best.x+','+best.y : 'none'; })()")
log "  nearest water: $WATER"; jrec layout "{\"core\":\"$CORE\",\"water\":\"$WATER\"}"

# ============ [4] spawn cast ============
log "[4] spawns"
SPAWN=$(evc "(() => { const g=window.__game, C=g.content;
  const sh=C.getByName(15,'sharded')||g.state.rules.defaultTeam; // V3 fix: teams not in content registry
  const out=[];
  const put=(name,tx,ty)=>{ const t=C.getByName(6,name); if(!t){out.push({name,err:'no-type'});return;}
    const u=t.spawn(sh,(tx+0.5)*$TS,(ty+0.5)*$TS); out.push({name,x:Math.round(u.x),y:Math.round(u.y),hp:u.health}); };
  put('dagger',$CX+6,$CY+4); put('dagger',$CX+8,$CY+4); put('dagger',$CX+6,$CY+6); put('dagger',$CX+8,$CY+6);
  put('flare',$CX+7,$CY-5); put('poly',$CX-9,$CY+2); put('mega',$CX-9,$CY-3);
  return JSON.stringify(out); })()")
log "  sharded: $SPAWN"; jrec spawn_sharded "$SPAWN"
if [ "$WATER" != "none" ]; then
  RISSO=$(evc "(() => { const g=window.__game,C=g.content; const wx=${WATER%,*}, wy=${WATER#*,};
    const sh=C.getByName(15,'sharded'); const t=C.getByName(6,'risso'); if(!t) return '{\"err\":\"no-type\"}';
    const u=t.spawn(sh,(wx+0.5)*$TS,(wy+0.5)*$TS);
    return JSON.stringify({name:'risso',x:Math.round(u.x),y:Math.round(u.y),waterTile:'$WATER'}); })()")
  log "  risso: $RISSO"; jrec spawn_risso "$RISSO"
else
  log "  NO WATER — risso skipped"; jrec spawn_risso '{"err":"no-water-on-map"}'
fi
CNT0=$(evc "(() => { const g=window.__game; const det={}; let tot=0;
  const list=(()=>{const byT=g.content.byType(15); if(byT&&byT.length)return byT; const T=Object.getPrototypeOf(g.state.rules.defaultTeam).constructor; return (T&&T.all)?T.all.filter(Boolean):[];})();
  for(const t of list){ const d=g.state.teams.get(t); if(d&&d.unitCount>0){det[t.name]=d.unitCount; tot+=d.unitCount;} }
  const pu=g.control.playerUnit();
  return JSON.stringify({total:tot,byTeam:det,playerUnit:pu?pu.type.name:null}); })()")
log "  counts: $CNT0"; jrec counts_initial "$CNT0"
shot i4-02-cast-spawned

# ============ [5] T1: box select daggers + move ============
log "[5] T1 box-select + move"
pancam "$(( (CX+4)*TS ))" "$(( CY*TS ))"
CAL=$(calib); log "  calib: $CAL"
kshift; sleep 0.5
log "  commandMode=$(evc 'window.__game.control.input.commandMode')"
wdrag "$(( (CX+4)*TS ))" "$(( (CY+2)*TS ))" "$(( (CX+10)*TS ))" "$(( (CY+8)*TS ))"
SEL=$(evc "(() => { const s=window.__game.control.input.selectedUnits;
  return JSON.stringify({n:s.length,types:s.map(u=>u.type.name)}); })()")
log "  selected: $SEL"; jrec t1_selected "$SEL"
shot i4-03-boxselect
P0=$(evc "(() => { const s=window.__game.control.input.selectedUnits;
  return JSON.stringify(s.map(u=>({x:Math.round(u.x),y:Math.round(u.y)}))); })()")
wrclick "$(( (CX+7)*TS ))" "$(( (CY-9)*TS ))"
sleep 3.5
P1=$(evc "(() => { const s=window.__game.control.input.selectedUnits;
  return JSON.stringify(s.map(u=>({x:Math.round(u.x),y:Math.round(u.y)}))); })()")
log "  move before: $P0"; log "  move after:  $P1"
jrec t1_move_before "$P0"; jrec t1_move_after "$P1"
pancam "$(( (CX+7)*TS ))" "$(( (CY-3)*TS ))"
shot i4-04-move-order

# ============ [6] T2: command bar buttons (poly) ============
log "[6] T2 command bar"
POLY=$(evc "(() => { const g=window.__game; const us=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)).units;
  const u=us.find(u=>u.type.name==='poly'); return u? Math.round(u.x)+','+Math.round(u.y) : 'none'; })()")
log "  poly at: $POLY"
# clear selection: tap empty ground far east
wclick "$(( (CX+18)*TS ))" "$(( (CY-14)*TS ))"
log "  cleared: $(evc "window.__game.control.input.selectedUnits.length")"
if [ "$POLY" != "none" ]; then
  PX=${POLY%,*}; PY=${POLY#*,}
  wdrag "$(( PX-14 ))" "$(( PY-14 ))" "$(( PX+14 ))" "$(( PY+14 ))"
  PSEL=$(evc "(() => { const s=window.__game.control.input.selectedUnits;
    return JSON.stringify({n:s.length,types:s.map(u=>u.type.name)}); })()")
  log "  poly selected: $PSEL"; jrec t2_poly_selected "$PSEL"
  walkui > "$TXT/i4-bar-walk.txt" 2>/dev/null
  rg "ImageButton" "$TXT/i4-bar-walk.txt" | head -14 > "$TXT/i4-bar-imgbtns.txt"
  log "  ImageButtons (file i4-bar-imgbtns.txt): $(wc -l < "$TXT/i4-bar-imgbtns.txt") entries"
  RB=$(imgbtn "Rebuild"); log "  Rebuild btn @ $RB"
  if [ "$RB" != "NOT-FOUND" ]; then
    rclick "${RB%,*}" "${RB#*,}"; sleep 0.9
    CHK=$(checkedbtns); log "  checked after Rebuild: $CHK"; jrec t2_checked_rebuild "$CHK"
  fi
  HP=$(imgbtn "Hold Position"); log "  HoldPosition btn @ $HP"
  if [ "$HP" != "NOT-FOUND" ]; then
    rclick "${HP%,*}" "${HP#*,}"; sleep 0.9
    CHK2=$(checkedbtns); log "  checked after stance: $CHK2"; jrec t2_checked_stance "$CHK2"
  fi
  shot i4-05-commandbar
  # move order for poly (rebuild command active — still movable)
  wrclick "$(( (CX-14)*TS ))" "$(( (CY+8)*TS ))"; sleep 2.5
  POLY2=$(evc "(() => { const g=window.__game; const us=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)).units;
    const u=us.find(u=>u.type.name==='poly'); return u? Math.round(u.x)+','+Math.round(u.y) : 'none'; })()")
  log "  poly after move: $POLY2"; jrec t2_poly_move "{\"from\":\"$POLY\",\"to\":\"$POLY2\"}"
fi

# ============ [7] T3: attack order (static crux wall target) ============
log "[7] T3 attack order"
WALL=$(evc "(() => { const g=window.__game,C=g.content; const t=g.world.tiles; const crux=C.getByName(15,'crux')||g.state.rules.waveTeam; // V3 fix
  const b=C.getByName(1,'copper-wall'); if(!b) return '{\"err\":\"no-wall\"}';
  const tl=t.get($CX+25,$CY); if(!tl) return '{\"err\":\"no-tile\"}';
  tl.setBlock(b,crux,0); const bl=tl.build;
  return JSON.stringify({x:(($CX+25)+0.5)*8,y:(($CY)+0.5)*8,hp:bl.health,max:bl.block.health,tile:($CX+25)+','+$CY}); })()")
log "  crux wall: $WALL"; jrec t3_wall "$WALL"
# re-select the daggers (now ~CY-9)
BBOX=$(evc "(() => { const g=window.__game; const ds=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)).units.filter(u=>u.type.name==='dagger');
  if(ds.length===0) return 'none';
  const xs=ds.map(u=>u.x), ys=ds.map(u=>u.y);
  return [Math.min(...xs)-28,Math.min(...ys)-28,Math.max(...xs)+28,Math.max(...ys)+28].map(Math.round).join(','); })()")
log "  dagger bbox: $BBOX"
if [ "$BBOX" != "none" ]; then
  B1=$(echo "$BBOX" | cut -d, -f1); B2=$(echo "$BBOX" | cut -d, -f2); B3=$(echo "$BBOX" | cut -d, -f3); B4=$(echo "$BBOX" | cut -d, -f4)
  calib >/dev/null
  wdrag "$B1" "$B2" "$B3" "$B4"
  SEL2=$(evc "(() => { const s=window.__game.control.input.selectedUnits;
    return JSON.stringify({n:s.length,types:s.map(u=>u.type.name)}); })()")
  log "  attack-group: $SEL2"; jrec t3_selected "$SEL2"
  WP0=$(evc "(() => { const g=window.__game; const bl=g.world.tiles.get($CX+25,$CY).build; return bl?Math.round(bl.health):'gone'; })()")
  log "  wall hp before: $WP0"
  # right-click ON the wall tile (static attack target)
  wrclick "$(( (CX+25)*TS + 4 ))" "$(( CY*TS + 4 ))" # V3 fix: bash has no float
  sleep 4
  WP1=$(evc "(() => { const g=window.__game; const bl=g.world.tiles.get($CX+25,$CY).build; return bl?Math.round(bl.health):'gone'; })()")
  log "  wall hp @4s: $WP1"
  DP1=$(evc "(() => { const g=window.__game; const ds=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)).units.filter(u=>u.type.name==='dagger');
    return JSON.stringify(ds.map(u=>({x:Math.round(u.x),y:Math.round(u.y)}))); })()")
  log "  daggers @4s: $DP1"
  sleep 7
  WP2=$(evc "(() => { const g=window.__game; const bl=g.world.tiles.get($CX+25,$CY).build; return bl?Math.round(bl.health):'gone'; })()")
  log "  wall hp @11s: $WP2"
  jrec t3_wallhp "{\"before\":$WP0,\"at4s\":$WP1,\"at11s\":$WP2}"
  jrec t3_daggers_at4s "$DP1"
  pancam "$(( (CX+20)*TS ))" "$(( (CY-4)*TS ))"
  shot i4-06-attack-order
fi

# ============ [8] T4: flare / risso / mega orders ============
log "[8] T4 per-type orders"
# flare
FL=$(evc "(() => { const g=window.__game; const us=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)).units;
  const u=us.find(u=>u.type.name==='flare'); return u? Math.round(u.x)+','+Math.round(u.y) : 'none'; })()")
log "  flare at: $FL"
if [ "$FL" != "none" ]; then
  FX=${FL%,*}; FY=${FL#*,}; calib >/dev/null
  wdrag "$(( FX-14 ))" "$(( FY-14 ))" "$(( FX+14 ))" "$(( FY+14 ))"
  FSEL=$(evc "(() => { const s=window.__game.control.input.selectedUnits; return JSON.stringify(s.map(u=>u.type.name)); })()")
  log "  flare selected: $FSEL"
  wrclick "$(( (CX-13)*TS ))" "$(( (CY-13)*TS ))"
  sleep 3
  FL2=$(evc "(() => { const g=window.__game; const us=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)).units;
    const u=us.find(u=>u.type.name==='flare'); return u? Math.round(u.x)+','+Math.round(u.y) : 'none'; })()")
  log "  flare after move: $FL2"; jrec t4_flare "{\"from\":\"$FL\",\"to\":\"$FL2\",\"selected\":$FSEL}"
  pancam "$(( (CX-6)*TS ))" "$(( (CY-9)*TS ))"; shot i4-07-flare-moved
fi
# risso
if [ "$WATER" != "none" ]; then
  RI=$(evc "(() => { const g=window.__game; const us=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)).units;
    const u=us.find(u=>u.type.name==='risso'); return u? Math.round(u.x)+','+Math.round(u.y) : 'none'; })()")
  log "  risso at: $RI"
  if [ "$RI" != "none" ]; then
    RX=${RI%,*}; RY=${RI#*,}; calib >/dev/null
    wdrag "$(( RX-16 ))" "$(( RY-16 ))" "$(( RX+16 ))" "$(( RY+16 ))"
    RSEL=$(evc "(() => { const s=window.__game.control.input.selectedUnits; return JSON.stringify(s.map(u=>u.type.name)); })()")
    log "  risso selected: $RSEL"
    # move along water: 8 tiles +x from water tile
    wrclick "$(( ${WATER%,*}*TS + 8*TS ))" "$(( ${WATER#*,}*TS + 4 ))"
    sleep 3.5
    RI2=$(evc "(() => { const g=window.__game; const us=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)).units;
      const u=us.find(u=>u.type.name==='risso');
      if(!u) return 'gone'; const t=g.world.tile(Math.floor(u.x/8),Math.floor(u.y/8));
      return Math.round(u.x)+','+Math.round(u.y)+'|'+(t&&t.floor?('floor:'+t.floor.name+',liquid:'+!!t.floor.isLiquid):'?'); })()")
    log "  risso after: $RI2"; jrec t4_risso "{\"from\":\"$RI\",\"to\":\"$RI2\",\"selected\":$RSEL}"
    pancam "$(( ${WATER%,*}*TS + 4*TS ))" "$(( ${WATER#*,}*TS ))"; shot i4-08-risso-moved
  fi
fi
# mega repair
COREHP0=$(evc "(() => { const g=window.__game; const bl=g.world.tiles.get($CX,$CY).build;
  if(bl&&bl.damage) bl.damage(bl.health-100); return bl? Math.round(bl.health) : 'none'; })()")
log "  core hp lowered to: $COREHP0"
MG=$(evc "(() => { const g=window.__game; const us=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)).units;
  const u=us.find(u=>u.type.name==='mega'); return u? Math.round(u.x)+','+Math.round(u.y) : 'none'; })()")
log "  mega at: $MG"
if [ "$MG" != "none" ]; then
  MX=${MG%,*}; MY=${MG#*,}; calib >/dev/null
  wdrag "$(( MX-16 ))" "$(( MY-16 ))" "$(( MX+16 ))" "$(( MY+16 ))"
  MSEL=$(evc "(() => { const s=window.__game.control.input.selectedUnits; return JSON.stringify(s.map(u=>u.type.name)); })()")
  log "  mega selected: $MSEL"
  REP=$(imgbtn "Repair"); log "  Repair btn @ $REP"
  if [ "$REP" != "NOT-FOUND" ]; then rclick "${REP%,*}" "${REP#*,}"; sleep 1; fi
  sleep 7
  COREHP1=$(evc "(() => { const g=window.__game; const bl=g.world.tiles.get($CX,$CY).build; return bl? Math.round(bl.health) : 'none'; })()")
  log "  core hp after repair: $COREHP1"
  jrec t4_mega_repair "{\"coreHpLow\":$COREHP0,\"coreHpAfter\":$COREHP1,\"selected\":$MSEL}"
  pancam "$(( CX*TS ))" "$(( CY*TS ))"; shot i4-09-mega-repair
fi

# ============ [9] T5: possession chain ============
log "[9] T5 possession"
kushift; sleep 0.4
log "  commandMode after shift-up: $(evc 'window.__game.control.input.commandMode')"
PU0=$(evc "(() => { const pu=window.__game.control.playerUnit(); return pu? pu.type.name : 'none'; })()")
CNTA=$(evc "(() => { const g=window.__game; const d=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)); return d.unitCount; })()")
log "  player: $PU0 count=$CNTA"
DAG=$(evc "(() => { const g=window.__game; const us=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)).units;
  const u=us.find(u=>u.type.name==='dagger'); return u? Math.round(u.x)+','+Math.round(u.y) : 'none'; })()")
log "  possess target dagger: $DAG"
if [ "$DAG" != "none" ]; then
  calib >/dev/null
  kctrl; sleep 0.3
  wclick "${DAG%,*}" "${DAG#*,}"
  kuctrl; sleep 1.4
  PU1=$(evc "(() => { const pu=window.__game.control.playerUnit(); return pu? pu.type.name+'@'+Math.round(pu.x)+','+Math.round(pu.y) : 'none'; })()")
  CNTB=$(evc "(() => { const g=window.__game; const d=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)); return d.unitCount; })()")
  log "  possessed: $PU1 (count $CNTA->$CNTB)"
  jrec t5_possess "{\"before\":\"$PU0\",\"after\":\"$PU1\",\"countBefore\":$CNTA,\"countAfter\":$CNTB}"
  shot i4-10-possessed
  POS0=$(evc "(() => { const pu=window.__game.control.playerUnit(); return pu? Math.round(pu.x)+','+Math.round(pu.y):'none'; })()")
  keydown w KeyW; sleep 1.8; keyup w KeyW; sleep 0.6
  POS1=$(evc "(() => { const pu=window.__game.control.playerUnit(); return pu? Math.round(pu.x)+','+Math.round(pu.y):'none'; })()")
  log "  possessed moved: $POS0 -> $POS1"; jrec t5_possess_move "{\"from\":\"$POS0\",\"to\":\"$POS1\"}"
  shot i4-11-possessed-moved
  kv; sleep 1.8
  PU2=$(evc "(() => { const pu=window.__game.control.playerUnit(); return pu? pu.type.name+'@'+Math.round(pu.x)+','+Math.round(pu.y) : 'none'; })()")
  CNTC=$(evc "(() => { const g=window.__game; const d=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)); return d.unitCount; })()")
  log "  after V: $PU2 count=$CNTC"; jrec t5_after_v "{\"player\":\"$PU2\",\"count\":$CNTC}"
  shot i4-12-after-V
  # possess + kill -> auto re-control
  DAG2=$(evc "(() => { const g=window.__game; const us=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)).units;
    const u=us.find(u=>u.type.name==='dagger'); return u? Math.round(u.x)+','+Math.round(u.y) : 'none'; })()")
  if [ "$DAG2" != "none" ]; then
    calib >/dev/null
    kctrl; sleep 0.3; wclick "${DAG2%,*}" "${DAG2#*,}"; kuctrl; sleep 1.4
    PU3=$(evc "(() => { const pu=window.__game.control.playerUnit(); return pu? pu.type.name : 'none'; })()")
    log "  possessed#2: $PU3"
    ev "(() => { const pu=window.__game.control.playerUnit(); if(pu&&pu.kill) pu.kill(); return 1; })()" >/dev/null
    sleep 3.5
    PU4=$(evc "(() => { const pu=window.__game.control.playerUnit(); return pu? pu.type.name+'@'+Math.round(pu.x)+','+Math.round(pu.y) : 'none'; })()")
    log "  after death: $PU4"; jrec t5_death_recontrol "{\"possessed\":\"$PU3\",\"after\":\"$PU4\"}"
    shot i4-13-death-recontrol
  fi
fi

# ============ [10] AI observation ============
log "[10] AI observation"
# player flare wobble at idle (arrived at T4 destination)
WF=""; WOBBLE="["
for i in $(seq 1 12); do
  WF=$(evc "(() => { const g=window.__game; const us=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)).units;
    const u=us.find(x=>x.type.name==='flare'); return u? Math.round(u.x*100)/100+','+Math.round(u.y*100)/100 : 'null'; })()")
  WOBBLE="$WOBBLE\"$WF\","; sleep 0.35
done
WOBBLE="${WOBBLE%,}]"
log "  flare samples: $WOBBLE"; jrec ai_flare_wobble "$WOBBLE"
# crux daggers: spawn 2 near the wall and watch GroundAI engage
ENEMY=$(evc "(() => { const g=window.__game,C=g.content; const cx=C.getByName(15,'crux')||g.state.rules.waveTeam; // V3 fix
  const out=[]; const t=C.getByName(6,'dagger');
  const u1=t.spawn(cx,($CX+28+0.5)*8,($CY+2+0.5)*8), u2=t.spawn(cx,($CX+30+0.5)*8,($CY+5+0.5)*8);
  out.push({x:Math.round(u1.x),y:Math.round(u1.y)},{x:Math.round(u2.x),y:Math.round(u2.y)});
  return JSON.stringify(out); })()")
log "  crux daggers spawned: $ENEMY"; jrec ai_crux_spawn "$ENEMY"
E1=$(evc "(() => { const g=window.__game; const es=g.state.teams.get(g.content.getByName(15,'crux')).units;
  return JSON.stringify(es.map(u=>({x:Math.round(u.x),y:Math.round(u.y),hp:Math.round(u.health)}))); })()")
log "  crux @0s: $E1"
sleep 8
E2=$(evc "(() => { const g=window.__game; const es=g.state.teams.get(g.content.getByName(15,'crux')).units;
  const shd=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam));
  const dmgB=[]; for(const b of shd.buildings){ if(b.health<b.block.health) dmgB.push({b:b.block.name,x:b.x,y:b.y,hp:Math.round(b.health),max:b.block.health}); }
  return JSON.stringify({crux:es.map(u=>({x:Math.round(u.x),y:Math.round(u.y),hp:Math.round(u.health)})),damagedSharded:dmgB.slice(0,6)}); })()")
log "  crux @8s + damaged: $E2"
jrec ai_crux_track "{\"at0s\":$E1,\"at8s\":$E2}"
pancam "$(( (CX+18)*TS ))" "$(( (CY-2)*TS ))"; shot i4-14-ai-observation
# risso final water check
RISFIN=$(evc "(() => { const g=window.__game; const us=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)).units;
  const u=us.find(x=>x.type.name==='risso'); if(!u) return 'gone';
  const t=g.world.tile(Math.floor(u.x/8),Math.floor(u.y/8));
  return JSON.stringify({x:Math.round(u.x),y:Math.round(u.y),floor:t&&t.floor?t.floor.name:null,liquid:t&&t.floor?!!t.floor.isLiquid:null,dead:u.dead}); })()")
log "  risso final: $RISFIN"; jrec ai_risso_final "$RISFIN"

# ============ done ============
CNTF=$(evc "(() => { const g=window.__game; const det={}; let tot=0;
  const list=(()=>{const byT=g.content.byType(15); if(byT&&byT.length)return byT; const T=Object.getPrototypeOf(g.state.rules.defaultTeam).constructor; return (T&&T.all)?T.all.filter(Boolean):[];})();
  for(const t of list){ const d=g.state.teams.get(t); if(d&&d.unitCount>0){det[t.name]=d.unitCount; tot+=d.unitCount;} }
  const pu=g.control.playerUnit();
  return JSON.stringify({total:tot,byTeam:det,playerUnit:pu?pu.type.name:null}); })()")
log "  final counts: $CNTF"; jrec counts_final "$CNTF"
echo "}" >> "$JSON.tmp"
python3 -c "
import json
raw=open('$JSON.tmp').read()
try:
    json.loads(raw); open('$JSON','w').write(raw); print('json-ok')
except Exception as e:
    open('$JSON','w').write(raw); print('JSON-WARN', e)
"
log "I4-DONE — $JSON"
