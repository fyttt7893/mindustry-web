#!/bin/bash
# W18-A12: retry-loop eval helper (agent-browser CLI has EAGAIN read bug under load).
# usage: W18-A12-r4-eval.sh '<js>' [max_tries]
JS="$1"; MAX="${2:-8}"
for i in $(seq 1 "$MAX"); do
  out=$(agent-browser --session W18-A12 eval "$JS" 2>&1)
  if ! echo "$out" | grep -q "Resource temporarily unavailable"; then
    printf '%s\n' "$out"
    exit 0
  fi
  sleep 6
done
printf '%s\n' "$out"
exit 1
