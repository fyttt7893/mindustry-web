#!/bin/bash
# W12-D6 GZ tutorial E2E — main run: boot→launch→first frame→mining→research→cutscene→wave1
# (tail run = STAGE=tail: allowWaves endgame; both quit the browser only in :quit or end of tail)
cd /home/z/my-project
A="timeout 90 agent-browser"
LOG=agent-ctx/W12-D6-log.txt
P=agent-ctx
JS=agent-ctx/W12-D6-js
STAGE="${1:-main}"
ts() { date +%H:%M:%S; }
log() { echo "[$(ts)] $*" | tee -a $LOG; }
click() { $A mouse move $1 $2 >/dev/null 2>&1; sleep 0.15; $A mouse down left >/dev/null 2>&1; $A mouse up left >/dev/null 2>&1; }
labelgrep() {
python3 -c "
import json
d=json.loads(json.loads(open('$P/W12-D6-uidump-tmp.json').read()))
hits=[]
for e in d:
    t=e['t']
    if any(k in t for k in ['Obtain','Build','Move into','Destroy','Supply','approaching','Wave','Waiting','drop zone','wave starts','Get ready','Research','Expand','Set up']):
        hits.append((t[:90],e['x'],e['y']))
print('\n'.join('LABEL: '+repr(h[0])+' @'+str(h[1])+','+str(h[2]) for h in hits) or 'LABEL: NONE')"
}
uidump() { timeout 60 agent-browser eval "$(cat agent-ctx/W12-D1b-uidump.js)" > $P/W12-D6-uidump-tmp.json 2>/dev/null; }

if [ "$STAGE" = "main" ]; then
# ============================ MAIN RUN ============================
# ---------- preflight: coordinate with D1e — wait for a chrome-free moment ----------
log "PREFLIGHT quitting any stale default-session chrome, then waiting for a chrome-free window"
timeout 30 agent-browser quit >/dev/null 2>&1 || true
sleep 3
for i in $(seq 1 40); do
  NC=$(pgrep -af "chrome.*user-data-dir" 2>/dev/null | grep -oP "user-data-dir=/tmp/agent-browser-chrome-\K[a-f0-9-]+" | sort -u | wc -l)
  if [ "$NC" = "0" ]; then log "PREFLIGHT chrome-free after $((i*20))s — go"; break; fi
  if [ $((i % 3)) = 0 ]; then log "PREFLIGHT $((i*20))s: $NC browser instance(s) still up (D1e?)"; fi
  sleep 20
done
MEM=$(free -m | awk '/^Mem:/{print $7}')
log "PREFLIGHT mem-available=${MEM}MB"

# ---------- phase 0: fresh first-run boot ----------
$A set viewport 1280 720 >/dev/null 2>&1
log "PHASE0 viewport set"
$A open http://localhost:3000 >/dev/null 2>&1
for i in $(seq 1 20); do sleep 3; r=$($A eval "typeof window.__game" 2>/dev/null | tr -d '"'); [ "$r" = "object" ] && break; done
log "PHASE0 boot1=$r"
$A eval "localStorage.clear()" >/dev/null 2>&1
log "PHASE0 localStorage cleared (fresh first-run)"
$A open http://localhost:3000 >/dev/null 2>&1
for i in $(seq 1 20); do sleep 3; r=$($A eval "typeof window.__game" 2>/dev/null | tr -d '"'); [ "$r" = "object" ] && break; done
log "PHASE0 boot2=$r"
if [ "$r" != "object" ]; then log "PHASE0 BOOT FAILED"; exit 1; fi
sleep 7

