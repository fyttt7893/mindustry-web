#!/usr/bin/env python3
"""W12-A1c: find outline-font text (white body) and characterize the ring
around it: pixels near #3f3f3f (63,63,63) per row, plus white counts."""
from PIL import Image
import sys

def near(c, t, tol=12):
    return all(abs(c[i] - t[i]) <= tol for i in range(3))

def analyze(path, label, crop, out=None):
    img = Image.open(path).convert('RGBA')
    if crop:
        img = img.crop(crop)
    W, H = img.size
    px = img.load()
    print(f"== {label} {path} crop={crop} size={W}x{H}")
    best = []
    for y in range(H):
        white = sum(1 for x in range(W) if px[x,y][3] > 60 and px[x,y][0] > 200 and px[x,y][1] > 200 and px[x,y][2] > 200)
        if white > 8:
            best.append(y)
    if not best:
        print("  (no white text rows found)")
        return
    y0, y1 = best[0], best[-1]
    print(f"  white text rows: {y0}..{y1} (in-crop)")
    for y in range(max(0, y0-6), min(H, y1+7)):
        ring = 0; white = 0; otherdark = 0; ringX = []
        for x in range(W):
            r, g, b, a = px[x, y]
            if a <= 60: continue
            if r > 200 and g > 200 and b > 200:
                white += 1
            elif near((r,g,b), (63,63,63), 18):
                ring += 1; ringX.append(x)
        xr = f"[{ringX[0]}..{ringX[-1]}]" if ringX else ""
        print(f"  y={y:4d} ring(#3f±18)={ring:4d} white={white:4d} {xr}")
    if out:
        img.crop((0, max(0,y0-6), W, min(H,y1+7))).resize((W*4, (min(H,y1+7)-max(0,y0-6))*4), Image.NEAREST).save(out)
        print(f"  saved {out}")

if __name__ == '__main__':
    analyze('/home/z/my-project/agent-ctx/W12-D1-02a-settings-categories.png', 'ours settings-title',
            (200, 60, 1200, 220), '/home/z/my-project/agent-ctx/tmp/w12a1c-ours-title.png')
    analyze('/home/z/my-project/agent-ctx/evidence-orig-menu.png', 'vanilla menu version text',
            (0, 900, 1280, 1050), '/home/z/my-project/agent-ctx/tmp/w12a1c-vanilla-ver.png')
