#!/bin/bash
# W20R-R4 S2: constructor + deconstructor + payload-loader/unloader chain +
# unit-cargo-loader/manifold/unload-point + research-chain + placement gates.
# Assumes S1 rig exists (window.__r4 marker not needed; fresh rig here).
source /home/z/my-project/agent-ctx/tmp-w20r4/lib.sh W20R4

echo "[1] state check"
S=$(state); echo "  state=$S"
if [ "$S" != "PLAY" ]; then echo "NOT-IN-GAME — run s1 first"; exit 2; fi

echo "[2] place rigs B..E (constructor / deconstructor / loader->unloader->void / cargo)"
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
  // --- B: constructor rig (row 0) ---
  const KX = found.x, KY = found.y;
  R.kon = place("constructor", KX, KY, 0);
  R.kpw = place("power-source", KX, KY-2, 0);
  R.kis = place("item-source", KX-2, KY, 0);
  R.kcn = place("payload-conveyor", KX+3, KY, 0);
  const kis = w.tile(KX-2, KY).build; if (kis) kis.sourceItem = c.getByName(0, "tungsten");
  const kon = w.tile(KX, KY).build;
  if (kon) kon.configure(c.getByName(1, "tungsten-wall-large"));
  R.K = {KX, KY, ctor: kon ? kon.constructor.name : null, recipe: kon && kon.recipev ? kon.recipev.name : null};
  // --- C: deconstructor rig (row +8) ---
  const DX = found.x, DY = found.y + 8;
  R.dec = place("small-deconstructor", DX, DY, 0);
  R.dpw = place("power-source", DX, DY-2, 0);
  R.dsrc = place("payload-source", DX-4, DY, 0);
  const dsrc = w.tile(DX-4, DY).build; if (dsrc) dsrc.configBlock = c.getByName(1, "tungsten-wall-large");
  R.D = {DX, DY, ctor: w.tile(DX,DY).build ? w.tile(DX,DY).build.constructor.name : null};
  // --- E: loader->unloader->void chain (row +16) ---
  const LX = found.x, LY = found.y + 16;
  R.lsrc = place("payload-source", LX-8, LY, 0);
  R.lcnv = place("payload-conveyor", LX-4, LY, 0);
  R.load = place("payload-loader", LX, LY, 0);
  R.unld = place("payload-unloader", LX+3, LY, 0);
  R.void = place("payload-void", LX+6, LY, 0);
  R.lpw  = place("power-source", LX, LY-2, 0);
  R.lis  = place("item-source", LX-2, LY+1, 0);
  R.llq  = place("liquid-source", LX+2, LY+1, 0);
  const lsrc = w.tile(LX-8, LY).build; if (lsrc) lsrc.configBlock = c.getByName(1, "reinforced-container");
  const lis = w.tile(LX-2, LY+1).build; if (lis) lis.sourceItem = c.getByName(0, "beryllium");
  const llq = w.tile(LX+2, LY+1).build; if (llq) llq.sourceLiquid = c.getByName(4, "slag");
  R.L = {LX, LY, load: w.tile(LX,LY).build ? w.tile(LX,LY).build.constructor.name : null,
    unld: w.tile(LX+3,LY).build ? w.tile(LX+3,LY).build.constructor.name : null};
  // --- F: unit-cargo-loader rig (row +24) ---
  const UX = found.x + 6, UY = found.y + 24;
  R.ucar = place("unit-cargo-loader", UX, UY, 0);
  R.upw  = place("power-source", UX-2, UY, 0);
  R.ulq  = place("liquid-source", UX, UY+2, 0);
  R.uis  = place("item-source", UX-2, UY-1, 0);
  R.upnt = place("unit-cargo-unload-point", UX+7, UY+4, 0);
  const ulq = w.tile(UX, UY+2).build; if (ulq) ulq.sourceLiquid = c.getByName(4, "nitrogen");
  const uis = w.tile(UX-2, UY-1).build; if (uis) uis.sourceItem = c.getByName(0, "beryllium");
  const upnt = w.tile(UX+7, UY+4).build; if (upnt) upnt.configure(c.getByName(0, "beryllium"));
  R.U = {UX, UY, cargo: w.tile(UX,UY).build ? w.tile(UX,UY).build.constructor.name : null,
    point: w.tile(UX+7,UY+4).build ? w.tile(UX+7,UY+4).build.constructor.name : null,
    pointItem: upnt && upnt.item ? upnt.item.name : null};
  return JSON.stringify(R);
})()')
echo "  rig2=$RIG2"
echo "$RIG2" > $CTX/rig2.json
KX=$(python3 -c "import json; d=json.load(open('$CTX/rig2.json')) if False else json.loads(json.loads(open('$CTX/rig2.json').read().strip())) if open('$CTX/rig2.json').read().strip().startswith('[') else json.loads(open('$CTX/rig2.json').read().strip()); print(d['K']['KX'])" 2>/dev/null)
KY=$(python3 -c "import json; s=open('$CTX/rig2.json').read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d['K']['KY'])" 2>/dev/null)
DX=$(python3 -c "import json; s=open('$CTX/rig2.json').read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d['D']['DX'])" 2>/dev/null)
DY=$(python3 -c "import json; s=open('$CTX/rig2.json').read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d['D']['DY'])" 2>/dev/null)
LX=$(python3 -c "import json; s=open('$CTX/rig2.json').read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d['L']['LX'])" 2>/dev/null)
LY=$(python3 -c "import json; s=open('$CTX/rig2.json').read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d['L']['LY'])" 2>/dev/null)
UX=$(python3 -c "import json; s=open('$CTX/rig2.json').read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d['U']['UX'])" 2>/dev/null)
UY=$(python3 -c "import json; s=open('$CTX/rig2.json').read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d['U']['UY'])" 2>/dev/null)
echo "  anchors: K=($KX,$KY) D=($DX,$DY) L=($LX,$LY) U=($UX,$UY)"
if [ -z "$KX" ]; then shot 20-rig2-fail; echo "RIG2-FAIL"; exit 3; fi
pval "(() => { window.__game.control.panCamera(($KX+2)*8, ($KY+4)*8); return 1; })()" >/dev/null
sleep 1
shot 21-rig2-placed

