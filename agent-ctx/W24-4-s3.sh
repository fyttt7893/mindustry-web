#!/bin/bash
# W24-4 stage3: Tab chatMode cycle + second message stack.
OUT=/home/z/my-project/agent-ctx/W24-4-s3.log
CTX=/home/z/my-project/agent-ctx
log() { echo "$@" >> "$OUT"; }
: > "$OUT"

log "=== [7] reopen chat (Enter) ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(),mode:window.__game.UI.chatfrag.mode})" >> "$OUT" 2>&1

log "=== [8] Tab #1 -> expect mode normal->team ==="
agent-browser press Tab >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({mode1:window.__game.UI.chatfrag.mode,field:window.__game.UI.chatfrag.chatfield.getText(),kd:window.__kd.slice(-4),ev:window.__ev.slice(-4)})" >> "$OUT" 2>&1

log "=== [9] Tab #2 -> team->normal (admin skipped, player not admin) ==="
agent-browser press Tab >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({mode2:window.__game.UI.chatfrag.mode,field:window.__game.UI.chatfrag.chatfield.getText(),kd:window.__kd.slice(-4),ev:window.__ev.slice(-4)})" >> "$OUT" 2>&1

log "=== [10] Tab #3 -> normal->team again, then send team message ==="
agent-browser press Tab >> "$OUT" 2>&1
sleep 0.8
agent-browser eval "JSON.stringify({mode3:window.__game.UI.chatfrag.mode})" >> "$OUT" 2>&1
agent-browser eval "window.__game.UI.chatfrag.chatfield.setText('/t team ping from web port'); 'typed'" >> "$OUT" 2>&1
agent-browser press Enter >> "$OUT" 2>&1
sleep 3

log "=== [11] reopen chat, send second normal message (stack) ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 1
agent-browser eval "window.__game.UI.chatfrag.chatfield.setText('web port second message'); 'typed2'" >> "$OUT" 2>&1
agent-browser press Enter >> "$OUT" 2>&1
sleep 3
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(),msgs:window.__game.UI.chatfrag.messages,history:window.__game.UI.chatfrag.history,fadetime:window.__game.UI.chatfrag.fadetime})" >> "$OUT" 2>&1
agent-browser screenshot "$CTX/W24-4-03-chat-stack.png" >> "$OUT" 2>&1

cat "$OUT"
