#!/bin/bash
# W24-4 FINAL: scrollPos wheel check (Java L82) with injected log overflow.
OUT=/home/z/my-project/agent-ctx/W24-4-final5.log
log() { echo "$@" >> "$OUT"; }
: > "$OUT"

log "=== [O] open chat, inject 12 log lines, wheel scroll ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 1
agent-browser eval "const cf=window.__game.UI.chatfrag; for(let i=1;i<=12;i++) cf.addMessage('[white] filler line '+i); JSON.stringify({msgs:cf.messages.length})" >> "$OUT" 2>&1
sleep 0.5
agent-browser eval "JSON.stringify({scrollPos0:window.__game.UI.chatfrag.scrollPos})" >> "$OUT" 2>&1
agent-browser scroll down 3 >> "$OUT" 2>&1
sleep 0.8
agent-browser eval "JSON.stringify({scrollPos1:window.__game.UI.chatfrag.scrollPos})" >> "$OUT" 2>&1
agent-browser scroll up 2 >> "$OUT" 2>&1
sleep 0.8
agent-browser eval "JSON.stringify({scrollPos2:window.__game.UI.chatfrag.scrollPos})" >> "$OUT" 2>&1
log "=== [P] cleanup: clear injected messages ==="
agent-browser eval "window.__game.UI.chatfrag.clearMessages(); 'cleared'" >> "$OUT" 2>&1
agent-browser press Enter >> "$OUT" 2>&1
cat "$OUT"
