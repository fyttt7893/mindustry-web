source /home/z/my-project/agent-ctx/tmp-w20r4/lib.sh W20R4
pval "(() => { const g=window.__game; g.state.rules.infiniteResources=true; g.state.rules.unitBuildSpeedMultiplier=5; return 1; })()" >/dev/null
sleep 1
echo "[3] find open area + place rig A (assembler west of module line)"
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
  res.srcW = place("payload-source", CX, CY-4, 1);   // south, facing north into asm edge (CY-2)
  res.srcU = place("payload-source", CX, CY+4, 3);   // north, facing south into asm edge (CY+2)
  const asm = w.tile(CX, CY).build;
  if (asm) {
    res.ctor = asm.constructor.name;
    res.areaSize = asm.areaSize;
    res.plans = (asm.assemblerStats && asm.assemblerStats.plans) ? asm.assemblerStats.plans.map(p=>p.unit) : null;
    res.plan0 = asm.plan() ? asm.plan().unit : null;
    res.tier0 = asm.currentTier;
  }
  const wS = w.tile(CX, CY-4).build; if (wS) wS.configBlock = c.getByName(1, "tungsten-wall-large");
  const uS = w.tile(CX, CY+4).build; if (uS) uS.unitType = c.getByName(6, "stell");
  const lS = w.tile(CX-3, CY+1).build; if (lS) lS.sourceLiquid = c.getByName(4, "cyanogen");
  return JSON.stringify(res);
})()')
echo "  rig=$RIG"
echo "$RIG" > $CTX/rig.json
CX=$(echo "$RIG" | python3 -c "import json,sys; s=sys.stdin.read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d.get('CX',''))" 2>/dev/null)
CY=$(echo "$RIG" | python3 -c "import json,sys; s=sys.stdin.read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d.get('CY',''))" 2>/dev/null)
if [ -z "$CX" ]; then shot 04-rig-fail; echo "RIG-FAIL"; exit 4; fi
pval "(() => { window.__game.control.panCamera(($CX+10)*8, ($CY)*8); return 1; })()" >/dev/null
sleep 1.2
shot 05-rig-placed

echo "[4] power + liquid status (3s)"
sleep 3
ST1=$(pval "(() => { const g=window.__game; const a=g.world.tile($CX,$CY).build; if(!a) return 'NO-ASM';
  return JSON.stringify({pw:Math.round(a.power.status*100)/100, liq:a.liquids?a.liquids.current()&&a.liquids.current().name:'none',
    amt:a.liquids?Math.round(a.liquids.currentAmount()*10)/10:0, eff:Math.round(a.efficiency*100)/100,
    drones:a.units?a.units.length:-1, blocks:a.blocks?a.blocks.total():-1, prog:a.progressv}); })()")
echo "  state=$ST1"
shot 06-power-liquid

echo "[5] drone spawn + travel (12s @5x build speed)"
sleep 12
ST2=$(pval "(() => { const g=window.__game; const a=g.world.tile($CX,$CY).build; if(!a) return 'NO-ASM';
  let inPos=0; const ai=g.getUnitAI?null:null;
  return JSON.stringify({drones:a.units.length, names:a.units.map(u=>u.type.name),
    pos:a.units.map(u=>Math.round(u.x)+','+Math.round(u.y)),
    droneProg:Math.round(a.droneProgress*100)/100, warm:Math.round(a.warmupv*100)/100,
    wasOcc:a.wasOccupied, eff:Math.round(a.efficiency*100)/100, blocks:a.blocks.total(),
    stel:a.blocks.get(g.content.getByName(6,'stell')), wall:a.blocks.get(g.content.getByName(1,'tungsten-wall-large')),
    prog:Math.round(a.progressv*10000)/10000}); })()")
echo "  drones=$ST2"
shot 07-drones-active

