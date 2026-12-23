#!/usr/bin/env bash
# W24-7 variant C4 — in-game path: startGame → real Esc → click Settings in the
# pause menu → hit-tested Back → (pause menu back) → real Esc to resume.
# rAF sampler runs throughout; dump JSON at the end.
set -u
OUT=/home/z/my-project/agent-ctx/W24-7-portC4.json
ab() { agent-browser "$@"; }

# ---- enter a game (API per brief), sampler starts BEFORE Esc -----------------
S=$(ab eval "(async()=>{
  const g=window.__game;
  if(!g.state.isMenu) return 'ERR NOT-MENU';
  const map=g.maps.all.find(m=>m.fi.name()==='caldera.msav');
  if(!map) return 'ERR NO-MAP';
  g.startGame(map, {});
  await new Promise(r=>setTimeout(r,30000));
  return g.state.isGame? 'INGAME st='+g.state.st : 'ERR st='+g.state.st;
})()")
echo "startGame: $S"
case "$S" in INGAME*) ;; *) echo "ERROR: game did not start"; exit 1;; esac

# ---- start sampler -------------------------------------------------------------
ab eval "(()=>{const src=document.querySelector('canvas'); const s2=document.createElement('canvas'); s2.width=64; s2.height=36; const ctx=s2.getContext('2d',{willReadFrequently:true}); const frames=[]; let run=true; const loop=()=>{ if(!run) return; ctx.clearRect(0,0,64,36); ctx.drawImage(src,0,0,64,36); const d=ctx.getImageData(0,0,64,36).data; let s=0,n=0; for(let i=0;i<d.length;i+=4){s+=d[i]+d[i+1]+d[i+2];n++;} frames.push([Math.round(performance.now()),Math.round((s/n)*100)/100]); requestAnimationFrame(loop); }; requestAnimationFrame(loop); window.__s7={frames,stop(){run=false;}}; return 'SAMPLER-C4-ON'})()" >/dev/null
sleep 1

# ---- real Esc → pause menu ------------------------------------------------------
ab press Escape
sleep 1.5

# ---- locate + click the pause menu Settings button ------------------------------
SET=$(ab eval "(async()=>{
  const g=window.__game; const sc=g.scene;
  const cands=[]; const walk=(el)=>{ const c=(el.getChildren&&el.getChildren())||[];
    for(const ch of c){ let txt=null; try{ if(typeof ch.getText==='function') txt=ch.getText(); }catch(e){}
      if(txt==='Settings' && ch.getWidth()>100 && ch.getHeight()>30) cands.push(ch);
      walk(ch); } }; walk(sc.getElements());
  for(const b of cands){
    const cx=b.localToStageCoordinates({x:b.getWidth()/2,y:b.getHeight()/2});
    const hit=sc.hit(cx.x,cx.y,true);
    let e=hit, ok=false; while(e){ if(e===b){ok=true;break;} e=e.parent; }
    if(ok) return Math.round(cx.x)+' '+Math.round(cx.y);
  }
  return 'ERR SETTINGS-NOT-HITTABLE';
})()")
echo "pause Settings btn: $SET"
SX=$(echo "$SET" | cut -d' ' -f1); SY=$(echo "$SET" | cut -d' ' -f2)
[ "$SX" = "ERR" ] || [ -z "$SX" ] && { echo "ERROR: $SET"; exit 1; }
ab mouse move "$SX" "$SY" && ab mouse down && ab mouse up
sleep 1.5

# ---- Back (hit-tested) → back to pause menu -------------------------------------
BK=$(ab eval "(()=>{
  const g=window.__game; const sc=g.scene;
  const cands=[]; const walk=(el)=>{ const c=(el.getChildren&&el.getChildren())||[];
    for(const ch of c){ let txt=null; try{ if(typeof ch.getText==='function') txt=ch.getText(); }catch(e){}
      if(txt==='Back' && ch.getWidth()>150 && ch.getHeight()>50) cands.push(ch);
      walk(ch); } }; walk(sc.getElements());
  for(const b of cands){
    const cx=b.localToStageCoordinates({x:b.getWidth()/2,y:b.getHeight()/2});
    const hit=sc.hit(cx.x,cx.y,true);
    let e=hit, ok=false; while(e){ if(e===b){ok=true;break;} e=e.parent; }
    if(ok) return Math.round(cx.x)+' '+Math.round(cx.y);
  }
  return 'ERR BACK-NOT-HITTABLE';
})()")
echo "Back btn: $BK"
BX=$(echo "$BK" | cut -d' ' -f1); BY=$(echo "$BK" | cut -d' ' -f2)
[ "$BX" = "ERR" ] || [ -z "$BX" ] && { echo "ERROR: $BK"; exit 1; }
ab mouse move "$BX" "$BY" && ab mouse down && ab mouse up

# ---- settle, verify pause-menu world is back, then Esc to resume ---------------
sleep 2.2
ab press Escape
sleep 2

# ---- stop sampler + dump --------------------------------------------------------
ab eval "(async()=>{await new Promise(r=>setTimeout(r,1500)); window.__s7.stop(); await new Promise(r=>setTimeout(r,120)); const f=window.__s7.frames; return JSON.stringify({st:window.__game.state.st,game:window.__game.state.isGame,n:f.length,frames:f});})()" > "$OUT"
echo "--- dump head:"
head -c 260 "$OUT"; echo