echo "[3] constructor: production progress (12s)"
sleep 12
KST=$(pval "(() => { const g=window.__game; const k=g.world.tile($KX,$KY).build; const cnv=g.world.tile($KX+3,$KY).build;
  return JSON.stringify({recipe:k.recipev?k.recipev.name:null, prog:Math.round(k.progressv*100)/100,
    heat:Math.round(k.heat*100)/100, eff:Math.round(k.efficiency*100)/100,
    payload:k.payload?k.payload.content().name:null,
    cnvPayload:cnv&&cnv.item?cnv.item.content().name:null,
    items:k.items?k.items.total():-1}); })()")
echo "  kon=$KST"
shot 22-constructor-producing

echo "[4] deconstructor: payload deconstruct + refund (12s)"
sleep 12
DST=$(pval "(() => { const g=window.__game; const d=g.world.tile($DX,$DY).build;
  return JSON.stringify({deconstructing:d.deconstructing?d.deconstructing.content().name:null,
    prog:Math.round(d.progressv*1000)/1000, eff:Math.round(d.efficiency*100)/100,
    itemsTotal:d.items?d.items.total():-1,
    tungsten:d.items?d.items.get(g.content.getByName(0,'tungsten')):0,
    payload:d.payload?d.payload.content().name:null}); })()")
echo "  dec=$DST"
pval "(() => { window.__game.control.panCamera(($DX)*8, ($DY)*8); return 1; })()" >/dev/null
sleep 1
shot 23-deconstructor-working

