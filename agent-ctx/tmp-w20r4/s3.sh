#!/bin/bash
# W20R-R4c S3: consolidated E2E (nav -> S1 assembler chain -> S2 rigs B..F)
# state-guarded: any step with state!=PLAY aborts with ABORT:<phase> marker.
# usage: s3.sh [resume]   (resume: skip nav if already PLAY, reuse rig anchors)
source /home/z/my-project/agent-ctx/tmp-w20r4/lib.sh W20R-R4c
RESUME=${1:-}

stguard() { local S; S=$(state); if [ "$S" != "PLAY" ]; then echo "ABORT:$1 state=$S"; exit 9; fi; }

# ---------------- phase A: nav ----------------
S=$(state); echo "[A0] state=$S"
if [ "$S" != "PLAY" ] && [ "$RESUME" != "resume" ]; then
  $A set viewport 1280 720 >/dev/null 2>&1
  $A open "http://localhost:3000/" >/dev/null 2>&1
  S=$(waitmenu 90); echo "  boot=$S"
  [ "$S" != "MENU" ] && [ "$S" != "PLAY" ] && { shot 00-boot-fail; echo BOOT-FAIL; exit 2; }
fi
if [ "$S" != "PLAY" ]; then
  echo "[A1] Custom Game -> Onset -> Sandbox -> Play"
  pval '(() => { window.__game.UI.custom.show(); return "shown"; })()' >/dev/null
  sleep 1.5
  ON=$(pval '(() => { const out=[]; const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;} if(vis&&el.constructor&&/^(TextButton|ImageButton|Label|Button|Image)$/.test(el.constructor.name||"")){ const t=String(el.getText?.()??el.text??el.name??"" ); const c=el.localToStageCoordinates?el.localToStageCoordinates({x:el.width/2,y:el.height/2}):null; if(t&&c) out.push(t+"|"+Math.round(c.x)+","+Math.round(c.y)); } (el.children||[]).forEach(walk);}; walk(__game.scene.root); return out.join("\n"); })()' | rg -i 'onset' | head -1)
  echo "  onset-row=$ON"
  [ -z "$ON" ] && { shot 01-customgame-nofound; echo NO-ONSET; exit 3; }
  OC="${ON#*|}"; rclick ${OC%,*} ${OC#*,}; sleep 1.5
  SB=$(pval '(() => { const out=[]; const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;} if(vis&&el.constructor&&/^(TextButton|CheckBox)$/.test(el.constructor.name||"")){ const t=String(el.getText?.()??el.text??""); const c=el.localToStageCoordinates?el.localToStageCoordinates({x:el.width/2,y:el.height/2}):null; if(t&&c) out.push(t+"|"+Math.round(c.x)+","+Math.round(c.y)); } (el.children||[]).forEach(walk);}; walk(__game.scene.root); return out.join("\n"); })()' | rg -i 'sandbox' | head -1)
  echo "  sandbox-row=$SB"
  [ -n "$SB" ] && { SC="${SB#*|}"; rclick ${SC%,*} ${SC#*,}; sleep 0.8; }
  PB=$(pval '(() => { const out=[]; const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;} if(vis&&el.constructor&&/^TextButton$/.test(el.constructor.name||"")){ const t=String(el.getText?.()??el.text??""); const c=el.localToStageCoordinates?el.localToStageCoordinates({x:el.width/2,y:el.height/2}):null; if(t&&c) out.push(t+"|"+Math.round(c.x)+","+Math.round(c.y)); } (el.children||[]).forEach(walk);}; walk(__game.scene.root); return out.join("\n"); })()' | rg -iE '^(Play|开始游戏)\|' | head -1)
  echo "  play-row=$PB"
  [ -n "$PB" ] && { PC="${PB#*|}"; rclick ${PC%,*} ${PC#*,}; }
  S2=$(waitplay 40); echo "  after-play=$S2"
  [ "$S2" != "PLAY" ] && { shot 02-onset-fail; echo ONSET-FAIL; exit 3; }
fi
sleep 2
stguard A2
pval '(() => { const g=window.__game; g.state.rules.infiniteResources=true; g.state.rules.unitBuildSpeedMultiplier=5; return "rules-ok"; })()'

# ---------------- phase B: S1 assembler rig ----------------
if [ "$RESUME" = "resume" ] && [ -s $CTX/rig.json ]; then
  RIG=$(cat $CTX/rig.json)
else
RIG=$(pval '(() => {
  const g = window.__game;
  const c = g.content, w = g.world, team = g.state.rules.defaultTeam;
  let found = null;
  outer:
  for (let y = 10; y + 18 < w.height() - 10 && !found; y += 2) {
    for (let x = 10; x + 30 < w.width() - 10 && !found; x += 2) {
      let ok = true;
      for (let dy = -9; dy <= 9 && ok; dy++) for (let dx = -9; dx <= 29 && ok; dx++) {
        const t = w.tile(x + dx, y + dy);
        if (!t || t.solid() || t.build != null) ok = false;
      }
      if (ok) found = {x, y};
    }
  }
  if (!found) return JSON.stringify({err:"no-open-area"});
  const CX = found.x, CY = found.y;
  const place = (name, tx, ty, rot) => { const b = c.getByName(1, name); w.tile(tx, ty).setBlock(b, team, rot); return w.tile(tx, ty).build ? 1 : 0; };
  const res = {CX, CY};
  res.asm  = place("tank-assembler", CX, CY, 0);
  res.pwA  = place("power-source", CX-3, CY-2, 0);
  res.liq  = place("liquid-source", CX-3, CY+1, 0);
  res.srcW = place("payload-source", CX, CY-4, 1);
  res.srcU = place("payload-source", CX, CY+4, 3);
  const asm = w.tile(CX, CY).build;
  if (asm) {
    res.ctor = asm.constructor.name;
    res.areaSize = asm.areaSize;
    res.plans = (asm.assemblerStats && asm.assemblerStats.plans) ? asm.assemblerStats.plans.map(p=>p.unit) : null;
    try { res.plan0 = asm.plan() ? asm.plan().unit : null; } catch(e) { res.plan0 = "ERR:"+e.message; }
    res.tier0 = asm.currentTier;
  }
  const wS = w.tile(CX, CY-4).build; if (wS) wS.configBlock = c.getByName(1, "tungsten-wall-large");
  const uS = w.tile(CX, CY+4).build; if (uS) uS.unitType = c.getByName(6, "stell");
  const lS = w.tile(CX-3, CY+1).build; if (lS) lS.sourceLiquid = c.getByName(4, "cyanogen");
  // setBlock does NOT call placed() (player path does) — PowerNodeBuild
  // auto-link only fires there, so call it manually or power.status stays 0.
  const pS = w.tile(CX-3, CY-2).build; if (pS && pS.placed) try { pS.placed(); } catch(e) {}
  return JSON.stringify(res);
})()')
echo "$RIG" > $CTX/rig.json
fi
echo "[B1] rig=$RIG"
CX=$(echo "$RIG" | python3 -c "import json,sys; s=sys.stdin.read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d.get('CX',''))" 2>/dev/null)
CY=$(echo "$RIG" | python3 -c "import json,sys; s=sys.stdin.read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d.get('CY',''))" 2>/dev/null)
[ -z "$CX" ] && { shot 04-rig-fail; echo RIG-FAIL; exit 4; }
stguard B1
pval "(() => { window.__game.control.panCamera(($CX+10)*8, ($CY)*8); return 1; })()" >/dev/null
sleep 1.2
shot 05-rig-placed

echo "[B2] power/liquid status (4s)"
sleep 4; stguard B2
ST1=$(pval "(() => { const g=window.__game; const a=g.world.tile($CX,$CY).build; if(!a) return 'NO-ASM';
  return JSON.stringify({pw:Math.round(a.power.status*100)/100, liq:a.liquids?a.liquids.current()&&a.liquids.current().name:'none',
    amt:a.liquids?Math.round(a.liquids.currentAmount()*10)/10:0, eff:Math.round(a.efficiency*100)/100,
    drones:a.units?a.units.length:-1, blocks:a.blocks?a.blocks.total():-1}); })()")
echo "  state=$ST1"
shot 06-power-liquid

echo "[B3] drone spawn/travel (12s @5x)"
sleep 12; stguard B3
ST2=$(pval "(() => { const g=window.__game; const a=g.world.tile($CX,$CY).build; if(!a) return 'NO-ASM';
  return JSON.stringify({drones:a.units.length, names:a.units.map(u=>u.type.name),
    pos:a.units.map(u=>Math.round(u.x)+','+Math.round(u.y)),
    droneProg:Math.round(a.droneProgress*100)/100, warm:Math.round(a.warmupv*100)/100,
    wasOcc:a.wasOccupied, eff:Math.round(a.efficiency*100)/100, blocks:a.blocks.total(),
    stel:a.blocks.get(g.content.getByName(6,'stell')), wall:a.blocks.get(g.content.getByName(1,'tungsten-wall-large')),
    prog:Math.round(a.progressv*10000)/10000}); })()")
echo "  drones=$ST2"
shot 07-drones-active

echo "[B4] payload feed (18s more)"
sleep 18; stguard B4
ST3=$(pval "(() => { const g=window.__game; const a=g.world.tile($CX,$CY).build;
  return JSON.stringify({drones:a.units.length, blocks:a.blocks.total(),
    stel:a.blocks.get(g.content.getByName(6,'stell')), wall:a.blocks.get(g.content.getByName(1,'tungsten-wall-large')),
    eff:Math.round(a.efficiency*100)/100, prog:Math.round(a.progressv*100000)/100000,
    inPayload:a.payload?a.payload.content().name:null,
    wSrcPayload:g.world.tile($CX,$CY-4).build.payload?g.world.tile($CX,$CY-4).build.payload.content().name:null,
    uSrcPayload:g.world.tile($CX,$CY+4).build.payload?g.world.tile($CX,$CY+4).build.payload.content().name:null}); })()")
echo "  feed=$ST3"
shot 08-payload-feed

echo "[B5] progress-rate 6s window"
P1=$(pval "(() => { const a=window.__game.world.tile($CX,$CY).build; return Math.round(a.progressv*100000)/100000; })()")
sleep 6; stguard B5
P2=$(pval "(() => { const a=window.__game.world.tile($CX,$CY).build; return Math.round(a.progressv*100000)/100000; })()")
echo "  progress: $P1 -> $P2"

echo "[B6] fast-forward 0.995 -> vanquish deploy"
pval "(() => { const a=window.__game.world.tile($CX,$CY).build; a.progressv = 0.995; return 1; })()" >/dev/null
sleep 6; stguard B6
VQ=$(pval "(() => { const g=window.__game; const a=g.world.tile($CX,$CY).build; const team=g.state.rules.defaultTeam;
  const vq=team.data().units.filter(u=>u.type&&u.type.name==='vanquish');
  return JSON.stringify({spawned:vq.length, vqPos:vq.slice(0,3).map(u=>Math.round(u.x)+','+Math.round(u.y)),
    blocksAfter:a.blocks.total(), progAfter:Math.round(a.progressv*1000)/1000, wasOcc:a.wasOccupied}); })()")
