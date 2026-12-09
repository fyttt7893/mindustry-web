#!/bin/bash
# W13-D1 text-fidelity evidence capture — session w13d1 @ 1280x577
# Surfaces: menu/version, settings (main rows + graphics sliders + game checks),
# GZ in-game FPS/Mem + tutorial objective banner, tech tree text.
# Fresh first-run (localStorage.clear). Simple one-shot evals only.
cd /home/z/my-project
A="timeout 90 agent-browser --session w13d1"
LOG=agent-ctx/W13-D1-browser-log.txt
P=agent-ctx
UID=agent-ctx/W12-D1b-uidump.js
ts() { date +%H:%M:%S; }
log() { echo "[$(ts)] $*" | tee -a $LOG; }
click() { $A mouse move $1 $2 >/dev/null 2>&1; sleep 0.15; $A mouse down left >/dev/null 2>&1; $A mouse up left >/dev/null 2>&1; }
uidump() { timeout 60 agent-browser --session w13d1 eval "$(cat $UID)" > $P/W13-D1-uidump-tmp.json 2>/dev/null; }
btn() { # btn <name-regex> -> prints "x y" center of first TextButton whose text matches
python3 -c "
import json,re,sys
d=json.loads(json.loads(open('$P/W13-D1-uidump-tmp.json').read()))
for e in d:
    if e['cls']=='TextButton' and re.search(r'''$1''', e['t']): print(e['x'], e['y']); break
else: print('None None')"
}

# ---------- phase 0: fresh boot ----------
$A set viewport 1280 577 >/dev/null 2>&1
log "PHASE0 viewport 1280x577 set"
$A open http://localhost:3000 >/dev/null 2>&1
r=""
for i in $(seq 1 30); do sleep 3; r=$($A eval "typeof window.__game" 2>/dev/null | tr -d '"'); [ "$r" = "object" ] && break; done
log "PHASE0 boot1=$r"
$A eval "localStorage.clear()" >/dev/null 2>&1
log "PHASE0 localStorage cleared (fresh first-run)"
$A open http://localhost:3000 >/dev/null 2>&1
r=""
for i in $(seq 1 30); do sleep 3; r=$($A eval "typeof window.__game" 2>/dev/null | tr -d '"'); [ "$r" = "object" ] && break; done
log "PHASE0 boot2=$r"
[ "$r" = "object" ] || { log "PHASE0 BOOT FAILED"; exit 1; }
sleep 8

