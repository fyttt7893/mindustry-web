#!/bin/bash
# W21-V2 Issue 5: campaign GZ re-entry unit-count consistency (A5 fix).
# Run after run-i4 (game may be PLAY custom or MENU). Lock must be held.
set -u
JSON=$R/W21-V2-i5-result.json
echo "{" > "$JSON.tmp"; JFIRST=1
jrec() { [ $JFIRST -eq 1 ] && JFIRST=0 || echo "," >> "$JSON.tmp"; printf '"%s": %s' "$1" "$2" >> "$JSON.tmp"; }
TS=8
CNT='(() => { const g=window.__game; const det={}; let tot=0;
  const list=(()=>{const byT=g.content.byType(15); if(byT&&byT.length)return byT; const T=Object.getPrototypeOf(g.state.rules.defaultTeam).constructor; return (T&&T.all)?T.all.filter(Boolean):[];})();
  for(const t of list){ const d=g.state.teams.get(t); if(d&&d.unitCount>0){det[t.name]=d.unitCount; tot+=d.unitCount;} }
  const sh=g.content.getByName(15,"sharded")||g.state.rules.defaultTeam; const d=g.state.teams.get(sh); // V3 fix: teams not in content registry
  const byType={}; if(d.unitsByType) for(let i=0;i<d.unitsByType.length;i++){ const l=d.unitsByType[i]; if(l&&l.length){ const ty=g.content.get(6,i); byType[ty?ty.name:i]=l.length; } }
  const pu=g.control.playerUnit();
  return JSON.stringify({total:tot,byTeam:det,shardedByType:byType,playerUnit:pu?pu.type.name:null,wave:g.state.wave,wavetime:Math.round(g.state.wavetime)}); })()'
cnt() { evc "$CNT"; }
# enter GZ from menu (adapted W20R2 enter.sh; uibtn = programmatic fireClick)
enter_gz() { local TAG=${1:-e} S S2 SE
  S=$(st); log "  [gz:$TAG] state=$S"
  if [ "$S" = '"PLAY"' ]; then log "  [gz:$TAG] already PLAY"; return 0; fi
  if [ "$S" != '"MENU"' ]; then
    $A open http://localhost:3000/ >/dev/null 2>&1
    for i in $(seq 1 20); do sleep 2; S=$(st); [ "$S" = '"MENU"' ] && break; done
  fi
  [ "$S" = '"MENU"' ] || { log "  [gz:$TAG] NO-MENU ($S)"; return 2; }
  log "  [gz:$TAG] Play: $(uibtn 'Play' hud)"; sleep 1.2
  log "  [gz:$TAG] Campaign: $(uibtn 'Campaign' hud)"; sleep 1.8
  SE=$(evc "(() => { const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}
    if(vis&&/^(TextButton|ImageButton|Label)$/.test(el.constructor?.name||'')){const t=String(el.getText?.()??el.text??'').trim();if(t)out.push(t);}
    (el.children||[]).forEach(walk);};walk(window.__game.scene.root);return out.join('|'); })()")
  log "  [gz:$TAG] visible: $(echo "$SE" | head -c 300)"
  if echo "$SE" | rg -q "Select Starting"; then
    uibtn 'Serpulo' >/dev/null; sleep 0.7; uibtn 'OK' >/dev/null; sleep 1.8
  fi
  S2=none
  for LBL in Launch Go Resume; do
    OUT=$(uibtn "$LBL" hud)
    if [ "${OUT#FIRED}" != "$OUT" ]; then
      log "  [gz:$TAG] $OUT"
      for i in $(seq 1 14); do sleep 1.5; S2=$(st); [ "$S2" = '"PLAY"' ] && break; done
      [ "$S2" = '"PLAY"' ] && break
    fi
  done
  if [ "$S2" != '"PLAY"' ]; then
    log "  [gz:$TAG] fallback selectSector(GZ)"
    ev "(() => { const g=window.__game; const d=g.UI.campaign;
      if(!d || !d.planet) return 'NO-DIALOG';
      const gz=d.planet.sectors.find(s=>s.preset && s.preset.name==='groundZero');
      if(!gz) return 'NO-GZ';
      d.selectSector(gz); d.playSelected(); return 'LAUNCHING'; })()" >/dev/null
    for i in $(seq 1 18); do sleep 1.5; S2=$(st); [ "$S2" = '"PLAY"' ] && break; done
  fi
  log "  [gz:$TAG] end=$S2"
  [ "$S2" = '"PLAY"' ] || return 3
  sleep 2.5; return 0
}
quit_save() { # Esc -> Save & Quit (or Quit) -> confirm -> MENU
  esc; sleep 1.2
  Q1=$(uibtn 'Save & Quit' dlg); log "  quit: $Q1"
  if [ "${Q1#FIRED}" = "$Q1" ]; then Q1=$(uibtn 'Quit' dlg); log "  quit2: $Q1"; fi
  sleep 1.2
  C1=$(uibtn 'OK' dlg); log "  confirm: $C1"
  if [ "${C1#FIRED}" = "$C1" ]; then uibtn 'Confirm' dlg >/dev/null; fi
  for i in $(seq 1 10); do sleep 1.5; S=$(st); [ "$S" = '"MENU"' ] && break; done
  log "  after quit: $S"
}

log "[B1] quit custom game -> MENU"
S=$(st)
if [ "$S" = '"PLAY"' ]; then quit_save; fi
S=$(st)
[ "$S" = '"MENU"' ] || { shot i5-00-notmenu; log "B1-FAIL ($S)"; }