echo "  vanquish=$VQ"
shot 09-vanquish-spawned

echo "[B7] module attach + yeet (18s)"
MOD=$(pval "(() => {
  const g = window.__game; const c=g.content, w=g.world, team=g.state.rules.defaultTeam;
  const CX=$CX, CY=$CY;
  const place = (name, tx, ty, rot) => { const b=c.getByName(1,name); w.tile(tx,ty).setBlock(b, team, rot); return w.tile(tx,ty).build?1:0; };
  const res = {};
  res.mod = place("basic-assembler-module", CX+18, CY, 2);
  res.pwM = place("power-source", CX+18, CY+3, 0);
  res.cnv = place("payload-conveyor", CX+23, CY, 2);
  res.srcC = place("payload-source", CX+26, CY, 2);
  const m = w.tile(CX+18, CY).build;
  if (m) { res.mctor = m.constructor.name; res.rot = m.rotation; }
  const sC = w.tile(CX+26, CY).build; if (sC) sC.configBlock = c.getByName(1, "carbide-wall-large");
  const pwM = w.tile(CX+18, CY+3).build; if (pwM && pwM.placed) try { pwM.placed(); } catch(e) {}
  return JSON.stringify(res);
})()")
echo "  mod=$MOD"
sleep 18; stguard B7
MODST2=$(pval "(() => { const g=window.__game; const a=g.world.tile($CX,$CY).build; const m=g.world.tile($CX+18,$CY).build;
  const cnv=g.world.tile($CX+23,$CY).build;
  return JSON.stringify({link:m.link?1:0, linkOk:m.link===a, aMods:a.modules?a.modules.length:-1, tier:a.currentTier,
    plan:a.plan()?a.plan().unit:null, modEff:m.efficiency!=null?Math.round(m.efficiency*100)/100:null,
    carbide:a.blocks.get(g.content.getByName(1,'carbide-wall-large')),
    modPayload:m.payload?m.payload.content().name:null,
    cnvPayload:cnv&&cnv.item?cnv.item.content().name:null,
    eff:Math.round(a.efficiency*100)/100, prog:Math.round(a.progressv*100000)/100000}); })()")
