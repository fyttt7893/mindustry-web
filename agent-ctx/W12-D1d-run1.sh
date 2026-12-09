#!/bin/bash
# W12-D1d run1 v2: GZ launch flow capture (viewport fix + launch btn fix + drag loop)
cd /home/z/my-project
A="timeout 90 agent-browser"
# 0. viewport MUST be set after any daemon relaunch
$A set viewport 1280 720 >/dev/null 2>&1
# 1. server
code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 4 http://127.0.0.1:3000)
if [ "$code" != "200" ]; then
  pkill -f "next dev" 2>/dev/null; sleep 1
  setsid nohup bun x next dev -p 3000 >> dev.log 2>&1 < /dev/null &
  for i in $(seq 1 30); do sleep 5; code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 http://127.0.0.1:3000); [ "$code" = "200" ] && break; done
fi
echo "SERVER http=$code"
if [ "$code" != "200" ]; then echo "SERVER FAILED - aborting"; exit 1; fi
# 2. open page, wait for game
$A open http://localhost:3000 >/dev/null
for i in $(seq 1 15); do sleep 3; r=$(timeout 30 agent-browser eval "typeof window.__game" 2>/dev/null | tr -d '"'); [ "$r" = "object" ] && break; done
echo "GAME boot=$r"
if [ "$r" != "object" ]; then echo "BOOT FAILED - aborting"; exit 1; fi
sleep 7
# 3. menu cursor + click Play
$A mouse move 900 400 >/dev/null; sleep 0.4
CUR_MENU=$(timeout 30 agent-browser eval "(()=>{const c=getComputedStyle(document.querySelector('canvas')).cursor;return c.length+':'+c.slice(-24);})()")
echo "CURSOR_MENU_BG=$CUR_MENU"
$A mouse move 243 185 >/dev/null; sleep 0.4
CUR_HOVER=$(timeout 30 agent-browser eval "(()=>{const c=getComputedStyle(document.querySelector('canvas')).cursor;return c.length+':'+c.slice(-24);})()")
echo "CURSOR_MENU_BUTTON=$CUR_HOVER"
$A mouse down left >/dev/null; $A mouse up left >/dev/null; sleep 1.3
$A mouse move 473 185 >/dev/null; $A mouse down left >/dev/null; $A mouse up left >/dev/null; sleep 2.2
# 4. first-run campaign dialog?
D=$(timeout 60 agent-browser eval "$(cat agent-ctx/W12-D1b-uidump.js)")
if echo "$D" | grep -q "Select Starting Campaign"; then
  $A mouse move 477 300 >/dev/null; $A mouse down left >/dev/null; $A mouse up left >/dev/null; sleep 1
  $A mouse move 640 680 >/dev/null; $A mouse down left >/dev/null; $A mouse up left >/dev/null; sleep 2.5
  echo "FIRST-RUN campaign dialog handled"
fi
# 5. planet dialog: verify front + sector selected
SEL=$(timeout 30 agent-browser eval "(__g=>{const c=__g.UI.campaign; return c&&c.planet? c.planet.name+' sel='+(c.selected?c.selected.name():'NULL'):'no-dialog';})(window.__game)")
echo "PLANET=$SEL"
D=$(timeout 60 agent-browser eval "$(cat agent-ctx/W12-D1b-uidump.js)")
echo "$D" > agent-ctx/W12-D1d-run1-dump1.json
if ! echo "$D" | grep -q "Tech Tree"; then echo "PLANET DIALOG NOT FRONT - dump saved"; fi
if echo "$SEL" | grep -q "NULL"; then
  timeout 30 agent-browser eval "(__g=>{__g.UI.campaign.selectSector(__g.UI.campaign.planet.getStartSector()); return 'selected '+__g.UI.campaign.selected.name();})(window.__game)"
  sleep 1.2
