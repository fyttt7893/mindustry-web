#!/usr/bin/env python3
"""W13-D1b crop utility: crop rect + nearest-neighbor upscale.
Usage: python3 W13-D1b-crop.py <in.png> <x,y,w,h> <scale> <out.png>"""
import sys
from PIL import Image

inp, rect, scale, out = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4]
x, y, w, h = map(int, rect.split(','))
im = Image.open(inp)
im = im.crop((x, y, x + w, y + h))
if scale > 1:
    im = im.resize((w * scale, h * scale), Image.NEAREST)
im.save(out)
print(f"{out}: {im.size} from {inp} rect=({x},{y},{w},{h}) x{scale}")