echo "  yeet=$MODST2"
pval "(() => { window.__game.control.panCamera((($CX)+16)*8, ($CY)*8); return 1; })()" >/dev/null
sleep 1; shot 10-module-yeet

echo "[B8] select assembler (drawSelect visual)"
pval "(() => { const g=window.__game; g.control.input.selectBuilding(window.__game.world.tile($CX,$CY).build); return 1; })()" >/dev/null 2>&1
sleep 1; shot 11-asm-selected
pval "(() => { const g=window.__game; g.control.input.selectBuilding(null); return 1; })()" >/dev/null 2>&1
echo "[B] DONE-S1"

# ---------------- phase C: S2 rigs ----------------
stguard C0
RIG2=$(pval '(() => {
  const g = window.__game; const c=g.content, w=g.world, team=g.state.rules.defaultTeam;
  let found = null;
  outer:
  for (let y = 10; y + 40 < w.height() - 10 && !found; y += 2) {
    for (let x = 10; x + 40 < w.width() - 10 && !found; x += 2) {
      let ok = true;
      for (let dy = -6; dy <= 36 && ok; dy++) for (let dx = -10; dx <= 22 && ok; dx++) {
        const t = w.tile(x + dx, y + dy);
        if (!t || t.solid() || t.build != null) ok = false;
      }
      if (ok) found = {x, y};
    }
  }
  if (!found) return JSON.stringify({err:"no-open-area"});
  const place = (name, tx, ty, rot) => { const b=c.getByName(1,name); w.tile(tx,ty).setBlock(b, team, rot); return w.tile(tx,ty).build?1:0; };
  const R = {};
  const KX = found.x, KY = found.y;
  R.kon = place("constructor", KX, KY, 0);
  R.kpw = place("power-source", KX, KY-2, 0);
  R.kis = place("item-source", KX-2, KY, 0);
  R.kcn = place("payload-conveyor", KX+3, KY, 0);
  const kis = w.tile(KX-2, KY).build; if (kis) kis.sourceItem = c.getByName(0, "tungsten");
  const kon = w.tile(KX, KY).build;
  if (kon) kon.configure(c.getByName(1, "tungsten-wall-large"));
  R.K = {KX, KY, ctor: kon ? kon.constructor.name : null, recipe: kon && kon.recipev ? kon.recipev.name : null};
  const DX = found.x, DY = found.y + 8;
  R.dec = place("small-deconstructor", DX, DY, 0);
  R.dpw = place("power-source", DX, DY-2, 0);
  // 3x3 source must be at DX-3 (front tile DX-1 = deconstructor west edge);
  // at DX-4 the front tile DX-2 is a gap and payloads dump on the ground.
  R.dsrc = place("payload-source", DX-3, DY, 0);
  const dsrc = w.tile(DX-3, DY).build; if (dsrc) dsrc.configBlock = c.getByName(1, "tungsten-wall-large");
  R.D = {DX, DY, ctor: w.tile(DX,DY).build ? w.tile(DX,DY).build.constructor.name : null};
  const LX = found.x, LY = found.y + 16;
  // adjacency chain (all 3x3): src LX-6 (front LX-4) -> cnv LX-3 (front LX-1)
  // -> loader LX (front LX+2) -> unloader LX+3 (front LX+5) -> void LX+6.
  // Predecessor LX-8/LX-4 left gap tiles (LX-6, LX-2) — payloads dumped.
  R.lsrc = place("payload-source", LX-6, LY, 0);
  R.lcnv = place("payload-conveyor", LX-3, LY, 0);
  R.load = place("payload-loader", LX, LY, 0);
  R.unld = place("payload-unloader", LX+3, LY, 0);
  R.void = place("payload-void", LX+6, LY, 0);
  R.lpw  = place("power-source", LX, LY-2, 0);
  R.lis  = place("item-source", LX-2, LY+1, 0);
  R.llq  = place("liquid-source", LX+2, LY+1, 0);
  const lsrc = w.tile(LX-6, LY).build; if (lsrc) lsrc.configBlock = c.getByName(1, "reinforced-container");
  const lis = w.tile(LX-2, LY+1).build; if (lis) lis.sourceItem = c.getByName(0, "beryllium");
  const llq = w.tile(LX+2, LY+1).build; if (llq) llq.sourceLiquid = c.getByName(4, "slag");
  R.L = {LX, LY, load: w.tile(LX,LY).build ? w.tile(LX,LY).build.constructor.name : null,
    unld: w.tile(LX+3,LY).build ? w.tile(LX+3,LY).build.constructor.name : null};
  const UX = found.x + 6, UY = found.y + 24;
  R.ucar = place("unit-cargo-loader", UX, UY, 0);
  R.upw  = place("power-source", UX-2, UY, 0);
  R.ulq  = place("liquid-source", UX, UY+2, 0);
  R.uis  = place("item-source", UX-2, UY-1, 0);
  R.upnt = place("unit-cargo-unload-point", UX+7, UY+4, 0);
  const ulq = w.tile(UX, UY+2).build; if (ulq) ulq.sourceLiquid = c.getByName(4, "nitrogen");
  const uis = w.tile(UX-2, UY-1).build; if (uis) uis.sourceItem = c.getByName(0, "beryllium");
  const upnt = w.tile(UX+7, UY+4).build; if (upnt) upnt.configure(c.getByName(0, "beryllium"));
  for (const [px, py] of [[KX,KY-2],[DX,DY-2],[LX,LY-2],[UX-2,UY]]) {
    const pb = w.tile(px, py).build; if (pb && pb.placed) try { pb.placed(); } catch(e) {}
  }
  R.U = {UX, UY, cargo: w.tile(UX,UY).build ? w.tile(UX,UY).build.constructor.name : null,
    point: w.tile(UX+7,UY+4).build ? w.tile(UX+7,UY+4).build.constructor.name : null,
    pointItem: upnt && upnt.item ? upnt.item.name : null};
  return JSON.stringify(R);
})()')
echo "[C1] rig2=$RIG2"
echo "$RIG2" > $CTX/rig2.json
KX=$(python3 -c "import json; s=open('$CTX/rig2.json').read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d['K']['KX'])" 2>/dev/null)
KY=$(python3 -c "import json; s=open('$CTX/rig2.json').read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d['K']['KY'])" 2>/dev/null)
DX=$(python3 -c "import json; s=open('$CTX/rig2.json').read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d['D']['DX'])" 2>/dev/null)
DY=$(python3 -c "import json; s=open('$CTX/rig2.json').read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d['D']['DY'])" 2>/dev/null)
LX=$(python3 -c "import json; s=open('$CTX/rig2.json').read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d['L']['LX'])" 2>/dev/null)
LY=$(python3 -c "import json; s=open('$CTX/rig2.json').read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d['L']['LY'])" 2>/dev/null)
UX=$(python3 -c "import json; s=open('$CTX/rig2.json').read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d['U']['UX'])" 2>/dev/null)
UY=$(python3 -c "import json; s=open('$CTX/rig2.json').read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d['U']['UY'])" 2>/dev/null)
echo "  anchors K=($KX,$KY) D=($DX,$DY) L=($LX,$LY) U=($UX,$UY)"
[ -z "$KX" ] && { shot 20-rig2-fail; echo RIG2-FAIL; exit 3; }
stguard C1
pval "(() => { window.__game.control.panCamera(($KX+2)*8, ($KY+4)*8); return 1; })()" >/dev/null
sleep 1; shot 21-rig2-placed