echo "[5] loader->unloader->void chain (25s)"
sleep 25
LST=$(pval "(() => { const g=window.__game; const w=g.world;
  const l=w.tile($LX,$LY).build, u=w.tile($LX+3,$LY).build, v=w.tile($LX+6,$LY).build;
  const cnv=w.tile($LX-4,$LY).build, src=w.tile($LX-8,$LY).build;
  return JSON.stringify({
    lPayload:l.payload?l.payload.content().name:null,
    lItemsInPayload:(l.payload&&l.payload.build&&l.payload.build.items)?l.payload.build.items.total():null,
    lExporting:l.exporting,
    uPayload:u.payload?u.payload.content().name:null,
    uItemsInPayload:(u.payload&&u.payload.build&&u.payload.build.items)?u.payload.build.items.total():null,
    uItemsTotal:u.items?u.items.total():-1,
    uBeryllium:u.items?u.items.get(g.content.getByName(0,'beryllium')):0,
    uLastPwr:Math.round(u.lastOutputPower*100)/100,
    cnvPayload:cnv&&cnv.item?cnv.item.content().name:null,
    srcPayload:src&&src.payload?src.payload.content().name:null}); })()")
echo "  chain=$LST"
pval "(() => { window.__game.control.panCamera(($LX)*8, ($LY)*8); return 1; })()" >/dev/null
sleep 1
shot 24-loader-unloader-chain

echo "[6] unit-cargo-loader: manifold spawn + freight loop (35s)"
sleep 35
UST=$(pval "(() => { const g=window.__game; const w=g.world;
  const u=w.tile($UX,$UY).build, p=w.tile($UX+7,$UY+4).build;
  const team=g.state.rules.defaultTeam;
  const manifolds=team.data().units.filter(x=>x.type&&x.type.name==="manifold");
  return JSON.stringify({cargoCtor:u.constructor.name, manifold:u.unitv?u.unitv.type.name:null,
    buildProg:Math.round(u.buildProgress*1000)/1000, ready:Math.round(u.readyness*100)/100,
    manifoldsAlive:manifolds.length,
    manifoldPos:manifolds.slice(0,2).map(m=>Math.round(m.x)+","+Math.round(m.y)+" st="+(m.stack?m.stack.amount:0)+(m.stack&&m.stack.item?m.stack.item.name:"")),
    loaderItems:u.items?u.items.total():-1,
    pointItems:p.items?p.items.total():-1,
    pointBeryllium:p.items?p.items.get(g.content.getByName(0,"beryllium")):0,
    pointItem:p.item?p.item.name:null, pointStale:p.stale}); })()")
echo "  cargo=$UST"
pval "(() => { window.__game.control.panCamera(($UX+4)*8, ($UY+2)*8); return 1; })()" >/dev/null
sleep 1
shot 25-cargo-manifold

echo "[7] research unlock chain: assembler-branch unit requirements"
RCH=$(pval '(() => { const g=window.__game; const c=g.content; const r=g.research;
  const out={};
  for (const name of ["vanquish","conquer","quell","disrupt","tecta","collaris"]) {
    const u = c.getByName(6, name);
    const reqs = r.researchRequirementsFor(u);
    out[name] = reqs ? reqs.map(s=>s.item.name+"x"+Math.round(s.amount*50)/50).join(",") : null;
  }
  return JSON.stringify(out); })()')
echo "  research=$RCH"

