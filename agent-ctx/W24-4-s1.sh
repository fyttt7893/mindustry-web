#!/bin/bash
# W24-4 stage1: instrument + join — under lock.
OUT=/home/z/my-project/agent-ctx/W24-4-s1.log
log() { echo "$@" >> "$OUT"; }
: > "$OUT"

log "=== [1] instrument (raw DOM keydown logger + keyTap spy) ==="
agent-browser eval "
window.__kd=[];
window.addEventListener('keydown',e=>{window.__kd.push(e.key+'@'+performance.now().toFixed(0))},true);
window.addEventListener('keyup',e=>{window.__kd.push('up:'+e.key+'@'+performance.now().toFixed(0))},true);
const cf=window.__game.UI.chatfrag;
window.__ev=[];
['toggle','sendMessage','nextMode','addMessage'].forEach(n=>{const o=cf[n].bind(cf);cf[n]=(...a)=>{window.__ev.push(n+'@'+performance.now().toFixed(0));return o(...a)};});
const lf=window.__game.UI.listfrag;
const olf=lf.toggle.bind(lf); lf.toggle=(...a)=>{window.__ev.push('listfrag.toggle@'+performance.now().toFixed(0));return olf(...a)};
'instrumented'
" >> "$OUT" 2>&1

log "=== [2] setBridgePort + join via JoinDialog.connect ==="
agent-browser eval "window.__game.net.setBridgePort(3030); window.__game.UI.join.connect('127.0.0.1',6567); 'join issued'" >> "$OUT" 2>&1
sleep 18
agent-browser eval "JSON.stringify({isGame:window.__game.state.isGame,netActive:window.__game.net.netActive(),loaded:window.__game.net.netClientLoaded(),msgs:window.__game.UI.chatfrag.messages.length})" >> "$OUT" 2>&1

cat "$OUT"
