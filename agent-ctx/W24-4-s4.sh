#!/bin/bash
# W24-4 stage4: decisive Tab#1 diagnostic.
OUT=/home/z/my-project/agent-ctx/W24-4-s4.log
log() { echo "$@" >> "$OUT"; }
: > "$OUT"

log "=== [D1] focus/blur instrumentation ==="
agent-browser eval "
window.__fg=[];
['blur','focus'].forEach(n=>window.addEventListener(n,()=>window.__fg.push('win:'+n+'@'+performance.now().toFixed(0))));
document.addEventListener('visibilitychange',()=>window.__fg.push('vis:'+document.visibilityState));
const oi=window.__game.UI.chatfrag;
const inp=window.__game.Core.input;
const ou=inp.update.bind(inp);
inp.update=()=>{const q=inp.queue?inp.queue.length:-1;const jp=inp.justPressed?inp.justPressed.size:-1;const ae=document.activeElement&&document.activeElement.tagName;ou();window.__fg.push('upd q='+q+' jpSize='+inp.justPressed.size+' ae='+ae+'@'+performance.now().toFixed(0));};
window.__fg.push('start@'+performance.now().toFixed(0));
'done'
" >> "$OUT" 2>&1
sleep 0.3
agent-browser eval "window.__fg.length=0; 'cleared'" >> "$OUT" 2>&1
sleep 0.5

log "=== [D2] open chat (Enter) ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(),ae:document.activeElement.tagName})" >> "$OUT" 2>&1

log "=== [D3] ONE Tab press ==="
agent-browser press Tab >> "$OUT" 2>&1
sleep 1.5
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(),mode:window.__game.UI.chatfrag.mode,ae:document.activeElement&&document.activeElement.tagName,kd:window.__kd.slice(-4),fg:window.__fg.slice(0,40),ev:window.__ev.slice(-4)})" >> "$OUT" 2>&1

cat "$OUT"
