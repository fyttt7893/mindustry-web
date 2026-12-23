#!/bin/bash
# W24-4 FINAL full flow — one lock, fresh join, all tests + artifacts.
OUT=/home/z/my-project/agent-ctx/W24-4-final.log
CTX=/home/z/my-project/agent-ctx
: > "$OUT"
log() { echo "$@" >> "$OUT"; }

log "=== free ==="
free -m | head -2 >> "$OUT"

log "=== [A] open + boot ==="
agent-browser open "http://localhost:3000/" >/dev/null 2>&1
sleep 32
R=$(agent-browser eval "JSON.stringify({g:!!window.__game,m:window.__game?.state?.isMenu})" 2>&1 | head -1)
log "$R"
if ! echo "$R" | grep -q '"g":true'; then
  log "boot not ready — wait 20s more and recheck"
  sleep 20
  agent-browser eval "JSON.stringify({g:!!window.__game,m:window.__game?.state?.isMenu})" >> "$OUT" 2>&1
fi

log "=== [B] join ==="
agent-browser eval "window.__game.net.setBridgePort(3030); window.__game.UI.join.connect('127.0.0.1',6567); 'join issued'" >> "$OUT" 2>&1
sleep 15
agent-browser eval "JSON.stringify({isGame:window.__game.state.isGame,netActive:window.__game.net.netActive(),loaded:window.__game.net.netClientLoaded()})" >> "$OUT" 2>&1

log "=== [C] chat open + Tab mode cycle (Java L79-81 / enum L321-352) ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 0.7
agent-browser eval "JSON.stringify({chatShown:window.__game.UI.chatfrag.shown(),mode:window.__game.UI.chatfrag.mode,field:window.__game.UI.chatfrag.chatfield.getText()})" >> "$OUT" 2>&1
agent-browser press Tab >> "$OUT" 2>&1
sleep 0.4
agent-browser eval "JSON.stringify({mode1:window.__game.UI.chatfrag.mode,field1:window.__game.UI.chatfrag.chatfield.getText()})" >> "$OUT" 2>&1
agent-browser press Tab >> "$OUT" 2>&1
sleep 0.4
agent-browser eval "JSON.stringify({mode2:window.__game.UI.chatfrag.mode,field2:window.__game.UI.chatfrag.chatfield.getText()})" >> "$OUT" 2>&1

log "=== [D] send team message (/t) ==="
agent-browser eval "window.__game.UI.chatfrag.chatfield.setText('/t web team message'); 'typed'" >> "$OUT" 2>&1
agent-browser press Enter >> "$OUT" 2>&1
sleep 1.2

log "=== [E] second normal message ==="
agent-browser press Enter >> "$OUT" 2>&1
sleep 0.7
agent-browser eval "JSON.stringify({chatShown2:window.__game.UI.chatfrag.shown()})" >> "$OUT" 2>&1
agent-browser eval "window.__game.UI.chatfrag.chatfield.setText('web port second message'); 'typed2'" >> "$OUT" 2>&1
agent-browser press Enter >> "$OUT" 2>&1
sleep 2
agent-browser eval "JSON.stringify({msgs:window.__game.UI.chatfrag.messages,history:window.__game.UI.chatfrag.history,fadetime:window.__game.UI.chatfrag.fadetime,chatShown:window.__game.UI.chatfrag.shown()})" >> "$OUT" 2>&1
agent-browser screenshot "$CTX/W24-4-05-chat-stack2.png" >> "$OUT" 2>&1

log "=== [F] player list Tab (DesktopInput L233-234) ==="
agent-browser press Tab >> "$OUT" 2>&1
sleep 0.8
agent-browser eval "JSON.stringify({listShown:window.__game.UI.listfrag.shown()})" >> "$OUT" 2>&1
agent-browser screenshot "$CTX/W24-4-06-playerlist-open.png" >> "$OUT" 2>&1

log "=== [G] player list state dump ==="
agent-browser eval "JSON.stringify({listShown:window.__game.UI.listfrag.shown(),players:window.__game.UI.listfrag.players,localEntry:{name:window.__game.UI.listfrag.players[0]&&window.__game.UI.listfrag.players[0].name,colorHex:window.__game.UI.listfrag.players[0]&&window.__game.UI.listfrag.players[0].colorHex,teamId:window.__game.UI.listfrag.players[0]&&window.__game.UI.listfrag.players[0].teamId,admin:window.__game.UI.listfrag.players[0]&&window.__game.UI.listfrag.players[0].admin,isLocal:window.__game.UI.listfrag.players[0]&&window.__game.UI.listfrag.players[0].isLocal}})" >> "$OUT" 2>&1

log "=== [H] count label text via element tree walk ==="
agent-browser eval "(()=>{const out=[];const walk=(el)=>{if(el==null)return;const t=(el.labelEl&&el.labelEl.textStr!=null)?el.labelEl.textStr:(el.textStr!=null?el.textStr:null);if(t&&String(t).length>0)out.push(String(t).slice(0,60));(el.children||[]).forEach(walk);};walk(window.__game.scene.root);return JSON.stringify(out.filter(x=>/player/i.test(x)).slice(0,5));})()" >> "$OUT" 2>&1

log "=== [I] Tab off ==="
agent-browser press Tab >> "$OUT" 2>&1
sleep 0.6
agent-browser eval "JSON.stringify({listShownAfter:window.__game.UI.listfrag.shown()})" >> "$OUT" 2>&1

log "=== [J] console evidence ==="
agent-browser console >> "$OUT" 2>&1

log "=== DONE ==="
cat "$OUT"
