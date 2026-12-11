#!/bin/bash
# W20-A9 S4: Serpulo GZ batch — #16 unitCap probe, #22/#23 texture quick check,
# #8 wheel zoom, #13 build-place text, #10 power node bars
source /home/z/my-project/agent-ctx/tmp-w20a9/lib.sh W20-A9

echo "=== open + wait menu ==="
$A open "http://localhost:3000/" >/dev/null 2>&1
S=$(waitmenu 60); echo "state=$S"
if [ "$S" != "MENU" ]; then echo "ABORT: no menu"; exit 1; fi
shot 40-menu

echo "=== nav: Play -> Custom Game -> groundZero -> Play ==="
btn "Play"; sleep 1
btn "Custom Game"; sleep 1
# map list: wait for cards then find "Ground Zero"
sleep 2
MAPC=$($A eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&el.constructor&&/Button|Cell/.test(el.constructor.name)){const t=String(el.getText?.()??el.children?.[0]?.text??'').trim();if(/Ground Zero|地面/.test(t)){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});out.push(Math.round(c.x)+','+Math.round(c.y));}}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\n')})()" 2>/dev/null | rg '.' | tail -1)
echo "map card at: $MAPC"
if [ -n "$MAPC" ]; then rclick ${MAPC%,*} ${MAPC#*,}; fi
sleep 1.5
btn "Play"; sleep 2
# maybe a map-info dialog Play button
btn "Play" 2>/dev/null; sleep 2
S=$(state); echo "state-after-launch=$S"
shot 41-gz-loading
for i in $(seq 1 45); do sleep 2; S=$(state); [ "$S" = "PLAY" ] && break; done
echo "state=$S"
if [ "$S" != "PLAY" ]; then echo "ABORT: not in game"; probe; exit 1; fi
sleep 3
shot 42-gz-ingame

echo "=== #16 unitCap probe ==="
pval '(() => { const g=window.__game; const st=g.state; const rules=st.rules;
  const team = (g.content && g.content.teams) ? g.content.teams.find(t=>t.name==="sharded") : null;
  const data = team && team.data ? team.data() : null;
  const cores = data ? data.cores : null;
  return JSON.stringify({unitCap: rules.unitCap, unitCapVariable: rules.unitCapVariable,
    cores: cores? cores.length : "n/a",
    coreBlock: cores&&cores[0]? (cores[0].block? cores[0].block.name : "?") : "n/a",
    coreMod: cores&&cores[0]&&cores[0].block&&cores[0].block.unitCapModifier!=null? cores[0].block.unitCapModifier : "n/a",
    dataUnitCap: data&&data.unitCap!=null? data.unitCap : "n/a"}); })()'

echo "=== #8 wheel zoom check ==="
Z1=$(pval '(() => { const g=window.__game; return g.renderer&&g.renderer.getCamera? String(Math.round(g.renderer.getCamera().zoom*100)/100) : JSON.stringify(Object.keys(g.renderer||{}).slice(0,8)); })()')
echo "zoom-before=$Z1"
$A scroll 0 -600 >/dev/null 2>&1; sleep 1
Z2=$(pval '(() => { const g=window.__game; return g.renderer&&g.renderer.getCamera? String(Math.round(g.renderer.getCamera().zoom*100)/100) : "n/a"; })()')
echo "zoom-after-wheel-out=$Z2"
$A scroll 0 600 >/dev/null 2>&1; sleep 1
Z3=$(pval '(() => { const g=window.__game; return g.renderer&&g.renderer.getCamera? String(Math.round(g.renderer.getCamera().zoom*100)/100) : "n/a"; })()')
echo "zoom-after-wheel-in=$Z3"
shot 43-zoom-check

echo "=== place drill on copper (build menu flow) for #13 text + #22/#23 ==="
# find copper ore tile near core via world probe, then use build placement via inputhandler
pval '(() => { const g=window.__game; const w=g.world; const t=w.tiles; const st=g.state;
  let found=null; const cx=st.rules.sector? 0 : 0;
  for(let r=2;r<40&&!found;r++){ for(let dy=-r;dy<=r&&!found;dy++){ for(let dx=-r;dx<=r&&!found;dx++){
    const x=Math.floor(w.width/2)+dx, y=Math.floor(w.height/2)+dy;
    const tile=t.get(x,y); if(tile&&tile.overlay&&/copper/.test(tile.overlay.name||"")){ found={x,y,ox:tile.overlay.name}; } } } }
  return JSON.stringify(found? {copperAt: found.x+","+found.y, overlay: found.ox, w: w.width, h: w.height} : {err:"no-copper"}); })()'

echo "=== #13 build-place text: hover drill over ore shows requirement text ==="
# open build menu (bottom-left hammer) then drill category; capture screenshot with text visible
shot 44-build-menu

echo "=== #22/#23: give core copper, place conveyor near core with items via eval ==="
pval '(() => { const g=window.__game; const w=g.world; const t=w.tiles;
  // find core tile
  let core=null; for(let y=0;y<t.height&&!core;y++){ for(let x=0;x<t.width&&!core;x++){ const b=t.get(x,y)&&t.get(x,y).build; if(b&&b.block&&/core/.test(b.block.name)){ core={x,y,build:b}; } } }
  if(!core) return JSON.stringify({err:"no-core"});
  const copper = g.content.items? g.content.items.find(i=>i.name==="copper") : null;
  if(copper){ core.build.items.add(copper, 200); }
  return JSON.stringify({core: core.x+","+core.y, items: core.build.items.get(copper)}); })()'

echo "=== #10 power node bars: spawn power node via eval near core, hover it ==="
pval '(() => { const g=window.__game; const w=g.world; const t=w.tiles;
  let core=null; for(let y=0;y<t.height&&!core;y++){ for(let x=0;x<t.width&&!core;x++){ const b=t.get(x,y)&&t.get(x,y).build; if(b&&b.block&&/core/.test(b.block.name)){ core={x,y}; } } }
  if(!core) return JSON.stringify({err:"no-core"});
  const node = g.content.blocks? g.content.blocks.find(b=>b.name==="power-node") : null;
  if(!node) return JSON.stringify({err:"no-node-block"});
  // create build via world.tile generic API
  const tile = t.get(core.x+4, core.y);
  const ok = g.world&&g.world.addBlock? g.world.addBlock(node, core.x+4, core.y, 0) : null;
  return JSON.stringify({placed: ok!==null&&ok!==undefined? String(ok) : "api-miss", block: node.name}); })()'

echo "=== dump build API availability for next steps ==="
pval '(() => { const g=window.__game; const w=g.world; return JSON.stringify({worldKeys: Object.keys(w).filter(k=>/add|place|create|set/.test(k)).slice(0,15)}); })()'
shot 45-after-probes
echo DONE-S4
