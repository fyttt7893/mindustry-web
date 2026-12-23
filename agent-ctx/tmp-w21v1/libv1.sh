# W21-V1 helpers (sourced by v1.sh) — browser lock must be held.
unset AGENT_BROWSER_EXECUTABLE_PATH
A="agent-browser --session W21-V1"
R=/home/z/my-project/agent-ctx
CTX=$R/tmp-w21v1
PFX=$R/W21-V1-

log() { echo "[$(date +%H:%M:%S)] $*"; }
mem() { free -m | awk '/Mem:/{print $7}'; }
st() { $A eval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : (document.getElementById('prejs-splash')?'SPLASH':'none')" 2>/dev/null | rg '.' | tail -1; }
ev() { $A eval "$1" 2>/dev/null | rg '.' | tail -1; }
pval() { $A eval "$1" 2>/dev/null | rg '.' | tail -1; }
shot() { $A screenshot "${PFX}$1.png" >/dev/null 2>&1; local S=$(du -h "${PFX}$1.png" 2>/dev/null | cut -f1); log "  shot $1 ${S:-MISSING}"; }
# center crop: crop <srcBaseName> <w> <h> -> <srcBaseName>-z.png
crop() { python3 - "$R" "$1" "$2" "$3" <<'PYEOF'
import sys, os
from PIL import Image
r, name, w, h = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
# V1b: shot() saves under the W21-V1- prefix — crop must read/write it too
src = os.path.join(r, 'W21-V1-' + name + '.png'); dst = os.path.join(r, 'W21-V1-' + name + '-z.png')
try:
    im = Image.open(src); W, H = im.size
    l = max(0, (W - w)//2); t = max(0, (H - h)//2)
    im.crop((l, t, l+min(w,W), t+min(h,H))).save(dst)
    print('cropped', dst, os.path.getsize(dst))
except Exception as e:
    print('crop-fail', src, e)
PYEOF
}
# visible element rows (stage coords) matching text — "text|x,y" per line
# (V1b: agent-browser eval prints the result as ONE JSON-encoded line —
#  "text|x,y\ntext|x,y" with literal \n — anchored/per-line rg needs the
#  JSON string unwrapped to real newlines first, exactly like tmp-w20r4
#  lib.sh pval does.)
rows() { $A eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;} if(vis&&el.constructor&&/^(TextButton|ImageButton|Label|Button|CheckBox)$/.test(el.constructor.name||'')){const t=String(el.getText?.()??el.text??el.name??'').trim();if(t){const c=el.localToStageCoordinates?el.localToStageCoordinates({x:el.width/2,y:el.height/2}):null;if(c)out.push(t+'|'+Math.round(c.x)+','+Math.round(c.y));}}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\n');})()" 2>/dev/null | python3 -c "
import sys, json
s = sys.stdin.read().strip()
try:
    v = json.loads(s)
    if isinstance(v, list) and v and isinstance(v[-1], str): v = v[-1]
    if isinstance(v, str): s = v
except Exception:
    pass
print(s)"; }
# find row by substring (case-insens), echo "x,y"
findrow() { rows | rg -i "$1" | head -1 | python3 -c "import sys; l=sys.stdin.read().strip(); print(l.split('|')[1]) if '|' in l else print('')"; }
rclick() { $A mouse move $1 $2 >/dev/null 2>&1; sleep 0.2; $A mouse down left >/dev/null 2>&1; sleep 0.1; $A mouse up left >/dev/null 2>&1; sleep 0.5; }
# camera helpers (V1b: panning=true detaches the follow-camera — inputhandler
# L865 gates follow on !this.panning; without it the camera lerps back to the
# player unit 8%/frame (DesktopInput.java L283-290) and every shot drifts)
pan() { ev "(() => { const g=window.__game; g.control.input.panning=true; g.renderer.camera.position.set(${1:-0},${2:-0}); return 1; })()" >/dev/null; sleep 1.0; }
zoomto() { ev "(() => { const r=window.__game.renderer; r.targetscale=$1; r.camerascale=$1; return Math.round(r.camerascale*100)/100; })()" >/dev/null; sleep 0.9; }
camlog() { log "  cam $(ev '(() => { const c=window.__game.renderer.camera; return Math.round(c.position.x)+","+Math.round(c.position.y)+" z"+Math.round(window.__game.renderer.camerascale*100)/100; })()')"; }
