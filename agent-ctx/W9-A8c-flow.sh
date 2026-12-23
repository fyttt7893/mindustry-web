#!/bin/bash
# W9-A8c: launch The Onset (Erekir) via campaign flow, park unit at a vent patch.
# usage: W9-A8c-flow.sh        (assumes fresh main menu)
S=agent-browser
ID=W9-A8c
ctx=/home/z/my-project/agent-ctx
$S --session $ID open http://localhost:3000/ >/dev/null 2>&1
sleep 9
$S --session $ID set viewport 1280 800 >/dev/null 2>&1
sleep 1
click() { $S --session $ID mouse move $1 $2 >/dev/null; sleep 0.5; $S --session $ID mouse down left >/dev/null; sleep 0.25; $S --session $ID mouse up left >/dev/null; sleep $3; }
click 243 225 1.8    # Play
click 473 225 2.5    # Campaign
click 771 300 1.2    # Erekir card
click 640 760 3      # OK
click 640 767 9      # Launch (The Onset preselected)
$S --session $ID screenshot $ctx/W9-A8c-flow-launch.png
