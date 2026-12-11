#!/bin/bash
# W20R-R3 shared session helpers (browser lock must be held while using).
# NOTE: W19's /home/z/.hbw/hbw-main is gone after sandbox reset; use agent-browser
# managed chrome (auto). If needed: /home/z/.agent-browser/browsers/chrome-*/chrome
unset AGENT_BROWSER_EXECUTABLE_PATH
A="agent-browser --session $1"   # pass session id as $1 after source: source lib.sh W20R-R3c
R=/home/z/my-project/agent-ctx
CTX=$R/tmp-w20r3c

shot() { $A screenshot "$R/W20R-R3c-$1.png" >/dev/null 2>&1; echo "shot $1 $(date -u +%H:%M:%S)"; }
# raw last non-empty line of eval output
probe() { $A eval "$1" 2>/dev/null | rg '.' | tail -1; }
# probe value with outer ["..."] wrapper stripped: pval 'expr' -> prints inner text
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
# robust jget: handles ["{\"a\":1}"] / \"..\" / double-encoded forms
jget() { echo "$1" | python3 -c "import json,sys
s=sys.stdin.read().strip()
d=None
for _ in range(3):
    try:
        d=json.loads(s)
        if isinstance(d,str): s=d; continue
        break
    except Exception: break
if isinstance(d,list) and len(d)==1 and isinstance(d[0],str):
    try: d=json.loads(d[0])
    except Exception: d=d[0]
try: print($2 if d else '')
except Exception: print('')"; }
state() { pval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : (document.getElementById('prejs-splash')?'SPLASH':'none')"; }

# pointer-event based move/press/release (canvas target), frame-safe
moveto() { $A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1; sleep 0.3; }
press() { $A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1; }
release() { $A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:0,pointerId:1,pointerType:'mouse',isPrimary:true})); return 1; })()" >/dev/null 2>&1; }
clickxy() { moveto $1 $2; press $1 $2; sleep 0.15; release $1 $2; sleep 0.6; }

# real CDP mouse click (trusted events — needed for userActivation paths)
rclick() { $A mouse move $1 $2 >/dev/null 2>&1; sleep 0.2; $A mouse down left >/dev/null 2>&1; sleep 0.1; $A mouse up left >/dev/null 2>&1; sleep 0.4; }

waitmenu() { local S=none; for i in $(seq 1 ${1:-45}); do sleep 2; S=$(state); [ "$S" = "MENU" ] && break; [ "$S" = "PLAY" ] && break; done; echo "$S"; }

# W19-A7 style: probe visible buttons (stage coords)
probe() { $A eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^(TextButton|ImageButton|TextField|Label)$/.test(el.constructor?.name||'')){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});const t=String(el.getText?.()??el.text??'').trim();if(t||el.constructor.name==='ImageButton')out.push(el.constructor.name+' \"'+t.slice(0,26)+'\" '+Math.round(c.x)+','+Math.round(c.y));}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\n')})()" 2>/dev/null | rg '.' | tail -40; }
# click a button by its label text: btn "Play"
btn() { local T=$1; local C=$($A eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^(TextButton|ImageButton)$/.test(el.constructor?.name||'')){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});const t=String(el.getText?.()??el.text??'').trim();if(t)out.push(t+'\t'+Math.round(c.x)+','+Math.round(c.y));}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\n')})()" 2>/dev/null | rg '.' | rg -F "$T" | head -1 | python3 -c "import sys; l=sys.stdin.read().strip(); print(l.split('\t')[1]) if '\t' in l else print('')"); if [ -n "$C" ]; then rclick ${C%,*} ${C#*,}; echo "clicked '$T' @ $C"; else echo "BTN-NOT-FOUND: $T"; fi; }
