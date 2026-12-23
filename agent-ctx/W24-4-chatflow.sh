#!/bin/bash
# W24-4 live chat+playerlist proof — ALL under the browser lock.
OUT=/home/z/my-project/agent-ctx/W24-4-live.log
CTX=/home/z/my-project/agent-ctx
: > "$OUT"
log() { echo "$@" >> "$OUT"; }

log "=== [1] open plain url + boot ==="
agent-browser open "http://localhost:3000/" >/dev/null 2>&1
sleep 30
agent-browser eval "JSON.stringify({g:!!window.__game,m:window.__game?.state?.isMenu})" >> "$OUT" 2>&1

log "=== [2] setBridgePort(3030) + join ==="
agent-browser eval "window.__game.net.setBridgePort(3030); window.__game.UI.join.connect('127.0.0.1',6567); 'join issued'" >> "$OUT" 2>&1
sleep 15
agent-browser eval "JSON.stringify({isGame:window.__game.state.isGame,netActive:window.__game.net.netActive(),loaded:window.__game.net.netClientLoaded()})" >> "$OUT" 2>&1

log "=== [3] instrument chatfrag ==="
agent-browser eval "window.__tlog=[];const cf=window.__game.UI.chatfrag;const ot=cf.toggle.bind(cf);cf.toggle=()=>{window.__tlog.push('toggle@'+performance.now().toFixed(0));ot();};const os=cf.sendMessage.bind(cf);cf.sendMessage=()=>{window.__tlog.push('sendMessage@'+performance.now().toFixed(0));os();};const inp=window.__game.Core.input;const kt=inp.keyTap.bind(inp);inp.keyTap=(k)=>{const r=kt(k);if(k==='enter'||k==='tab'||k==='up'||k==='down')window.__tlog.push('keyTap('+k+')@'+performance.now().toFixed(0)+'='+r);return r;};'instrumented'" >> "$OUT" 2>&1

log "=== [4] press Enter #1 (open chat) ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 0.8
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown()})" >> "$OUT" 2>&1

log "=== [5] type message ==="
agent-browser eval "window.__game.UI.chatfrag.chatfield.setText('hello from web port');'text='+window.__game.UI.chatfrag.chatfield.getText()" >> "$OUT" 2>&1
sleep 0.3
agent-browser screenshot "$CTX/W24-4-01-chat-open-typed.png" >> "$OUT" 2>&1

log "=== [6] press Enter #2 (send) ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 2.5
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(),msgs:window.__game.UI.chatfrag.messages,history:window.__game.UI.chatfrag.history,tlog:window.__tlog})" >> "$OUT" 2>&1
agent-browser screenshot "$CTX/W24-4-02-chat-echo.png" >> "$OUT" 2>&1

log "=== live log so far ==="
cat "$OUT"