echo "[6] payload feed progress (20s more)"
sleep 20
ST3=$(pval "(() => { const g=window.__game; const a=g.world.tile($CX,$CY).build;
  return JSON.stringify({drones:a.units.length, blocks:a.blocks.total(),
    stel:a.blocks.get(g.content.getByName(6,'stell')), wall:a.blocks.get(g.content.getByName(1,'tungsten-wall-large')),
    eff:Math.round(a.efficiency*100)/100, prog:Math.round(a.progressv*100000)/100000,
    inPayload:a.payload?a.payload.content().name:null,
    wSrcPayload:g.world.tile($CX,$CY-4).build.payload?g.world.tile($CX,$CY-4).build.payload.content().name:null,
    uSrcPayload:g.world.tile($CX,$CY+4).build.payload?g.world.tile($CX,$CY+4).build.payload.content().name:null}); })()")
echo "  feed=$ST3"
shot 08-payload-feed

echo "[7] progress-rate sample (6s window)"
P1=$(pval "(() => { const a=window.__game.world.tile($CX,$CY).build; return Math.round(a.progressv*100000)/100000; })()")
sleep 6
P2=$(pval "(() => { const a=window.__game.world.tile($CX,$CY).build; return Math.round(a.progressv*100000)/100000; })()")
echo "  progress: $P1 -> $P2"

echo "[8] fast-forward: set progress 0.995, wait for vanquish spawn"
pval "(() => { const a=window.__game.world.tile($CX,$CY).build; a.progressv = 0.995; return 1; })()" >/dev/null
sleep 5
VQ=$(pval "(() => { const g=window.__game; const a=g.world.tile($CX,$CY).build; const team=g.state.rules.defaultTeam;
  const vq=team.data().units.filter(u=>u.type&&u.type.name==='vanquish');
  return JSON.stringify({spawned:vq.length, vqPos:vq.slice(0,3).map(u=>Math.round(u.x)+','+Math.round(u.y)),
    blocksAfter:a.blocks.total(), progAfter:Math.round(a.progressv*1000)/1000, wasOcc:a.wasOccupied}); })()")
echo "  vanquish=$VQ"
shot 09-vanquish-spawned

echo "[9] module attach: basic-assembler-module at (CX+18,CY) rot2 + power + feed chain"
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
  return JSON.stringify(res);
})()")
echo "  mod=$MOD"
sleep 4
MODST=$(pval "(() => { const g=window.__game; const a=g.world.tile($CX,$CY).build; const m=g.world.tile($CX+18,$CY).build;
  return JSON.stringify({link:m.link?1:0, linkOk:m.link===a, aMods:a.modules.length, tier:a.currentTier,
    plan:a.plan()?a.plan().unit:null, lastTier:a.lastTier,
    modEff:Math.round(m.efficiency*100)/100,
    carbide:a.blocks.get(g.content.getByName(1,'carbide-wall-large')),
    wall:a.blocks.get(g.content.getByName(1,'tungsten-wall-large'))}); })()")
echo "  modstate=$MODST"
pval "(() => { window.__game.control.panCamera((($CX)+16)*8, ($CY)*8); return 1; })()" >/dev/null
sleep 1.2
shot 10-module-attached

echo "[10] module payload yeet path (25s feed through conveyor->module)"
sleep 25
MODST2=$(pval "(() => { const g=window.__game; const a=g.world.tile($CX,$CY).build; const m=g.world.tile($CX+18,$CY).build;
  const cnv=g.world.tile($CX+23,$CY).build;
  return JSON.stringify({carbide:a.blocks.get(g.content.getByName(1,'carbide-wall-large')),
    modPayload:m.payload?m.payload.content().name:null,
    cnvPayload:cnv.item?cnv.item.content().name:null,
    srcPayload:g.world.tile($CX+26,$CY).build.payload?g.world.tile($CX+26,$CY).build.payload.content().name:null,
    plan:a.plan()?a.plan().unit:null, tier:a.currentTier,
    eff:Math.round(a.efficiency*100)/100, prog:Math.round(a.progressv*100000)/100000}); })()")
echo "  yeet=$MODST2"
shot 11-module-yeet

echo "[11] select assembler (drawSelect check: module highlight + area dash rect)"
pval "(() => { const g=window.__game; g.control.input.selectBuilding(window.__game.world.tile($CX,$CY).build); return 1; })()" >/dev/null 2>&1
sleep 1
shot 12-asm-selected
pval "(() => { const g=window.__game; g.control.input.selectBuilding(null); return 1; })()" >/dev/null 2>&1

echo "[12] errors check"
errs
echo DONE-S1
