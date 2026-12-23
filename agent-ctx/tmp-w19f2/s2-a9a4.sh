#!/bin/bash
# W19-F2 session2: A9-#16 factory bar (retry) + A4-#10 bars (power-node/impact-reactor)
# Run AFTER dev-server preventive restart (memory headroom required)
source /home/z/my-project/agent-ctx/tmp-w19f2/lib.sh
echo "[1] boot"
$A set viewport 1280 720 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 25); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && { shot 08-boot-fail; echo "BOOT-FAIL"; exit 2; }

echo "[2] probe launch GZ"
R1=$(probe "(() => { const g=window.__game; const d=g.UI.campaign;
  const gz=d.planet.sectors.find(s=>s.preset && s.preset.name==='groundZero');
  if(!gz) return 'NO-GZ';
  d.selectSector(gz); d.playSelected(); return 'LAUNCHING'; })()")
echo "  probe=$R1"
for i in $(seq 1 16); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"PLAY"' ] && { shot 08-fail-launch; echo "LAUNCH-FAIL"; exit 3; }
sleep 3; shot 08-ingame-gz

echo "[3] #16 data chain"
P1=$(probe '(() => { const g=window.__game; const r=g.state.rules; const d=r.defaultTeam.data();
  return JSON.stringify({sector:r.sector, campaign:g.state.isCampaign, dataUnitCap:d.unitCap,
    cores:r.defaultTeam.cores().length, unitCount:d.unitCount}); })()')
echo "  chain=$P1"

echo "[4] place ground-factory + power-node + impact-reactor (setBlock, team=sharded)"
BUILD=$(probe '(() => { const g=window.__game; g.state.rules.infiniteResources=true;
  const c=g.content, w=g.world, team=g.state.rules.defaultTeam;
  const t=team.core(); if(!t) return "NO-CORE";
  const cx=Math.round(t.x/8), cy=Math.round(t.y/8);
  const names=["ground-factory","power-node","impact-reactor"];
  const placed={};
  for(const nm of names){
    const bf=c.getByName(1, nm); if(!bf){ placed[nm]="NO-BLOCK"; continue; }
    const sz=bf.size||3; let spot=null;
    const ok=(x,y)=>{ for(let dx=0;dx<sz;dx++)for(let dy=0;dy<sz;dy++){const tl=w.tile(x+dx,y+dy);
      if(!tl) return false; const bl=tl.block(); if(!bl||bl.name!=="air") return false; if(tl.solid()) return false;} return true; };
    for(let rad=2;rad<16&&!spot;rad++){ for(let dx=-rad;dx<=rad&&!spot;dx++)for(let dy=-rad;dy<=rad&&!spot;dy++){
      const x=cx+dx,y=cy+dy; if(ok(x,y)) spot=[x,y]; } }
    if(!spot){ placed[nm]="NO-SPOT"; continue; }
    w.tile(spot[0],spot[1]).setBlock(bf, team, 0);
    const tl=w.tile(spot[0],spot[1]);
    placed[nm]={tile:spot, ok:tl.block().name===nm, hasBuild:!!tl.build};
  }
  return JSON.stringify(placed); })()')
echo "  build=$BUILD"
sleep 3

echo "[5] hover each -> shots"
for NAME in ground-factory power-node impact-reactor; do
  B2=$(probe "(() => { const g=window.__game; const w=g.world; let f=null;
    for(let x=0;x<w.width&&!f;x++)for(let y=0;y<w.height&&!f;y++){const t=w.tile(x,y); if(t){const b=t.block();
      if(b&&b.name==='$NAME'){f={x:t.x,y:t.y};}}}
    if(!f) return 'NO-BLOCK';
    const r=g.renderer, cam=r.camera, c=document.querySelector('canvas');
    const v={x:(f.x+1)*8, y:(f.y+1)*8}; cam.project(v);
    const rect=c.getBoundingClientRect();
    return Math.round(rect.left+v.x)+' '+Math.round(rect.top+(rect.height-v.y)); })()")
  echo "  $NAME hover@$B2"
  if [ -n "$B2" ] && [ "$B2" != "NO-BLOCK" ]; then
    $A mouse move $B2 >/dev/null 2>&1; sleep 1.6; shot 09-hover-$NAME
  fi
done

echo "[6] unit production (factory needs time) — probe + final shot"
sleep 12
B2=$(probe '(() => { const g=window.__game; const w=g.world; let f=null;
  for(let x=0;x<w.width&&!f;x++)for(let y=0;y<w.height&&!f;y++){const t=w.tile(x,y); if(t){const b=t.block();
    if(b&&b.name==="ground-factory"){f={x:t.x,y:t.y};}}}
  if(!f) return "NO-FACTORY";
  const r=g.renderer, cam=r.camera, c=document.querySelector("canvas");
  const v={x:(f.x+1)*8, y:(f.y+1)*8}; cam.project(v);
  const rect=c.getBoundingClientRect();
  return Math.round(rect.left+v.x)+" "+Math.round(rect.top+(rect.height-v.y)); })()')
P2=$(probe '(() => { const g=window.__game; const d=g.state.rules.defaultTeam.data();
  return JSON.stringify({unitCount:d.unitCount, cap:d.unitCap}); })()')
echo "  units=$P2 hover2=$B2"
if [ -n "$B2" ] && [ "$B2" != "NO-FACTORY" ]; then $A mouse move $B2 >/dev/null 2>&1; sleep 1.4; shot 10-factory-bar-later; fi
echo DONE-S2
