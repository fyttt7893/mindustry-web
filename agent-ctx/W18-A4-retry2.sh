#!/bin/bash
# W18-A4 patient browser retry (round 2)
for i in $(seq 1 100); do
  rm -f ~/.agent-browser/W18-A4.lock ~/.agent-browser/W18-A4.pid ~/.agent-browser/W18-A4.sock ~/.agent-browser/W18-A4.stream ~/.agent-browser/W18-A4.engine ~/.agent-browser/W18-A4.target
  if agent-browser --session W18-A4 open "http://localhost:3000/" >/dev/null 2>&1; then
    if agent-browser --session W18-A4 set viewport 960 540 >/dev/null 2>&1; then
      echo "$(date +%H:%M:%S) LAUNCH+VIEWPORT OK try $i" >> /home/z/my-project/agent-ctx/W18-A4-retry.log
      exit 0
    fi
  fi
  echo "$(date +%H:%M:%S) try $i failed" >> /home/z/my-project/agent-ctx/W18-A4-retry.log
  sleep 40
done
echo "GAVE UP" >> /home/z/my-project/agent-ctx/W18-A4-retry.log
