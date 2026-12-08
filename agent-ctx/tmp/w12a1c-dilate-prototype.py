#!/usr/bin/env python3
"""W12-A1c: prototype v2 of the border dilation — distance-transform approach.

cov_dilated(p):
  B(q) = bilinear(coverage)(q) >= 0.5        (the outline's 50% isoline)
  dist(p) = min |o| over kernel offsets with B(p - o)   (ascending |o| scan)
  cov = 255                       if dist <= r - 0.5
        255 * (r + 0.5 - dist)    if r - 0.5 < dist < r + 0.5
        0                         if dist >= r + 0.5  (or no hit)
This is the rasterized coverage of the silhouette dilated by a disc of
radius r (what FT_Glyph_StrokeBorder(inside=FALSE) produces), with a 1px
linear AA ramp centered on the r-offset outline.
"""
import math
import freetype as ft
from freetype import FT_LOAD_FORCE_AUTOHINT, FT_LOAD_TARGET_NORMAL, FT_RENDER_MODE_NORMAL, FT_LOAD_NO_HINTING
from ctypes import byref

FONT = '/home/z/my-project/public/assets/fonts/font.woff'
HINTED = FT_LOAD_FORCE_AUTOHINT | FT_LOAD_TARGET_NORMAL

def gamma_a(cov, g=1.8):
    return int(255 * math.pow(cov / 255.0, g))

def blend_a(a, b):
    return a + int(b * (255 - a) / 255)

def coverage(face, ch, flags):
    face.load_char(ch, flags)
    slot = face.glyph
    g = slot.get_glyph()
    b = g.to_bitmap(FT_RENDER_MODE_NORMAL, None)
    bm = b.bitmap
    w, h, p = bm.width, bm.rows, abs(bm.pitch)
    return [[bm.buffer[y * p + x] if y < h and x < w else 0 for x in range(w)] for y in range(h)], b.left, b.top

def border_coverage(face, ch, r):
    face.load_char(ch, HINTED)
    slot = face.glyph
    g = slot.get_glyph()
    st = ft.Stroker()
    st.set(int(r * 64), ft.FT_STROKER_LINECAP_ROUND, ft.FT_STROKER_LINEJOIN_ROUND, 0)
    gp = g._FT_Glyph
    err = ft.FT_Glyph_StrokeBorder(byref(gp), st._FT_Stroker, False, True)
    g._FT_Glyph = gp
    b = g.to_bitmap(FT_RENDER_MODE_NORMAL, None)
    bm = b.bitmap
    w, h, p = bm.width, bm.rows, abs(bm.pitch)
    return [[bm.buffer[y * p + x] if y < h and x < w else 0 for x in range(w)] for y in range(h)], b.left, b.top

def clampi(v, lo, hi):
    return lo if v < lo else (hi if v > hi else v)

def make_kernel(r, grid):
    R = r + 0.75
    K = int(math.ceil(R / grid))
    offs = []
    for gy in range(-K, K + 1):
        for gx in range(-K, K + 1):
            ox, oy = gx * grid, gy * grid
            n = math.hypot(ox, oy)
            if n <= R:
                offs.append((n, ox, oy))
    offs.sort(key=lambda t: t[0])
    return offs

def dilate_dt(cov, r, grid):
    """Distance-transform round dilation of the 50% isoline."""
    h, w = len(cov), len(cov[0])
    offs = make_kernel(r, grid)
    out = [[0] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            if cov[y][x] >= 128:
                out[y][x] = 255
                continue
            dist = None
            for (n, ox, oy) in offs:
                sx, sy = x - ox, y - oy
                x0 = math.floor(sx); y0 = math.floor(sy)
                fx = sx - x0; fy = sy - y0
                x0c = clampi(x0, 0, w - 1); x1c = clampi(x0 + 1, 0, w - 1)
                y0c = clampi(y0, 0, h - 1); y1c = clampi(y0 + 1, 0, h - 1)
                v = ((1 - fy) * ((1 - fx) * cov[y0c][x0c] + fx * cov[y0c][x1c])
                     + fy * ((1 - fx) * cov[y1c][x0c] + fx * cov[y1c][x1c]))
                if v >= 127.5:
                    dist = n
                    break
            if dist is None:
                out[y][x] = 0
            elif dist <= r - 0.5:
                out[y][x] = 255
            elif dist < r + 0.5:
                out[y][x] = int(255 * (r + 0.5 - dist))
            else:
                out[y][x] = 0
    return out

def composite(main, bc, offx, offy, W, H, gm=1.8, gb=1.8):
    def bget(bc, x, y):
        if 0 <= y < len(bc) and 0 <= x < len(bc[0]):
            return bc[y][x]
        return 0
    am = [[0] * W for _ in range(H)]
    for y in range(H):
        for x in range(W):
            m = main[y][x] if (0 <= y < len(main) and 0 <= x < len(main[0])) else 0
            dmain = blend_a(gamma_a(m, gm), gamma_a(m, gm))
            b = bget(bc, x - offx, y - offy)
            ba = gamma_a(b, gb)
            am[y][x] = dmain + int(ba * (255 - dmain) / 255)
    return sum(sum(r) for r in am), am

if __name__ == '__main__':
    face = ft.Face(FONT)
    face.set_pixel_sizes(0, 18)
    glyphs = 'eo8MStyPgl'
    print(f"{'glyph':>5} {'GTring':>7} {'simDT(0.25)':>11} {'simDT(0.5)':>10}  (ring-only ratio)")
    tot_gt = tot_25 = tot_5 = 0
    for ch in glyphs:
        cov_h, hl, ht = coverage(face, ch, HINTED)
        bc, bl, bt = border_coverage(face, ch, 2)
        offx, offy = hl - bl, -(ht - bt)
        W = max(len(cov_h[0]) + abs(offx), len(bc[0])) + 4
        H = max(len(cov_h), len(bc)) + 4
        ink_full, _ = composite(cov_h, bc, offx, offy, W, H)
        ink_main = sum(blend_a(gamma_a(v), gamma_a(v)) for row in cov_h for v in row)
        ring_gt = ink_full - ink_main
        cov_u, _, _ = coverage(face, ch, FT_LOAD_NO_HINTING)
        m = 4
        W2 = len(cov_u[0]) + 2 * m
        H2 = len(cov_u) + 2 * m
        padded = [[cov_u[y - m][x - m] if 0 <= y - m < len(cov_u) and 0 <= x - m < len(cov_u[0]) else 0
                   for x in range(W2)] for y in range(H2)]
        res = []
        for grid in (0.25, 0.5):
            d = dilate_dt(padded, 2, grid)
            ink_s, _ = composite(padded, d, 0, 0, W2, H2)
            ink_main_s = sum(blend_a(gamma_a(v), gamma_a(v)) for row in padded for v in row)
            res.append((ink_s - ink_main_s) / ring_gt)
        print(f"{ch:>5} {ring_gt:7d} {res[0]:11.3f} {res[1]:10.3f}")
        tot_gt += ring_gt; tot_25 += res[0] * ring_gt; tot_5 += res[1] * ring_gt
    print(f"TOTAL ratio grid0.25={tot_25/tot_gt:.3f} grid0.5={tot_5/tot_gt:.3f}")
