#!/bin/bash
# W20R-R10c S2: batch-2 feature toggles in-game (assumes s1 entered GZ PLAY)
cd /home/z/my-project/agent-ctx/tmp-w20r10c
source ./lib.sh W20R-R10c

E() { pval "$1"; }

echo "== 0. spawn enemy daggers near player (for unitHide/bullets/damage tests) =="
SP=$(E '(() => {const g=window.__game;const u=g.control.player.unit;if(!u)return "NO-UNIT";const d=g.content.getByName(6,"dagger");const t=g.state.rules.waveTeam;if(!d)return "NO-DAGGER";const a=d.spawn(t,u.x+70,u.y+40);const b=d.spawn(t,u.x+80,u.y-30);const c=d.spawn(t,u.x+95,u.y+8);return "SPAWNED "+[a,b,c].filter(Boolean).length})()')
echo "spawn=$SP"
sleep 1.5
shot 07-enemies-spawned
# unit count on screen for later comparison
UC=$(E '(() => ({n: window.__game.world ? window.__game.state.isPlaying : false, units: 0})()); "" ')
NU=$(E '(()=>{let n=0;const u=window.__game.control.player.unit;const cam=window.__game.renderer.camera;for(const q of []){}return "u:"+Math.round(u.x)+","+Math.round(u.y)+" team:"+u.team.id})()')
echo "player=$NU"

echo "== 1. unitHide toggle =="
P1=$(E 'JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem("arc-settings")||"{}");return {unitHide:o["mdtx.unitHide"]};})())')
echo "before=$P1"
btn '隐单' ; sleep 1.0
P2=$(E 'JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem("arc-settings")||"{}");return {unitHide:o["mdtx.unitHide"]};})())')
echo "after-on=$P2"
shot 08-unithide-on
btn '隐单' ; sleep 1.0
P3=$(E 'JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem("arc-settings")||"{}");return {unitHide:o["mdtx.unitHide"]};})())')
echo "after-off=$P3"
shot 09-unithide-off

echo "== 2. noBulletShow toggle (enemies shooting?) =="
sleep 2
shot 10-bullets-baseline
btn '隐弹'; sleep 0.5
PB=$(E 'JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem("arc-settings")||"{}");return {noBullet:o["mdtx.noBulletShow"]};})())')
echo "after-on=$PB"
shot 11-nobullet-on
btn '隐弹'; sleep 0.5
shot 12-nobullet-off

echo "== 3. blockRenderLevel cycle 2->1->0->2 =="
L0=$(E 'JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem("arc-settings")||"{}");return {lvl:o["mdtx.blockRenderLevel"]};})())')
echo "start=$L0"
btn '建:全'; sleep 0.8
L1=$(E 'JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem("arc-settings")||"{}");return {lvl:o["mdtx.blockRenderLevel"]};})())')
echo "click1=$L1"; shot 13-blocklevel-1
btn '建:态'; sleep 0.8
L2=$(E 'JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem("arc-settings")||"{}");return {lvl:o["mdtx.blockRenderLevel"]};})())')
echo "click2=$L2"; shot 14-blocklevel-0
btn '建:无'; sleep 0.8
L3=$(E 'JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem("arc-settings")||"{}");return {lvl:o["mdtx.blockRenderLevel"]};})())')
echo "click3=$L3"; shot 15-blocklevel-2

echo "== 4. drawBars (block health bar) — damage the core first =="
DC=$(E '(() => {const g=window.__game;const cores=g.state.teams.get(g.control.player.team).cores;if(!cores||!cores.length)return "NO-CORE";cores[0].damage(60);return "hp:"+Math.round(cores[0].health)+"/"+Math.round(cores[0].maxHealth)})()')
echo "core-dmg=$DC"
btn '建血'; sleep 0.8
PD=$(E 'JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem("arc-settings")||"{}");return {drawBars:o["mdtx.drawBars"]};})())')
echo "drawBars=$PD"
shot 16-blockbars-on
btn '建血'; sleep 0.5

echo "== 5. unitHealthBar — damage own unit =="
DU=$(E '(() => {const u=window.__game.control.player.unit;if(!u)return "NO-UNIT";u.damage(30);return "hp:"+Math.round(u.health)+"/"+Math.round(u.maxHealth)})()')
echo "unit-dmg=$DU"
btn '单血'; sleep 0.8
PU=$(E 'JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem("arc-settings")||"{}");return {unitHealthBar:o["mdtx.unitHealthBar"]};})())')
echo "unitHealthBar=$PU"
shot 17-unitbar-on
btn '单血'; sleep 0.5

echo "== 6. radar =="
btn '雷达'; sleep 3.5
PR=$(E 'JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem("arc-settings")||"{}");return {radar:o["mdtx.radar"]};})())')
echo "radar=$PR"
shot 18-radar-on
# banner label visible?
BM=$(E '(() => {let f=null;const walk=(el)=>{if(f)return;if(String(el.text??"").includes("雷达扫描中"))f=el;(el.children||[]).forEach(walk)};walk(window.__game.scene.root);return f?"BANNER-OK":"BANNER-MISS"})()')
echo "banner=$BM"
btn '雷达'; sleep 1.0
shot 19-radar-off

echo "== 7. minimap ext (default ON) — toggle off to compare =="
shot 20-minimap-ext-on
btn '小图'; sleep 0.8
PM=$(E 'JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem("arc-settings")||"{}");return {minimapExt:o["mdtx.minimapExt"]};})())')
echo "minimapExt=$PM"
shot 21-minimap-ext-off
btn '小图'; sleep 0.5

echo "== 8. coreItems panel =="
COREV=$(E 'JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem("arc-settings")||"{}");return {ci:o["mdtx.coreItems"],vanilla:o["coreitems"]};})())')
echo "before=$COREV"
btn '资源'; sleep 1.2
PC=$(E 'JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem("arc-settings")||"{}");return {ci:o["mdtx.coreItems"],vanilla:o["coreitems"]};})())')
echo "after-on=$PC"
shot 22-coreitems-on
btn '资源'; sleep 1.2
PC2=$(E 'JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem("arc-settings")||"{}");return {ci:o["mdtx.coreItems"],vanilla:o["coreitems"]};})())')
echo "after-off=$PC2"
shot 23-coreitems-off
echo "===== S2 DONE ====="
