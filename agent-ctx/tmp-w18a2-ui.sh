#!/bin/bash
# tiny helper: click sequence
S=W18-A2
click(){ agent-browser --session $S mouse move $1 $2 && agent-browser --session $S mouse down left && agent-browser --session $S mouse up left; sleep 0.4; }