echo "[C2] constructor production (12s)"
sleep 12; stguard C2
KST=$(pval "(() => { const g=window.__game; const k=g.world.tile($KX,$KY).build; const cnv=g.world.tile($KX+3,$KY).build;
  return JSON.stringify({recipe:k.recipev?k.recipev.name:null, prog:Math.round(k.progressv*100)/100,
    eff:Math.round(k.efficiency*100)/100,
    payload:k.payload?k.payload.content().name:null,
    cnvPayload:cnv&&cnv.item?cnv.item.content().name:null,
    items:k.items?k.items.total():-1}); })()")
echo "  kon=$KST"
shot 22-constructor-producing

echo "[C3] deconstructor refund (12s)"
sleep 12; stguard C3
DST=$(pval "(() => { const g=window.__game; const d=g.world.tile($DX,$DY).build;
  return JSON.stringify({deconstructing:d.deconstructing?d.deconstructing.content().name:null,
    prog:Math.round(d.progressv*1000)/1000, eff:Math.round(d.efficiency*100)/100,
    itemsTotal:d.items?d.items.total():-1,
    tungsten:d.items?d.items.get(g.content.getByName(0,'tungsten')):0,
    payload:d.payload?d.payload.content().name:null}); })()")
echo "  dec=$DST"
pval "(() => { window.__game.control.panCamera(($DX)*8, ($DY)*8); return 1; })()" >/dev/null
sleep 1; shot 23-deconstructor-working

