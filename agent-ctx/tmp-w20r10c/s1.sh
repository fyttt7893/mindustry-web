#!/bin/bash
# W20R-R10c S1: ?mdtx=true boot -> custom game (Ground Zero) -> batch-2 + batch-1 verification
cd /home/z/my-project/agent-ctx/tmp-w20r10c
source ./lib.sh W20R-R10c

$A set viewport 900 500 >/dev/null 2>&1
$A open "http://localhost:3000/?mdtx=true" >/dev/null 2>&1
S=$(waitmenu 90); echo "state=$S"
[ "$S" != "MENU" ] && [ "$S" != "PLAY" ] && { echo "ABORT: no menu"; exit 1; }
sleep 2
shot 01-menu-mdtx-boot

# --- enter custom game GZ ---
btn 'Play' >/dev/null; sleep 1.2
shot 02-playmenu
btn 'Custom' >/dev/null; sleep 1.5
shot 03-customgame
# find a map card named Ground Zero / 地面零点 / GZ — click by label
C=$($A eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^(TextButton|Label)$/.test(el.constructor?.name||'')){const t=String(el.getText?.()??el.text??'').trim();if(/Ground Zero|地面/.test(t)){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});out.push(Math.round(c.x)+','+Math.round(c.y));}}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out[0]||''})()" 2>/dev/null | rg '.' | tail -1 | python3 -c "import json,sys
s=sys.stdin.read().strip()
try:
    v=json.loads(s)
    if isinstance(v,list) and v and isinstance(v[-1],str): s=v[-1]
except Exception: pass
print(s)")
echo "gz-card=$C"
if [ -n "$C" ]; then rclick ${C%,*} ${C#*,}; sleep 1.5; else echo "GZ-NOT-FOUND, dumping"; uidump | head -30; fi
shot 04-mapinfo
# the map info dialog Play button
btn 'Play' >/dev/null; sleep 1
S2=none
for i in $(seq 1 25); do sleep 1.5; S2=$(state); [ "$S2" = "PLAY" ] && break; done
echo "ingame=$S2"
[ "$S2" != "PLAY" ] && { shot 05-abort; echo "ENTER-FAIL"; uidump | head -30; exit 2; }
sleep 3
shot 06-ingame-toolbar
echo "===== toolbar probe ====="
TB=$($A eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^(TextButton|Label|Button)$/.test(el.constructor?.name||'')){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});const t=String(el.getText?.()??el.text??'').trim();if(t&&c.y<160)out.push(el.constructor.name+' \"'+t.slice(0,20)+'\" '+Math.round(c.x)+','+Math.round(c.y));}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\n')})()" 2>/dev/null | rg '.' | tail -40)
echo "$TB"
echo "prefs: $(prefs)"
