#!/bin/bash
# W18-A7 background browser-launch retry loop
cd /home/z/my-project
LOG=/home/z/my-project/agent-ctx/tmp/w18a7-retry.log
echo "$(date +%H:%M:%S) retry loop start" >> $LOG
for i in $(seq 1 60); do
  out=$(agent-browser --session W18-A7 open http://localhost:3000/ --json 2>/dev/null)
  if echo "$out" | grep -q '"success":true'; then
    echo "$(date +%H:%M:%S) attempt $i LAUNCHED" >> $LOG
    agent-browser --session W18-A7 set viewport 960 540 >> $LOG 2>&1
    echo "$(date +%H:%M:%S) viewport set" >> $LOG
    exit 0
  fi
  echo "$(date +%H:%M:%S) attempt $i failed: $(echo "$out" | head -c 120)" >> $LOG
  sleep 25
done
echo "$(date +%H:%M:%S) ALL ATTEMPTS FAILED" >> $LOG
exit 1
