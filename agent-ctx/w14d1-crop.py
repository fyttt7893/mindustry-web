#!/usr/bin/env python3
"""W14-D1 crop helper: crop+zoom a region of a screenshot.
Usage: python3 w14d1-crop.py <src.png> <out.png> <x> <y> <w> <h> [zoom]
Coordinates are in canvas space (top-left origin) — same as screenshot pixels
when the screenshot is at device pixel ratio 1 (agent-browser default)."""
import sys
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
x, y, w, h = map(int, sys.argv[3:7])
zoom = int(sys.argv[7]) if len(sys.argv) > 7 else 3
im = Image.open(src)
im = im.crop((x, y, x + w, y + h))
im = im.resize((w * zoom, h * zoom), Image.NEAREST)
im.save(out)
print(f"{out}: {w}x{h} @({x},{y}) -> {w*zoom}x{h*zoom}")
