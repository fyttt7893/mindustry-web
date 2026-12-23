#!/bin/bash
# W24-4 stage2: chat open + type + send + verify.
OUT=/home/z/my-project/agent-ctx/W24-4-s2.log
CTX=/home/z/my-project/agent-ctx
log() { echo "$@" >> "$OUT"; }
: > "$OUT"

log "=== [3] current chatfrag messages ==="
agent-browser eval "JSON.stringify(window.__game.UI.chatfrag.messages)" >> "$OUT" 2>&1

log "=== [4] press Enter -> open chat ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 1.2
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(),fieldFocus:window.__game.scene.getKeyboardFocus()===window.__game.UI.chatfrag.chatfield,kdCount:window.__kd.length, kd:window.__kd.slice(-6), ev:window.__ev.slice(-6)})" >> "$OUT" 2>&1

log "=== [5] type message + screenshot ==="
agent-browser eval "window.__game.UI.chatfrag.chatfield.setText('hello from web port'); 'typed='+window.__game.UI.chatfrag.chatfield.getText()" >> "$OUT" 2>&1
sleep 0.5
agent-browser screenshot "$CTX/W24-4-01-chat-open-typed.png" >> "$OUT" 2>&1

log "=== [6] press Enter -> send ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 3
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(),msgs:window.__game.UI.chatfrag.messages,history:window.__game.UI.chatfrag.history,fadetime:window.__game.UI.chatfrag.fadetime,ev:window.__ev.slice(-8),kd:window.__kd.slice(-6)})" >> "$OUT" 2>&1
agent-browser screenshot "$CTX/W24-4-02-chat-sent-echo.png" >> "$OUT" 2>&1

cat "$OUT"
