#!/bin/bash
# Raw Chrome launch retry loop - connects via CDP 9777 when up
LOG=/home/z/my-project/agent-ctx/tmp/w18a7-retry2.log
CHROME=/home/z/.agent-browser/browsers/chrome-158.0.8127.107/chrome
for i in $(seq 1 100); do
  # clean stale dir
  rm -rf /tmp/w18a7-manual-chrome 2>/dev/null
  ($CHROME --remote-debugging-port=9777 --no-first-run --no-default-browser-check \
    --disable-background-networking --disable-backgrounding-occluded-windows --disable-renderer-backgrounding \
    --disable-component-update --disable-default-apps --disable-hang-monitor --disable-popup-blocking \
    --disable-prompt-on-repost --disable-sync --disable-features=Translate --metrics-recording-only \
    --password-store=basic --use-mock-keychain --headless=new --hide-scrollbars --enable-unsafe-swiftshader \
    --user-data-dir=/tmp/w18a7-manual-chrome --window-size=960,540 --no-sandbox --disable-dev-shm-usage \
    --renderer-process-limit=1 --disable-extensions > /tmp/w18a7-chrome.log 2>&1 &)
  for j in $(seq 1 6); do
    sleep 3
    if curl -s -m 2 http://127.0.0.1:9777/json/version 2>/dev/null | grep -q Browser; then
      echo "$(date +%H:%M:%S) rawChrome UP on 9777 (attempt $i)" >> $LOG
      exit 0
    fi
    if ! pgrep -f "w18a7-manual-chrome" > /dev/null; then break; fi
  done
  pkill -f "w18a7-manual-chrome" 2>/dev/null
  echo "$(date +%H:%M:%S) rawChrome attempt $i failed" >> $LOG
  sleep 20
done
exit 1
