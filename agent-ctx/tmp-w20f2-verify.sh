#!/bin/bash
# W20-F2 browser verification flow (resilient to page resets)
S=W20R-F2
CTX=/home/z/my-project/agent-ctx
AB="agent-browser --session $S"
pval() { $AB eval "$1"; }
probe() { $AB eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^(TextButton|ImageButton|TextField|Label)$/.test(el.constructor?.name||'')){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});const t=String(el.getText?.()??el.text??'').trim();if(t||el.constructor.name==='ImageButton')out.push(el.constructor.name+' \"'+t.slice(0,26)+'\" '+Math.round(c.x)+','+Math.round(c.y));}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\\n')})()"; }
tap() { $AB mouse move $1 $2 >/dev/null; sleep 0.35; $AB mouse down left >/dev/null; sleep 0.12; $AB mouse up left >/dev/null; }
shot() { $AB screenshot "$CTX/$1" >/dev/null && echo "shot $1"; }

ensure_page() {
  for i in $(seq 1 20); do
    local u=$($AB get url 2>/dev/null)
    if [[ "$u" == *localhost:3000* ]]; then
      local t=$(pval "typeof __game" 2>/dev/null)
      if [[ "$t" == *object* ]]; then return 0; fi
    fi
    if [[ "$u" != *localhost:3000* ]]; then $AB open http://localhost:3000/ >/dev/null 2>&1; fi
    sleep 3
  done
  return 1
}