# ---------- phase 1: menu → campaign → first-run → planet → launch ----------
$A mouse move 243 185 >/dev/null 2>&1; sleep 0.5
$A mouse down left >/dev/null 2>&1; $A mouse up left >/dev/null 2>&1; sleep 1.6
$A mouse move 473 185 >/dev/null 2>&1; sleep 0.5
$A mouse down left >/dev/null 2>&1; $A mouse up left >/dev/null 2>&1; sleep 2.4
D=$(timeout 60 agent-browser eval "$(cat agent-ctx/W12-D1b-uidump.js)")
echo "$D" > $P/W12-D6-uidump-playmenu.json
if echo "$D" | grep -q "Select Starting Campaign"; then
  log "PHASE1 first-run 'Select Starting Campaign' dialog present"
  click 477 300; sleep 1
  click 640 680; sleep 2.5
  log "PHASE1 first-run dialog: serpulo card + confirm clicked"
else
  log "PHASE1 NO first-run dialog"
fi
SEL=$($A eval "(__g=>{const c=__g.UI.campaign; return c&&c.planet? c.planet.name+' sel='+(c.selected?c.selected.name():'NULL'):'no-dialog';})(window.__game)" 2>/dev/null)
log "PHASE1 planet dialog: $SEL"
if echo "$SEL" | grep -q "NULL"; then
  $A eval "(__g=>{__g.UI.campaign.selectSector(__g.UI.campaign.planet.getStartSector()); return 'selected '+__g.UI.campaign.selected.name();})(window.__game)" >/dev/null 2>&1
  sleep 1.2
  log "PHASE1 sector force-selected via getStartSector"
