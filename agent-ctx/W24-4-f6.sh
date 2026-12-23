#!/bin/bash
# W24-4: scrollPos via real DOM WheelEvents on the canvas (chat open).
OUT=/home/z/my-project/agent-ctx/W24-4-final7.log
log() { echo "$@" >> "$OUT"; }
: > "$OUT"

log "=== [S] inject WheelEvent x6 down on canvas ==="
agent-browser eval "
const cv=document.querySelector('canvas');
for(let i=0;i<6;i++) cv.dispatchEvent(new WheelEvent('wheel',{deltaY:100,deltaMode:0,cancelable:true}));
'dispatched 6 wheel-down (deltaY=100)'
" >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({spDown:window.__game.UI.chatfrag.scrollPos,max:window.__game.UI.chatfrag.messages.length-10})" >> "$OUT" 2>&1

log "=== [T] 3 wheel-up ==="
agent-browser eval "
const cv=document.querySelector('canvas');
for(let i=0;i<3;i++) cv.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,deltaMode:0,cancelable:true}));
'up'
" >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({spUp:window.__game.UI.chatfrag.scrollPos})" >> "$OUT" 2>&1
cat "$OUT"
