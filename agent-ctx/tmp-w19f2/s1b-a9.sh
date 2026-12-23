#!/bin/bash
# W19-F2 session1b: A9-#16 — retry with correct modal-card targeting
source /home/z/my-project/agent-ctx/tmp-w19f2/lib.sh
echo "[1] boot"
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 15); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && { shot 01-boot-fail; echo "BOOT-FAIL"; exit 2; }

echo "[2] Play -> Campaign"
dumpq d1; clickxy $(btn '^Play$' d1) >/dev/null; sleep 1.0
dumpq d2
CAMP=$(btn '^Campaign$' d2)
[ -z "$CAMP" ] && { echo "NO-CAMPAIGN-BTN"; exit 2; }
clickxy $CAMP >/dev/null; sleep 1.4
dump d3

echo "[3] modal: click Serpulo CARD (label ~477,106 — skip x<300 toggles), then OK"
CARD=$(python3 - $P/d3.json <<'EOF'
import json,sys,re
raw=open(sys.argv[1]).read().strip()
d=json.loads(json.loads(raw))
for e in d:
    if re.search('Serpulo', e['t']) and e['x']>300: print(e['x'], e['y']); break
EOF
)
echo "  card@$CARD"
if [ -n "$CARD" ]; then
  clickxy $CARD >/dev/null; sleep 0.5
  OK=$(python3 - $P/d3.json <<'EOF'
import json,sys,re
raw=open(sys.argv[1]).read().strip()
d=json.loads(json.loads(raw))
for e in d:
    if e['t']=='OK' and e['x']>300: print(e['x'], e['y']); break
EOF
)
  echo "  ok@$OK"
  [ -n "$OK" ] && { clickxy $OK >/dev/null; sleep 1.8; }
fi
dumpq d4; shot 04-planet

echo "[4] Launch"
L=$(btn 'Launch' d4)
echo "  launch@$L"
if [ -n "$L" ]; then clickxy $L >/dev/null; fi
for i in $(seq 1 12); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
if [ "$S" != '"PLAY"' ]; then
  echo "[4b] probe fallback selectSector(GZ)+playSelected"
  probe "(() => { const g=window.__game; const d=g.UI.campaign;
    if(!d || !d.planet) return 'NO-DIALOG';
    let p=d.planet;
    if(!p.sectors || !p.sectors.length){
      // planet stuck on sun — switch to serpulo via its own planet list
      const ser=d.planets || null;
      // PlanetDialogImpl.planet is CampaignPlanet; try the planet toggle buttons instead:
      return 'PLANET-IS-'+p.name+'-sectors'+(p.sectors?p.sectors.length:0);
    }
    const gz=p.sectors.find(s=>s.preset && s.preset.name==='groundZero');
    if(!gz) return 'NO-GZ';
    d.selectSector(gz); d.playSelected(); return 'LAUNCHING'; })()"
  for i in $(seq 1 14); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
  echo "  state2=$S"
fi
[ "$S" != '"PLAY"' ] && { shot 05-fail-launch; echo "LAUNCH-FAIL"; exit 3; }
sleep 2.5; shot 05-ingame-gz

echo "[5] #16 data-chain probes"
probe '(() => { const g=window.__game; const r=g.state.rules; const d=r.defaultTeam.data();
  const cores=r.defaultTeam.cores();
  return JSON.stringify({sector:r.sector, campaign:g.state.isCampaign, rulesUnitCap:r.unitCap,
    variable:r.unitCapVariable, dataUnitCap:d.unitCap, cores:cores.length,
    firstCore:cores[0]?cores[0].block.name+"/mod"+cores[0].block.unitCapModifier+"/sz"+cores[0].block.size:null}); })()'

echo "[6] build ground-factory near core"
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
sleep 3

echo "[7] hover factory -> bar shot"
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

echo "[8] unit production probe + later shot"
sleep 9
[ -n "$SXY" ] && [ "$SXY" != "" ] && $A mouse move $SXY >/dev/null 2>&1
probe '(() => { const g=window.__game; const d=g.state.rules.defaultTeam.data();
  return JSON.stringify({unitCount:d.unitCount, cap:d.unitCap}); })()'
sleep 0.8
shot 07-factory-bar-later
echo DONE-S1B
