#!/bin/bash
# W20-A9 S5: Erekir duct series — #11 duct first-segment blend, #29 item source
# 4 states, #14 duct-router ghost, #31 duct preview connection, #12 bridge drag preview
source /home/z/my-project/agent-ctx/tmp-w20a9/lib.sh W20-A9

echo "=== open + wait menu ==="
$A open "http://localhost:3000/" >/dev/null 2>&1
S=$(waitmenu 60); echo "state=$S"
if [ "$S" != "MENU" ]; then echo "ABORT: no menu"; exit 1; fi

echo "=== nav: Play -> Custom Game -> Erekir planet map ==="
btn "Play"; sleep 1
btn "Custom Game"; sleep 1
sleep 2
# list map cards + any planet selector
probe | head -25
shot 50-maps-dialog
echo "--- pick an erekir map (search by name) ---"
MAPC=$($A eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&el.constructor&&/Button/.test(el.constructor.name)){const t=String(el.getText?.()??el.children?.[0]?.text??'').trim();if(t)out.push(t+'|'+Math.round(el.localToStageCoordinates({x:el.width/2,y:el.height/2}).x)+','+Math.round(el.localToStageCoordinates({x:el.width/2,y:el.height/2}).y));}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\n')})()" 2>/dev/null | rg '.' | rg -i 'erekir|caldera|crux|basalt|' | head -20)
echo "$MAPC"
shot 51-map-cards

echo DONE-S5-EXPLORATORY
