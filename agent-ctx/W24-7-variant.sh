#!/usr/bin/env bash
# W24-7 generic port variant — CAT category + optional toggles + Back + Back.
# Usage: W24-7-variant.sh <CATEGORY> <TOGGLE_REGEX_OR_-> <OUTJSON> [WHEELS]
# Runs the WHOLE flow under ONE browser lock (no interleave by other agents):
#   menu baseline → settings.show() → click CATEGORY → [wheel N] → click toggles
#   → Back (hit-tested) → Back (hit-tested) → settle 2.6s → stop sampler → dump.
set -u
CAT="${1:?category}"; TOGRE="${2:--}"; OUT="${3:?outjson}"; WHEELS="${4:-0}"
ab() { agent-browser "$@"; }

# ---- start sampler + open settings + locate category button -------------------
LOC=$(ab eval "(async()=>{
  const g=window.__game;
  if(!g.state.isMenu) return 'ERR NOT-MENU';
  const src=document.querySelector('canvas');
  const s2=document.createElement('canvas'); s2.width=64; s2.height=36;
  const ctx=s2.getContext('2d',{willReadFrequently:true});
  const frames=[]; let run=true;
  const loop=()=>{ if(!run) return; ctx.clearRect(0,0,64,36); ctx.drawImage(src,0,0,64,36);
    const d=ctx.getImageData(0,0,64,36).data; let s=0,n=0;
    for(let i=0;i<d.length;i+=4){s+=d[i]+d[i+1]+d[i+2];n++;}
    frames.push([Math.round(performance.now()),Math.round((s/n)*100)/100]); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  window.__s7={frames,stop(){run=false;}};
  g.UI.settings.show();
  await new Promise(r=>setTimeout(r,1300));
  const findCat=(want)=>{ const out=[]; const walk=(el)=>{ const c=(el.getChildren&&el.getChildren())||[];
    for(const ch of c){ let txt=null; try{ if(typeof ch.getText==='function') txt=ch.getText(); }catch(e){}
      if(txt===want && ch.getWidth()>100 && ch.getHeight()>30){ const p=ch.localToStageCoordinates({x:ch.getWidth()/2,y:ch.getHeight()/2}); out.push([Math.round(p.x),Math.round(p.y)]); }
      walk(ch); } }; walk(g.scene.getElements()); return out; };
  const c=findCat('${CAT}');
  return c.length? c[0][0]+' '+c[0][1] : 'ERR CAT-NOT-FOUND';
})()")
echo "LOC=$LOC"
CX=$(echo "$LOC" | cut -d' ' -f1); CY=$(echo "$LOC" | cut -d' ' -f2)
[ "$CX" = "ERR" ] || [ -z "$CX" ] && { echo "ERROR: $LOC"; exit 1; }

# ---- real click on the category button ----------------------------------------
ab mouse move "$CX" "$CY" && ab mouse down && ab mouse up

# ---- optional wheel scroll inside the pane ------------------------------------
for i in $(seq 1 "${WHEELS}" 2>/dev/null); do ab mouse wheel 900 >/dev/null; sleep 0.3; done
[ "${WHEELS}" -gt 0 ] 2>/dev/null && sleep 0.6

# ---- locate + click toggles (checkbox box at parent row left edge) -------------
if [ "$TOGRE" != "-" ]; then
  TOG=$(ab eval "(async()=>{ await new Promise(r=>setTimeout(r,500));
    const want=/${TOGRE}/;
    const rows=[]; const walk=(el)=>{ const c=(el.getChildren&&el.getChildren())||[];
      for(const ch of c){ let txt=null; try{ if(typeof ch.getText==='function') txt=ch.getText(); }catch(e){}
        if(txt&&want.test(txt)&&ch.getWidth()<400&&ch.getHeight()<60){ const par=ch.parent;
          if(par&&typeof par.getWidth==='function'&&par.getWidth()>50){ const pp=par.localToStageCoordinates({x:0,y:par.getHeight()/2});
            rows.push(txt+'|'+Math.round(pp.x)+' '+Math.round(pp.y)); } }
        walk(ch); } }; walk(window.__game.scene.getElements());
    return rows.join(';');
  })()")
  echo "TOGGLES=$TOG"
  IFS=';' read -ra ROWS <<< "$TOG"
  for row in "${ROWS[@]}"; do
    T=$(echo "$row" | cut -d'|' -f1); CO=$(echo "$row" | cut -d'|' -f2)
    TX=$(echo "$CO" | cut -d' ' -f1); TY=$(echo "$CO" | cut -d' ' -f2)
    [ -n "$TX" ] || continue
    BX=$((TX + 24))
    echo "click toggle [$T] box at ($BX,$TY)"
    ab mouse move "$BX" "$TY" && ab mouse down && ab mouse up
    sleep 0.5
  done
fi

# ---- Back, then Back — each located via hit-tested 210x64 Back button ----------
for i in 1 2; do
  BK=$(ab eval "(async()=>{
    const g=window.__game; const sc=g.scene;
    const cands=[]; const walk=(el)=>{ const c=(el.getChildren&&el.getChildren())||[];
      for(const ch of c){ let txt=null; try{ if(typeof ch.getText==='function') txt=ch.getText(); }catch(e){}
        if(txt==='Back' && ch.getWidth()>150 && ch.getHeight()>50){ cands.push(ch); }
        walk(ch); } }; walk(sc.getElements());
    for(const b of cands){
      const cx=b.localToStageCoordinates({x:b.getWidth()/2,y:b.getHeight()/2});
      const hit=sc.hit(cx.x,cx.y,true);
      let e=hit, ok=false;
      while(e){ if(e===b){ok=true;break;} e=e.parent; }
      if(ok) return Math.round(cx.x)+' '+Math.round(cx.y);
    }
    return 'ERR BACK-NOT-HITTABLE';
  })()")
  echo "BACK[$i]=$BK"
  BX=$(echo "$BK" | cut -d' ' -f1); BY=$(echo "$BK" | cut -d' ' -f2)
  [ "$BX" = "ERR" ] || [ -z "$BX" ] && { echo "ERROR: $BK"; exit 1; }
  ab mouse move "$BX" "$BY" && ab mouse down && ab mouse up
  sleep 0.9
done

# ---- settle + stop sampler + dump ----------------------------------------------
ab eval "(async()=>{await new Promise(r=>setTimeout(r,2600)); window.__s7.stop(); await new Promise(r=>setTimeout(r,150)); const f=window.__s7.frames; return JSON.stringify({menu:window.__game.state.isMenu,n:f.length,frames:f});})()" > "$OUT"
echo "--- dump head:"
head -c 260 "$OUT"; echo
