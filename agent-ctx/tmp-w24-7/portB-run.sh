#!/bin/bash
# W24-7 port B-run: sampler + programmatic show + REAL Back-button click
L=/home/z/my-project/agent-ctx/W24-browser.lock
agent-browser(){ command agent-browser "$@"; }
flock -w 900 $L agent-browser eval "window.__game.UI.settings.hide();'hidden'"
sleep 0.8
flock -w 900 $L agent-browser eval "$(cat /home/z/my-project/agent-ctx/tmp-w24-7/sampler-install2.js)"
flock -w 900 $L agent-browser eval "window.__sampler.add(20,'show',function(){window.__game.UI.settings.show()});'planned B'"
# wait until 55 frames recorded (settings open steady)
for i in $(seq 1 60); do
  n=$(flock -w 900 $L agent-browser eval "window.__sampler?window.__sampler.series.length:-1" 2>/dev/null | tr -d '"')
  if [ "$n" -ge 55 ] 2>/dev/null; then break; fi
  sleep 0.2
done
echo "frames_before_click=$n"
# real click on Back (450,660)
flock -w 900 $L agent-browser mouse move 450 660
flock -w 900 $L agent-browser mouse down left
flock -w 900 $L agent-browser mouse up left
# mark + wait until >=140 frames
flock -w 900 $L agent-browser eval "window.__sampler.marks.push({at:window.__sampler.series.length, ev:'clickBack', t:Math.round(performance.now()-window.__sampler.t0)});'clicked'"
for i in $(seq 1 80); do
  n=$(flock -w 900 $L agent-browser eval "window.__sampler?window.__sampler.series.length:-1" 2>/dev/null | tr -d '"')
  if [ "$n" -ge 140 ] 2>/dev/null; then break; fi
  sleep 0.2
done
echo "frames_end=$n"
sleep 0.3
flock -w 900 $L agent-browser eval "window.__sampler.stop();window.__sampler.dump()" > /home/z/my-project/agent-ctx/tmp-w24-7/portB.txt 2>&1
head -c 900 /home/z/my-project/agent-ctx/tmp-w24-7/portB.txt