log "[B2] clear sector save + banks"
ev "(() => { window.__idbdel={st:'pending'}; const r=indexedDB.open('mindustry-web');
  r.onsuccess=()=>{ try{ const db=r.result; const tx=db.transaction('files','readwrite');
    const st=tx.objectStore('files'); const req=st.getAllKeys();
    req.onsuccess=()=>{ let n=0; for(const k of req.result){ if(String(k).includes('sector-serpulo-170')){ st.delete(k); n++; } }
      window.__idbdel={st:'done',deleted:n}; };
  }catch(e){window.__idbdel={st:String(e)};} };
  r.onerror=()=>{window.__idbdel={st:'idb-open'};}; return 'started'; })()" >/dev/null
sleep 1
log "  idb: $(evc 'JSON.stringify(window.__idbdel)')"
ev "(() => { const g=window.__game; const s=g&&g.Core&&g.Core.settings; if(!s) return 'nosettings';
  ['sector-items-serpulo-170','sector-base-serpulo-170','sector-captured-serpulo-170'].forEach(k=>s.remove(k));
  return 'bank-cleared'; })()" >/dev/null
log "  banks cleared"
$A open "http://localhost:3000/?v2r=1" >/dev/null 2>&1
S=none; for i in $(seq 1 20); do sleep 2; S=$(st); [ "$S" = '"MENU"' ] && break; done
log "  reloaded: $S"

log "[B3] enter GZ #1 (fresh)"
enter_gz a || { shot i5-01-enterfail; log "B3-FAIL"; exit 3; }
N0=$(cnt); log "  N0: $N0"; jrec entry1_fresh "$N0"
CORE=$(evc "(() => { const g=window.__game,t=g.world.tiles;
  for(let y=0;y<t.height;y++)for(let x=0;x<t.width;x++){const bl=t.get(x,y)&&t.get(x,y).build;
    if(bl&&bl.block&&/core/.test(bl.block.name))return x+','+y;} return 'none'; })()")
CX=${CORE%,*}; CY=${CORE#*,}; log "  core: $CORE"
shot i5-01-initial

log "[B4] spawn 3 units"
SP=$(evc "(() => { const g=window.__game,C=g.content; const sh=C.getByName(15,'sharded')||g.state.rules.defaultTeam; // V3 fix
  const put=(n,tx,ty)=>{ const t=C.getByName(6,n); const u=t.spawn(sh,(tx+0.5)*$TS,(ty+0.5)*$TS); return {n,x:Math.round(u.x),y:Math.round(u.y)}; };
  return JSON.stringify([put('dagger',$CX+6,$CY+3),put('dagger',$CX+8,$CY+3),put('flare',$CX+7,$CY-4)]); })()")
log "  spawned: $SP"; jrec spawned "$SP"
N1=$(cnt); log "  N1: $N1"; jrec after_spawn "$N1"
shot i5-02-spawned

log "[B5] save & quit #1 -> re-enter #2"
quit_save
ev "(() => { window.__idbchk={st:'pending'}; const r=indexedDB.open('mindustry-web');
  r.onsuccess=()=>{ try{ const db=r.result; const tx=db.transaction('files','readonly');
    const req=tx.objectStore('files').getAllKeys();
    req.onsuccess=()=>{ window.__idbchk={st:'done',sectorKeys:req.result.map(String).filter(k=>k.includes('sector-serpulo-170'))}; };
  }catch(e){window.__idbchk={st:String(e)};} }; return 'started'; })()" >/dev/null
sleep 1
log "  idb sector keys: $(evc 'JSON.stringify(window.__idbchk)')"
enter_gz b || { shot i5-03-enterfail; log "B5-FAIL"; exit 4; }
N2=$(cnt); log "  N2: $N2"; jrec entry2_after_reenter "$N2"
shot i5-03-reenter

log "[B6] save & quit #2 -> re-enter #3 (double reproduction)"
quit_save
enter_gz c || { shot i5-04-enterfail; log "B6-FAIL"; exit 5; }
N3=$(cnt); log "  N3: $N3"; jrec entry3_after_reenter "$N3"
shot i5-04-reenter2

log "[B7] possession scenario: possess dagger -> save -> re-enter"
DAG=$(evc "(() => { const g=window.__game; const us=g.state.teams.get((g.content.getByName(15,'sharded')||g.state.rules.defaultTeam)).units;
  const u=us.find(u=>u.type.name==='dagger'); return u? Math.round(u.x)+','+Math.round(u.y) : 'none'; })()")
log "  dagger: $DAG"
if [ "$DAG" != "none" ]; then
  calib >/dev/null
  kctrl; sleep 0.3; wclick "${DAG%,*}" "${DAG#*,}"; kuctrl; sleep 1.4
  PUX=$(evc "(() => { const pu=window.__game.control.playerUnit(); return pu? pu.type.name : 'none'; })()")
  CNTX=$(cnt); log "  possessed: $PUX ; $CNTX"; jrec possess_scenario "{\"playerUnit\":\"$PUX\",\"counts\":$CNTX}"
  shot i5-05-possessed
  quit_save
  enter_gz d || { shot i5-06-enterfail; log "B7-FAIL"; exit 6; }
  N4=$(cnt); log "  N4: $N4"; jrec entry4_after_possess_reenter "$N4"
  shot i5-06-reenter-possessed
else
  log "  no dagger for possession scenario"; jrec possess_scenario '{"err":"no-dagger"}'
fi

echo "}" >> "$JSON.tmp"
python3 -c "
import json
raw=open('$JSON.tmp').read()
try:
    json.loads(raw); open('$JSON','w').write(raw); print('json-ok')
except Exception as e:
    open('$JSON','w').write(raw); print('JSON-WARN', e)
"
log "I5-DONE — $JSON"