fi
$A screenshot $P/W12-D6-01-gz-selected.png >/dev/null 2>&1
D=$(timeout 60 agent-browser eval "$(cat agent-ctx/W12-D1b-uidump.js)")
echo "$D" > $P/W12-D6-uidump-planet.json
LX=$(echo "$D" | python3 -c "
import json,sys
d=json.loads(json.loads(sys.stdin.read()))
cands=[e for e in d if e['cls']=='TextButton' and e['t'].strip() in ('Launch','Resume','Go')]
if not cands: cands=[e for e in d if e['cls']=='TextButton' and 'launch' in e['t'].lower()]
print(f\"{cands[0]['x']} {cands[0]['y']}\" if cands else 'None None')")
log "PHASE1 launch button at: $LX"
set -- $LX
if [ "$1" != "None" ]; then click $1 $2; else
  $A eval "window.__game.UI.campaign.playSelected()" >/dev/null 2>&1
  log "PHASE1 fallback playSelected()"
fi
sleep 0.3
$A screenshot $P/W12-D6-02-loading.png >/dev/null 2>&1
sleep 2.2
$A screenshot $P/W12-D6-03-loading-late.png >/dev/null 2>&1
log "PHASE1 loading shots saved"
ING=0
for i in $(seq 1 30); do sleep 3; r=$($A eval "window.__game&&window.__game.state.isGame" 2>/dev/null); [ "$r" = "true" ] && ING=1 && break; done
log "PHASE1 IN_GAME=$ING after ~$((i*3))s"
if [ "$ING" != "1" ]; then log "PHASE1 LAUNCH FAILED"; exit 1; fi
$A screenshot $P/W12-D6-04-first-frame.png >/dev/null 2>&1
log "PHASE1 first-frame screenshot"

# ---------- phase 2: first-frame state + tutorial start (t+6s) ----------
D=$($A eval "$(cat $JS/dump.js)" 2>/dev/null); log "PHASE2 first-frame dump: $D"
sleep 6
$A screenshot $P/W12-D6-05-tutorial-start-6s.png >/dev/null 2>&1
D=$($A eval "$(cat $JS/cam.js)" 2>/dev/null); log "PHASE2 t+6s: $D"
uidump; cp $P/W12-D6-uidump-tmp.json $P/W12-D6-uidump-start.json
labelgrep | tee -a $LOG
python3 - <<'EOF'
from PIL import Image
img = Image.open('agent-ctx/W12-D6-05-tutorial-start-6s.png')
img.crop((0, 0, 400, 260)).resize((1200, 780), Image.NEAREST).save('agent-ctx/W12-D6-06-hud-topleft-3x.png')
print('crop ok')
EOF
D=$($A eval "$(cat $JS/dump.js)" 2>/dev/null); log "PHASE2 t+6s dump: $D"

# ---------- phase 3: NATURAL mining — objective 0 (Obtain 15 copper) ----------
ORE=$($A eval "$(cat $JS/ore.js)" 2>/dev/null)
log "PHASE3 ore scan: $ORE"
OKFLAG=$(echo "$ORE" | head -c 1)
if [ "$OKFLAG" = "{" ]; then
  read -r AX AY SX SY OX OY <<< $(echo "$ORE" | python3 -c "
import json,sys
d=json.loads(sys.stdin.read())
print(d['apprScreen'][0], d['apprScreen'][1], d['oreScreen'][0], d['oreScreen'][1], d['ore'][0], d['ore'][1])")
  log "PHASE3 approach=($AX,$AY) oreScreen=($SX,$SY) oreTile=($OX,$OY)"
  # step 1: click approach ground → unit walks
  click $AX $AY
  log "PHASE3 approach clicked; waiting for unit to arrive near ore"
  for i in $(seq 1 16); do
    sleep 1.5
    D=$($A eval "(__g=>{const u=__g.control.input.playerUnit(); const o=__g.world.tile($OX,$OY); return u&&!u.dead? Math.round(Math.hypot(u.x-o.worldx(),u.y-o.worldy())) : 'DEAD';})(window.__game)" 2>/dev/null)
    log "PHASE3 walk dist=$D"
    if [ "$D" = "DEAD" ]; then break; fi
    if [ "$D" -lt 60 ] 2>/dev/null; then break; fi
  done
  # step 2: re-scan (camera followed the unit) → fresh ore screen pos → click → mining begins
  ORE2=$($A eval "$(cat $JS/ore.js)" 2>/dev/null)
  read -r SX SY <<< $(echo "$ORE2" | python3 -c "
import json,sys
d=json.loads(sys.stdin.read())
print(d['oreScreen'][0], d['oreScreen'][1])" 2>/dev/null)
  log "PHASE3 fresh oreScreen=($SX,$SY)"
  click $SX $SY
  sleep 1.5
  D=$($A eval "$(cat $JS/cam.js)" 2>/dev/null); log "PHASE3 after ore click: $D"
  $A screenshot $P/W12-D6-07-ore-clicked.png >/dev/null 2>&1
  # step 3: poll mining until core copper >= 15
  PREV=-1
  for i in $(seq 1 40); do
    sleep 2.5
    C=$($A eval "(__g=>{const c=__g.world.build(129,55); const cu=__g.content.getByName(0,'copper'); const u=__g.control.input.playerUnit(); return (c?c.items.get(cu):-1)+' mt='+(u&&u.mineTile?u.mineTile.x+','+u.mineTile.y:'-');})(window.__game)" 2>/dev/null)
    log "PHASE3 mine poll[$i]: $C"
    CNT=$(echo "$C" | cut -d' ' -f1)
    if [ "$CNT" != "$PREV" ]; then
      if [ "$CNT" -ge 4 ] 2>/dev/null && [ ! -f $P/W12-D6-08-mining-progress.png ]; then
        $A screenshot $P/W12-D6-08-mining-progress.png >/dev/null 2>&1
        D=$($A eval "$(cat $JS/cam.js)" 2>/dev/null); log "PHASE3 mining shot: $D"
      fi
      PREV=$CNT
    fi
    if [ "$CNT" -ge 15 ] 2>/dev/null; then break; fi
  done
  sleep 2
  $A screenshot $P/W12-D6-09-obj0-done.png >/dev/null 2>&1
  uidump; cp $P/W12-D6-uidump-tmp.json $P/W12-D6-uidump-obj0.json
  labelgrep | tee -a $LOG
  python3 - <<'EOF'
from PIL import Image
img = Image.open('agent-ctx/W12-D6-09-obj0-done.png')
img.crop((0, 0, 400, 260)).resize((1200, 780), Image.NEAREST).save('agent-ctx/W12-D6-10-obj1-label-3x.png')
print('crop ok')
EOF
  D=$($A eval "$(cat $JS/dump.js)" 2>/dev/null); log "PHASE3 obj0-done dump: $D"
else
  log "PHASE3 ORE SCAN FAILED — skipping natural mining"
fi

# ---------- phase 4: wave-gate check (no waves while waveTimer=false) ----------
D=$($A eval "$(cat $JS/dump.js)" 2>/dev/null); log "PHASE4 wave-gate dump: $D"
$A screenshot $P/W12-D6-11-no-wave-pane.png >/dev/null 2>&1
python3 - <<'EOF'
from PIL import Image
img = Image.open('agent-ctx/W12-D6-11-no-wave-pane.png')
img.crop((0, 0, 400, 260)).resize((1200, 780), Image.NEAREST).save('agent-ctx/W12-D6-11b-no-wave-pane-3x.png')
print('crop ok')
EOF

# ---------- phase 5: BONUS — research dialog (J) ----------
$A press j >/dev/null 2>&1; sleep 1.6
RESOPEN=$($A eval "(__g=>{const d=__g.UI.research; return d?String(d.isShown()):'no-obj';})(window.__game)" 2>/dev/null)
log "PHASE5 research.isShown=$RESOPEN (after press j)"
if ! echo "$RESOPEN" | grep -qi "true"; then
  $A eval "window.dispatchEvent(new KeyboardEvent('keydown',{key:'j',code:'KeyJ',keyCode:74,which:74,bubbles:true})); window.dispatchEvent(new KeyboardEvent('keyup',{key:'j',code:'KeyJ',keyCode:74,which:74,bubbles:true})); 'synthetic-j'" >/dev/null 2>&1
  sleep 1.4
  RESOPEN=$($A eval "(__g=>{const d=__g.UI.research; return d?String(d.isShown()):'no-obj';})(window.__game)" 2>/dev/null)
  log "PHASE5 research.isShown=$RESOPEN (after synthetic j)"
fi
$A screenshot $P/W12-D6-12-research-dialog.png >/dev/null 2>&1
uidump; cp $P/W12-D6-uidump-tmp.json $P/W12-D6-uidump-research.json
python3 -c "
import json
d=json.loads(json.loads(open('$P/W12-D6-uidump-research.json').read()))
hits=[e for e in d if any(k in e['t'] for k in ['Research','Mechanical','Tech','tree','Locked','Unlock'])]
print('\n'.join('RES: '+repr(e['t'][:60])+' @'+str(e['x'])+','+str(e['y'])+' '+e['cls'] for e in hits[:20]) or 'RES: no matching texts')" | tee -a $LOG
# try clicking the mechanical-drill node if it is a scene element
DN=$(python3 -c "
import json
d=json.loads(json.loads(open('$P/W12-D6-uidump-research.json').read()))
c=[e for e in d if 'Mechanical Drill' in e['t']]
print(f\"{c[0]['x']} {c[0]['y']}\" if c else 'None None')")
log "PHASE5 drill node at: $DN"
set -- $DN
if [ "$1" != "None" ]; then
  click $1 $2; sleep 1.4
  $A screenshot $P/W12-D6-13-research-drill-node.png >/dev/null 2>&1
  uidump
  python3 -c "
import json
d=json.loads(json.loads(open('$P/W12-D6-uidump-tmp.json').read()))
c=[e for e in d if e['cls']=='TextButton' and 'Research' in e['t']]
print(f\"{c[0]['x']} {c[0]['y']}\" if c else 'None None')" > $P/W12-D6-drillbtn.txt
  set -- $(cat $P/W12-D6-drillbtn.txt)
  if [ "$1" != "None" ]; then
    click $1 $2; sleep 1.6
    $A screenshot $P/W12-D6-14-drill-researched.png >/dev/null 2>&1
    log "PHASE5 research button clicked at $(cat $P/W12-D6-drillbtn.txt)"
  fi
fi
$A press Escape >/dev/null 2>&1; sleep 1.2
# ensure no dialog remains and the game is unpaused before the cutscene phase
for i in 1 2 3 4; do
  ST=$($A eval "(__g=>String(__g.state.isPaused)+' research='+String(__g.UI.research?__g.UI.research.isShown():false)+' pause='+String(__g.UI.paused?__g.UI.paused.isShown():false))(window.__game)" 2>/dev/null)
  log "PHASE5 close-state[$i]: $ST"
  echo "$ST" | grep -q "^false research=false pause=false" && break
  $A press Escape >/dev/null 2>&1; sleep 1
done
log "PHASE5 research dialog closed, game unpaused"

# ---------- phase 6: FAST-FORWARD objectives 1..7 → CUTSCENE ----------
PRE=$($A eval "$(cat $JS/cam.js)" 2>/dev/null); log "PHASE6 pre-ff: $PRE"
D=$($A eval "$(cat $JS/ff.js)" 2>/dev/null); log "PHASE6 ff: $D"
# high-frequency sampling through the 11s pan + release
SF=$P/W12-D6-cutscene-samples.txt; : > $SF
for it in $(seq 1 16); do
  S=$($A eval "$(cat $JS/cam.js)" 2>/dev/null)
  echo "[t+$((it))] $S" >> $SF
  case $it in
    1) $A screenshot $P/W12-D6-15-cutscene-midglide.png >/dev/null 2>&1;;
    3) $A screenshot $P/W12-D6-16-cutscene-atspawn.png >/dev/null 2>&1;;
    4) # input-fight test: drag mid-pan + WASD press
       $A mouse move 700 360 >/dev/null 2>&1; $A mouse down left >/dev/null 2>&1
       $A mouse move 360 360 >/dev/null 2>&1; $A mouse up left >/dev/null 2>&1
       $A press d >/dev/null 2>&1
       echo "[t+4] INPUT-FIGHT TEST: drag(700→360,360)+key(d) applied" >> $SF;;
    6) $A screenshot $P/W12-D6-17-cutscene-late.png >/dev/null 2>&1; uidump; cp $P/W12-D6-uidump-tmp.json $P/W12-D6-uidump-cutscene.json;;
    9) $A screenshot $P/W12-D6-18-cutscene-end.png >/dev/null 2>&1;;
    12) $A screenshot $P/W12-D6-19-cutscene-release.png >/dev/null 2>&1;;
  esac
  sleep 0.7
