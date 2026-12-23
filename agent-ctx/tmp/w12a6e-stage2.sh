#!/bin/bash
# W12-A6e stage2: first-run OK -> serpulo planet -> drag/zoom -> erekir -> console
cd /home/z/my-project
UD='$(cat agent-ctx/W12-D1b-uidump.js)'

# 1. click the Serpulo card (label at 477,218; card ~320 wide -> click 477,330)
agent-browser mouse move 477 330 | tail -1
agent-browser mouse down left | tail -1
agent-browser mouse up left | tail -1
agent-browser wait 700 | tail -1
# 2. OK (640,760)
agent-browser mouse move 640 760 | tail -1
agent-browser mouse down left | tail -1
agent-browser mouse up left | tail -1
agent-browser wait 3500 | tail -1
agent-browser screenshot agent-ctx/W12-A6e-03-serpulo-initial.png | tail -1

# sectorTop text evidence (Ground Zero selected)
agent-browser eval "$(cat agent-ctx/W12-D1b-uidump.js)" > /tmp/a6e-uidump2.txt 2>&1
rg -o '"t":"[^"]{0,60}"' /tmp/a6e-uidump2.txt | tail -22

# 3. drag the planet (center -> lower-left)
agent-browser mouse move 700 380 | tail -1
agent-browser mouse down left | tail -1
agent-browser mouse move 640 420 | tail -1
agent-browser mouse move 580 460 | tail -1
agent-browser mouse move 520 500 | tail -1
agent-browser mouse up left | tail -1
agent-browser wait 900 | tail -1
agent-browser screenshot agent-ctx/W12-A6e-04-serpulo-dragged.png | tail -1

# 4. zoom in (wheel up) x4
agent-browser mouse move 640 400 | tail -1
agent-browser mouse wheel 0 -360 | tail -1
agent-browser mouse wheel 0 -360 | tail -1
agent-browser wait 1200 | tail -1
agent-browser screenshot agent-ctx/W12-A6e-05-serpulo-zoomin.png | tail -1

# 5. zoom out hard (clamp test at 0.5)
agent-browser mouse wheel 0 900 | tail -1
agent-browser mouse wheel 0 900 | tail -1
agent-browser wait 1200 | tail -1
agent-browser screenshot agent-ctx/W12-A6e-06-serpulo-zoomout-clamp.png | tail -1

echo "=== STAGE2 DONE ==="
