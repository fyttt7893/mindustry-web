#!/bin/bash
OUT=/home/z/my-project/agent-ctx/W24-4-final8.log
log() { echo "$@" >> "$OUT"; }
: > "$OUT"

log "=== [T2] chat still open? then 3 wheel-UP (older messages; Java axis negation: up=+1) ==="
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(),sp:window.__game.UI.chatfrag.scrollPos})" >> "$OUT" 2>&1
agent-browser eval "var c2=document.querySelector('canvas'); for(let i=0;i<3;i++) c2.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,deltaMode:0,cancelable:true})); '3 up'" >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({spUp3:window.__game.UI.chatfrag.scrollPos})" >> "$OUT" 2>&1

log "=== [T3] 1 wheel-DOWN -> expect sp=2 ==="
agent-browser eval "var c3=document.querySelector('canvas'); c3.dispatchEvent(new WheelEvent('wheel',{deltaY:100,deltaMode:0,cancelable:true})); '1 down'" >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({spDown1:window.__game.UI.chatfrag.scrollPos})" >> "$OUT" 2>&1

log "=== [T4] close chat: clear + Enter (chat closes, scrollPos resets per toggle L258-266) ==="
agent-browser eval "window.__game.UI.chatfrag.clearMessages(); 'cleared'" >> "$OUT" 2>&1
agent-browser press Enter >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(),sp:window.__game.UI.chatfrag.scrollPos})" >> "$OUT" 2>&1
cat "$OUT"
