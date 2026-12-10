#!/bin/bash
# W19-F2 session3: A2-#11/#29 Erekir Onset ducts + A5-#14/#31/#12 ghost preview + C1-#27 mapgen
source /home/z/my-project/agent-ctx/tmp-w19f2/lib.sh
echo "[1] boot"
$A set viewport 1280 720 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 25); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && { shot 11-boot-fail; echo "BOOT-FAIL"; exit 2; }

echo "[2] Custom Game dialog -> Onset card"
probe "(() => { window.__game.UI.custom.show(); return 'shown'; })()"
sleep 1.2
dumpq m1; shot 11-customgame
# find Onset card (label 'Onset' — search all entries)
ON=$(python3 - $P/m1.json <<'EOF'
import json,sys,re
raw=open(sys.argv[1]).read().strip()
d=json.loads(json.loads(raw))
for e in d:
    if re.search('onset', e['t'], re.I): print(e['x'], e['y']); break
EOF
)
echo "  onset-card@$ON"
if [ -z "$ON" ]; then echo "NO-ONSET-CARD"; python3 -c "
import json
d=json.loads(json.loads(open('$P/m1.json').read().strip()))
print(' '.join(e['t'][:20] for e in d[:60]))"; exit 2; fi
clickxy $ON >/dev/null; sleep 1.2
dump m2; shot 12-mapplay

echo "[3] select Sandbox + Play"
SB=$(btn 'Sandbox|沙盒' m2)
echo "  sandbox@$SB"
[ -n "$SB" ] && clickxy $SB >/dev/null; sleep 0.6
PB=$(python3 - $P/m2.json <<'EOF'
import json,sys,re
raw=open(sys.argv[1]).read().strip()
d=json.loads(json.loads(raw))
for e in d:
    if re.search('^(Play|开始游戏)$', e['t']): print(e['x'], e['y']); break
EOF
)
echo "  play@$PB"
[ -n "$PB" ] && clickxy $PB >/dev/null
for i in $(seq 1 16); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"PLAY"' ] && { shot 12-fail-onset; echo "ONSET-FAIL"; exit 3; }
sleep 3
probe '(() => { const g=window.__game; g.state.rules.infiniteResources=true; return "sandbox-ok"; })()'
shot 13-onset-ingame

echo "[4] A2-#11/#29: item-source + duct rows + duct-router (setBlock)"
A2BUILD=$(probe '(() => { const g=window.__game;
  const c=g.content, w=g.world, team=g.state.rules.defaultTeam;
  const t=team.core(); if(!t) return "NO-CORE";
  const cx=Math.round(t.x/8), cy=Math.round(t.y/8);
  const src=c.getByName(1, "item-source"); const duct=c.getByName(1, "duct");
  const router=c.getByName(1, "duct-router");
  if(!src||!duct) return "NO-BLOCK";
  let spot=null;
  const clearArea=(x,y,W,H)=>{ for(let dx=0;dx<W;dx++)for(let dy=0;dy<H;dy++){const tl=w.tile(x+dx,y+dy);
    if(!tl) return false; const bl=tl.block(); if(!bl||bl.name!=="air") return false; if(tl.solid()) return false;} return true; };
  for(let rad=3;rad<18&&!spot;rad++){ for(let dx=-rad;dx<=rad&&!spot;dx++)for(let dy=-rad;dy<=rad&&!spot;dy++){
    const x=cx+dx,y=cy+dy; if(clearArea(x,y,7,5)) spot=[x,y]; } }
  if(!spot) return "NO-SPOT";
  const [bx,by]=spot;
  // item-source at (bx,by); duct row directly adjacent (south) starting under it
  w.tile(bx,by).setBlock(src, team, 0);
  for(let i=0;i<=4;i++) w.tile(bx+i, by+1).setBlock(duct, team, 0);
  // duct-router at the east end of the row (bx+5, by+1) — #11: first duct next to router blend
  if(router) w.tile(bx+5, by+1).setBlock(router, team, 0);
  // parallel row two tiles south (no adjacency — pure straight ducts)
  for(let i=0;i<=4;i++) w.tile(bx+i, by+3).setBlock(duct, team, 0);
  // configure item-source with copper (#29 state 2: configured)
  let cfg="no-api";
  try { const bd=w.tile(bx,by).build; const copper=c.getByName(0, "copper");
    if(bd && copper){ if(typeof bd.configure==="function"){ bd.configure(copper); cfg="configure()"; }
      else if("config" in bd){ bd.config=copper; cfg="config="; } } } catch(e){ cfg="err:"+e.message; }
  return JSON.stringify({src:[bx,by], rowA:[bx,by+1], router:[bx+5,by+1], rowB:[bx,by+3], cfg:cfg}); })()')
