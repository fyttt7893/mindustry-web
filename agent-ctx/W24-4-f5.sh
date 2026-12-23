#!/bin/bash
# W24-4 FINAL: post-wedge quick scrollPos verification (fresh join).
OUT=/home/z/my-project/agent-ctx/W24-4-final6.log
log() { echo "$@" >> "$OUT"; }
: > "$OUT"

log "=== [Q] join again ==="
agent-browser eval "window.__game.net.setBridgePort(3030); window.__game.UI.join.connect('127.0.0.1',6567); 'join issued'" >> "$OUT" 2>&1
sleep 18
agent-browser eval "JSON.stringify({isGame:window.__game.state.isGame,netActive:window.__game.net.netActive()})" >> "$OUT" 2>&1

log "=== [R] scrollPos wheel (Java L82) ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 1
agent-browser eval "const cf=window.__game.UI.chatfrag; for(let i=1;i<=12;i++) cf.addMessage('filler line '+i); JSON.stringify({msgs:cf.messages.length})" >> "$OUT" 2>&1
sleep 0.5
agent-browser eval "JSON.stringify({sp0:window.__game.UI.chatfrag.scrollPos})" >> "$OUT" 2>&1
agent-browser scroll down 3 >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({sp1:window.__game.UI.chatfrag.scrollPos})" >> "$OUT" 2>&1
agent-browser scroll up 2 >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({sp2:window.__game.UI.chatfrag.scrollPos})" >> "$OUT" 2>&1
cat "$OUT"