fi
$A screenshot agent-ctx/W12-D1d-12-gz-selected.png >/dev/null
# 6. find Launch button (TextButton 'Launch', center area) and click
D=$(timeout 60 agent-browser eval "$(cat agent-ctx/W12-D1b-uidump.js)")
echo "$D" > agent-ctx/W12-D1d-run1-dump2.json
LX=$(echo "$D" | python3 -c "
import json,sys
d=json.loads(json.loads(sys.stdin.read()))
cands=[e for e in d if e['cls']=='TextButton' and e['t'].strip() in ('Launch','Resume','Go')]
if not cands: cands=[e for e in d if e['cls']=='TextButton' and 'launch' in e['t'].lower()]
print(f\"{cands[0]['x']} {cands[0]['y']}\" if cands else 'None None')")
echo "LAUNCH_BTN=$LX"
set -- $LX
if [ "$1" != "None" ]; then
  $A mouse move $1 $2 >/dev/null; $A mouse down left >/dev/null; $A mouse up left >/dev/null
else
  # fallback: programmatic launch
  timeout 30 agent-browser eval "window.__game.UI.campaign.playSelected()"
fi
# 7. wait for in-game
ING=0
for i in $(seq 1 30); do sleep 4; r=$(timeout 30 agent-browser eval "window.__game&&window.__game.state.isGame" 2>/dev/null); [ "$r" = "true" ] && ING=1 && break; done
echo "IN_GAME=$ING after $((i*4))s"
if [ "$ING" != "1" ]; then echo "LAUNCH FAILED"; exit 1; fi
sleep 9
# 8. initial camera evidence
$A screenshot agent-ctx/W12-D1d-13-gz-initial-cam.png >/dev/null
timeout 30 agent-browser eval "(__g=>{const cam=__g.renderer.camera; const t=__g.state.map; return JSON.stringify({camx:+cam.position.x.toFixed(1),camy:+cam.position.y.toFixed(1),camTileX:Math.round(cam.position.x/8),camTileY:Math.round(cam.position.y/8),scale:+__g.renderer.getScale().toFixed(3),map:t?t.name+' '+t.width+'x'+t.height:'?',waveTimer:__g.state.rules.waveTimer,waves:__g.state.rules.waves,winWave:__g.state.rules.winWave,campaign:__g.state.isCampaign});})(window.__game)"
# 9. cursor on ground
$A mouse move 640 360 >/dev/null; sleep 0.5
CUR_GROUND=$(timeout 30 agent-browser eval "(()=>{const c=getComputedStyle(document.querySelector('canvas')).cursor;return c.length+':'+c.slice(-24);})()")
echo "CURSOR_GZ_GROUND=$CUR_GROUND"
# 10. drag loop toward core world (1032,440)
for it in 1 2 3 4 5; do
  CAM=$(timeout 30 agent-browser eval "(__g=>{const cam=__g.renderer.camera; return Math.round(cam.position.x)+' '+Math.round(cam.position.y)+' '+__g.renderer.getScale().toFixed(3);})(window.__game)")
  echo "CAM[$it]=$CAM"
  read -r DX DY <<< $(python3 - "$CAM" <<'EOF'
import sys
parts = sys.argv[1].split()
x,y,z = float(parts[0]), float(parts[1]), float(parts[2])
dx = 1032-x; dy = 440-y
if abs(dx)<40 and abs(dy)<40: print("0 0"); raise SystemExit
mx = max(-500,min(500,-dx*z)); my = max(-400,min(400,-dy*z))
ex = int(max(5,min(1275,640+mx))); ey = int(max(5,min(715,360+my)))
print(ex, ey)
EOF
) || break
  if [ "$DX" = "0" ]; then break; fi
  $A mouse move 640 360 >/dev/null; $A mouse down left >/dev/null; $A mouse move $DX $DY >/dev/null; $A mouse up left >/dev/null; sleep 1.6
done
timeout 30 agent-browser eval "(__g=>{const cam=__g.renderer.camera; return 'camFinal='+Math.round(cam.position.x)+' '+Math.round(cam.position.y)+' (tile '+Math.round(cam.position.x/8)+','+Math.round(cam.position.y/8)+')';})(window.__game)"
$A screenshot agent-ctx/W12-D1d-14-gz-core.png >/dev/null
# 11. crops
python3 - <<'EOF'
from PIL import Image
img = Image.open('agent-ctx/W12-D1d-14-gz-core.png')
img.crop((0, 0, 360, 240)).resize((1080, 720), Image.NEAREST).save('agent-ctx/W12-D1d-15-gz-hud-topleft-3x.png')
img.crop((0, 0, 160, 160)).resize((640, 640), Image.NEAREST).save('agent-ctx/W12-D1d-16-gz-minimap-4x.png')
img.crop((0, 0, 1280, 90)).save('agent-ctx/W12-D1d-15b-gz-hud-topstrip.png')
print('crops ok')
EOF
# 12. hover core building -> cursor + screenshot
COREINFO=$(timeout 30 agent-browser eval "(__g=>{const b=__g.world.build(129,55); if(!b) return 'no-core'; const s=__g.renderer.worldToScreen(b.x,b.y); return b.block.name+' screen='+Math.round(s.x)+' '+Math.round(s.y);})(window.__game)")
echo "CORE=$COREINFO"
SX=$(echo "$COREINFO" | grep -oE "screen=[0-9-]+ [0-9-]+" | cut -d= -f2)
if [ -n "$SX" ]; then
  set -- $SX
  $A mouse move $1 $2 >/dev/null; sleep 0.6
  CUR_CORE=$(timeout 30 agent-browser eval "(()=>{const c=getComputedStyle(document.querySelector('canvas')).cursor;return c.length+':'+c.slice(-24);})()")
  echo "CURSOR_OVER_CORE=$CUR_CORE"
  $A screenshot agent-ctx/W12-D1d-17-gz-core-hover.png >/dev/null
fi
# 13. wave/HUD label state
timeout 60 agent-browser eval "$(cat agent-ctx/W12-D1b-uidump.js)" > agent-ctx/W12-D1d-run1-dump3.json
python3 -c "
import json
d=json.loads(json.loads(open('agent-ctx/W12-D1d-run1-dump3.json').read()))
hits=[e for e in d if e['w']>0 and any(k in e['t'].lower() for k in ['wave','fps','mem','tutorial','objective'])]
for e in hits: print('HUD:', e['t'][:50].replace(chr(10),' '), '|', e['x'], e['y'])"
# 14. pause menu + quit to menu
$A press Escape >/dev/null; sleep 1.3
$A screenshot agent-ctx/W12-D1d-18-gz-pausemenu.png >/dev/null
D=$(timeout 60 agent-browser eval "$(cat agent-ctx/W12-D1d-dump2.js)")
echo "$D" > agent-ctx/W12-D1d-run1-dump4.json
QX=$(echo "$D" | python3 -c "
import json,sys
d=json.loads(json.loads(sys.stdin.read()))
q=[e for e in d if e.get('n')=='quit']
print(f\"{q[0]['x']} {q[0]['y']}\" if q else 'None None')")
set -- $QX
if [ "$1" != "None" ]; then
  $A mouse move $1 $2 >/dev/null; $A mouse down left >/dev/null; $A mouse up left >/dev/null; sleep 1.4
  $A screenshot agent-ctx/W12-D1d-19-gz-quitconfirm.png >/dev/null
  timeout 60 agent-browser eval "$(cat agent-ctx/W12-D1d-dump2.js)" > agent-ctx/W12-D1d-run1-dump5.json
  OX=$(python3 -c "
import json
d=json.loads(json.loads(open('agent-ctx/W12-D1d-run1-dump5.json').read()))
o=[e for e in d if e['cls']=='TextButton' and e['t'].strip() in ('OK','Yes')]
print(f\"{o[0]['x']} {o[0]['y']}\" if o else 'None None')")
  set -- $OX
  if [ "$1" != "None" ]; then
    $A mouse move $1 $2 >/dev/null; $A mouse down left >/dev/null; $A mouse up left >/dev/null; sleep 3.5
  fi
fi
# 15. console errors
timeout 60 agent-browser console > agent-ctx/W12-D1d-console-gz.txt 2>&1
echo "RUN1 DONE"