echo "  a2build=$A2BUILD"
sleep 2.5

echo "[5] camera -> center on the duct area + screenshots"
CTR=$(probe '(() => { const g=window.__game; const w=g.world;
  let f=null;
  for(let x=0;x<w.width&&!f;x++)for(let y=0;y<w.height&&!f;y++){const t=w.tile(x,y); if(t){const b=t.block();
    if(b&&b.name==="item-source"){f={x:t.x,y:t.y};}}}
  if(!f) return "NO-SRC";
  g.control.panCamera((f.x+1)*8, (f.y+1)*8);
  return JSON.stringify({src:f}); })()')
echo "  center=$CTR"
sleep 1.5
shot 14-duct-itemsource
# zoom in for detail
probe '(() => { const g=window.__game; const r=g.renderer;
  r.targetscale = 2.2; return "zoom"; })()' >/dev/null
sleep 1.2
shot 15-duct-itemsource-zoom

echo "[6] A5-#14/#31/#12: ghost previews"
# duct-router ghost
probe '(() => { const g=window.__game; const bf=g.content.getByName(1, "duct-router");
  if(!bf) return "NO-BLOCK"; g.control.pickBlock(bf); return "picked"; })()'
$A mouse move 640 360 >/dev/null 2>&1; sleep 1.0; shot 16-ghost-duct-router
# duct ghost (#31: connection blend handling in preview)
probe '(() => { const g=window.__game; const bf=g.content.getByName(1, "duct");
  g.control.pickBlock(bf); return "picked"; })()'
$A mouse move 600 380 >/dev/null 2>&1; sleep 0.8; shot 17-ghost-duct
# #12 drag line preview: mouse down on a tile, drag across, screenshot mid-drag
$A mouse move 560 400 >/dev/null 2>&1; sleep 0.3
$A mouse down left >/dev/null 2>&1; sleep 0.2
$A mouse move 700 400 >/dev/null 2>&1; sleep 0.5; shot 18-drag-preview-mid
$A mouse move 760 430 >/dev/null 2>&1; sleep 0.5; shot 18-drag-preview-mid2
$A mouse up left >/dev/null 2>&1; sleep 0.8; shot 19-drag-placed
# cancel placement mode
probe '(() => { window.__game.control.cancelPlace(); return "cancel"; })()'

echo "[7] C1-#27: random map generation (filters-extra path) via custom dialog"
probe '(() => { window.__game.UI.custom.show(); return "shown"; })()'
sleep 1.0
dumpq m3
RND=$(python3 - $P/m3.json <<'EOF'
import json,sys,re
raw=open(sys.argv[1]).read().strip()
d=json.loads(json.loads(raw))
# random map = icon button next to search (no text) — find via ImageButton near search field; fallback: none
print("NOLABEL")
EOF
)
# random map button has no label; use scene probe for ImageButton coords near the search row
RND2=$(probe '(() => { const g=window.__game; let out=[];
  const walk=(el)=>{ let vis=true,p=el; while(p){ if(p.visible===false){vis=false;break;} p=p.parent; }
    if(vis && el.constructor && el.constructor.name==="ImageButton"){
      const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});
      if(c.y<200 && c.x>400) out.push(Math.round(c.x)+","+Math.round(c.y)); }
    (el.children||[]).forEach(walk); };
  walk(g.scene.root); return out.slice(0,6).join(" "); })()')
echo "  imgbuttons=$RND2"
shot 20-custom-for-random
# The random-map button is the first ImageButton right of the search field — probe click at first candidate
FIRST=$(echo "$RND2" | awk '{print $1}' | cut -d, -f1); FY=$(echo "$RND2" | awk '{print $1}' | cut -d, -f2)
if [ -n "$FIRST" ] && [ "$FIRST" != "" ]; then
  echo "  random-map-btn@$FIRST,$FY"
  probeClick $FIRST $FY
  for i in $(seq 1 16); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
  echo "  gen-state=$S"
  sleep 3; shot 21-random-map
fi
echo DONE-S3
