#!/bin/bash
# W19-R3 session1c: menu->campaign->gz in-game; #16 unitcap+factory bar; #24 capture persistence
source /home/z/my-project/agent-ctx/tmp-w19r3/lib.sh
R=/home/z/my-project/agent-ctx
echo "[1] boot"; $A open http://localhost:3000/ >/dev/null 2>&1; $A wait 16000 >/dev/null 2>&1
S=$(state); echo "  state=$S"; [ "$S" != '"MENU"' ] && { shot 10-fail; echo ABOOT; exit 2; }
echo "[2] Play -> Campaign"
dump d1; clickxy $(btn '^Play$' d1) >/dev/null; sleep 1.0
dump d2; C=$(has 'Campaign' d2); echo "  dialog:$C"
[ "$C" != "YES" ] && { shot 11-fail-dialog; exit 2; }
clickxy $(btn 'Campaign' d2) >/dev/null; sleep 1.2
dump d3; shot 12-select
echo "[3] planet select: Serpulo card + OK"
SE=$(has 'Select Starting Campaign' d3); echo "  selectdlg=$SE"
if [ "$SE" = "YES" ]; then
  clickxy 237 118 >/dev/null; sleep 0.5
  clickxy 400 560 >/dev/null; sleep 1.5
  dump d4; shot 13-planet
  echo "  planet: Launch? $(has 'Launch' d4) | GroundZero? $(has 'Ground Zero' d4) | Free? $(has 'GroundZero' d4)"
else
  cp $P/d3.json $P/d4.json
fi
L=$(has 'Launch' d4)
if [ "$L" != "YES" ]; then
  # maybe start sector not auto-selected; try clicking near planet center then dump
  echo "  [3b] no launch — dump full d4"; python3 -c "
