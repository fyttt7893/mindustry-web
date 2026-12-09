#!/bin/bash
# W18-A4 R4: load-aware browser launch retry (host threads-max=925; nr_threads via loadavg)
LOG=/home/z/my-project/agent-ctx/W18-A4-retry.log
deadline=$(( $(date +%s) + 5400 ))  # 90 min
echo "loop4 start $(date +%H:%M:%S) total=$(awk '{print $4}' /proc/loadavg)" >> $LOG
while [ $(date +%s) -lt $deadline ]; do
  total=$(awk '{print $4}' /proc/loadavg)
  case "$total" in ''|*[!0-9/]*) total=999;; esac
  total=${total#*/}; [ -z "$total" ] && total=999
  if [ "$total" -lt 880 ]; then
    if timeout 50 agent-browser --session W18-A4r4 open "http://localhost:3000/?device=desktop" >/tmp/w18a4-open.log 2>&1; then
      if ! rg -q "Auto-launch failed|Failed to read|error" /tmp/w18a4-open.log; then
        echo "SUCCESS $(date +%H:%M:%S)" >> $LOG; exit 0
      fi
    fi
    echo "attempt-fail $(date +%H:%M:%S) total=$total $(head -1 /tmp/w18a4-open.log | cut -c1-70)" >> $LOG
  else
    echo "wait total=$total $(date +%H:%M:%S)" >> $LOG
  fi
  sleep 30
done
echo "GAVE UP $(date +%H:%M:%S)" >> $LOG