echo "[C4] loader->unloader->void (22s)"
sleep 22; stguard C4
LST=$(pval "(() => { const g=window.__game; const w=g.world;
  const l=w.tile($LX,$LY).build, u=w.tile($LX+3,$LY).build, v=w.tile($LX+6,$LY).build;
  const cnv=w.tile($LX-3,$LY).build, src=w.tile($LX-6,$LY).build;
  return JSON.stringify({
    lPayload:l.payload?l.payload.content().name:null,
    lItemsInPayload:(l.payload&&l.payload.build&&l.payload.build.items)?l.payload.build.items.total():null,
    uPayload:u.payload?u.payload.content().name:null,
    uItemsInPayload:(u.payload&&u.payload.build&&u.payload.build.items)?u.payload.build.items.total():null,
    uItemsTotal:u.items?u.items.total():-1,
    uBeryllium:u.items?u.items.get(g.content.getByName(0,'beryllium')):0,
    cnvPayload:cnv&&cnv.item?cnv.item.content().name:null,
    srcPayload:src&&src.payload?src.payload.content().name:null,
    voidPayload:v&&v.payload?v.payload.content().name:null}); })()")
echo "  chain=$LST"
pval "(() => { window.__game.control.panCamera(($LX)*8, ($LY)*8); return 1; })()" >/dev/null
sleep 1; shot 24-loader-unloader-chain

