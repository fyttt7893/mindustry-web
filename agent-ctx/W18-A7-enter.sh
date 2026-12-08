#!/bin/bash
# W18-A7 helper: re-enter Erekir The Onset sector after a page reload.
# Usage: bash /home/z/my-project/agent-ctx/W18-A7-enter.sh
S=W18-A7
click() { agent-browser --session $S mouse move $1 $2 >/dev/null && agent-browser --session $S mouse down left >/dev/null && agent-browser --session $S mouse up left >/dev/null; }
probe() { agent-browser --session $S eval "(() => {const out2=[];const walk=(el)=>{if(/^(TextButton|ImageButton)$/.test(el.constructor?.name||'')){let p=el.parent,px=0,py=0;while(p){px+=p.x||0;py+=p.y||0;p=p.parent;}const t=String(el.getText?.()??el.text??'').trim();if(t)out2.push({t:t.slice(0,20),x:Math.round(px+el.x+el.width/2),y:Math.round(py+el.y+el.height/2)});}el.children?.forEach(walk);};walk(__game.scene.root,0);return JSON.stringify(out2)})()"; }
echo "== menu buttons:"; probe
click 211 95; sleep 2            # Play
echo "== play menu:"; probe
click 441 95; sleep 2             # Campaign
echo "== campaign:"; probe