# ---------- phase 1: menu + version + fps on ----------
$A screenshot $P/W13-D1-01-menu.png >/dev/null 2>&1
log "PHASE1 01-menu captured"
FPS=$($A eval "(()=>{try{__game.Core.settings.put('fps',true);return 'fps='+__game.Core.settings.getBool('fps')}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "PHASE1 fps setting: $FPS"
uidump; cp $P/W13-D1-uidump-tmp.json $P/W13-D1-uidump-menu.json
python3 -c "
import json
d=json.loads(json.loads(open('$P/W13-D1-uidump-menu.json').read()))
print('MENU-LABELS:', ' | '.join(e['t']+'@'+str(e['x])+','+str(e['y']) for e in d if e['cls']=='TextButton'))" | tee -a $LOG

# ---------- phase 2: settings (main rows → graphics sliders → game checks) ----------
click 243 394; sleep 1.8
$A screenshot $P/W13-D1-02-settings.png >/dev/null 2>&1
log "PHASE2 02-settings captured"
uidump; cp $P/W13-D1-uidump-tmp.json $P/W13-D1-uidump-settings.json
python3 -c "
import json
d=json.loads(json.loads(open('$P/W13-D1-uidump-settings.json').read()))
print('SETTINGS-LABELS:', ' | '.join(e['t']+'@'+str(e['x])+','+str(e['y']) for e in d if e['cls']=='TextButton'))" | tee -a $LOG
GXY=$(btn '^Graphics$')
log "PHASE2 Graphics button at: $GXY"
set -- $GXY
if [ "$1" != "None" ]; then click $1 $2; sleep 1.6; fi
$A screenshot $P/W13-D1-03-settings-graphics.png >/dev/null 2>&1
log "PHASE2 03-settings-graphics captured"
uidump; cp $P/W13-D1-uidump-tmp.json $P/W13-D1-uidump-graphics.json
python3 -c "
import json
d=json.loads(json.loads(open('$P/W13-D1-uidump-graphics.json').read()))
print('GFX-LABELS:', ' | '.join(repr(e['t'])[:30]+'@'+str(e['x])+','+str(e['y']) for e in d[:30]))" | tee -a $LOG
# back → Game tab (check rows)
BXY=$(btn '^Back$')
log "PHASE2 Back button at: $BXY"
set -- $BXY
if [ "$1" != "None" ]; then click $1 $2; sleep 1.4; fi
GXY=$(btn '^Game$')
log "PHASE2 Game button at: $GXY"
set -- $GXY
if [ "$1" != "None" ]; then click $1 $2; sleep 1.6; fi
$A screenshot $P/W13-D1-04-settings-game.png >/dev/null 2>&1
log "PHASE2 04-settings-game captured"
uidump; cp $P/W13-D1-uidump-tmp.json $P/W13-D1-uidump-game.json
$A press Escape >/dev/null 2>&1; sleep 1.2
$A press Escape >/dev/null 2>&1; sleep 1.2
$A screenshot $P/W13-D1-04b-after-settings.png >/dev/null 2>&1

# ---------- phase 3: GZ launch (fresh first-run campaign) ----------
click 243 114; sleep 1.6
click 473 114; sleep 2.2
uidump; cp $P/W13-D1-uidump-tmp.json $P/W13-D1-uidump-play.json
if grep -q "Select Starting Campaign" $P/W13-D1-uidump-play.json; then
  log "PHASE3 first-run 'Select Starting Campaign' dialog present"
  OKXY=$(btn '^(OK|Ok|ok)$')
  log "PHASE3 first-run OK button at: $OKXY"
  click 480 300; sleep 1   # serpulo card (approx center-left card)
  set -- $OKXY
  if [ "$1" != "None" ]; then click $1 $2; else click 640 537; fi
  sleep 2.5
else
  log "PHASE3 no first-run dialog (unexpected after clear) — continuing"
fi
SEL=$($A eval "(()=>{try{const c=__game.UI.campaign;const s=c.planet.getStartSector();c.selectSector(s);return 'selected preset='+String(s.preset&&s.preset.name)+' id='+s.id}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "PHASE3 sector select: $SEL"
$A screenshot $P/W13-D1-05-planet-gz-selected.png >/dev/null 2>&1
LP=$($A eval "(()=>{try{__game.UI.campaign.playSelected();return 'launched'}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "PHASE3 playSelected: $LP"
ING=0
for i in $(seq 1 40); do sleep 3; r=$($A eval "window.__game&&window.__game.state.isGame" 2>/dev/null); [ "$r" = "true" ] && ING=1 && break; done
log "PHASE3 IN_GAME=$ING after ~$((i*3))s"
[ "$ING" = "1" ] || { log "PHASE3 LAUNCH FAILED — dumping ui + console"; uidump; timeout 60 agent-browser --session w13d1 console > $P/W13-D1-console-early.txt 2>&1; exit 1; }
sleep 10
$A screenshot $P/W13-D1-06-gz-ingame-early.png >/dev/null 2>&1
sleep 6
$A screenshot $P/W13-D1-07-gz-ingame.png >/dev/null 2>&1
log "PHASE3 06/07 GZ in-game captured (t+10s / t+16s)"
D=$($A eval "(()=>{try{const s=__game.state;const u=__game.control.input.playerUnit();return 'wave='+s.wave+' timer='+s.rules.waveTimer+' cam='+Math.round(__game.renderer.camera.position.x)+','+Math.round(__game.renderer.camera.position.y)+' player='+(u&&!u.dead?'alive':'DEAD')}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "PHASE3 state: $D"
uidump; cp $P/W13-D1-uidump-tmp.json $P/W13-D1-uidump-gz.json
python3 -c "
import json
d=json.loads(json.loads(open('$P/W13-D1-uidump-gz.json').read()))
hits=[e for e in d if any(k in e['t'] for k in ['Obtain','Build','Wave','Waiting','FPS','Mem','Mine','copper'])]
print('GZ-LABELS:', ' | '.join(repr(e['t'])[:60]+'@'+str(e['x])+','+str(e['y']) for e in hits[:12]) or 'NONE')" | tee -a $LOG

# ---------- phase 4: tech tree (research dialog) ----------
$A press j >/dev/null 2>&1; sleep 2
RES=$($A eval "(()=>{try{return 'research shown='+String(__game.UI.research.isShown())}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "PHASE4 research: $RES"
$A screenshot $P/W13-D1-08-techtree.png >/dev/null 2>&1
log "PHASE4 08-techtree captured"
uidump; cp $P/W13-D1-uidump-tmp.json $P/W13-D1-uidump-techtree.json
python3 -c "
import json
d=json.loads(json.loads(open('$P/W13-D1-uidump-techtree.json').read()))
hits=[e for e in d if any(k in e['t'] for k in ['Research','Locked','Unlock','Tree','database','Copper','Drill','Conveyor'])]
print('TT-LABELS:', ' | '.join(repr(e['t'])[:44]+'@'+str(e['x])+','+str(e['y']) for e in hits[:14]) or 'NONE')" | tee -a $LOG
# click first node with a known name (Mechanical Drill / Conveyor / Duo)
NXY=$(python3 -c "
import json
d=json.loads(json.loads(open('$P/W13-D1-uidump-techtree.json').read()))
c=[e for e in d if e['cls']=='TextButton' and any(k in e['t'] for k in ['Mechanical','Conveyor','Duo','Drill'])]
print(f\"{c[0]['x']} {c[0]['y']}\" if c else 'None None')")
log "PHASE4 node at: $NXY"
set -- $NXY
if [ "$1" != "None" ]; then click $1 $2; sleep 1.6; fi
$A screenshot $P/W13-D1-09-techtree-node.png >/dev/null 2>&1
log "PHASE4 09-techtree-node captured"
uidump; cp $P/W13-D1-uidump-tmp.json $P/W13-D1-uidump-ttnode.json
$A press Escape >/dev/null 2>&1; sleep 1
$A press Escape >/dev/null 2>&1; sleep 1

# ---------- phase 5: console + quit ----------
timeout 60 agent-browser --session w13d1 console > $P/W13-D1-console.txt 2>&1
log "PHASE5 console dumped"
timeout 30 agent-browser --session w13d1 quit >/dev/null 2>&1
log "PHASE5 BROWSER QUIT — run complete"
