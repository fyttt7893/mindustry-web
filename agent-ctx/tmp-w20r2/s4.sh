#!/bin/bash
# W20R-R2c scenario d: Load Game dialog must NOT list sector saves (isHidden filter).
cd /home/z/my-project/agent-ctx/tmp-w20r2
source ./lib.sh W20R-R2c
source ./probes.sh
source ./enter.sh
echo "===== S4: Load Game dialog hides sector saves ====="
S=$(state); echo "start=$S"
if [ "$S" = "PLAY" ]; then
  esc; sleep 1
  btn 'Save & Quit' >/dev/null 2>&1 || btn 'Quit' >/dev/null 2>&1; sleep 1
  btn 'OK' >/dev/null 2>&1 || btn 'Confirm' >/dev/null 2>&1; sleep 2
  for i in $(seq 1 8); do sleep 1.5; S=$(state); [ "$S" = "MENU" ] && break; done
fi
# make sure a sector save exists (s3 recreated it); confirm via IDB
pval "$IDBSTART" >/dev/null; sleep 1
echo "IDB=$(pval "$IDBREAD")"
# Play -> Load Game
btn 'Play' >/dev/null; sleep 1.2
shot s4-01-playmenu
btn 'Load Game' >/dev/null 2>&1 || { echo "LOADGAME-BTN-NOT-FOUND"; exit 2; }
sleep 2
shot s4-02-loaddialog
# probe the load dialog slot labels for any 'sector-serpulo-15' entry
SLOTS=$(pval '(() => { const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^Label$/.test(el.constructor?.name||"")){const t=String(el.text??"").trim();if(t)out.push(t.slice(0,40));} (el.children||[]).forEach(walk);};walk(window.__game.scene.root);return out.join("|"); })()')
echo "load-dialog-labels=$SLOTS"
echo "$SLOTS" | rg -q 'sector-serpulo' && echo "S4-FILTER-FAIL (sector save visible)" || echo "S4-FILTER-PASS"
shot s4-03-loaddialog-final
echo "===== S4 DONE ====="
