#!/bin/bash
# W21-V3 i9: browser mod import + load + place. Uses monkey-patched file input click.
cd /home/z/my-project/agent-ctx/tmp-w21v4
source ./lib.sh
A="agent-browser --session W21-i9"
shot() { $A screenshot "/home/z/my-project/agent-ctx/$1.png" >/dev/null 2>&1; log "shot $1"; }
pj2() { $A eval "$1" 2>/dev/null | python3 -c "
import json,sys
s=sys.stdin.read().strip()
try: d=json.loads(s); print(d if isinstance(d,str) else s)
except Exception: print(s)"; }

MOD="${1:-adamlolgaming-erekir-junctions}"
$A open "http://localhost:3000/" >/dev/null 2>&1
sleep 24
log "boot: $(st)"
# 1. monkey-patch input.click to inject our zip
pj2 "(() => {
  window.__modinjected = false;
  const orig = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function() {
    if(this.type==='file' && window.__modbytes && !window.__modinjected){
      const bytes = window.__modbytes;
      const f = new File([bytes], 'mod.zip', {type:'application/zip'});
      const dt = new DataTransfer();
      dt.items.add(f);
      this.files = dt.files;
      window.__modinjected = true;
      this.dispatchEvent(new Event('change', {bubbles:true}));
      return;
    }
    return orig.call(this);
  };
  return 'patched';
})()" >/dev/null
# fetch zip bytes into window.__modbytes
pj2 "fetch('http://localhost:3009/$MOD.zip').then(r=>r.arrayBuffer()).then(b=>{window.__modbytes=new Uint8Array(b);return 'bytes '+b.byteLength;})" >/dev/null
sleep 3
BYTES=$(pj2 "String(window.__modbytes ? window.__modbytes.length : 'none')")
log "zip bytes: $BYTES"
# 2. open Mods dialog (menu Mods button)
MB=$(walkrow | rg -i '^(TextButton)\|(Mods|模组)\|' | head -1)
log "mods btn: ${MB:-NOT-FOUND}"
if [ -n "$MB" ]; then C=$(rowxy "$MB"); rclick ${C% *} ${C#* }; sleep 1.6; fi
shot W21-V4-i9-$MOD-01-dialog
# 3. click Import Mod then Import File
IB=$(walkrow | rg -i '^(TextButton)\|(Import Mod|导入模组)\|' | head -1)
if [ -n "$IB" ]; then C=$(rowxy "$IB"); rclick ${C% *} ${C#* }; sleep 1.2; fi
FB=$(walkrow | rg -i '^(TextButton)\|(Import File|导入文件)\|' | head -1)
log "import file btn: ${FB:-NOT-FOUND}"
if [ -n "$FB" ]; then C=$(rowxy "$FB"); rclick ${C% *} ${C#* }; sleep 2.5; fi
shot W21-V4-i9-$MOD-02-afterimport
INJ=$(pj2 "String(window.__modinjected)")
log "injected: $INJ"
# 4. list mods (dialog rows)
LIST=$(pj2 "(() => { const out=[]; const walk=(el)=>{ const t=String(el.getText?.()??'').trim(); if(t&&t.length<50) out.push(t); (el.children||[]).forEach(walk);}; walk(__game.scene.root); return out.slice(0,40).join(' | '); })()")
log "ui text sample: $(echo "$LIST" | head -c 600)"
# 5. confirm reload prompt if any, then reload page
RB=$(walkrow | rg -i '^(TextButton)\|(Reload Now|OK|确定)\|' | head -1)
if [ -n "$RB" ]; then C=$(rowxy "$RB"); rclick ${C% *} ${C#* }; sleep 3; fi
$A open "http://localhost:3000/" >/dev/null 2>&1
sleep 26
log "reload boot: $(st)"
# 6. console check for mods loaded
$A console 2>/dev/null | grep -iE "\[mods\]" | head -6
shot W21-V4-i9-$MOD-03-reloaded
log "I9-DONE $MOD"
