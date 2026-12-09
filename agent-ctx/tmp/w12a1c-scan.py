#!/usr/bin/env python3
"""W12-A1c: global scan for white text rows, then zoom."""
from PIL import Image
import sys

def scan(path, label, minwhite=20):
    img = Image.open(path).convert('RGBA')
    W, H = img.size
    px = img.load()
    print(f"== {label} {path} {W}x{H}")
    runs = []
    cur = None
    for y in range(H):
        white = sum(1 for x in range(0, W, 2) if px[x,y][3] > 60 and px[x,y][0] > 200 and px[x,y][1] > 200 and px[x,y][2] > 200)
        if white*2 > minwhite:
            if cur is None: cur = [y, y]
            cur[1] = y
        else:
            if cur: runs.append(tuple(cur)); cur = None
    if cur: runs.append(tuple(cur))
    for a, b in runs:
        # find x extent
        xs = [x for y in range(a, b+1) for x in range(0, W, 2)
              if px[x,y][3] > 60 and px[x,y][0] > 200 and px[x,y][1] > 200 and px[x,y][2] > 200]
        if xs:
            print(f"  white text rows {a}..{b} x=[{min(xs)}..{max(xs)}]")
        else:
            print(f"  white text rows {a}..{b}")

if __name__ == '__main__':
    scan('/home/z/my-project/agent-ctx/W12-D1-02a-settings-categories.png', 'ours settings')
    scan('/home/z/my-project/agent-ctx/evidence-orig-menu.png', 'vanilla menu')
    scan('/home/z/my-project/agent-ctx/W12-D1-01-menu.png', 'ours menu')
