#!/bin/bash
# W18-A6 R5 patient launcher: open with retries; after open-OK, wait silently
LOG=/home/z/my-project/agent-ctx/W18-A6-r5-browser-retry.log
echo "[patient $(date +%H:%M:%S)] start" >> $LOG
for i in $(seq 1 30); do
  TS=$(date +%H:%M:%S)
  OUT=$(agent-browser --session W18-A6 open http://localhost:3000/ 2>&1)
  if echo "$OUT" | rg -q "Web Port|localhost:3000" && ! echo "$OUT" | rg -q "Auto-launch failed|Timed out|Failed"; then
    echo "[$TS patient try $i] OPEN-OK — silent wait 240s for boot" >> $LOG
    sleep 240
    ST=$(agent-browser --session W18-A6 eval "location.href + ' | ' + (typeof __game !== 'undefined' && __game.state ? (__game.state.isGame ? 'INGAME' : 'MENU') : 'no-game')" 2>&1 | head -c 200)
    echo "[$TS patient try $i] state after wait: $ST" >> $LOG
    if echo "$ST" | rg -q "MENU|INGAME|localhost"; then
      echo "[$TS patient try $i] SUCCESS" >> $LOG
      exit 0
    fi
    agent-browser --session W18-A6 close >> $LOG 2>&1
    rm -f ~/.agent-browser/W18-A6.lock ~/.agent-browser/W18-A6.pid ~/.agent-browser/W18-A6.sock ~/.agent-browser/W18-A6.stream ~/.agent-browser/W18-A6.target ~/.agent-browser/W18-A6.config ~/.agent-browser/W18-A6.engine ~/.agent-browser/W18-A6.version
    echo "[$TS patient try $i] closed after bad state" >> $LOG
  else
    echo "[$TS patient try $i] ✗ $(echo "$OUT" | tail -1 | head -c 120)" >> $LOG
  fi
  sleep 35
done
echo "[patient end] gave up" >> $LOG
