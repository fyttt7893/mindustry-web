#!/bin/bash
# W8-E: enter game, capture minimap state + screenshot in one quick pass.
S=W8-E
agent-browser --session $S open http://localhost:3000/ >/dev/null 2>&1
ok=""
for i in $(seq 1 25); do
  sleep 6
  r=$(agent-browser --session $S eval "typeof __game" 2>/dev/null | tail -1)
  if [ "$r" = '"object"' ]; then ok=1; echo "[$i] booted"; break; fi
done
[ -z "$ok" ] && { echo "BOOT FAILED"; exit 1; }

c(){ agent-browser --session $S mouse move $1 $2 >/dev/null 2>&1; sleep 0.25; agent-browser --session $S mouse down left >/dev/null 2>&1; sleep 0.15; agent-browser --session $S mouse up left >/dev/null 2>&1; sleep 1.2; }
c 211 95   # Play
c 441 235  # Custom Game
c 163 216  # first map card
c 588 538  # Play

for i in $(seq 1 12); do
  sleep 2.5
  r=$(agent-browser --session $S eval "(()=>{try{return String(__game.state.isGame)}catch(e){return 'err'}})()" 2>/dev/null | tail -1)
  echo "[$i] isGame=$r"
  [ "$r" = '"true"' ] && break
done

# immediately: probe + screenshot
agent-browser --session $S screenshot /home/z/my-project/agent-ctx/W8-E-shot-ingame.png 2>&1 | tail -1
agent-browser --session $S eval "(()=>{const m=__game.renderer.minimap;const px=m.pixmap;const samples=[];let nz=0;if(px){for(let i=0;i<8;i++){const x=Math.floor(Math.random()*px.width),y=Math.floor(Math.random()*px.height);samples.push([x,y,(px.get(x,y)>>>0).toString(16)])}for(let i=0;i<px.pixels.length;i+=997){if((px.pixels[i]>>>24)!==0)nz++}}const r=m.getRegion();return JSON.stringify({pix:!!px,pw:px&&px.width,ph:px&&px.height,tex:!!m.texture,texGl:!!(m.texture&&m.texture.glTexture),tw:m.texture&&m.texture.width,th:m.texture&&m.texture.height,reg:r?{u:+r.u.toFixed(3),v:+r.v.toFixed(3),u2:+r.u2.toFixed(3),v2:+r.v2.toFixed(3),w:r.width,h:r.height}:null,nz,samples})})()" 2>&1 | tail -2
