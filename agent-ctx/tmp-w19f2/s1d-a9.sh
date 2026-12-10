#!/bin/bash
# W19-F2 session1d: A9-#16 — probe launch + setBlock factory + hover bar (800x450 lowmem)
source /home/z/my-project/agent-ctx/tmp-w19f2/lib.sh
echo "[1] boot (800x450)"
$A set viewport 800 450 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 15); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && { shot 01-boot-fail; echo "BOOT-FAIL"; exit 2; }

echo "[2] probe launch GZ"
R1=$(probe "(() => { const g=window.__game; const d=g.UI.campaign;
  if(!d || !d.planet || !d.planet.sectors || !d.planet.sectors.length) return 'NO-DIALOG';
  const gz=d.planet.sectors.find(s=>s.preset && s.preset.name==='groundZero');
  if(!gz) return 'NO-GZ';
  d.selectSector(gz); d.playSelected(); return 'LAUNCHING'; })()")
echo "  probe=$R1"
for i in $(seq 1 16); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"PLAY"' ] && { shot 05-fail-launch; echo "LAUNCH-FAIL"; exit 3; }
sleep 3; shot 05-ingame-gz

echo "[3] #16 data chain"
P1=$(probe '(() => { const g=window.__game; const r=g.state.rules; const d=r.defaultTeam.data();
  const cores=r.defaultTeam.cores();
  return JSON.stringify({sector:r.sector, campaign:g.state.isCampaign, rulesUnitCap:r.unitCap,
    variable:r.unitCapVariable, dataUnitCap:d.unitCap, cores:cores.length,
    firstCore:cores[0]?cores[0].block.name+"/mod"+cores[0].block.unitCapModifier+"/sz"+cores[0].block.size:null}); })()')
echo "  chain=$P1"

echo "[4] setBlock ground-factory (world API — bypasses research gating)"
BUILD=$(probe '(() => { const g=window.__game; g.state.rules.infiniteResources=true;
  const c=g.content; const bf=c.getByName(1, "ground-factory"); if(!bf) return "NO-BLOCK";
  const w=g.world; const t=g.state.rules.defaultTeam.core(); if(!t) return "NO-CORE";
  const team=g.state.rules.defaultTeam;
  const cx=Math.round(t.x/8), cy=Math.round(t.y/8); let spot=null;
  const sz=bf.size||3;
  const ok=(x,y)=>{ for(let dx=0;dx<sz;dx++)for(let dy=0;dy<sz;dy++){const tl=w.tile(x+dx,y+dy);
    if(!tl) return false; const bl=tl.block(); if(!bl||bl.name!=="air") return false; if(tl.solid()) return false;} return true; };
  for(let rad=1;rad<14&&!spot;rad++){ for(let dx=-rad;dx<=rad&&!spot;dx++)for(let dy=-rad;dy<=rad&&!spot;dy++){
    const x=cx+dx,y=cy+dy; if(ok(x,y)) spot=[x,y]; } }
  if(!spot) return "NO-SPOT";
  w.tile(spot[0],spot[1]).setBlock(bf, team, 0);
  const placed=w.tile(spot[0],spot[1]); const pb=placed?placed.block():null;
  return JSON.stringify({spot:spot, placedAs:pb?pb.name:"?", hasBuild:!!(placed&&placed.build)}); })()')
echo "  build=$BUILD"
sleep 2.5

echo "[5] hover factory -> bar shot"
B2=$(probe '(() => { const g=window.__game; const w=g.world; let f=null;
  for(let x=0;x<w.width&&!f;x++)for(let y=0;y<w.height&&!f;y++){const t=w.tile(x,y); if(t){const b=t.block();
    if(b&&b.name==="ground-factory"){f={x:t.x,y:t.y};}}}
  if(!f) return "NO-FACTORY";
  const r=g.renderer, cam=r.camera, c=document.querySelector("canvas");
  const v={x:(f.x+1.5)*8, y:(f.y+1.5)*8}; cam.project(v);
  const rect=c.getBoundingClientRect();
  return JSON.stringify({tile:[f.x,f.y], screen:[Math.round(rect.left+v.x),Math.round(rect.top+(rect.height-v.y))]}); })()')
echo "  b2=$B2"
SXY=$(echo "$B2" | python3 -c "import json,sys
s=sys.stdin.read().strip()
try:
  d=json.loads(json.loads(s)); print(d['screen'][0], d['screen'][1])
except Exception: print('')")
echo "  hover@$SXY"
if [ -n "$SXY" ] && [ "$SXY" != "" ]; then $A mouse move $SXY >/dev/null 2>&1; sleep 1.5; fi
shot 06-factory-bar

echo "[6] unit production probe + later shot"
sleep 10
[ -n "$SXY" ] && [ "$SXY" != "" ] && $A mouse move $SXY >/dev/null 2>&1
P2=$(probe '(() => { const g=window.__game; const d=g.state.rules.defaultTeam.data();
  let f=null; const w=g.world;
  for(let x=0;x<w.width&&!f;x++)for(let y=0;y<w.height&&!f;y++){const t=w.tile(x,y); if(t){const b=t.block();
    if(b&&b.name==="ground-factory"){f=t.build;}}}
  return JSON.stringify({unitCount:d.unitCount, cap:d.unitCap, factory:f?(f.progress!==undefined?("progress:"+(f.progress??"?").toString().slice(0,6)):""):"nofactory"}); })()')
echo "  units=$P2"
sleep 0.8
shot 07-factory-bar-later
echo DONE-S1D
