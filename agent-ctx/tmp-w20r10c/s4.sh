#!/bin/bash
# W20R-R10c S4: vanilla regression — no ?mdtx=true: no MDTX traces
cd /home/z/my-project/agent-ctx/tmp-w20r10c
source ./lib.sh W20R-R10c

E() { pval "$1"; }
$A open "http://localhost:3000/" >/dev/null 2>&1
S=$(waitmenu 60); echo "state=$S"
[ "$S" != "MENU" ] && { echo "ABORT"; exit 1; }
sleep 2
shot 29-vanilla-menu
MD=$(E '(()=>{let f=0;const walk=(el)=>{const t=String(el.getText?.()??el.text??"").trim();if(t==="MDTX"||/隐单|隐弹|建血|单血|雷达|小图|资源|伤害跳字|波次信息|出怪点|鼠标坐标/.test(t))f++;(el.children||[]).forEach(walk)};walk(window.__game.scene.root);return f})()')
echo "vanilla-mdtx-elements=$MD (expect 0)"
MDDM=$(E '(()=>{const s=window.__game.scene;let n=0;const walk=(el)=>{n++;(el.children||[]).forEach(walk)};walk(s.root);return n})()')
echo "scene-nodes=$MDDM"
# also verify the mod bundle never loaded (dynamic import skipped)
NET=$(E '(()=>{const l=performance.getEntriesByType("resource").map(r=>r.name).filter(n=>n.includes("mdtx"));return l.length})()')
echo "mdtx-network-requests=$NET (expect 0)"
# quick in-game check: enter custom game and confirm no toolbar
btn 'Play' >/dev/null; sleep 1.2
btn 'Custom' >/dev/null; sleep 1.5
C=$($A eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^(TextButton|Label)$/.test(el.constructor?.name||'')){const t=String(el.getText?.()??el.text??'').trim();if(/Ground Zero|地面/.test(t)){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});out.push(Math.round(c.x)+','+Math.round(c.y));}}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out[0]||''})()" 2>/dev/null | rg '.' | tail -1 | python3 -c "import json,sys
s=sys.stdin.read().strip()
try:
    v=json.loads(s)
    if isinstance(v,list) and v and isinstance(v[-1],str): s=v[-1]
except Exception: pass
print(s)")
if [ -n "$C" ]; then rclick ${C%,*} ${C#*,}; sleep 1.5; fi
btn 'Play' >/dev/null; sleep 1
S2=none
for i in $(seq 1 25); do sleep 1.5; S2=$(state); [ "$S2" = "PLAY" ] && break; done
echo "ingame=$S2"
sleep 3
shot 30-vanilla-ingame
TB=$(E '(()=>{let f=0;const walk=(el)=>{const t=String(el.getText?.()??el.text??"").trim();if(t==="MDTX")f++;(el.children||[]).forEach(walk)};walk(window.__game.scene.root);return f})()')
echo "vanilla-ingame-toolbar=$TB (expect 0)"
VAN=$(E 'JSON.stringify((()=>{const o=JSON.parse(localStorage.getItem("arc-settings")||"{}");return {ci:o["coreitems"]};})())')
echo "vanilla-coreitems-setting=$VAN"
echo "===== S4 DONE ====="
