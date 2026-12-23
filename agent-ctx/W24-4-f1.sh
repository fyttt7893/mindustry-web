#!/bin/bash
# W24-4 FINAL flow (post-fix): join + chat + Tab cycle + playerlist.
OUT=/home/z/my-project/agent-ctx/W24-4-final2.log
CTX=/home/z/my-project/agent-ctx
log() { echo "$@" >> "$OUT"; }
: > "$OUT"

log "=== [A] instrument + join ==="
agent-browser eval "
window.__kd=[];
window.addEventListener('keydown',e=>{window.__kd.push(e.key+'@'+performance.now().toFixed(0))},true);
window.__fg=[];
window.addEventListener('blur',()=>window.__fg.push('win:blur@'+performance.now().toFixed(0)));
const cf=window.__game.UI.chatfrag;
window.__ev=[];
['toggle','sendMessage','nextMode','addMessage'].forEach(n=>{const o=cf[n].bind(cf);cf[n]=(...a)=>{window.__ev.push(n+'@'+performance.now().toFixed(0));return o(...a)};});
const lf=window.__game.UI.listfrag;
const olf=lf.toggle.bind(lf); lf.toggle=(...a)=>{window.__ev.push('listfrag.toggle@'+performance.now().toFixed(0));return olf(...a)};
'instrumented'
" >> "$OUT" 2>&1
agent-browser eval "window.__game.net.setBridgePort(3030); window.__game.UI.join.connect('127.0.0.1',6567); 'join issued'" >> "$OUT" 2>&1
sleep 18
agent-browser eval "JSON.stringify({isGame:window.__game.state.isGame,netActive:window.__game.net.netActive(),loaded:window.__game.net.netClientLoaded()})" >> "$OUT" 2>&1

log "=== [B] Enter -> open chat ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 1.2
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(),mode:window.__game.UI.chatfrag.mode})" >> "$OUT" 2>&1

log "=== [C] Tab #1 (fix check: mode normal->team ON FIRST PRESS) ==="
agent-browser press Tab >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({mode1:window.__game.UI.chatfrag.mode,field:window.__game.UI.chatfrag.chatfield.getText(),ev:window.__ev.slice(-3),fg:window.__fg,ae:document.activeElement.tagName})" >> "$OUT" 2>&1

log "=== [D] Tab #2 (team->normal, admin skipped) ==="
agent-browser press Tab >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({mode2:window.__game.UI.chatfrag.mode,ev:window.__ev.slice(-3)})" >> "$OUT" 2>&1

log "=== [E] Tab #3 (normal->team) then type + send team message ==="
agent-browser press Tab >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({mode3:window.__game.UI.chatfrag.mode,field:window.__game.UI.chatfrag.chatfield.getText()})" >> "$OUT" 2>&1
agent-browser eval "window.__game.UI.chatfrag.chatfield.setText('/t web port team message'); 'typed'" >> "$OUT" 2>&1
agent-browser press Enter >> "$OUT" 2>&1
sleep 3

log "=== [F] reopen chat + send second normal message (stack) ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 1.2
agent-browser eval "window.__game.UI.chatfrag.chatfield.setText('web port second message'); 'typed2'" >> "$OUT" 2>&1
agent-browser press Enter >> "$OUT" 2>&1
sleep 3
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(),msgs:window.__game.UI.chatfrag.messages,history:window.__game.UI.chatfrag.history,fadetime:window.__game.UI.chatfrag.fadetime,ev:window.__ev})" >> "$OUT" 2>&1
agent-browser screenshot "$CTX/W24-4-02-chat-sent-echo.png" >> "$OUT" 2>&1

cat "$OUT"
