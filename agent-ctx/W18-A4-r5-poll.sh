#!/bin/bash
# W18-A4 R5: poll session W18-A4r4 until the game page is booted (__game object),
# keep re-opening the URL if it resets to about:blank. Log to W18-A4-r5-poll.log.
LOG=/home/z/my-project/agent-ctx/W18-A4-r5-poll.log
S=W18-A4r4
deadline=$(( $(date +%s) + 3600 ))
echo "poll start $(date +%H:%M:%S) total=$(awk '{print $4}' /proc/loadavg)" >> $LOG
while [ $(date +%s) -lt $deadline ]; do
  H=$(timeout 40 agent-browser --session $S eval "location.href.slice(0,30) + ' g=' + (typeof __game) + ' t=' + document.title.slice(0,25)" 2>&1 | tail -1)
  echo "$(date +%H:%M:%S) $H" >> $LOG
  case "$H" in
    *g=object*) echo "BOOTED $(date +%H:%M:%S)" >> $LOG; exit 0;;
    *about:blank*)
      timeout 60 agent-browser --session $S open "http://localhost:3000/" >/dev/null 2>&1
      timeout 30 agent-browser --session $S set viewport 960 540 >/dev/null 2>&1
      echo "reopened $(date +%H:%M:%S)" >> $LOG;;
  esac
  sleep 25
done
echo "GAVE UP $(date +%H:%M:%S)" >> $LOG
