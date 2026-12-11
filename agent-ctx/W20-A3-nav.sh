#!/bin/bash
# W20-A3 helper: probe visible UI + click + shot (patterns from W19-A7-nav.sh)
S=W20-A3
ab() { agent-browser --session $S "$@"; }
probe() { agent-browser --session $S eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^(TextButton|ImageButton|TextField|Label|CheckBox)$/.test(el.constructor?.name||'')){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});const t=String(el.getText?.()??el.text??'').trim();if(t||el.constructor.name==='ImageButton')out.push(el.constructor.name+' \"'+t.slice(0,26)+'\" '+Math.round(c.x)+','+Math.round(c.y));}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\\n')})()"; }
click() { agent-browser --session $S mouse move $1 $2 >/dev/null && sleep 0.3 && agent-browser --session $S mouse down left >/dev/null && agent-browser --session $S mouse up left >/dev/null; }
shot() { agent-browser --session $S screenshot "/home/z/my-project/agent-ctx/W20-A3-$1.png" >/dev/null && echo "shot: W20-A3-$1.png"; }