done
cat $SF | tee -a $LOG
log "PHASE6 cutscene samples done"
labelgrep_now() {
python3 -c "
import json
d=json.loads(json.loads(open('$P/W12-D6-uidump-cutscene.json').read()))
for e in d:
    t=e['t']
    if any(k in t for k in ['drop zone','wave starts','Get ready','Obtain','Build','Destroy','approaching','Supply']):
        print('CUTSCENE-LABEL:', repr(t[:90]))"
}
labelgrep_now | tee -a $LOG

# ---------- phase 7: post-cutscene — wave 1 via P1, label obj10 ----------
sleep 4
D=$($A eval "$(cat $JS/cam.js)" 2>/dev/null); log "PHASE7 post-cutscene: $D"
$A screenshot $P/W12-D6-20-wave1-label.png >/dev/null 2>&1
uidump; cp $P/W12-D6-uidump-tmp.json $P/W12-D6-uidump-wave1.json
python3 -c "
import json
d=json.loads(json.loads(open('$P/W12-D6-uidump-wave1.json').read()))
for e in d:
    t=e['t']
    if any(k in t for k in ['Destroy','Obtain','Build','Supply','approaching','Wave','Waiting']):
        print('WAVE1-LABEL:', repr(t[:90]))" | tee -a $LOG
