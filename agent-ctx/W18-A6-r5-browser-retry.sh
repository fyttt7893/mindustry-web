#!/bin/bash
# W18-A6 R5: background browser launch retry loop
LOG=/home/z/my-project/agent-ctx/W18-A6-r5-browser-retry.log
echo "[start $(date +%H:%M:%S)] retry loop begin" >> $LOG
for i in $(seq 1 40); do
  TS=$(date +%H:%M:%S)
  OUT=$(agent-browser --session W18-A6 open http://localhost:3000/ 2>&1 | tail -1 | head -c 150)
  if echo "$OUT" | rg -q "^✓"; then
    echo "[$TS try $i] OPEN-OK — sleeping 100s for boot" >> $LOG
    sleep 100
    # check state; if wedged/blank, close and continue loop
    ST=$(agent-browser --session W18-A6 eval "location.href + ' | ' + (typeof __game !== 'undefined' ? 'HAS' : 'no') + ' | kids=' + document.body.children.length" 2>&1 | head -c 200)
    echo "[$TS try $i] state: $ST" >> $LOG
    if echo "$ST" | rg -q "localhost:3000"; then
      echo "[$TS try $i] SUCCESS — page live, exiting loop" >> $LOG
      exit 0
    fi
    # wedged or blank — close to get a clean slate
    agent-browser --session W18-A6 close >> $LOG 2>&1
    rm -f ~/.agent-browser/W18-A6.{lock,pid,sock,stream,target,config,engine,version}
    echo "[$TS try $i] closed+cleaned after bad state" >> $LOG
  else
    echo "[$TS try $i] ✗ $OUT" >> $LOG
  fi
  sleep 40
done
echo "[end $(date +%H:%M:%S)] gave up after 40 tries" >> $LOG
