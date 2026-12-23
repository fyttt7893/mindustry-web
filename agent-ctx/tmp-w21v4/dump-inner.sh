#!/bin/bash
cd /home/z/my-project/agent-ctx/tmp-w21v4
source ./lib.sh
A="agent-browser --session W21-i7dump"
$A open "http://localhost:3000/?mdtx=true" >/dev/null 2>&1
sleep 22
$A eval "(() => { const g=window.__game; g.UI.custom.show(); const m=(g.maps.all||[]).find(x=>/zero/i.test(x.name())) || (g.maps.all||[])[0]; g.UI.custom.showMap(m); return 'ok'; })()" >/dev/null 2>&1
sleep 2
SB=$(walkrow | rg -i '^(TextButton|CheckBox)\|(Sandbox)\|' | head -1); C=$(rowxy "$SB"); rclick ${C% *} ${C#* }; sleep 1
PL=$(walkrow | rg -i '^(TextButton)\|(Play)\|' | tail -1); C2=$(rowxy "$PL"); rclick ${C2% *} ${C2#* }; sleep 6
# press Z to toggle edit mode
$A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'z',code:'KeyZ',bubbles:true,cancelable:true}))" >/dev/null 2>&1
sleep 2
# dump scene tree around overlayUI
$A eval "(() => {
  const out=[];
  const walk=(el,d)=>{ if(d>8) return;
    const vis = el.isVisible ? String(el.isVisible()) : String(el.visible);
    const nm = el.name ? String(el.name) : '';
    const cn = el.constructor?.name || '';
    if(nm || /Button/.test(cn)) out.push(' '.repeat(d)+cn+(nm?'['+nm+']':'')+' vis='+vis+' x='+Math.round(el.x)+' y='+Math.round(el.y));
    (el.children||[]).forEach(c=>walk(c,d+1)); };
  const root=__game.scene.root;
  const find=(el)=>{ if(el.name==='overlayUI-bg'||el.name==='toggle') out.push('>>> FOUND '+el.name); (el.children||[]).forEach(find); };
  find(root);
  const walkAll=(el)=>{ if(el.name==='overlayUI-bg'||el.name==='toggle'||el.name==='overlayUI-tips'){ out.push('=== '+el.name+' vis='+(el.isVisible?el.isVisible():el.visible)); (el.children||[]).forEach(c=>walk(c,1)); } (el.children||[]).forEach(walkAll); };
  walkAll(root);
  return out.slice(0,60).join('\n');
})()" 2>&1 | python3 -c "
import json,sys
s=sys.stdin.read()
try: print(json.loads(s))
except Exception: print(s)" | head -40
shot W21-V4-i7-dump