D=$($A eval "$(cat $JS/dump.js)" 2>/dev/null); log "PHASE7 dump: $D"
python3 - <<'EOF'
from PIL import Image
img = Image.open('agent-ctx/W12-D6-20-wave1-label.png')
img.crop((0, 0, 400, 260)).resize((1200, 780), Image.NEAREST).save('agent-ctx/W12-D6-20b-wave1-label-3x.png')
print('crop ok')
EOF
timeout 90 agent-browser console > $P/W12-D6-console-main.txt 2>&1
log "MAIN RUN COMPLETE — browser left open for tail run"

elif [ "$STAGE" = "tail" ]; then
# ============================ TAIL RUN (allowWaves endgame) ============================
D=$($A eval "$(cat $JS/cam.js)" 2>/dev/null); log "TAIL pre: $D"
D=$($A eval "$(cat $JS/ff2.js)" 2>/dev/null); log "TAIL ff2: $D"
sleep 4
$A screenshot $P/W12-D6-21-defend-timer-label.png >/dev/null 2>&1
uidump; cp $P/W12-D6-uidump-tmp.json $P/W12-D6-uidump-defend.json
python3 -c "
import json
d=json.loads(json.loads(open('$P/W12-D6-uidump-defend.json').read()))
for e in d:
    t=e['t']
    if any(k in t for k in ['approaching','Destroy','Supply','Wave']):
        print('DEFEND-LABEL:', repr(t[:90]))" | tee -a $LOG
