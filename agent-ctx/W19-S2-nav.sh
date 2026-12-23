#!/bin/bash
# W19-S2 session helpers (browser lock must be held by W19-S2 while using).
S=W19-S2
D=/home/z/my-project/agent-ctx
AB="agent-browser --session $S"

probe() { $AB eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^(TextButton|ImageButton|TextField|Label|Button|CheckBox|Slider)$/.test(el.constructor?.name||'')){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});const t=String(el.getText?.()??el.textStr??el.text??'').trim();if(t||el.constructor.name==='ImageButton')out.push(el.constructor.name+' \"'+t.slice(0,26)+'\" '+Math.round(c.x)+','+Math.round(c.y));}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\n')})()"; }

# click an element by its stage-space center (from probe output: "Name 'text' x,y")
clickxy() { $AB mouse move $1 $2 >/dev/null && $AB mouse down left >/dev/null && $AB mouse up left >/dev/null; }

# fireClick by exact button label (bypasses DOM chain; A6-R1 method)
fire() { $AB eval "(() => {const out=[];const walk=(e)=>{(e.children||[]).forEach(walk);if(e.constructor&&e.constructor.name==='TextButton'){const l=(e.children||[]).find(c=>c.constructor&&c.constructor.name==='Label');if(l&&String(l.textStr)==='$1'){e.fireClick();out.push('fired $1');}}};walk(__game.scene.root);return out.length?out.join():'MISSING $1';})()"; }

shot() { $AB screenshot "$D/W19-S2-$1.png" >/dev/null && echo "shot $1 $(date -u +%H:%M:%S)"; }

state() { $AB eval "(() => { const g=window.__game; return JSON.stringify({menu:g.state.isMenu, game:g.state.isGame, units:(g.Groups?Array.from(g.Groups.unit.all).length:0), playerUnit:(g.Vars&&g.Vars.player&&g.Vars.player.unit?g.Vars.player.unit().type.name:null)}); })()" 2>/dev/null; }
