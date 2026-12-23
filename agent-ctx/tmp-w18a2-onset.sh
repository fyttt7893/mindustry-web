#!/bin/bash
S=W18-A2
D=/home/z/my-project/agent-ctx
click(){ agent-browser --session $S mouse move $1 $2 >/dev/null 2>&1; agent-browser --session $S mouse down left >/dev/null 2>&1; agent-browser --session $S mouse up left >/dev/null 2>&1; sleep ${3:-2}; }
agent-browser --session $S open http://localhost:3000/ >/dev/null 2>&1
sleep 55            # SILENT boot window — no CDP commands
for i in $(seq 1 8); do
  R=$(agent-browser --session $S eval "typeof __game" 2>/dev/null | tail -1)
  [ "$R" = '"object"' ] && break
  sleep 12
done
echo "boot: $R"
click 211 95 2          # Play
click 441 95 2          # Campaign
click 643 88 2          # Erekir
click 480 500 4         # OK planet view
sleep 4
agent-browser --session $S screenshot $D/W18-A2-r5-15-sectorgrid.png >/dev/null 2>&1
# find Launch
agent-browser --session $S eval "(()=>{const o=[];const walk=(el)=>{if(/^TextButton$/.test(el.constructor?.name||'')){let p=el.parent,px=0,py=0;while(p){px+=p.x||0;py+=p.y||0;p=p.parent;}o.push({t:String(el.getText?.()??'').slice(0,12),x:Math.round(px+el.x+el.width/2),y:Math.round(py+el.y+el.height/2)});}el.children?.forEach(walk);};walk(__game.scene.root,0);return JSON.stringify(o.filter(x=>/Launch/.test(x.t)))})()" > $D/tmp-launch.json 2>/dev/null
cat $D/tmp-launch.json | tail -1