import json
d=json.loads(json.loads(open('$P/d4.json').read().strip()))
for e in d[:40]: print(f\"{e['t'][:38]!r} ({e['x']},{e['y']})\")" | tail -16
  shot 13b-nolaunch; exit 3
fi
echo "[4] Launch"
clickxy $(btn 'Launch' d4) >/dev/null; sleep 3
for i in 1 2 3 4 5 6; do S=$(state); [ "$S" = '"PLAY"' ] && break; sleep 1.5; done
echo "  state=$S"; [ "$S" != '"PLAY"' ] && { shot 14-fail-launch; exit 3; }
shot 15-ingame
echo "[5] #16 probes"
probe 'var g=window.__game; var r=g.state.rules; var d=r.defaultTeam.data(); var cores=r.defaultTeam.cores(); JSON.stringify({sector:r.sector, campaign:g.state.isCampaign, unitCap:r.unitCap, variable:r.unitCapVariable, dataUnitCap:d.unitCap, cores:cores.length, firstCore:cores[0]?cores[0].block.name+" sz"+cores[0].block.size:null, countType: d.countType? d.countType(cores[0]?cores[0].block:null):"n/a"})'
echo "[6] sandbox + build ground-factory + hover"
BUILD=$(probe 'var g=window.__game; g.state.rules.infiniteResources=true;
var c=g.content, bf=null;
var cmap=c.contentMap||{};
for (var k in cmap){ var arr=cmap[k]||[]; for (var i=0;i<arr.length;i++){ var b=arr[i]; if(b&&b.name==="ground-factory"){bf=b;break;} } if(bf)break; }
if(!bf) return "NO-BLOCK";
var w=g.world, t=g.state.rules.defaultTeam.core(); if(!t) return "NO-CORE";
var cx=Math.round(t.x/8), cy=Math.round(t.y/8); var spot=null;
function ok(x,y){ for(var dx=0;dx<(bf.size||3);dx++)for(var dy=0;dy<(bf.size||3);dy++){var tl=w.tile(x+dx,y+dy); if(!tl) return false; var bl=tl.block?tl.block():null; if(!bl||bl.name!=="air") return false; if(tl.solid&&tl.solid()) return false;} return true; }
for(var rad=1;rad<12&&!spot;rad++){ for(var dx=-rad;dx<=rad&&!spot;dx++)for(var dy=-rad;dy<=rad&&!spot;dy++){ var x=cx+dx,y=cy+dy; if(ok(x,y)) spot=[x,y]; } }
if(!spot) return "NO-SPOT";
g.control.pickBlock(bf); g.control.placeAt(spot[0],spot[1]);
var placed=w.tile(spot[0],spot[1]); var pb=placed?placed.block():null;
return JSON.stringify({spot:spot, placedAs:pb?pb.name:"?", px:placed?placed.x:null, py:placed?placed.y:null});')
echo "  build=$BUILD"
sleep 1.0
B2=$(probe 'var g=window.__game; var w=g.world; var f=null;
for(var x=0;x<w.width&&!f;x++)for(var y=0;y<w.height&&!f;y++){var t=w.tile(x,y); if(t){var b=t.block(); if(b&&b.name==="ground-factory"){var bd=t.build;if(bd){f={x:t.x,y:t.y,bd:bd}}}}}
if(!f) return "NO-FACTORY";
var r=g.renderer, cam=r.camera, c=document.querySelector("canvas");
var v={x:(f.x+1)*8, y:(f.y+1)*8}; cam.project(v);
var rect=c.getBoundingClientRect();
var sx=rect.left+v.x, sy=rect.top+(rect.height-v.y);
return JSON.stringify({tile:[f.x,f.y], screen:[Math.round(sx),Math.round(sy)], hasBuild:!!f.bd, teamOk:f.bd&&f.bd.team? f.bd.team.name:"?"});')
echo "  b2=$B2"
SXY=$(echo "$B2" | python3 -c "import json,sys
s=sys.stdin.read().strip()
try:
  d=json.loads(json.loads(s)); print(d['screen'][0], d['screen'][1])
except Exception as e: print('')")
echo "  hover@$SXY"
if [ -n "$SXY" ] && [ "$SXY" != "" ]; then $A mouse move $SXY >/dev/null 2>&1; sleep 1.2; fi
shot 16-factory-hover
echo "[7] #24 capture + persistence"
probe 'var g=window.__game; var s0=JSON.parse(localStorage.getItem("arc-settings")||"{}");
var before={bc:s0["sector-bestcore-serpulo-0"], it:s0["sector-items-serpulo-0"], wv:s0["sector-wave-serpulo-0"], cap:s0["sector-captured-serpulo-0"]};
g.logic.sectorCapture();
var s1=JSON.parse(localStorage.getItem("arc-settings")||"{}");
var after={bc:s1["sector-bestcore-serpulo-0"], it:s1["sector-items-serpulo-0"], wv:s1["sector-wave-serpulo-0"], cap:s1["sector-captured-serpulo-0"]};
return JSON.stringify({before:before, after:after});' 2>/dev/null || probe 'var g=window.__game; var s0=JSON.parse(localStorage.getItem("arc-settings")||"{}"); var before={bc:s0["sector-bestcore-serpulo-0"]}; g.logic.sectorCapture(); var s1=JSON.parse(localStorage.getItem("arc-settings")||"{}"); JSON.stringify({before:before, after:{bc:s1["sector-bestcore-serpulo-0"], it:!!s1["sector-items-serpulo-0"], wv:s1["sector-wave-serpulo-0"], cap:s1["sector-captured-serpulo-0"]}})'
shot 17-captured
echo "[8] reload persistence"
$A reload >/dev/null 2>&1; $A wait 16000 >/dev/null 2>&1
probe 'var s=JSON.parse(localStorage.getItem("arc-settings")||"{}"); JSON.stringify({bc:s["sector-bestcore-serpulo-0"], hasItems:!!s["sector-items-serpulo-0"], wv:s["sector-wave-serpulo-0"], cap:s["sector-captured-serpulo-0"]})'
shot 18-reloaded
echo DONE
