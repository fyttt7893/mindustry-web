#!/bin/bash
# W20-R5 browser e2e driver — segments run one at a time, printing checkpoints.
# source this after tmp-w20r5-nav.sh
S=W20-R5
CTX=/home/z/my-project/agent-ctx

# ---- Phase 0: boot + enter campaign GZ ----
p0_boot() {
  agent-browser --session $S open http://localhost:3000/ >/dev/null 2>&1
  for i in $(seq 1 24); do
    sleep 5
    R=$(agent-browser --session $S eval "typeof __game" 2>/dev/null | tail -1)
    if [ "$R" = '"object"' ]; then echo "boot ok (${i}x5s)"; return 0; fi
  done
  echo "BOOT TIMEOUT: $R"; return 1
}

# find a TextButton by label text and click it (probe + click helper)
clickbtn() { # $1 = exact-ish label, $2 = optional substring match flag: sub
  local OUT=$(probe | jq -r '.result.result // .result // empty' 2>/dev/null)
  [ -z "$OUT" ] && OUT=$(probe)
  local LN
  if [ "$2" = "sub" ]; then LN=$(echo "$OUT" | grep -i "$1" | head -1); else LN=$(echo "$OUT" | grep "\[$1\]\|\"$1\"" | head -1); fi
  local XY=$(echo "$LN" | grep -o '[0-9]*,[0-9]*$')
  echo "clickbtn '$1' -> [$XY] line=$LN"
  [ -n "$XY" ] || return 1
  click "${XY%,*}" "${XY#*,}"
}
