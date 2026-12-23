#!/bin/bash
# W24-4 phase 2: second message + chatMode Tab + player list — under lock.
OUT=/home/z/my-project/agent-ctx/W24-4-live2.log
CTX=/home/z/my-project/agent-ctx
: > "$OUT"
log() { echo "$@" >> "$OUT"; }

log "=== [7] open chat + Tab mode cycle ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 0.6
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(), mode:window.__game.UI.chatfrag.mode, fieldText:window.__game.UI.chatfrag.chatfield.getText()})" >> "$OUT" 2>&1
agent-browser press Tab >> "$OUT" 2>&1
sleep 0.4
agent-browser eval "JSON.stringify({afterTab1:{mode:window.__game.UI.chatfrag.mode, fieldText:window.__game.UI.chatfrag.chatfield.getText()}})" >> "$OUT" 2>&1
agent-browser press Tab >> "$OUT" 2>&1
sleep 0.4
agent-browser eval "JSON.stringify({afterTab2:{mode:window.__game.UI.chatfrag.mode, fieldText:window.__game.UI.chatfrag.chatfield.getText()}})" >> "$OUT" 2>&1

log "=== [8] send team message /t ==="
agent-browser eval "window.__game.UI.chatfrag.chatfield.setText('/t web port team msg'); 'typed'" >> "$OUT" 2>&1
agent-browser press Enter >> "$OUT" 2>&1
sleep 0.4

log "=== [9] open chat again, send second normal message ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 0.6
agent-browser eval "window.__game.UI.chatfrag.chatfield.setText('web port second message'); 'typed2'" >> "$OUT" 2>&1
agent-browser press Enter >> "$OUT" 2>&1
sleep 2
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(), msgs:window.__game.UI.chatfrag.messages, history:window.__game.UI.chatfrag.history, fadetime:window.__game.UI.chatfrag.fadetime})" >> "$OUT" 2>&1
agent-browser screenshot "$CTX/W24-4-03-chat-stack.png" >> "$OUT" 2>&1

log "=== [10] player list Tab ==="
agent-browser press Tab >> "$OUT" 2>&1
sleep 0.7
agent-browser eval "JSON.stringify({listShown:window.__game.UI.listfrag.shown()})" >> "$OUT" 2>&1
agent-browser screenshot "$CTX/W24-4-04-playerlist.png" >> "$OUT" 2>&1

log "=== [11] player list dump ==="
agent-browser eval "JSON.stringify({listShown:window.__game.UI.listfrag.shown(), players:window.__game.UI.listfrag.players, countLabel:window.__game.UI.listfrag.content.getChildren().length})" >> "$OUT" 2>&1

log "=== [12] Tab again to close ==="
agent-browser press Tab >> "$OUT" 2>&1
sleep 0.5
agent-browser eval "JSON.stringify({listShownAfter:window.__game.UI.listfrag.shown()})" >> "$OUT" 2>&1

cat "$OUT"
