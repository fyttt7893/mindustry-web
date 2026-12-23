#!/bin/bash
# W20R-R2c scenario e: 5s-interval autosave during play + pagehide best-effort save,
# then full page close (reload) and re-enter -> state restored.
cd /home/z/my-project/agent-ctx/tmp-w20r2
source ./lib.sh W20R-R2c
source ./probes.sh
source ./enter.sh
echo "===== S5: autosave + pagehide ====="
S=$(state); echo "start=$S"
if [ "$S" = "PLAY" ]; then
  esc; sleep 1
  btn 'Save & Quit' >/dev/null 2>&1 || btn 'Quit' >/dev/null 2>&1; sleep 1
  btn 'OK' >/dev/null 2>&1 || btn 'Confirm' >/dev/null 2>&1; sleep 2
  for i in $(seq 1 8); do sleep 1.5; S=$(state); [ "$S" = "MENU" ] && break; done
fi
enter_gz s5 || { echo "S5-ENTER-FAIL"; exit 3; }
sleep 2
echo "state-resumed=$(pval "$GSTATE")"
# speed up autosave: saveinterval 5 seconds (Java default 60 — test speed adjustment,
# same code path Saves.java L217-231)
pval '(() => { window.__game.Core.settings.put("saveinterval", 5); return "interval=5"; })()'
# marker block 6,0 + player position B
placeblk 'conveyor' 6 0
CORE=$(pval "$COREPOS"); CX=${CORE%,*}; CY=${CORE#*,}
BX=$(( (CX-20)*8 )); BY=$(( (CY+16)*8 ))
echo "tpB: $(tpunit $BX $BY)"
sleep 0.5
echo "stateB=$(pval "$GSTATE")"
echo "waiting 12s for the 5s autosave cycle..."
sleep 12
shot s5-01-before-close
# phase B: disable autosave, then place marker 7,0 + move to C, dispatch pagehide manually
pval '(() => { window.__game.Core.settings.put("saveinterval", 3600); return "interval=3600"; })()'
placeblk 'conveyor' 7 0
echo "tpC: $(tpunit $(( (CX+24)*8 )) $(( (CY-20)*8 )) )"
sleep 0.5
echo "stateC=$(pval "$GSTATE")"
pval '(() => { window.dispatchEvent(new Event("pagehide")); return "pagehide-dispatched"; })()'
echo "waiting 4s for the best-effort dispose save to settle..."
sleep 4
pval "$IDBSTART" >/dev/null; sleep 1
echo "IDB-after-pagehide=$(pval "$IDBREAD")"
# full page reload (real pagehide path) then re-enter
$A open "http://localhost:3000/?r2reload=1" >/dev/null 2>&1
for i in $(seq 1 20); do sleep 2; S=$(state); [ "$S" = "MENU" ] && break; done; echo "after-reload=$S"
# restore the default interval for later scenarios
pval '(() => { window.__game.Core.settings.put("saveinterval", 60); return "interval=60"; })()'
enter_gz s5b || { echo "S5-REENTER-FAIL"; exit 4; }
sleep 2.5
shot s5-02-after-reenter
echo "state-restored=$(pval "$GSTATE")"
R6=$(readblk 6 0); R7=$(readblk 7 0)
echo "block6=$R6 block7=$R7"
case "$R6" in *conveyor*) echo "S5-AUTOSAVE-RESTORE-PASS";; *) echo "S5-AUTOSAVE-RESTORE-FAIL";; esac
case "$R7" in *conveyor*) echo "S5-PAGEHIDE-RESTORE-PASS (dispose save completed)";; *) echo "S5-PAGEHIDE-BEST-EFFORT (dispose incomplete — autosave bounded the loss, documented)";; esac
echo "===== S5 DONE ====="
