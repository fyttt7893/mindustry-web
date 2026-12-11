#!/bin/bash
# W20R-R3c S24: #24 campaign GZ capture -> north sector unlock
source /home/z/my-project/agent-ctx/tmp-w20r3c/lib.sh W20R-R3c

CAMPAIGN_KEYS='(() => { const out={}; const ls=window.localStorage;
  for(let i=0;i<ls.length;i++){ const k=ls.key(i); if(/sector-(captured|base)-serpulo|^research-/.test(k)) out[k]=ls.getItem(k)===null?null:String(ls.getItem(k)).slice(0,40); }
  return JSON.stringify(out); })()'

# probe GZ (id 15) neighbors in the campaign planet dialog
NEIGH='(() => { const g=window.__game; const dlg=g.UI.campaign; const p=dlg&&dlg.planet; if(!p) return JSON.stringify({err:"no-planet", dlgShown: !!(dlg&&dlg.isShown&&dlg.isShown())});
  const gz=p.sectors[15]; if(!gz) return JSON.stringify({err:"no-gz"});
  const out={gzPreset: gz.preset? gz.preset.name : null, gzHasBase: gz.hasBase(), gzUnlocked: gz.unlocked(), gzCanSelect: dlg.canSelect(gz), neighbors: []};
  for(const nt of gz.tile.tiles){ const s=p.sectors[nt.id]; if(!s) continue;
    out.neighbors.push({id: s.id, x: Math.round(s.tile.v.x*100)/100, y: Math.round(s.tile.v.y*100)/100, z: Math.round(s.tile.v.z*100)/100,
      preset: s.preset? s.preset.name : null, hasBase: s.hasBase(), unlocked: s.unlocked(), canSelect: dlg.canSelect(s)}); }
  return JSON.stringify(out); })()'

INGAME='(() => { const g=window.__game; const st=g.state; return JSON.stringify({playing:st.isPlaying, sector:st.rules.sector, campaign:st.isCampaign,
  wave:st.wave, winWave:st.rules.winWave, waves:st.rules.waves, enemies:st.enemies, gameOver:st.gameOver}); })()'

CAPTURED='(() => window.localStorage.getItem("sector-captured-serpulo-15"))()'

$A set viewport 800 450 >/dev/null 2>&1
$A open "http://localhost:3000/" >/dev/null 2>&1
S=$(waitmenu 60); echo "state=$S"
[ "$S" != "MENU" ] && { echo "ABORT-no-menu"; exit 1; }

echo "=== 0. campaign state before ==="
echo "keys-before=$(pval "$CAMPAIGN_KEYS")"
# reset any stale capture from earlier agents (test setup) for a clean BEFORE state
$A eval "(() => { const ls=window.localStorage; let n=0; for(let i=0;i<ls.length;i++){ const k=ls.key(i); if(/sector-(captured|base)-serpulo/.test(k)){ ls.removeItem(k); n++; i--; } } return JSON.stringify({removed:n}); })()" 2>/dev/null | rg '.' | tail -1
$A reload >/dev/null 2>&1
S=$(waitmenu 75); echo "state-after-reset=$S"
[ "$S" != "MENU" ] && { echo "ABORT-no-menu-after-reset"; exit 1; }

echo "=== 1. Play -> Campaign -> planet dialog (BEFORE) ==="
btn "Play"; sleep 1.5
btn "Campaign"; sleep 2.5
# possible solar-system planet select -> Serpulo
btn "Serpulo"; sleep 2
shot 24-00-planet-before
echo "neigh-before=$(pval "$NEIGH")"

echo "=== 2. select GZ + Launch ==="
GZC=$(pval '(() => { const g=window.__game; const dlg=g.UI.campaign; const p=dlg&&dlg.planet; if(!p||!p.sectors[15]) return "";
  const c=p.sectors[15].tile.corners[0]; return JSON.stringify({id:15}); })()')
echo "gz=$GZC"
# click GZ sector on the 3D planet: center screen area; use dialog API to focus sector then click Launch
$A eval "(() => { const g=window.__game; const dlg=g.UI.campaign; if(dlg&&dlg.planet&&dlg.planet.sectors[15]&&dlg.selected){ try{ dlg.selected = dlg.planet.sectors[15]; }catch(e){} } return 1; })()" >/dev/null 2>&1
probe | head -20
shot 24-01-gz-selected
L=$(btn "Launch")
echo "launch=$L"; sleep 3
S=none; for i in $(seq 1 40); do sleep 2; S=$(state); [ "$S" = "PLAY" ] && break; done
echo "state-after-launch=$S"
[ "$S" != "PLAY" ] && { shot 24-02-launch-fail; echo "launch-failed"; probe | head -20; exit 1; }
for i in $(seq 1 20); do sleep 1.5; U=$(pval '(() => { const g=window.__game; const u=g.control.playerUnit(); return u&&!g.control.input.locked()?"READY":"w"; })()'); [ "$U" = '"READY"' ] && break; done
echo "unit=$U"
echo "ingame=$(pval "$INGAME")"
shot 24-03-gz-ingame

echo "=== 3. fast-forward to winWave -> genuine checkGameState capture ==="
$A eval "(() => { const g=window.__game; const st=g.state;
  st.wave = Math.max(st.wave, st.rules.winWave||10);
  return JSON.stringify({wave:st.wave, winWave:st.rules.winWave}); })()" 2>/dev/null | rg '.' | tail -1
sleep 4
echo "ingame-after=$(pval "$INGAME")"
echo "captured-ls=$(pval "$CAPTURED")"
shot 24-04-captured
sleep 2

echo "=== 4. exit to menu (Esc -> Exit) ==="
$A eval "(() => { const c=document.querySelector('canvas')||document.body;
  const ku=new KeyboardEvent('keyup',{bubbles:true,cancelable:true,key:'Escape',code:'Escape',keyCode:27,which:27});
  c.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Escape',code:'Escape',keyCode:27,which:27}));
  setTimeout(()=>c.dispatchEvent(ku),80); return 1; })()" >/dev/null 2>&1
sleep 1.5
probe | head -20
shot 24-05-paused-menu
E=$(btn "Exit")
echo "exit=$E"; sleep 2
# maybe confirm dialog
probe | head -10
C=$(btn "Continue"); echo "cont=$C"; sleep 2
S=none; for i in $(seq 1 30); do sleep 2; S=$(state); [ "$S" = "MENU" ] && break; done
echo "state-after-exit=$S"
shot 24-06-back-to-menu

echo "=== 5. Campaign again (AFTER) ==="
btn "Play"; sleep 1.5
btn "Campaign"; sleep 2.5
btn "Serpulo"; sleep 2
shot 24-07-planet-after
echo "neigh-after=$(pval "$NEIGH")"
echo "keys-after=$(pval "$CAMPAIGN_KEYS")"
echo DONE-S24C
