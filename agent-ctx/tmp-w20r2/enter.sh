#!/bin/bash
# enter GZ campaign from the main menu. Requires lib.sh+probes.sh sourced. $1 = tag for shots
enter_gz() {
  local TAG=${1:-ent}
  local S
  S=$(state); echo "  [enter_gz:$TAG] start state=$S"
  if [ "$S" != "MENU" ] && [ "$S" != "PLAY" ]; then
    $A open http://localhost:3000/ >/dev/null 2>&1
    for i in $(seq 1 20); do sleep 2; S=$(state); [ "$S" = "MENU" ] && break; done
  fi
  [ "$S" = "PLAY" ] && { echo "  [enter_gz:$TAG] already PLAY"; return 0; }
  [ "$S" != "MENU" ] && { echo "  [enter_gz:$TAG] BOOT-FAIL"; return 2; }
  # Play -> Campaign
  btn 'Play' >/dev/null; sleep 1.2
  shot "$TAG-01-playmenu"
  btn 'Campaign' >/dev/null; sleep 1.6
  shot "$TAG-02-campaign"
  # first-time: planet start dialog (Serpulo + OK)
  local SE
  SE=$(pval '(() => { const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^(TextButton|ImageButton|Label)$/.test(el.constructor?.name||"")){const t=String(el.getText?.()??el.text??"").trim();if(t)out.push(t);} (el.children||[]).forEach(walk);};walk(window.__game.scene.root);return out.join("|"); })()')
  echo "  [enter_gz:$TAG] visible: $SE"
  if echo "$SE" | rg -q "Serpulo"; then
    if echo "$SE" | rg -q "Select Starting|选择起始"; then
      btn 'Serpulo' >/dev/null; sleep 0.6
      btn 'OK' >/dev/null || btn '确定' >/dev/null; sleep 1.8
      shot "$TAG-03-planet"
    fi
  fi
  # try real Launch/Go click, else programmatic
  local S2=none OUT=""
  for LBL in Launch Go Resume; do
    OUT=$(btn "$LBL")
    echo "  [enter_gz:$TAG] btn $LBL -> $OUT"
    if echo "$OUT" | rg -q "^clicked"; then
      for i in $(seq 1 12); do sleep 1.5; S2=$(state); [ "$S2" = "PLAY" ] && break; done
      [ "$S2" = "PLAY" ] && break
    fi
  done
  if [ "$S2" != "PLAY" ] && ! echo "$OUT" | rg -q "^clicked"; then
    echo "  [enter_gz:$TAG] no Launch/Go btn visible"
  fi
  if [ "$S2" != "PLAY" ]; then
    echo "  [enter_gz:$TAG] fallback programmatic selectSector(GZ)+playSelected"
    pval '(() => { const g=window.__game; const d=g.UI.campaign;
      if(!d || !d.planet) return "NO-DIALOG";
      const gz=d.planet.sectors.find(s=>s.preset && s.preset.name==="groundZero");
      if(!gz) return "NO-GZ";
      d.selectSector(gz); d.playSelected(); return "LAUNCHING"; })()' >/dev/null
    for i in $(seq 1 16); do sleep 1.5; S2=$(state); [ "$S2" = "PLAY" ] && break; done
  fi
  echo "  [enter_gz:$TAG] end state=$S2"
  [ "$S2" = "PLAY" ] || return 3
  sleep 2
  return 0
}
