#!/bin/bash
# W19-R3 session1: #16 unitcap + #24 capture persistence live
source /home/z/my-project/agent-ctx/tmp-w19r3/lib.sh
echo "[1] open + boot"
$A open http://localhost:3000/ >/dev/null 2>&1
$A wait 16000 >/dev/null 2>&1
S=$(state); echo "  state=$S"
[ "$S" != '"MENU"' ] && { shot 10-fail-menu; echo "ABORT: no menu"; exit 2; }
shot 10-menu
echo "[2] mapping"
probe 'var g=window.__game,c=document.querySelector("canvas"),r=c.getBoundingClientRect(); JSON.stringify({iw:innerWidth,ih:innerHeight,scene:[g.scene.width,g.scene.height],rect:[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)],cw:c.width,ch:c.height})'
echo "[3] click Play (raw dump coords)"
dump d1
XY=$(btn '^Play$' d1.json); echo "  play@$XY"
[ -z "$XY" ] && { echo "ABORT: no Play button"; exit 2; }
clickxy $XY; sleep 1.0
dump d2
echo "  dialog Campaign? $(has 'Campaign' d2.json) | Custom? $(has 'Custom' d2.json)"
if [ "$(has 'Campaign' d2.json)" != "YES" ]; then
  echo "[3b] retry scaled"
  XY2=$(probe 'var g=window.__game; JSON.stringify([g.scene.width, g.scene.height, innerWidth, innerHeight])')
  echo "  dims=$XY2"
  clickxy $XY; sleep 0.8
  dump d2b
  echo "  dialog after retry: $(has 'Campaign' d2b.json)"
  cp $P/d2b.json $P/d2.json 2>/dev/null
fi
echo "[4] -> Campaign"
XY=$(btn 'Campaign' d2.json); echo "  campaign@$XY"
[ -z "$XY" ] && { shot 11-fail-campaign; echo "ABORT: no campaign btn"; exit 2; }
clickxy $XY; sleep 1.2
dump d3; shot 12-planet
echo "  planet view: GroundZero row? $(has 'Ground Zero' d3.json) | Launch? $(has 'Launch' d3.json)"