echo "[8] placement gates (canPlaceOn direct calls)"
GATE=$(pval '(() => { const g=window.__game; const c=g.content, w=g.world, team=g.state.rules.defaultTeam;
  const asm = c.getByName(1, "tank-assembler");
  const mod = c.getByName(1, "basic-assembler-module");
  const car = c.getByName(1, "unit-cargo-loader");
  // find s1 assembler (scan for UnitAssemblerBuild)
  let A=null;
  for (let x=0;x<w.width()&&!A;x++) for (let y=0;y<w.height()&&!A;y++){ const t=w.tile(x,y); if(t&&t.build&&t.build.constructor.name==="UnitAssemblerBuild"){A=t;} }
  if (!A) return JSON.stringify({err:"no-assembler-found"});
  const a=A.build;
  const out = {asmTile:[A.x,A.y]};
  // module fits position (rot2, east side): ox=asm.x+144 => tile A.x+18
  out.modFits = mod.canPlaceOn(w.tile(A.x+18, A.y), team, 2);
  out.modNoFit = mod.canPlaceOn(w.tile(A.x+18, A.y+3), team, 2);   // wrong dst
  out.modWrongRot = mod.canPlaceOn(w.tile(A.x+18, A.y), team, 0);  // wrong rotation
  // assembler area-overlap gate: a second assembler whose area overlaps
  out.asmOverlap = asm.canPlaceOn(w.tile(a.tileX+2, a.tileY+2), team, 0);
  out.asmFar = asm.canPlaceOn(w.tile(a.tileX-30, a.tileY-30), team, 0);
  out.cargoOk = car.canPlaceOn(w.tile(a.tileX-30, a.tileY-26), team, 0);
  return JSON.stringify(out); })()')
echo "  gates=$GATE"

echo "[9] tap the constructor (blockconfig UI dispatch — real canvas click)"
SP=$(pval "(() => { const g=window.__game; const cam=g.renderer.camera;
  const wx=($KX)*8, wy=($KY)*8; const p=cam.project({x:wx,y:wy});
  let sx=Math.round(p.x), sy=Math.round(innerHeight-p.y);
  // round-trip calibration via inputHandler.mouseWorldAt
  let m=null; try { m=g.control.input.mouseWorldAt(sx, sy); } catch(e){}
  return JSON.stringify({sx, sy, rt: m?Math.round(m.x)+","+Math.round(m.y):null}); })()")
echo "  screen=$SP"
SX=$(echo "$SP" | python3 -c "import json,sys; s=sys.stdin.read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d.get('sx',''))" 2>/dev/null)
SY=$(echo "$SP" | python3 -c "import json,sys; s=sys.stdin.read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d.get('sy',''))" 2>/dev/null)
if [ -n "$SX" ] && [ "$SX" != "None" ]; then
  pval "(() => { window.__game.control.panCamera(($KX)*8, ($KY)*8); return 1; })()" >/dev/null
  sleep 1.5
  SP2=$(pval "(() => { const g=window.__game; const cam=g.renderer.camera;
    const wx=($KX)*8, wy=($KY)*8; const p=cam.project({x:wx,y:wy});
    return JSON.stringify({sx:Math.round(p.x), sy:Math.round(innerHeight-p.y)}); })()")
  SX=$(echo "$SP2" | python3 -c "import json,sys; s=sys.stdin.read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d.get('sx',''))" 2>/dev/null)
  SY=$(echo "$SP2" | python3 -c "import json,sys; s=sys.stdin.read().strip(); d=json.loads(json.loads(s)) if s.startswith('[') else json.loads(s); print(d.get('sy',''))" 2>/dev/null)
  echo "  recalibrated screen=($SX,$SY)"
  rclick $SX $SY; sleep 1.2
  CFG=$(pval '(() => { const g=window.__game; const out=[]; const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;} if(vis&&el.constructor&&/^(TextButton|ImageButton)$/.test(el.constructor.name||"")){out.push(el.constructor.name);} (el.children||[]).forEach(walk);}; walk(g.scene.root); return JSON.stringify({buttons:out.length}); })()')
  echo "  after-tap-config=$CFG"
  shot 26-constructor-tapped-config
  # close config: tap elsewhere
  rclick 100 300 >/dev/null 2>&1; sleep 0.6
else
  echo "  SKIP tap (no screen coords)"
fi

echo "[10] errors check"
errs
echo DONE-S2
