#!/bin/bash
# W24-4 FINAL flow part 2: player list + dumps.
OUT=/home/z/my-project/agent-ctx/W24-4-final3.log
CTX=/home/z/my-project/agent-ctx
log() { echo "$@" >> "$OUT"; }
: > "$OUT"

log "=== [G] Tab -> open player list ==="
agent-browser press Tab >> "$OUT" 2>&1
sleep 1.5
agent-browser eval "JSON.stringify({listShown:window.__game.UI.listfrag.shown(),ev:window.__ev.slice(-3)})" >> "$OUT" 2>&1
agent-browser screenshot "$CTX/W24-4-02-playerlist.png" >> "$OUT" 2>&1

log "=== [H] playerlist state + count label via element walk ==="
agent-browser eval "JSON.stringify({listShown:window.__game.UI.listfrag.shown(),players:window.__game.UI.listfrag.players,search:window.__game.UI.listfrag.search&&window.__game.UI.listfrag.search.getText()})" >> "$OUT" 2>&1
agent-browser eval "(()=>{const out=[];const walk=(el)=>{if(el==null)return;const t=(el.labelEl&&el.labelEl.textStr!=null)?el.labelEl.textStr:(el.textStr!=null?el.textStr:null);if(t&&String(t).length>0)out.push(String(t).slice(0,48));(el.children||[]).forEach(walk);};const lf=window.__game.UI.listfrag;walk(lf.content);walk(lf.cont||lf);return JSON.stringify(out)})()" >> "$OUT" 2>&1

log "=== [I] search-filtered: count label must stay total ==="
agent-browser eval "window.__game.UI.listfrag.search.setText('zzz-no-match'); 'set'" >> "$OUT" 2>&1
sleep 1.5
agent-browser eval "(()=>{const out=[];const walk=(el)=>{if(el==null)return;const t=(el.labelEl&&el.labelEl.textStr!=null)?el.labelEl.textStr:(el.textStr!=null?el.textStr:null);if(t&&String(t).length>0)out.push(String(t).slice(0,48));(el.children||[]).forEach(walk);};const lf=window.__game.UI.listfrag;walk(lf.cont||lf);return JSON.stringify({listShown:lf.shown(),visibleRowTexts:out})})()" >> "$OUT" 2>&1
agent-browser eval "window.__game.UI.listfrag.search.setText(''); 'reset'" >> "$OUT" 2>&1
sleep 1

log "=== [J] Tab -> close player list ==="
agent-browser press Tab >> "$OUT" 2>&1
sleep 1
agent-browser eval "JSON.stringify({listShownAfter:window.__game.UI.listfrag.shown(),ev:window.__ev.slice(-4)})" >> "$OUT" 2>&1
agent-browser screenshot "$CTX/W24-4-03-playerlist-closed.png" >> "$OUT" 2>&1

log "=== [K] FINAL JSON dump (chatfrag + listfrag) ==="
agent-browser eval "JSON.stringify({chatfrag:{shown:window.__game.UI.chatfrag.shown(),mode:window.__game.UI.chatfrag.mode,messages:window.__game.UI.chatfrag.messages,history:window.__game.UI.chatfrag.history,fadetime:window.__game.UI.chatfrag.fadetime,scrollPos:window.__game.UI.chatfrag.scrollPos},listfrag:{shown:window.__game.UI.listfrag.shown(),players:window.__game.UI.listfrag.players}})" >> "$OUT" 2>&1

cat "$OUT"
