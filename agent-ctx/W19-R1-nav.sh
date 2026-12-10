#!/bin/bash
# W19-R1 session helpers (browser lock must be held by W19-R1 while using).
S=W19-R1
D=/home/z/my-project/agent-ctx
AB="agent-browser --session $S"

probe() { $AB eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^(TextButton|ImageButton|TextField|Label)$/.test(el.constructor?.name||'')){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});const t=String(el.getText?.()??el.text??'').trim();if(t||el.constructor.name==='ImageButton')out.push(el.constructor.name+' \"'+t.slice(0,26)+'\" '+Math.round(c.x)+','+Math.round(c.y));}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\n')})()"; }

click() { $AB mouse move $1 $2 >/dev/null && $AB mouse down left >/dev/null && $AB mouse up left >/dev/null; }

shot() { $AB screenshot "$D/W19-R1-$1.png" >/dev/null && echo "shot $1 $(date -u +%H:%M:%S.%3N)"; }

# splash/boot state poll: returns display + presence
bootstate() { $AB eval "(() => { const s=document.getElementById('prejs-splash'); const c=document.querySelector('canvas'); return JSON.stringify({splash: s? (s.style.display||'show') : 'missing', canvas: c? c.width+'x'+c.height : null, tl: window.__tl? {t0:Math.round(window.__tl.t0), hidden: window.__tl.splashHidden==null?null:Math.round(window.__tl.splashHidden), frames: window.__tl.frames, res: window.__tl.resCount, bytes: window.__tl.resBytes} : null}); })()"; }
