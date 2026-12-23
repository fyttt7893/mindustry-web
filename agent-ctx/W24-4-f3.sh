#!/bin/bash
# W24-4 FINAL: fresh message + chat-open screenshot (echo format visible).
OUT=/home/z/my-project/agent-ctx/W24-4-final4.log
CTX=/home/z/my-project/agent-ctx
log() { echo "$@" >> "$OUT"; }
: > "$OUT"

log "=== [L] send a fresh message, then reopen chat (shown -> full alpha log) ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 1
agent-browser eval "window.__game.UI.chatfrag.chatfield.setText('echo format proof'); 'typed'" >> "$OUT" 2>&1
agent-browser press Enter >> "$OUT" 2>&1
sleep 1.6
agent-browser press Enter >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(),msgs:window.__game.UI.chatfrag.messages})" >> "$OUT" 2>&1
agent-browser screenshot "$CTX/W24-4-01-chat-sent.png" >> "$OUT" 2>&1

log "=== [M] chat history navigation (Up/Down, Java L70-78) ==="
agent-browser press Up >> "$OUT" 2>&1
sleep 0.6
agent-browser eval "JSON.stringify({historyPos:window.__game.UI.chatfrag.historyPos,field:window.__game.UI.chatfrag.chatfield.getText()})" >> "$OUT" 2>&1
agent-browser press Up >> "$OUT" 2>&1
sleep 0.6
agent-browser eval "JSON.stringify({historyPos2:window.__game.UI.chatfrag.historyPos,field2:window.__game.UI.chatfrag.chatfield.getText()})" >> "$OUT" 2>&1
agent-browser press Down >> "$OUT" 2>&1
sleep 0.6
agent-browser eval "JSON.stringify({historyPos3:window.__game.UI.chatfrag.historyPos,field3:window.__game.UI.chatfrag.chatfield.getText()})" >> "$OUT" 2>&1

log "=== [N] close chat (Enter, empty -> not sent) ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(),msgs:window.__game.UI.chatfrag.messages.length,history:window.__game.UI.chatfrag.history})" >> "$OUT" 2>&1
cat "$OUT"