log "TAIL waiting 62s for obj12 defend Timer (60s) + spawnWave→P1 wave 2"
for i in $(seq 1 12); do
  sleep 5
  S=$($A eval "$(cat $JS/cam.js)" 2>/dev/null)
  echo "[tail+$((i*5))s] $S" | tee -a $LOG
  if [ $i = 4 ]; then $A screenshot $P/W12-D6-22-defend-mid.png >/dev/null 2>&1; fi
done
D=$($A eval "$(cat $JS/ff3.js)" 2>/dev/null); log "TAIL ff3: $D"
sleep 12
D=$($A eval "$(cat $JS/cam.js)" 2>/dev/null); log "TAIL after obj14: $D"
$A screenshot $P/W12-D6-23-waves-enabled.png >/dev/null 2>&1
uidump; cp $P/W12-D6-uidump-tmp.json $P/W12-D6-uidump-final.json
python3 -c "
import json
d=json.loads(json.loads(open('$P/W12-D6-uidump-final.json').read()))
for e in d:
    t=e['t']
    if any(k in t for k in ['approaching','Destroy','Supply','Wave','Waiting','wave']):
        print('FINAL-LABEL:', repr(t[:90]))" | tee -a $LOG
sleep 4
D=$($A eval "$(cat $JS/dump.js)" 2>/dev/null); log "TAIL final dump: $D"
$A screenshot $P/W12-D6-24-waves-countdown.png >/dev/null 2>&1
python3 - <<'EOF'
from PIL import Image
img = Image.open('agent-ctx/W12-D6-24-waves-countdown.png')
img.crop((0, 0, 400, 260)).resize((1200, 780), Image.NEAREST).save('agent-ctx/W12-D6-24b-waves-countdown-3x.png')
print('crop ok')
EOF
timeout 90 agent-browser console > $P/W12-D6-console-tail.txt 2>&1
log "TAIL RUN COMPLETE"

elif [ "$STAGE" = "quit" ]; then
  timeout 90 agent-browser console > $P/W12-D6-console-final.txt 2>&1 || true
  timeout 30 agent-browser quit >/dev/null 2>&1 || true
  log "BROWSER QUIT"
fi
log "STAGE $STAGE script end"
