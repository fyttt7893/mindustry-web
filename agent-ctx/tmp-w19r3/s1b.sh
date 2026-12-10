#!/bin/bash
source /home/z/my-project/agent-ctx/tmp-w19r3/lib.sh
echo "[2] mapping"
probe 'var g=window.__game,c=document.querySelector("canvas"),r=c.getBoundingClientRect(); JSON.stringify({iw:innerWidth,ih:innerHeight,scene:[g.scene.width,g.scene.height],rect:[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)],cw:c.width,ch:c.height})'
echo "[3] click Play"
dump d1
XY=$(btn '^Play$' d1); echo "  play@$XY"
[ -z "$XY" ] && { echo "ABORT: no Play"; exit 2; }
clickxy $XY; sleep 1.0
dump d2
echo "  Campaign? $(has 'Campaign' d2) | CustomGame? $(has 'Custom' d2)"
if [ "$(has 'Campaign' d2)" != "YES" ]; then
  echo "[3b] scaled retry"
  DIMS=$(probe 'JSON.stringify([window.__game.scene.width/innerWidth, window.__game.scene.height/innerHeight])')
  echo "  scale=$DIMS"
  XS=${XY% *}; YS=${XY#* }
  SX=$(probe "Math.round($XS*window.__game.scene.width/innerWidth)"); SY=$(probe "Math.round($YS*window.__game.scene.height/innerHeight)")
  echo "  scaled play@$SX,$SY"
  clickxy "$SX $SY"; sleep 1.0
  dump d2s
  echo "  after scaled: Campaign? $(has 'Campaign' d2s)"
  if [ "$(has 'Campaign' d2s)" = "YES" ]; then cp $P/d2s.json $P/d2.json; fi
fi
[ "$(has 'Campaign' d2)" != "YES" ] && { shot 11-fail-play; echo "ABORT: play click dead"; exit 3; }
shot 11-playdialog
echo "[4] -> Campaign"
XY=$(btn 'Campaign' d2); echo "  campaign@$XY"
clickxy $XY; sleep 1.5
dump d3; shot 12-planet
echo "  GroundZero? $(has 'Ground Zero' d3) | Launch? $(has 'Launch' d3) | Research? $(has 'Research' d3)"
