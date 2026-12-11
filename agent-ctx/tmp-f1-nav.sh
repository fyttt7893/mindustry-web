#!/bin/bash
# W20R-F1 helper: adapted from tmp-w20r5-nav.sh (probe/click/tap/shot/ev).
S=W20R-F1
CTX=/home/z/my-project/agent-ctx
probe() { agent-browser --session $S eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^(TextButton|ImageButton|TextField|Label|Button)$/.test(el.constructor?.name||'')){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});const t=String(el.getText?.()??el.text??'').trim();if(t||el.constructor.name==='ImageButton')out.push(el.constructor.name+' \"'+t.slice(0,30)+'\" '+Math.round(c.x)+','+Math.round(c.y));}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\\n')})()"; }
click() { agent-browser --session $S mouse move $1 $2 >/dev/null && agent-browser --session $S mouse down left >/dev/null && sleep 0.15 && agent-browser --session $S mouse up left >/dev/null; }
tap() { agent-browser --session $S mouse move $1 $2 >/dev/null; sleep 0.4; agent-browser --session $S mouse down left >/dev/null; sleep 0.12; agent-browser --session $S mouse up left >/dev/null; }
shot() { agent-browser --session $S screenshot "$CTX/$1" >/dev/null && echo "shot $1"; }
wait() { agent-browser --session $S wait "$1" >/dev/null; }
ev() { agent-browser --session $S eval "$1"; }
evr() { agent-browser --session $S eval "$1" | jq -r '.result.result // .result // .'; }
