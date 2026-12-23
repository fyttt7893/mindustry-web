#!/bin/bash
# navigate to a fresh game state; $1 = target: campaign|customgame
S=W18-A2
D=/home/z/my-project/agent-ctx
step_click(){ x=$1; y=$2; agent-browser --session $S mouse move $x $y >/dev/null 2>&1; agent-browser --session $S mouse down left >/dev/null 2>&1; agent-browser --session $S mouse up left >/dev/null 2>&1; sleep 1; }
# 1. open + wait for __game
agent-browser --session $S open http://localhost:3000/ >/dev/null 2>&1
for i in $(seq 1 20); do
  sleep 5
  R=$(agent-browser --session $S eval "typeof __game" 2>/dev/null | tail -1)
  if [ "$R" = '"object"' ]; then break; fi
done
echo "boot: $R"
