#!/bin/bash
# W20R-R10c S5: FINAL consolidated pass — enter Fork 800x450, verify batch-2 + batch-1 + shiftreplace
cd /home/z/my-project/agent-ctx/tmp-w20r10c
source ./lib.sh W20R-R10c
E() { pval "$1"; }
pref() { E "(()=>{try{return JSON.stringify(JSON.parse(window.localStorage.getItem('arc-settings')||'{}')['$1'])}catch(e){return 'ERR'}})()"; }
# toolbar button coords by label (row2: y in 30..90)
tbcoord() { $A eval "(() => {let out='';const walk=(el)=>{if(out)return;let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&el.constructor?.name==='TextButton'){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});const t=String(el.getText?.()??'').trim();if(t==='$1'&&c.y<100&&c.y>10)out=Math.round(c.x)+','+Math.round(c.y);}(el.children||[]).forEach(walk)};walk(__game.scene.root);return out})()" 2>/dev/null | rg '.' | tail -1 | python3 -c "import json,sys
s=sys.stdin.read().strip()
try:
    v=json.loads(s)
    if isinstance(v,list) and v and isinstance(v[-1],str): s=v[-1]
    elif isinstance(v,str): s=v
except Exception: pass
print(s.strip().strip(chr(34)))"; }
tclick() { local C=$(tbcoord "$1"); if [ -n "$C" ]; then rclick ${C%,*} ${C#*,}; echo "click $1 @$C"; else echo "MISS $1"; fi }

$A set viewport 800 450 >/dev/null 2>&1
$A open "http://localhost:3000/?mdtx=true" >/dev/null 2>&1
S=none; for i in $(seq 1 30); do sleep 3; S=$(state); [ "$S" = "MENU" ] && break; done; echo "menu=$S"
[ "$S" != "MENU" ] && { echo ABORT; exit 1; }
shot 31-menu
# Play (243,185 @1280 -> scaled 800x450: main menu left col x~124) — use label lookup
MAINP=$(tbcoord 'Play'); echo "main-play=$MAINP"
rclick ${MAINP%,*} ${MAINP#*,}; sleep 1.5
shot 32-playmenu
# Custom Game button
CG=$($A eval "(() => {let out='';const walk=(el)=>{if(out)return;let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&el.constructor?.name==='TextButton'){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});const t=String(el.getText?.()??'').trim();if(t==='Custom Game')out=Math.round(c.x)+','+Math.round(c.y);}(el.children||[]).forEach(walk)};walk(__game.scene.root);return out})()" 2>/dev/null | rg '.' | tail -1 | python3 -c "import json,sys
s=sys.stdin.read().strip()
try:
    v=json.loads(s)
    if isinstance(v,list) and v and isinstance(v[-1],str): s=v[-1]
except Exception: pass
print(s.strip().strip(chr(34)))")
echo "customgame=$CG"
rclick ${CG%,*} ${CG#*,}; sleep 1.5
# Fork map card — probe label Fork
FK=$($A eval "(() => {let out='';const walk=(el)=>{if(out)return;let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&el.constructor?.name==='Label'){const t=String(el.text??'').trim();const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});if(t&&t.length>3&&t!=='Custom Game'&&c.y>60&&c.y<400&&!out)out=Math.round(c.x)+','+Math.round(c.y);}(el.children||[]).forEach(walk)};walk(__game.scene.root);return out})()" 2>/dev/null | rg '.' | tail -1 | python3 -c "import json,sys
s=sys.stdin.read().strip()
try:
    v=json.loads(s)
    if isinstance(v,list) and v and isinstance(v[-1],str): s=v[-1]
except Exception: pass
print(s.strip().strip(chr(34)))")
echo "fork-card=$FK"
rclick ${FK%,*} ${FK#*,}; sleep 1.5
# map info Play button
MP=$(tbcoord 'Play'); echo "map-play=$MP"
rclick ${MP%,*} ${MP#*,}
S=none; for i in $(seq 1 24); do sleep 2.5; S=$(state); [ "$S" = "PLAY" ] && break; done
echo "ingame=$S"
[ "$S" != "PLAY" ] && { shot 33-abort; exit 2; }
sleep 3
shot 34-ingame-toolbar
echo "prefs-before: ci=$(pref mdtx.coreItems) radar=$(pref mdtx.radar) unitHide=$(pref mdtx.unitHide) noBullet=$(pref mdtx.noBulletShow) lvl=$(pref mdtx.blockRenderLevel) bars=$(pref mdtx.drawBars) ubars=$(pref mdtx.unitHealthBar) mmap=$(pref mdtx.minimapExt) vanilla-ci=$(pref coreitems)"

echo "== batch2: unitHide =="
tclick 'UnH'; sleep 1; echo "on=$(pref mdtx.unitHide)"; shot 35-unithide-on
tclick 'UnH'; sleep 1; echo "off=$(pref mdtx.unitHide)"
echo "== batch2: blockLevel cycle =="
tclick '建:全'; sleep 0.8; echo "l1=$(pref mdtx.blockRenderLevel)"; shot 36-blocklevel-1
tclick '建:态'; sleep 0.8; echo "l0=$(pref mdtx.blockRenderLevel)"; shot 37-blocklevel-0
tclick '建:无'; sleep 0.8; echo "l2=$(pref mdtx.blockRenderLevel)"
echo "== batch2: coreItems =="
tclick 'Res'; sleep 1.5; echo "ci-on=$(pref mdtx.coreItems) vanilla=$(pref coreitems)"; shot 38-coreitems-on
tclick 'Res'; sleep 1.5; echo "ci-off=$(pref mdtx.coreItems) vanilla=$(pref coreitems)"
echo "== batch2: radar =="
tclick 'Rdr'; sleep 4; echo "radar=$(pref mdtx.radar)"; shot 39-radar-on
BM=$(E '(() => {let f=0;const walk=(el)=>{if(String(el.text??"").includes("Radar scanning"))f=1;(el.children||[]).forEach(walk)};walk(window.__game.scene.root);return f})()')
echo "banner=$BM"
tclick 'Rdr'; sleep 1
echo "== batch2: unitHealthBar (damage own unit) =="
DU=$(E '(() => {const u=window.__game.control.player.unit;if(!u)return "NO-UNIT";u.damage(35);return "hp:"+Math.round(u.health)+"/"+Math.round(u.maxHealth)})()')
echo "unit-dmg=$DU"
tclick 'UHp'; sleep 0.8; echo "ubars=$(pref mdtx.unitHealthBar)"; shot 40-unitbar-on
tclick 'UHp'; sleep 0.4
echo "== batch2: drawBars (damage core) =="
DC=$(E '(() => {const g=window.__game;const cores=g.state.teams.get(g.control.player.team).cores;if(!cores||!cores.length)return "NO-CORE";cores[0].damage(80);return "hp:"+Math.round(cores[0].health)+"/"+Math.round(cores[0].maxHealth)})()')
echo "core-dmg=$DC"
tclick 'BHp'; sleep 0.8; echo "bars=$(pref mdtx.drawBars)"; shot 41-blockbars-on
tclick 'BHp'; sleep 0.4
echo "== batch2: minimapExt off/on =="
tclick 'Map'; sleep 0.8; echo "mmap-off=$(pref mdtx.minimapExt)"; shot 42-minimap-off
tclick 'Map'; sleep 0.5
echo "== batch2: noBullet =="
tclick 'NoB'; sleep 0.5; echo "nb-on=$(pref mdtx.noBulletShow)"; shot 43-nobullet-on
tclick 'NoB'; sleep 0.4
echo "== batch1: timecontrol =="
SP1=$(E '(() => {const out=[];const walk=(el)=>{const t=String(el.text??"");if(/^x[0-9.]+$/.test(t.trim()))out.push(t.trim());(el.children||[]).forEach(walk)};walk(window.__game.scene.root);return out.slice(0,3).join(",")})()')
echo "speed=$SP1"
X2=$(tbcoord '×2'); rclick ${X2%,*} ${X2#*,}; sleep 0.8
SP2=$(E '(() => {const out=[];const walk=(el)=>{const t=String(el.text??"");if(/^x[0-9.]+$/.test(t.trim()))out.push(t.trim());(el.children||[]).forEach(walk)};walk(window.__game.scene.root);return out.slice(0,3).join(",")})()')
echo "after-x2=$SP2"; shot 44-speed-x2
H1=$(tbcoord '/2'); rclick ${H1%,*} ${H1#*,}; sleep 0.8
SP3=$(E '(() => {const out=[];const walk=(el)=>{const t=String(el.text??"");if(/^x[0-9.]+$/.test(t.trim()))out.push(t.trim());(el.children||[]).forEach(walk)};walk(window.__game.scene.root);return out.slice(0,3).join(",")})()')
echo "after-half=$SP3"
echo "== batch1: damage popup =="
E '(() => {const u=window.__game.control.player.unit;if(u)u.damage(25);return 1})()' >/dev/null
shot 45-damagepopup
echo "== batch1: waveinfo =="
WI=$(E '(() => {const out=[];const walk=(el)=>{const t=String(el.text??"").trim();if(/Units|Total HP|Effective|DPS/.test(t))out.push(t.slice(0,14));(el.children||[]).forEach(walk)};walk(window.__game.scene.root);return out.slice(0,8).join("|")})()')
echo "waveinfo=$WI"
GT=$($A eval "(() => {let out='';const walk=(el)=>{if(out)return;let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&el.constructor?.name==='TextButton'){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});if(el.getText?.()==='>'&&c.y>60&&c.y<160)out=Math.round(c.x)+','+Math.round(c.y);}(el.children||[]).forEach(walk)};walk(__game.scene.root);return out})()" 2>/dev/null | rg '.' | tail -1 | python3 -c "import json,sys
s=sys.stdin.read().strip()
try:
    v=json.loads(s)
    if isinstance(v,list) and v and isinstance(v[-1],str): s=v[-1]
except Exception: pass
print(s.strip().strip(chr(34)))")
echo "wave-next-btn=$GT"
[ -n "$GT" ] && { rclick ${GT%,*} ${GT#*,}; sleep 0.6; shot 46-waveinfo-next; }
echo "== batch1: mouseinfo =="
moveto 500 300; sleep 0.5; shot 47-mouseinfo
echo "== shiftreplace =="
SELP=$(E '(() => {const g=window.__game;const conv=g.content.getByName(1,"conveyor");if(!conv)return "NO-CONV";g.control.input.pickBlock(conv);return "picked:"+(g.control.input.block?g.control.input.block.name:"null")})()')
echo "$SELP"
CX=400; CY=225
press $((CX-40)) $((CY+10)); sleep 0.4
$A eval "(() => { const c=document.querySelector('canvas'); for(let i=1;i<=6;i++){c.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:$((CX-40))+i*20,clientY:$((CY+10)),button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true}));} return 1; })()" >/dev/null 2>&1
sleep 0.6
LP1=$(E '(()=>{const p=window.__game.control.input.linePlans;if(!p||!p.length)return "EMPTY";const names={};for(const q of p)names[q.block?q.block.name:"?"]=(names[q.block?q.block.name:"?"]||0)+1;return JSON.stringify(names)})()')
echo "line-noShift=$LP1"
release $((CX+80)) $((CY+10)); sleep 0.5
E 'window.__game.control.input.linePlans.length=0' >/dev/null
$A eval "window.dispatchEvent(new KeyboardEvent('keydown',{code:'ShiftLeft',key:'Shift'}))" >/dev/null 2>&1; sleep 0.2
press $((CX-40)) $((CY+10)); sleep 0.4
$A eval "(() => { const c=document.querySelector('canvas'); for(let i=1;i<=6;i++){c.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:$((CX-40))+i*20,clientY:$((CY+10)),button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true}));} return 1; })()" >/dev/null 2>&1
sleep 0.6
LP2=$(E '(()=>{const p=window.__game.control.input.linePlans;if(!p||!p.length)return "EMPTY";const names={};for(const q of p)names[q.block?q.block.name:"?"]=(names[q.block?q.block.name:"?"]||0)+1;return JSON.stringify(names)})()')
echo "line-shift=$LP2"
release $((CX+80)) $((CY+10)); sleep 0.5
$A eval "window.dispatchEvent(new KeyboardEvent('keyup',{code:'ShiftLeft',key:'Shift'}))" >/dev/null 2>&1
E 'window.__game.control.input.pickBlock(null)' >/dev/null
shot 48-final-state
echo "===== S5 DONE ====="
