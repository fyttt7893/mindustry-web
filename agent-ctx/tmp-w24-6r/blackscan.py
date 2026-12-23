#!/usr/bin/env python3
"""W24-6 black-block detector — grid scan for near-black cells in a screenshot.

Usage: python3 blackscan.py <img> [cell=50] [thresh=30] [fill=0.8]
Prints: overall near-black %, grid rows of '#'(>=fill black)/'+'(half)/'.'(some)/' '(none),
and count of fully-black cells. Exit code 0.
"""
import sys
from PIL import Image
import numpy as np


def main():
    path = sys.argv[1]
    cell = int(sys.argv[2]) if len(sys.argv) > 2 else 50
    thresh = int(sys.argv[3]) if len(sys.argv) > 3 else 30
    fill = float(sys.argv[4]) if len(sys.argv) > 4 else 0.8

    im = np.asarray(Image.open(path).convert('RGB'), dtype=np.uint8)
    h, w, _ = im.shape
    black = (im.max(axis=2) <= thresh)  # all channels dark = near-black
    overall = black.mean() * 100
    print(f"{path}  {w}x{h}  nearblack%={overall:.1f} cell={cell} thr={thresh} fill={fill}")
    rows = []
    hits = 0
    for y in range(0, h, cell):
        line = ''
        for x in range(0, w, cell):
            blk = black[y:y + cell, x:x + cell]
            frac = blk.mean() if blk.size else 0.0
            if frac >= fill:
                ch = '#'
                hits += 1
            elif frac >= fill / 2:
                ch = '+'
            elif frac > 0.02:
                ch = '.'
            else:
                ch = ' '
            line += ch
        rows.append(line)
    print('\n'.join(rows))
    print(f"black-cells(>=fill): {hits}")


if __name__ == '__main__':
    main()
