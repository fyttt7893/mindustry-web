#!/bin/bash
# W20R-R2c scenario a: enter GZ fresh, build blocks, give items, tp player, advance wave,
# Esc-quit (expect "Save & Quit"), verify IndexedDB sector save exists.
cd /home/z/my-project/agent-ctx/tmp-w20r2
source ./lib.sh W20R-R2c
source ./probes.sh
source ./enter.sh
echo "===== S1: launch -> build -> move -> wave -> Esc-quit -> IDB ====="
$A open http://localhost:3000/ >/dev/null 2>&1
for i in $(seq 1 20); do sleep 2; S=$(state); [ "$S" = "MENU" ] && break; done; echo "boot=$S"
[ "$S" != "MENU" ] && { shot s1-00-bootfail; echo "S1-BOOT-FAIL"; exit 2; }

# wipe any pre-existing GZ save + bank so scenario (a) is FRESH (idempotent rerun)
idbdel "saves/saves/sector-serpulo-170.msav"; idbdel "saves/saves/sector-serpulo-170-backup.msav"; sleep 0.4
bankclear
enter_gz s1 || { echo "S1-ENTER-FAIL"; exit 3; }
# wait out the landing cutscene (fresh entry fires Trigger.newGame -> launchanim)
for i in $(seq 1 12); do
  CS=$(pval '(() => { const g=window.__game; return (g.renderer && g.renderer.isCutscene && g.renderer.isCutscene()) ? "cutscene" : "ready"; })()')
  [ "$CS" = "ready" ] && break; sleep 1
done
echo "cutscene=$CS"
shot s1-04-ingame-fresh
echo "state1=$(pval "$GSTATE")"
echo "corepos1=$(pval "$COREPOS")"

# build 3 blocks near core (real placement path: pickBlock+placeAt)
placeblk 'conveyor' 4 0; placeblk 'conveyor' 4 1; placeblk 'mechanical-drill' -5 -5
sleep 1
echo "readblocks: $(readblk 4 0) / $(readblk 4 1) / $(readblk -5 -5)"
# give core some items (persist check)
givecore copper 123; givecore lead 45
echo "coreitems1=$(pval "$COREITEMS")"

# teleport player far from spawn (deterministic position check)
CORE=$(pval "$COREPOS"); CX=${CORE%,*}; CY=${CORE#*,}
TPX=$(( (CX+18)*8 )); TPY=$(( (CY-14)*8 ))
echo "tp: $(tpunit $TPX $TPY)"
sleep 0.5
echo "state2=$(pval "$GSTATE")"

# advance the wave: force wavetime near zero -> runWave -> wave=2
pval '(() => { window.__game.state.wavetime = 0.05; return "wavetime-forced"; })()' >/dev/null
sleep 4
ST3=$(pval "$GSTATE")
echo "state3=$ST3"
shot s1-05-before-quit
# persist the baseline for s2 comparison
echo "$ST3" > s1-state3.json
echo "blocks=$(readblk 4 0),$(readblk 4 1),$(readblk -5 -5)" > s1-blocks.txt
pval "$COREITEMS" > s1-items.txt
echo "$TPX $TPY" > s1-tp.txt

# Esc -> pause menu; probe quit button label
esc
sleep 1.2
shot s1-06-pausemenu
echo "--- pause menu buttons:"; pmprobe
QUITTXT=$(pval '(() => { const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^TextButton$/.test(el.constructor?.name||"")){const t=String(el.getText?.()??el.text??"").trim();if(/quit/i.test(t))out.push(t);} (el.children||[]).forEach(walk);};walk(window.__game.scene.root);return out.join("|"); })()')
echo "QUIT-LABEL='$QUITTXT'"
case "$QUITTXT" in *"Save & Quit"*) echo "QUIT-LABEL-OK";; *) echo "QUIT-LABEL-MISMATCH";; esac

# click the quit button
btn 'Save & Quit' >/dev/null 2>&1 || btn 'Quit' >/dev/null 2>&1 || { echo "QUIT-BTN-NOT-FOUND"; exit 4; }
sleep 1.2
shot s1-07-quitconfirm
# confirm dialog ("Are you sure you want to quit?") -> OK/Confirm button
btn 'OK' >/dev/null 2>&1 || btn 'Confirm' >/dev/null 2>&1 || btn '确定' >/dev/null 2>&1 || { echo "CONFIRM-BTN-NOT-FOUND"; exit 5; }
for i in $(seq 1 12); do sleep 1.5; S=$(state); [ "$S" = "MENU" ] && break; done
echo "after-quit=$S"
shot s1-08-backatmenu

# verify IndexedDB save
pval "$IDBSTART" >/dev/null; sleep 1.2
IDB=$(pval "$IDBREAD"); echo "IDB=$IDB"
echo "$IDB" | rg -q 'sector-serpulo-170' && echo "S1-SAVE-EXISTS" || echo "S1-SAVE-MISSING"
echo "===== S1 DONE ====="
