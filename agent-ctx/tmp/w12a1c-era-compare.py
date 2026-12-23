#!/usr/bin/env python3
"""W12-A1c: compare outline-text ring ink between W9 (old direct-stroke code,
commit f492200) and W11/W12 (per-pixel pipeline, commit b36a760) screenshots."""
from PIL import Image

def near(c, t, tol):
    return all(abs(c[i] - t[i]) <= tol for i in range(3))

def analyze(path, label, box):
    img = Image.open(path).convert('RGBA').crop(box)
    W, H = img.size
    px = img.load()
    print(f"== {label} {path} crop={box}")
    tot_ring = tot_white = 0
    for y in range(H):
        ring = white = 0
        for x in range(W):
            r, g, b, a = px[x, y]
            if a <= 50: continue
            if r > 195 and g > 195 and b > 195: white += 1
            elif near((r, g, b), (63, 63, 63), 25): ring += 1
        tot_ring += ring; tot_white += white
        if ring or white:
            print(f"  y={box[1]+y:4d} ring={ring:4d} white={white:4d}")
    print(f"  TOTAL ring={tot_ring} white={tot_white}")

# W9 (old code): in-game HUD top-left — wave pane text (outline font)
analyze('/home/z/my-project/agent-ctx/W9-R1-ingame.png', 'W9 OLD-CODE wave text', (0, 0, 340, 120))
# W12 (new code): gz hud top-left crop from D1b
analyze('/home/z/my-project/agent-ctx/W12-D1b-19-gz-hud-topleft-crop.png', 'W12 NEW-CODE gz hud', (0, 0, 9999, 9999))