echo "[C5] cargo manifold loop (30s)"
sleep 30; stguard C5
UST=$(pval "(() => { const g=window.__game; const w=g.world;
  const u=w.tile($UX,$UY).build, p=w.tile($UX+7,$UY+4).build;
  const team=g.state.rules.defaultTeam;
  const manifolds=team.data().units.filter(x=>x.type&&x.type.name==='manifold');
  return JSON.stringify({cargoCtor:u.constructor.name, manifold:u.unitv?u.unitv.type.name:null,
    buildProg:Math.round(u.buildProgress*1000)/1000, ready:Math.round(u.readyness*100)/100,
    manifoldsAlive:manifolds.length,
    manifoldPos:manifolds.slice(0,2).map(m=>Math.round(m.x)+","+Math.round(m.y)+" st="+(m.stack?m.stack.amount:0)+(m.stack&&m.stack.item?m.stack.item.name:"")),
    loaderItems:u.items?u.items.total():-1,
    pointItems:p.items?p.items.total():-1,
    pointBeryllium:p.items?p.items.get(g.content.getByName(0,'beryllium')):0,
    pointItem:p.item?p.item.name:null, pointStale:p.stale}); })()")
echo "  cargo=$UST"
pval "(() => { window.__game.control.panCamera(($UX+4)*8, ($UY+2)*8); return 1; })()" >/dev/null
sleep 1; shot 25-cargo-manifold

echo "[C6] placement gates"
GATE=$(pval '(() => { const g=window.__game; const c=g.content, w=g.world, team=g.state.rules.defaultTeam;
  const asm = c.getByName(1, "tank-assembler");
  const mod = c.getByName(1, "basic-assembler-module");
  const car = c.getByName(1, "unit-cargo-loader");
  let A=null;
  for (let x=0;x<w.width()&&!A;x++) for (let y=0;y<w.height()&&!A;y++){ const t=w.tile(x,y); if(t&&t.build&&t.build.constructor.name==="UnitAssemblerBuild"){A=t;} }
  if (!A) return JSON.stringify({err:"no-assembler-found"});
  const a=A.build;
  const out = {asmTile:[A.x,A.y]};
  out.modFits = mod.canPlaceOn(w.tile(A.x+18, A.y), team, 2);
  // wrong-distance negative: dst=8 != 48 (moduleFits requires exactly
  // tilesize*areaSize/2 - tilesize/2); (A.x+18,A.y+3) still fits (dy not
  // checked beyond max()), so use the distance probe instead.
  out.modNoFit = mod.canPlaceOn(w.tile(A.x+20, A.y), team, 2);
  out.modWrongRot = mod.canPlaceOn(w.tile(A.x+18, A.y+18), team, 0);
  out.asmOverlap = asm.canPlaceOn(w.tile(a.tileX+2, a.tileY+2), team, 0);
  out.asmFar = asm.canPlaceOn(w.tile(a.tileX-30, a.tileY-30), team, 0);
  out.cargoOk = car.canPlaceOn(w.tile(a.tileX-30, a.tileY-26), team, 0);
  return JSON.stringify(out); })()')
echo "  gates=$GATE"

echo "[C7] errors"
errs
echo DONE-S3
