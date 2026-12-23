#!/bin/bash
# W20R-R10c S3: shift-replacement + batch-1 regression (TimeControl/DamagePopup/WaveInfo/SpawnShow/MouseInfo)
cd /home/z/my-project/agent-ctx/tmp-w20r10c
source ./lib.sh W20R-R10c

E() { pval "$1"; }
CX=450; CY=250   # canvas center = player

echo "== 1. TimeControl /2 x2 =="
SPD=$(E '(()=>{const walk=(el)=>{if(String(el.text??"").startsWith("x")){out.push(String(el.text))}(el.children||[]).forEach(walk)};var out=[];walk(window.__game.scene.root);return out.slice(0,6).join(",")})()')
echo "speed-labels=$SPD"
btn '×2'; sleep 0.8
SPD2=$(E '(()=>{const walk=(el)=>{if(String(el.text??"").startsWith("x")){out.push(String(el.text))}(el.children||[]).forEach(walk)};var out=[];walk(window.__game.scene.root);return out.slice(0,6).join(",")})()')
echo "after-x2=$SPD2"
shot 24-speed-x2
btn '/2'; sleep 0.8
SPD3=$(E '(()=>{const walk=(el)=>{if(String(el.text??"").startsWith("x")){out.push(String(el.text))}(el.children||[]).forEach(walk)};var out=[];walk(window.__game.scene.root);return out.slice(0,6).join(",")})()')
echo "after-half=$SPD3"

echo "== 2. shift-replacement (conveyor line -> bridge) =="
SELP=$(E '(() => {const g=window.__game;const conv=g.content.getByName(1,"conveyor");if(!conv)return "NO-CONV";g.control.input.pickBlock(conv);return "picked:"+(g.control.input.block?g.control.input.block.name:"null")})()')
echo "pick=$SELP"
# drag WITHOUT shift: press, dragmove, probe, release
press $((CX-40)) $((CY+10)); sleep 0.4
$A eval "(() => { const c=document.querySelector('canvas'); for(let i=1;i<=6;i++){c.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:$((CX-40))+i*20,clientY:$((CY+10)),button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true}));} return 1; })()" >/dev/null 2>&1
sleep 0.6
LP1=$(E '(()=>{const p=window.__game.control.input.linePlans;if(!p||!p.length)return "EMPTY";const names={};for(const q of p)names[q.block?q.block.name:"?"]=(names[q.block?q.block.name:"?"]||0)+1;return JSON.stringify(names)})()')
echo "linePlans-noShift=$LP1"
release $((CX+80)) $((CY+10)); sleep 0.6
# clear plans
E 'window.__game.control.input.linePlans.length=0' >/dev/null
# drag WITH shift
$A eval "window.dispatchEvent(new KeyboardEvent('keydown',{code:'ShiftLeft',key:'Shift'}))" >/dev/null 2>&1
sleep 0.2
press $((CX-40)) $((CY+10)); sleep 0.4
$A eval "(() => { const c=document.querySelector('canvas'); for(let i=1;i<=6;i++){c.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:$((CX-40))+i*20,clientY:$((CY+10)),button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true}));} return 1; })()" >/dev/null 2>&1
sleep 0.6
LP2=$(E '(()=>{const p=window.__game.control.input.linePlans;if(!p||!p.length)return "EMPTY";const names={};for(const q of p)names[q.block?q.block.name:"?"]=(names[q.block?q.block.name:"?"]||0)+1;return JSON.stringify(names)})()')
echo "linePlans-shift=$LP2"
release $((CX+80)) $((CY+10)); sleep 0.6
$A eval "window.dispatchEvent(new KeyboardEvent('keyup',{code:'ShiftLeft',key:'Shift'}))" >/dev/null 2>&1
E 'window.__game.control.input.pickBlock(null)' >/dev/null
echo "== 3. DamagePopup on own unit (API damage) =="
DU=$(E '(() => {const u=window.__game.control.player.unit;if(!u)return "NO-UNIT";u.damage(25);return "dmg-ok hp:"+Math.round(u.health)})()')
echo "$DU"
shot 25-damagepopup
sleep 1.2
shot 26-damagepopup-late

echo "== 4. WaveInfo panel probe =="
WI=$(E '(()=>{const out=[];const walk=(el)=>{const t=String(el.text??"").trim();if(/波|数量|总血量|有效|DPS/.test(t))out.push(t.slice(0,16));(el.children||[]).forEach(walk)};walk(window.__game.scene.root);return out.slice(0,14).join("|")})()')
echo "waveinfo-labels=$WI"
btn '下一波'; sleep 0.5
WI2=$(E '(()=>{const out=[];const walk=(el)=>{const t=String(el.text??"").trim();if(/波|数量|总血量|有效|DPS/.test(t))out.push(t.slice(0,16));(el.children||[]).forEach(walk)};walk(window.__game.scene.root);return out.slice(0,14).join("|")})()')
echo "waveinfo-next=$WI2"
btn '恢复当前'; sleep 0.3

echo "== 5. MouseInfo (move mouse, coordinate label) =="
moveto 500 300
shot 27-mouseinfo
MI=$(E '(()=>{const out=[];const walk=(el)=>{const t=String(el.text??"").trim();if(/距离/.test(t))out.push(t.slice(0,20));(el.children||[]).forEach(walk)};walk(window.__game.scene.root);return out.slice(0,4).join("|")})()')
echo "mouseinfo=$MI"

echo "== 6. SpawnShow — move cursor near a spawn point =="
# GZ spawns are at map edges; probe a spawn tile world pos -> screen via camera
SP=$(E '(() => {const g=window.__game;const sp=g.state.rules.spawns;if(!sp||!sp.length)return "NO-SPAWNS";const t=sp[0];const v=g.renderer.worldToScreen(t.x*8,t.y*8);return Math.round(v.x)+","+Math.round(v.y)})()')
echo "spawn-screen=$SP"
if [[ "$SP" == *","* ]]; then
  moveto ${SP%,*} ${SP#*,}; sleep 0.6
  shot 28-spawnshow
fi
echo "===== S3 DONE ====="
