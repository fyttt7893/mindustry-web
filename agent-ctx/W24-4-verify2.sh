#!/bin/bash
# W24-4 verification pass 2: player list proof + full Tab mode cycle + dumps.
OUT=/home/z/my-project/agent-ctx/W24-4-verify2.log
CTX=/home/z/my-project/agent-ctx
: > "$OUT"
log() { echo "$@" >> "$OUT"; }

log "=== [V0] open + boot ==="
agent-browser open "http://localhost:3000/" >/dev/null 2>&1
sleep 45
R=$(agent-browser eval "JSON.stringify({g:!!window.__game,m:window.__game?.state?.isMenu})" 2>&1 | head -1)
log "$R"
if ! echo "$R" | grep -q '"g":true'; then
  sleep 20
  agent-browser eval "JSON.stringify({g:!!window.__game})" >> "$OUT" 2>&1
fi

log "=== [V1] join ==="
agent-browser eval "window.__game.net.setBridgePort(3030); window.__game.UI.join.connect('127.0.0.1',6567); 'join issued'" >> "$OUT" 2>&1
sleep 15
agent-browser eval "JSON.stringify({isGame:window.__game.state.isGame,netActive:window.__game.net.netActive()})" >> "$OUT" 2>&1

log "=== [V2] instrument WebInput.onKeyDown (ground truth for key events) ==="
agent-browser eval "(()=>{window.__kd2=[];const i=window.__game.Core.input;const okd=i.onKeyDown.bind(i);i.onKeyDown=(e)=>{window.__kd2.push(e.code+'@'+(e.target&&e.target.tagName)+'r'+(e.repeat?1:0));okd(e);};return 'kd instrumented';})()" >> "$OUT" 2>&1

log "=== [V3] PLAYER LIST: Tab x1 ==="
agent-browser press Tab >> "$OUT" 2>&1
sleep 1.0
agent-browser eval "JSON.stringify({listShown:window.__game.UI.listfrag.shown()})" >> "$OUT" 2>&1
log "=== [V3b] if not open, Tab again ==="
agent-browser eval "if(!window.__game.UI.listfrag.shown()){}else{1}" >> "$OUT" 2>&1

log "=== [V4] screenshot playerlist open ==="
agent-browser screenshot "$CTX/W24-4-07-playerlist-open.png" >> "$OUT" 2>&1

log "=== [V5] player list dump ==="
agent-browser eval "JSON.stringify({listShown:window.__game.UI.listfrag.shown(),players:window.__game.UI.listfrag.players,search:window.__game.UI.listfrag.search&&window.__game.UI.listfrag.search.getText()})" >> "$OUT" 2>&1

log "=== [V6] Tab OFF ==="
agent-browser press Tab >> "$OUT" 2>&1
sleep 1.0
agent-browser eval "JSON.stringify({listShownOff:window.__game.UI.listfrag.shown()})" >> "$OUT" 2>&1
agent-browser screenshot "$CTX/W24-4-08-playerlist-closed.png" >> "$OUT" 2>&1

log "=== [V7] chat open + FULL Tab mode cycle (normal->team->adminSkip->normal) ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 0.8
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(),mode0:window.__game.UI.chatfrag.mode,field0:window.__game.UI.chatfrag.chatfield.getText()})" >> "$OUT" 2>&1
agent-browser press Tab >> "$OUT" 2>&1
sleep 0.5
agent-browser eval "JSON.stringify({modeA:window.__game.UI.chatfrag.mode,fieldA:window.__game.UI.chatfrag.chatfield.getText()})" >> "$OUT" 2>&1
agent-browser press Tab >> "$OUT" 2>&1
sleep 0.5
agent-browser eval "JSON.stringify({modeB:window.__game.UI.chatfrag.mode,fieldB:window.__game.UI.chatfrag.chatfield.getText()})" >> "$OUT" 2>&1
agent-browser press Tab >> "$OUT" 2>&1
sleep 0.5
agent-browser eval "JSON.stringify({modeC:window.__game.UI.chatfrag.mode,fieldC:window.__game.UI.chatfrag.chatfield.getText(),kd:window.__kd2.slice(-8)})" >> "$OUT" 2>&1

log "=== [V8] close chat with Enter (empty message -> not sent) ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 1.0
agent-browser eval "JSON.stringify({chatShownAfter:window.__game.UI.chatfrag.shown(), msgs:window.__game.UI.chatfrag.messages, history:window.__game.UI.chatfrag.history})" >> "$OUT" 2>&1

log "=== [V9] FINAL JSON DUMP ==="
agent-browser eval "JSON.stringify({chatfrag:{shown:window.__game.UI.chatfrag.shown(),mode:window.__game.UI.chatfrag.mode,messages:window.__game.UI.chatfrag.messages,history:window.__game.UI.chatfrag.history,fadetime:window.__game.UI.chatfrag.fadetime,scrollPos:window.__game.UI.chatfrag.scrollPos},listfrag:{shown:window.__game.UI.listfrag.shown(),players:window.__game.UI.listfrag.players}})" >> "$OUT" 2>&1

cat "$OUT"
