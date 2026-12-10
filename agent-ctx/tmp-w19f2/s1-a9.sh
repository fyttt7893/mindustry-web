#!/bin/bash
# W19-F2 session1: A9-#16 unit cap — campaign groundZero entry + factory bar
source /home/z/my-project/agent-ctx/tmp-w19f2/lib.sh
echo "[1] boot"
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 15); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && { shot 01-boot-fail; echo "BOOT-FAIL"; exit 2; }
shot 01-menu

echo "[2] Play(开始游戏) -> Campaign(战役模式)"
dumpq d1; clickxy $(btn '^开始游戏|Play' d1) >/dev/null; sleep 1.1
dump d2; shot 02-playmenu
CAMP=$(btn '战役模式|Campaign' d2)
[ -z "$CAMP" ] && { echo "NO-CAMPAIGN-BTN"; exit 2; }
clickxy $CAMP >/dev/null; sleep 1.4
dump d3; shot 03-campaign-first

echo "[3] planet select dialog (fresh) or planet view"
SE=$(has '选择起始战役|Select Starting' d3)
if [ "$SE" = "YES" ]; then
  # Serpulo card: find the 塞普罗 label
  SC=$(btn '塞普罗|Serpulo' d3)
  if [ -n "$SC" ]; then clickxy $SC >/dev/null; sleep 0.4; fi
  OK=$(btn '确定|OK' d3)
  if [ -n "$OK" ]; then clickxy $OK >/dev/null; sleep 1.6; fi
  dump d4; shot 04-planet
else
  cp $P/d3.json $P/d4.json
fi

echo "[4] Launch (发射) — real click first"
L=$(btn '发射|Launch' d4)
if [ -n "$L" ]; then
  echo "  launch btn @ $L"
  clickxy $L >/dev/null
  for i in $(seq 1 10); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
  echo "  after click state=$S"
fi
if [ "$S" != '"PLAY"' ]; then
  echo "[4b] probe fallback: selectSector(groundZero)+playSelected via UI.campaign"
  probe "(() => { const g=window.__game; const d=g.UI.campaign;
    if(!d || !d.planet) return 'NO-DIALOG';
    const gz=d.planet.sectors.find(s=>s.preset && s.preset.name==='groundZero');
    if(!gz) return 'NO-GZ';
    d.selectSector(gz); d.playSelected(); return 'LAUNCHING'; })()"
  for i in $(seq 1 14); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
  echo "  after probe state=$S"
fi
[ "$S" != '"PLAY"' ] && { shot 05-fail-launch; echo "LAUNCH-FAIL"; exit 3; }
sleep 2; shot 05-ingame-gz

echo "[5] #16 data-chain probes"
probe '(() => { const g=window.__game; const r=g.state.rules; const d=r.defaultTeam.data();
  const cores=r.defaultTeam.cores();
  return JSON.stringify({sector:r.sector, campaign:g.state.isCampaign, rulesUnitCap:r.unitCap,
    variable:r.unitCapVariable, dataUnitCap:d.unitCap, cores:cores.length,
    firstCore:cores[0]?cores[0].block.name+"/mod"+cores[0].block.unitCapModifier+"/sz"+cores[0].block.size:null}); })()'

echo "[6] build ground-factory near core (pickBlock+placeAt)"
BUILD=$(probe '(() => { const g=window.__game; g.state.rules.infiniteResources=true;
  const c=g.content; const bf=c.getByName(1, "ground-factory"); if(!bf) return "NO-BLOCK";
  const w=g.world; const t=g.state.rules.defaultTeam.core(); if(!t) return "NO-CORE";
  const cx=Math.round(t.x/8), cy=Math.round(t.y/8); let spot=null;
  const sz=bf.size||3;
  const ok=(x,y)=>{ for(let dx=0;dx<sz;dx++)for(let dy=0;dy<sz;dy++){const tl=w.tile(x+dx,y+dy);
    if(!tl) return false; const bl=tl.block(); if(!bl||bl.name!=="air") return false; if(tl.solid()) return false;} return true; };
  for(let rad=1;rad<14&&!spot;rad++){ for(let dx=-rad;dx<=rad&&!spot;dx++)for(let dy=-rad;dy<=rad&&!spot;dy++){
    const x=cx+dx,y=cy+dy; if(ok(x,y)) spot=[x,y]; } }
  if(!spot) return "NO-SPOT";
  g.control.pickBlock(bf); g.control.placeAt(spot[0], spot[1]);
  const placed=w.tile(spot[0],spot[1]); const pb=placed?placed.block():null;
  return JSON.stringify({spot:spot, placedAs:pb?pb.name:"?"}); })()')
echo "  build=$BUILD"
sleep 2.5

echo "[7] hover factory + shot bar"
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
if [ -n "$SXY" ] && [ "$SXY" != "" ]; then $A mouse move $SXY >/dev/null 2>&1; sleep 1.5; fi
shot 06-factory-bar
# also probe the bar text directly from the hover state
probe '(() => { const g=window.__game; const h=g.UI; const hud=h && h.hudfrag; return "hudfrag-ok"; })()'

echo "[8] wait for unit production (cap numerator > 0) + second shot"
sleep 8
$A mouse move $SXY >/dev/null 2>&1; sleep 1.0
probe '(() => { const g=window.__game; const d=g.state.rules.defaultTeam.data();
  return JSON.stringify({unitCount:d.unitCount, cap:d.unitCap}); })()'
shot 07-factory-bar-later
echo DONE-S1
