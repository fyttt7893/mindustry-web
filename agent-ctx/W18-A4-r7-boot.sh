#!/bin/bash
# W18-A4 R7: boot game and capture menu shot (OOM-kill resilient retry loop)
LOG=/home/z/my-project/agent-ctx/W18-A4-r7-boot.log
S=/home/z/my-project/agent-ctx
AB="timeout 90 agent-browser --session W18-A4"
for attempt in 1 2 3 4 5 6 7 8 9 10; do
  echo "=== attempt $attempt $(date +%H:%M:%S) ===" >> $LOG
  $AB open http://localhost:3005/ >> $LOG 2>&1
  ok=""
  for w in $(seq 1 30); do
    sleep 10
    r=$($AB eval "typeof __game!=='undefined' && __game.state ? 'BOOTED' : 'waiting'" 2>>$LOG | tr -d '\n')
    echo "poll $w: $r" >> $LOG
    if [ "$r" = "BOOTED" ]; then ok=1; break; fi
    # detect tab reset to about:blank (renderer killed) -> break to reopen
    u=$($AB eval "location.href" 2>>$LOG | tr -d '\n')
    if [ "$u" = '"about:blank"' ] || [ "$u" = "about:blank" ]; then echo "TAB RESET -> reopen" >> $LOG; break; fi
  done
  if [ "$ok" = "1" ]; then
    sleep 12  # menu fade-in
    $AB screenshot $S/W18-A4-10-menu.png >> $LOG 2>&1
    echo "MENU_SHOT_DONE" >> $LOG
    exit 0
  fi
done
echo "GAVE_UP $(date)" >> $LOG
