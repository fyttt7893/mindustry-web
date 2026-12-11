#!/bin/bash
# W20-A7 helper: probe visible UI (stage coords) + click + shot. Source: . agent-ctx/tmp-w20a7-nav.sh
S=W20-A7
CTX=/home/z/my-project/agent-ctx
probe() { agent-browser --session $S eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^(TextButton|ImageButton|TextField|Label)$/.test(el.constructor?.name||'')){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});const t=String(el.getText?.()??el.text??'').trim();if(t||el.constructor.name==='ImageButton')out.push(el.constructor.name+' \"'+t.slice(0,26)+'\" '+Math.round(c.x)+','+Math.round(c.y));}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\\n')})()"; }
click() { agent-browser --session $S mouse move $1 $2 >/dev/null && agent-browser --session $S mouse down left >/dev/null && sleep 0.15 && agent-browser --session $S mouse up left >/dev/null; }
tap() { agent-browser --session $S mouse move $1 $2 >/dev/null; sleep 0.4; agent-browser --session $S mouse down left >/dev/null; sleep 0.12; agent-browser --session $S mouse up left >/dev/null; }
shot() { agent-browser --session $S screenshot "$CTX/$1" >/dev/null && echo "shot $1"; }
wait() { agent-browser --session $S wait "$1" >/dev/null; }
ev() { agent-browser --session $S eval "$1"; }
# probe eval output needs JSON double-decode (W19-H1 memo): use evraw | jq -r .result.result? -- or just double-check manually.
