#!/bin/bash
cd /home/z/my-project/agent-ctx/tmp-w21v4
source ./lib.sh
A="agent-browser --session W21-i7dbg3"
$A open "http://localhost:3000/?mdtx=true" >/dev/null 2>&1
sleep 24
S=$(st); log "boot state=$S"
log "console boot errors:"; $A console 2>/dev/null | grep -iE "error|exception|fail" | head -5
$A eval "(() => { const g=window.__game; g.UI.custom.show(); const m=(g.maps.all||[]).find(x=>/zero/i.test(x.name())) || (g.maps.all||[])[0]; g.UI.custom.showMap(m); return 'shown '+m.name(); })()" >/dev/null 2>&1
sleep 2
SB=$(walkrow | rg -i '^(TextButton|CheckBox)\|(Sandbox)\|' | head -1); C=$(rowxy "$SB"); rclick ${C% *} ${C#* }; sleep 1
PL=$(walkrow | rg -i '^(TextButton)\|(Play)\|' | tail -1); C2=$(rowxy "$PL"); rclick ${C2% *} ${C2#* }; log "clicked play, waiting..."
for i in $(seq 1 24); do
  sleep 5
  S=$(st 2>/dev/null); M=$(free -m | awk '/^Mem:/{print $7}')
  log "t+$((i*5))s state=$S mem=${M}MB"
  if [ "$S" = '"PLAY"' ]; then log "IN-GAME OK"; break; fi
  case "$S" in *ERR*|*blank*|'') log "PAGE-DEAD at t+$((i*5))s"; break;; esac
done
log "console after play:"; $A console 2>/dev/null | grep -iE "error|exception|uncaught|fail" | head -10
log "console tail:"; $A console 2>/dev/null | tail -8
shot W21-V4-i7dbg-end
