#!/bin/bash
# W20R-R10c S2b: batch-2 toggles via coordinates (EN locale buttons)
cd /home/z/my-project/agent-ctx/tmp-w20r10c
source ./lib.sh W20R-R10c
E() { pval "$1"; }
pref() { E "JSON.parse(localStorage.getItem('arc-settings')||'{}')['$1']"; }

echo "== spawn enemy daggers near player =="
SP=$(E '(() => {const g=window.__game;const u=g.control.player.unit;if(!u)return "NO-UNIT";const d=g.content.getByName(6,"dagger");const t=g.state.rules.waveTeam;if(!d)return "NO-DAGGER";const a=d.spawn(t,u.x+80,u.y+40);const b=d.spawn(t,u.x+90,u.y-30);const c=d.spawn(t,u.x+105,u.y+8);return "SPAWNED "+[a,b,c].filter(Boolean).length})()')
echo "spawn=$SP"
sleep 1.5
shot 07-enemies-spawned

echo "== 1. unitHide (UnH 482,52) =="
echo "before=$(pref mdtx.unitHide)"
rclick 482 52; sleep 1.0
echo "on=$(pref mdtx.unitHide)"; shot 08-unithide-on
rclick 482 52; sleep 1.0
echo "off=$(pref mdtx.unitHide)"; shot 09-unithide-off

echo "== 2. noBullet (NoB 526,52) =="
sleep 2
rclick 526 52; sleep 0.5
echo "on=$(pref mdtx.noBulletShow)"; shot 11-nobullet-on
rclick 526 52; sleep 0.5
echo "off=$(pref mdtx.noBulletShow)"

echo "== 3. blockLevel cycle (574,52) =="
echo "start=$(pref mdtx.blockRenderLevel)"
rclick 574 52; sleep 0.8; echo "c1=$(pref mdtx.blockRenderLevel)"; shot 13-blocklevel-1
rclick 574 52; sleep 0.8; echo "c2=$(pref mdtx.blockRenderLevel)"; shot 14-blocklevel-0
rclick 574 52; sleep 0.8; echo "c3=$(pref mdtx.blockRenderLevel)"; shot 15-blocklevel-2

echo "== 4. drawBars (BHp 622,52) — damage core first =="
DC=$(E '(() => {const g=window.__game;const cores=g.state.teams.get(g.control.player.team).cores;if(!cores||!cores.length)return "NO-CORE";cores[0].damage(80);return "hp:"+Math.round(cores[0].health)+"/"+Math.round(cores[0].maxHealth)})()')
echo "core=$DC"
rclick 622 52; sleep 0.8
echo "drawBars=$(pref mdtx.drawBars)"; shot 16-blockbars-on
rclick 622 52; sleep 0.4

echo "== 5. unitHealthBar (UHp 666,52) — damage own unit =="
DU=$(E '(() => {const u=window.__game.control.player.unit;if(!u)return "NO-UNIT";u.damage(35);return "hp:"+Math.round(u.health)+"/"+Math.round(u.maxHealth)})()')
echo "unit=$DU"
rclick 666 52; sleep 0.8
echo "unitHealthBar=$(pref mdtx.unitHealthBar)"; shot 17-unitbar-on
rclick 666 52; sleep 0.4

echo "== 6. radar (Rdr 710,52) =="
rclick 710 52; sleep 4
echo "radar=$(pref mdtx.radar)"; shot 18-radar-on
BM=$(E '(() => {let f=0;const walk=(el)=>{if(String(el.text??"").includes("Radar scanning"))f=1;(el.children||[]).forEach(walk)};walk(window.__game.scene.root);return f})()')
echo "banner=$BM"
rclick 710 52; sleep 1.0; shot 19-radar-off

echo "== 7. minimap ext (Map 754,52, default ON) =="
echo "default=$(pref mdtx.minimapExt)"
shot 20-minimap-ext-on
rclick 754 52; sleep 0.8
echo "off=$(pref mdtx.minimapExt)"; shot 21-minimap-ext-off
rclick 754 52; sleep 0.5

echo "== 8. coreItems (Res 798,52) =="
echo "before ci=$(pref mdtx.coreItems) vanilla=$(pref coreitems)"
rclick 798 52; sleep 1.5
echo "on ci=$(pref mdtx.coreItems) vanilla=$(pref coreitems)"; shot 22-coreitems-on
rclick 798 52; sleep 1.5
echo "off ci=$(pref mdtx.coreItems) vanilla=$(pref coreitems)"; shot 23-coreitems-off
echo "===== S2 DONE ====="
