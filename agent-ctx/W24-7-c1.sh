#!/usr/bin/env bash
# W24-7 variant C1 — Graphics category: real-click path
# settings → Graphics → wheel-scroll → toggle VSync + Display Effects (+Draw Darkness/Lighting)
# → Back → Back, rAF sampler running throughout; dump brightness series to JSON.
set -u
LOCK=/home/z/my-project/agent-ctx/W24-browser.lock
OUT=/home/z/my-project/agent-ctx/W24-7-portC1.json
ab() { agent-browser "$@"; }   # NOTE: run this script as:
#   flock -w 900 /home/z/my-project/agent-ctx/W24-browser.lock bash agent-ctx/W24-7-c1.sh
# (the WHOLE script runs under ONE browser-lock hold so no other agent can interleave)

# 1) ensure menu, open settings, locate the Graphics category button → "GX GY"
LOC=$(ab eval "(async()=>{
  const g=window.__game;
  if(!g.state.isMenu) return 'ERR NOT-MENU';
  g.UI.settings.show();
  await new Promise(r=>setTimeout(r,1300));
  const out=[]; const walk=(el)=>{ const c=(el.getChildren&&el.getChildren())||[];
    for(const ch of c){ let txt=null; try{ if(typeof ch.getText==='function') txt=ch.getText(); }catch(e){}
      if(txt==='Graphics' && ch.getWidth()>100 && ch.getHeight()>30){ const p=ch.localToStageCoordinates({x:ch.getWidth()/2,y:ch.getHeight()/2}); out.push([Math.round(p.x),Math.round(p.y)]); }
      walk(ch); } }; walk(g.scene.getElements());
  return out.length? out[0][0]+' '+out[0][1] : 'ERR NOT-FOUND';
})()")
echo "LOC=$LOC"
GX=$(echo "$LOC" | cut -d' ' -f1); GY=$(echo "$LOC" | cut -d' ' -f2)
[ "$GX" = "ERR" ] || [ -z "$GX" ] && { echo "ERROR: graphics button not found: $LOC"; exit 1; }

# 2) start sampler
ab eval "(()=>{const src=document.querySelector('canvas'); const s2=document.createElement('canvas'); s2.width=64; s2.height=36; const ctx=s2.getContext('2d',{willReadFrequently:true}); const frames=[]; let run=true; const loop=()=>{ if(!run) return; ctx.clearRect(0,0,64,36); ctx.drawImage(src,0,0,64,36); const d=ctx.getImageData(0,0,64,36).data; let s=0,n=0; for(let i=0;i<d.length;i+=4){s+=d[i]+d[i+1]+d[i+2];n++;} frames.push([Math.round(performance.now()),Math.round((s/n)*100)/100]); requestAnimationFrame(loop); }; requestAnimationFrame(loop); window.__s7={frames,stop(){run=false;}}; return 'SAMPLER-ON'})()" >/dev/null

# 3) real click on Graphics category
ab mouse move "$GX" "$GY" && ab mouse down && ab mouse up

# 4) wheel-scroll down inside the pane twice, then locate toggle checkboxes
ab mouse wheel 900 >/dev/null; sleep 0.3; ab mouse wheel 900 >/dev/null
sleep 0.5
TOG=$(ab eval "(async()=>{ await new Promise(r=>setTimeout(r,500));
  const want=/^(VSync|Display Effects|Draw Darkness\/Lighting)$/;
  const rows=[]; const walk=(el)=>{ const c=(el.getChildren&&el.getChildren())||[];
    for(const ch of c){ let txt=null; try{ if(typeof ch.getText==='function') txt=ch.getText(); }catch(e){}
      if(txt&&want.test(txt)){ const par=ch.parent;
        const pp=par?par.localToStageCoordinates({x:0,y:par.getHeight()/2}):null;
        rows.push(txt+' '+Math.round(pp.x)+' '+Math.round(pp.y)+' '+Math.round(par.getWidth())); }
      walk(ch); } }; walk(window.__game.scene.getElements());
  return rows.join(';');
})()")
echo "TOGGLES=$TOG"
IFS=';' read -ra ROWS <<< "$TOG"
for row in "${ROWS[@]}"; do
  read -r T TX TY TW <<< "$row"
  [ -n "$TX" ] || continue
  CX=$((TX + 24))   # checkbox box sits at the left edge of the CheckBox row
  echo "click toggle [$T] box at ($CX,$TY) rowW=$TW"
  ab mouse move "$CX" "$TY" && ab mouse down && ab mouse up
  sleep 0.5
done

# 5) Back → category menu
ab mouse move 450 660 && ab mouse down && ab mouse up
sleep 0.8
# 6) Back → hide → menu
ab mouse move 450 660 && ab mouse down && ab mouse up

# 7) settle + stop sampler + dump
ab eval "(async()=>{await new Promise(r=>setTimeout(r,2800)); window.__s7.stop(); await new Promise(r=>setTimeout(r,150)); const f=window.__s7.frames; return JSON.stringify({menu:window.__game.state.isMenu,n:f.length,frames:f});})()" > "$OUT"
echo "--- dump head:"
head -c 300 "$OUT"
echo
