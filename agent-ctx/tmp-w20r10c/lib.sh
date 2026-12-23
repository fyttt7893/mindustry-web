#!/bin/bash
# W20R-R10c shared session helpers (adapted from tmp-w20r3/lib.sh + tmp-w20r5c-nav.sh)
unset AGENT_BROWSER_EXECUTABLE_PATH
A="agent-browser --session $1"
R=/home/z/my-project/agent-ctx
CTX=$R/tmp-w20r10c

shot() { $A screenshot "$R/W20R-R10c-$1.png" >/dev/null 2>&1; echo "shot $1 $(date -u +%H:%M:%S)"; }
# raw last non-empty line of eval output
probe() { $A eval "$1" 2>/dev/null | rg '.' | tail -1; }
pval() { $A eval "$1" 2>/dev/null | rg '.' | tail -1 | python3 -c "
import json,sys
s=sys.stdin.read().strip()
try:
    v=json.loads(s)
    if isinstance(v,list) and v and isinstance(v[-1],str): s=v[-1]
    elif isinstance(v,list) and v: s=json.dumps(v[-1])
    elif isinstance(v,str): s=v
except Exception: pass
print(s)"; }
state() { pval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : (document.getElementById('prejs-splash')?'SPLASH':'none')"; }

moveto() { $A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1; sleep 0.3; }
press() { $A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1; }
release() { $A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1; }
clickxy() { moveto $1 $2; press $1 $2; sleep 0.15; release $1 $2; sleep 0.6; }
rclick() { $A mouse move $1 $2 >/dev/null 2>&1; sleep 0.2; $A mouse down left >/dev/null 2>&1; sleep 0.1; $A mouse up left >/dev/null 2>&1; sleep 0.4; }

waitmenu() { local S=none; for i in $(seq 1 ${1:-60}); do sleep 2; S=$(state); [ "$S" = "MENU" ] && break; [ "$S" = "PLAY" ] && break; done; echo "$S"; }

# visible UI elements dump (constructor name + text + stage coords)
uidump() { $A eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^(TextButton|ImageButton|TextField|Label|Button)$/.test(el.constructor?.name||'')){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});const t=String(el.getText?.()??el.text??'').trim();if(t||el.constructor.name==='ImageButton')out.push(el.constructor.name+'|'+t.slice(0,30)+'|'+Math.round(c.x)+','+Math.round(c.y));}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\n')})()" 2>/dev/null | rg '.' | tail -60; }

# click a UI button by its label text (exact or unique substring): btn "Play"
btn() { local T=$1; local C=$($A eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^(TextButton|ImageButton|Button)$/.test(el.constructor?.name||'')){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});const t=String(el.getText?.()??el.text??'').trim();if(t)out.push(t+'\t'+Math.round(c.x)+','+Math.round(c.y));}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\n')})()" 2>/dev/null | rg '.' | rg -F "$T" | head -1 | python3 -c "import sys; l=sys.stdin.read().strip(); print(l.split('\t')[1]) if '\t' in l else print('')"); if [ -n "$C" ]; then rclick ${C%,*} ${C#*,}; echo "clicked '$T' @ $C"; else echo "BTN-NOT-FOUND: $T"; fi; }

# mdtx pref readout from localStorage (arc-settings)
prefs() { pval "JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem('arc-settings')||'{}');const r={};for(const k of Object.keys(o))if(k.startsWith('mdtx'))r[k]=o[k];return r;})())"; }
