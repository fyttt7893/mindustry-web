#!/bin/bash
# W12-A6e one-shot browser verification (server dies across tool invocations,
# so EVERYTHING runs inside this single invocation).
cd /home/z/my-project
set -x

# 1. start dev server (background, this invocation only)
setsid nohup bun run dev < /dev/null > /dev/null 2>&1 &
SERVER_PID=$!

# 2. wait for server up + warm compile
for i in $(seq 1 20); do
  code=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3000/ --max-time 30)
  echo "warm$i: $code"
  [ "$code" = "200" ] && break
  sleep 3
done
curl -s -o /dev/null -w "warm2:%{http_code}\n" http://127.0.0.1:3000/ --max-time 30

# 3. browser flow
agent-browser set viewport 1280 800
agent-browser open http://127.0.0.1:3000/ | tail -1
for i in $(seq 1 12); do
  sleep 2
  g=$(agent-browser eval "typeof window.__game" | tail -1)
  echo "game$i: $g"
  [ "$g" = '"object"' ] && break
done
agent-browser wait 4000 | tail -1

# menu -> Play -> Campaign
agent-browser mouse move 243 225 | tail -1
agent-browser mouse down left | tail -1
agent-browser mouse up left | tail -1
agent-browser wait 1200 | tail -1
agent-browser mouse move 473 225 | tail -1
agent-browser mouse down left | tail -1
agent-browser mouse up left | tail -1
agent-browser wait 4500 | tail -1
agent-browser screenshot agent-ctx/W12-A6e-02-campaign-firstrun.png | tail -1

# dump UI to find the Serpulo card + OK button
agent-browser eval "$(cat agent-ctx/W12-D1b-uidump.js)" > /tmp/a6e-uidump1.txt 2>&1
tail -c 1500 /tmp/a6e-uidump1.txt

echo "=== STAGE1 DONE ==="
