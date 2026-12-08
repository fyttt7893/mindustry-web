#!/bin/bash
# W18-A13: open editor via UI path (Editor -> New Map -> name -> OK), then run
# the eval passed as $2, then screenshot to $1.
P=$(cat /home/z/.agent-browser/W18-A13.pid 2>/dev/null)
[ -n "$P" ] && kill -9 "$P" 2>/dev/null
pkill -9 -f "agent-browser-chrome" 2>/dev/null
sleep 2
rm -f /home/z/.agent-browser/W18-A13.sock /home/z/.agent-browser/W18-A13.pid
AB="agent-browser --session W18-A13"
$AB open http://localhost:3000/ >/dev/null 2>&1
sleep 26
# click Editor
$AB eval "(()=>{let t=null;const w=(el)=>{if(el.constructor?.name==='TextButton'&&String(el.getText?.()??'')==='Editor')t=el;el.children?.forEach(w);};w(__game.scene.root,0);if(t){t.fireClick();return 1}return 0})()" >/dev/null 2>&1
sleep 2
# click New Map
$AB eval "(()=>{let t=null;const w=(el)=>{if(el.constructor?.name==='TextButton'&&String(el.getText?.()??'').includes('New Map'))t=el;el.children?.forEach(w);};w(__game.scene.root,0);if(t){t.fireClick();return 1}return 0})()" >/dev/null 2>&1
sleep 2
# set the LAST text field + click last OK
$AB eval "(()=>{const fs=[];const w=(el)=>{if(el.constructor?.name==='TextField')fs.push(el);el.children?.forEach(w);};w(__game.scene.root,0);if(!fs.length)return 0;fs[fs.length-1].setText('a13map'+(Date.now()%1000));return 1})()" >/dev/null 2>&1
sleep 1
$AB eval "(()=>{const oks=[];const w=(el)=>{if(el.constructor?.name==='TextButton'&&String(el.getText?.()??'')==='OK')oks.push(el);el.children?.forEach(w);};w(__game.scene.root,0);if(oks.length){oks[oks.length-1].fireClick();return 1}return 0})()" >/dev/null 2>&1
sleep 4
# run the caller's eval if provided
if [ -n "$2" ]; then
  $AB eval "$2" 2>/dev/null | head -2
  sleep 2
fi
$AB screenshot "$1" 2>/dev/null
echo "saved $1"
