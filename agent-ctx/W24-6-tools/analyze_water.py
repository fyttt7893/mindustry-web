#!/usr/bin/env python3
"""W24-6 water black-block analyzer.

Detects: (a) water pixels (blue-ish), (b) black pixels, (c) black clusters
that are ENCLOSED BY / ADJACENT TO water (the 'water renders as black blocks'
signature), (d) black edge strips (out-of-map area at screen borders).
Usage: analyze_water.py <png> [--mask-out <png>]
"""
import sys
import numpy as np
from PIL import Image


def analyze(p, mask_out=None, world_rect=None):
    im0 = Image.open(p).convert('RGB')
    if world_rect is not None:
        im0 = im0.crop(world_rect)
    a = np.asarray(im0, dtype=np.int16)
    h, w, _ = a.shape
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx = a.max(axis=2)

    # water: blue dominant, mid-bright (Mindustry water ~ (60,90,140)-ish; tints vary by map)
    water = (b > r + 15) & (b > g + 8) & (b > 60) & (b < 240)
    # pure black blocks: all channels very dark
    black = (mx <= 26)

    # dilate water by 1px: black pixels *touching* water (or inside a water body)
    wm = water.astype(np.uint8)
    dil = wm.copy()
    dil[1:, :] |= wm[:-1, :]
    dil[:-1, :] |= wm[1:, :]
    dil[:, 1:] |= wm[:, :-1]
    dil[:, :-1] |= wm[:, 1:]
    black_in_water = black & (dil.astype(bool))
    n_black_in_water = int(black_in_water.sum())

    # coarse 8px grid clusters of black-in-water (block detection)
    clusters = []
    if n_black_in_water > 0:
        cell = 8
        gh, gw = h // cell, w // cell
        grid = np.zeros((gh, gw), dtype=bool)
        for y, x in np.argwhere(black_in_water)[::7]:
            grid[y // cell, x // cell] = True
        seen = np.zeros_like(grid)
        for yy in range(gh):
            for xx in range(gw):
                if grid[yy, xx] and not seen[yy, xx]:
                    stack = [(yy, xx)]
                    seen[yy, xx] = True
                    size = 0
                    while stack:
                        cy, cx = stack.pop()
                        size += 1
                        for dy in (-1, 0, 1):
                            for dx in (-1, 0, 1):
                                ny, nx = cy + dy, cx + dx
                                if 0 <= ny < gh and 0 <= nx < gw and grid[ny, nx] and not seen[ny, nx]:
                                    seen[ny, nx] = True
                                    stack.append((ny, nx))
                    if size >= 2:  # >=2 cells ~ >=16x8px visible block
                        clusters.append(size * cell * cell)

    # edge black ratio: fraction of black rows/cols within ~3% of each border
    top = float(black[: max(1, h // 30), :].mean())
    bot = float(black[-max(1, h // 30):, :].mean())
    left = float(black[:, : max(1, w // 30)].mean())
    right = float(black[:, -max(1, w // 30):].mean())

    print(f"{p}: {w}x{h}")
    print(f"  water px: {int(water.sum())} ({100*water.mean():.1f}%)  black px: {int(black.sum())} ({100*black.mean():.1f}%)")
    print(f"  black-touching-water px: {n_black_in_water} ({100*n_black_in_water/max(1, water.sum()):.2f}% of water)")
    print(f"  black-in-water clusters>=128px: {len(clusters)}  sizes: {sorted(clusters)[-8:]}")
    print(f"  edge black ratio: top={top:.2f} bottom={bot:.2f} left={left:.2f} right={right:.2f}")
    verdict = n_black_in_water > 200 and len(clusters) > 0
    print(f"  VERDICT black-blocks-in-water: {'YES' if verdict else 'NO'}")
    if mask_out:
        out = np.zeros((h, w, 3), dtype=np.uint8)
        out[water] = (80, 180, 255)
        out[black_in_water] = (255, 0, 0)
        out[black & ~black_in_water] = (120, 120, 120)
        Image.fromarray(out).save(mask_out)
    return verdict


if __name__ == '__main__':
    args = [x for x in sys.argv[1:] if not x.startswith('--')]
    mo = None
    if '--mask-out' in sys.argv:
        mo = sys.argv[sys.argv.index('--mask-out') + 1]
    wr = None
    if '--world' in sys.argv:
        wr = tuple(int(v) for v in sys.argv[sys.argv.index('--world') + 1].split(','))
    analyze(args[0], mo, wr)
