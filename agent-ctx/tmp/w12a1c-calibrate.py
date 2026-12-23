#!/usr/bin/env python3
"""W12-A1c: offline font pipeline calibrator.

Generates:
  1. JAVA ground truth (exact arc FreeTypeFontGenerator.createGlyph):
     autoMedium (FT_LOAD_FORCE_AUTOHINT|FT_TARGET_NORMAL) coverage,
     gamma 1.8, renderCount 2 self-composite (def), border via
     FT_Glyph_StrokeBorder(inside=FALSE) radius=borderWidth*64 (outside ring),
     borderGamma 1.8, (M over M) over B composite.
  2. BROWSER-SIM (what our canvas rasterizePixels sees): NO-HINTING linear
     coverage (Skia unhinted at integer position), current gamma 1.8 path.
  3. BROWSER-SIM + FIX: same coverage, calibrated main gamma g, border via the
     TS round-kernel max-union dilation (ported 1:1) + borderGamma.

Reports per-glyph ink (sum of final alpha) so font.ts constants can be
calibrated/verified numerically. Writes W12-A1c-calibration.txt.
"""
import freetype as ft
from freetype import FT_LOAD_FORCE_AUTOHINT, FT_LOAD_TARGET_NORMAL, FT_LOAD_NO_HINTING, FT_RENDER_MODE_NORMAL
import math, json, sys

FONT = '/home/z/my-project/public/assets/fonts/font.woff'
ICON = '/home/z/my-project/public/assets/fonts/icon.ttf'
GAMMA = 1.8
HINTED = FT_LOAD_FORCE_AUTOHINT | FT_LOAD_TARGET_NORMAL
UNHINTED = FT_LOAD_NO_HINTING

def gamma_a(cov, g=GAMMA):
    return int(255 * math.pow(cov / 255.0, g))

def blend_a(a, b):
    """arc Pixmap.blend alpha: srcA + dstA - floor(dstA*srcA/255)... our TS
    blendAlpha(src,dst) = src + floor(dst*(255-src)/255) — same value."""
    return a + int(b * (255 - a) / 255)

def coverage(face, ch, flags):
    """AA coverage bitmap + origin. Mirrors canvas fillText at integer pos."""
    face.load_char(ch, flags)
    slot = face.glyph
    g = slot.get_glyph()
    b = g.to_bitmap(FT_RENDER_MODE_NORMAL, None)
    bm = b.bitmap
    w, h, pitch = bm.width, bm.rows, abs(bm.pitch)
    buf = bm.buffer
    cov = [[buf[y * pitch + x] if y < h and x < w else 0 for x in range(w)] for y in range(h)]
    return cov, b.left, b.top

def border_coverage(face, ch, r):
    """FT_Glyph_StrokeBorder(inside=False, radius=r) coverage — the Java border."""
    face.load_char(ch, HINTED)
    slot = face.glyph
    g = slot.get_glyph()
    stroker = ft.Stroker()
    stroker.set(int(r * 64), ft.FT_STROKER_LINECAP_ROUND, ft.FT_STROKER_LINEJOIN_ROUND, 0)
    # freetype-py has no strokeBorder wrapper: call the raw FT function.
    raw = ft.FT_Glyph_StrokeBorder
    from ctypes import byref, c_void_p
    gp = g._FT_Glyph
    err = raw(byref(gp), stroker._FT_Stroker, False, True)
    if err:
        raise RuntimeError(f'StrokeBorder err {err}')
    g._FT_Glyph = gp
    b = g.to_bitmap(FT_RENDER_MODE_NORMAL, None)
    bm = b.bitmap
    w, h, pitch = bm.width, bm.rows, abs(bm.pitch)
    buf = bm.buffer
    cov = [[buf[y * pitch + x] if y < h and x < w else 0 for x in range(w)] for y in range(h)]
    return cov, b.left, b.top

# ---- TS dilation port (must match font.ts 1:1) -------------------------------
def dilation_offsets(r):
    R = r + 0.25
    K = int(math.ceil(R / 0.5))
    offs = []
    for gy in range(-K, K + 1):
        for gx in range(-K, K + 1):
            ox, oy = gx * 0.5, gy * 0.5
            if ox * ox + oy * oy <= R * R:
                offs.append((ox, oy))
    return offs

def clampi(v, lo, hi):
    return lo if v < lo else (hi if v > hi else v)

def dilate_coverage(cov, r):
    """cov: list-of-rows ints. Round-kernel max-union dilation, bilinear sampling."""
    h, w = len(cov), len(cov[0])
    offs = dilation_offsets(r)
    out = [[0] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            m = 0.0
            for (ox, oy) in offs:
                sx, sy = x - ox, y - oy
                x0 = math.floor(sx); y0 = math.floor(sy)
                fx = sx - x0; fy = sy - y0
                x0c = clampi(x0, 0, w - 1); x1c = clampi(x0 + 1, 0, w - 1)
                y0c = clampi(y0, 0, h - 1); y1c = clampi(y0 + 1, 0, h - 1)
                c00 = cov[y0c][x0c]; c10 = cov[y0c][x1c]
                c01 = cov[y1c][x0c]; c11 = cov[y1c][x1c]
                v = (1 - fy) * ((1 - fx) * c00 + fx * c10) + fy * ((1 - fx) * c01 + fx * c11)
                if v > m: m = v
            out[y][x] = int(min(255, max(0, math.floor(m + 0.5))))  # Math.round semantics
    return out

# ---- pipelines ----------------------------------------------------------------
def java_main_ink(cov):
    """gamma 1.8 + renderCount-2 self composite; returns (ink, alpha map)."""
    am = [[blend_a(gamma_a(cov[y][x]), gamma_a(cov[y][x])) for x in range(len(cov[0]))] for y in range(len(cov))]
    return sum(sum(r) for r in am), am

def sim_main_ink(cov, g):
    am = [[blend_a(gamma_a(cov[y][x], g), gamma_a(cov[y][x], g)) for x in range(len(cov[0]))] for y in range(len(cov))]
    return sum(sum(r) for r in am), am

def outline_composite(main_cov, border_cov, offx, offy, W, H, g_main, g_border=1.8, border_a=255):
    """Places border_cov at (offx, offy) in a WxH field, main at 0,0; returns
    (ink, amap) of (M over M) over B — the Java outline glyph alpha."""
    def bget(bc, x, y):
        if 0 <= y < len(bc) and 0 <= x < len(bc[0]):
            return bc[y][x]
        return 0
    am = [[0] * W for _ in range(H)]
    for y in range(H):
        for x in range(W):
            m = main_cov[y][x] if (0 <= y < len(main_cov) and 0 <= x < len(main_cov[0])) else 0
            dmain = blend_a(gamma_a(m, g_main), gamma_a(m, g_main))
            b = bget(border_cov, x - offx, y - offy)
            ba = int(gamma_a(b, g_border) * border_a / 255)
            am[y][x] = dmain + int(ba * (255 - dmain) / 255)
    return sum(sum(r) for r in am), am

def run():
    face = ft.Face(FONT)
    face.set_pixel_sizes(0, 18)
    glyphs = list('eo8MlisSWPLAYgx')
    report = []
    print(f"{'glyph':>5} {'javaGT':>7} {'sim1.8':>7} {'ratio':>6} | fit table (sim gamma g -> ratio to GT)")
    gt, sim = {}, {}
    for ch in glyphs:
        cov_h, _, _ = coverage(face, ch, HINTED)
        cov_u, _, _ = coverage(face, ch, UNHINTED)
        ink_j, _ = java_main_ink(cov_h)
        ink_cur, _ = sim_main_ink(cov_u, 1.8)
        gt[ch] = ink_j; sim[ch] = ink_cur
        print(f"{ch:>5} {ink_j:7d} {ink_cur:7d} {ink_cur/ink_j:6.3f}")
    total_gt = sum(gt.values()); total_cur = sum(sim.values())
    print(f"TOTAL {total_gt} {total_cur} ratio={total_cur/total_gt:.3f}")
    # fit gamma g on unhinted to match hinted GT (least squares + max per-glyph err)
    best = None
    for gi in range(180, 401):
        g = gi / 100.0
        errs = []
        for ch in glyphs:
            cov_u, _, _ = coverage(face, ch, UNHINTED)
            ink_g, _ = sim_main_ink(cov_u, g)
            errs.append((ink_g - gt[ch]) / gt[ch])
        rms = math.sqrt(sum(e * e for e in errs) / len(errs))
        worst = max(abs(e) for e in errs)
        if best is None or rms < best[0]:
            best = (rms, worst, g)
    print(f"BEST MAIN GAMMA: g={best[2]} rms={best[0]*100:.2f}% worst={best[1]*100:.2f}%")
    # per-glyph at best
    for ch in glyphs:
        cov_u, _, _ = coverage(face, ch, UNHINTED)
        ink_g, _ = sim_main_ink(cov_u, best[2])
        print(f"  g={best[2]} {ch}: sim={ink_g} gt={gt[ch]} delta={(ink_g-gt[ch])/gt[ch]*100:+.2f}%")
    return best[2]

def run_border():
    """Outline-font ring verification: Java stroker ring vs TS dilation sim.

    Key FreeType fact (verified by dumping bitmaps): FT_Glyph_StrokeBorder
    with inside=FALSE returns the SOLID DILATED silhouette (outline offset
    outward by r, filled) — NOT a hollow band. Java createGlyph L548 uses
    strokeBorder(stroker, false) = this call, then draws main over it twice.
    So the border pixmap alpha = gamma(dilated coverage) — the dilation of
    the fill coverage is structurally EXACT.

    The sim must dilate inside a box padded by (r+1) on all sides — same as
    font.ts's glyph box margin (dilation reach = r + AA ramp)."""
    face = ft.Face(FONT)
    face.set_pixel_sizes(0, 18)
    glyphs = list('eo8MS')
    R = 2
    print("\n== BORDER (outline font, r=2) — javaGT vs dilation-sim ==")
    for ch in glyphs:
        cov_h, hl, ht = coverage(face, ch, HINTED)
        bcov_j, bl, bt = border_coverage(face, ch, R)
        offx, offy = hl - bl, -(ht - bt)  # Java: offsetX = left - borderLeft; offsetY = -(top - borderTop)
        W = max(len(cov_h[0]) + abs(offx), len(bcov_j[0])) + 4
        H = max(len(cov_h), len(bcov_j)) + 4
        ink_j, _ = outline_composite(cov_h, bcov_j, offx, offy, W, H, 1.8)
        # sim: unhinted main in a (r+1)-padded field + dilated border
        cov_u, ul, ut = coverage(face, ch, UNHINTED)
        m = R + 1
        W2 = len(cov_u[0]) + 2 * m
        H2 = len(cov_u) + 2 * m
        padded = [[cov_u[y - m][x - m] if 0 <= y - m < len(cov_u) and 0 <= x - m < len(cov_u[0]) else 0
                   for x in range(W2)] for y in range(H2)]
        dsim = dilate_coverage(padded, R)
        ink_s, amap = outline_composite(padded, dsim, 0, 0, W2, H2, 1.8)
        # visible ring = composite alpha minus the standalone doubled main
        ring_j = ink_j - sum(blend_a(gamma_a(v), gamma_a(v)) for row in cov_h for v in row)
        ring_s = ink_s - sum(blend_a(gamma_a(v), gamma_a(v)) for row in padded for v in row)
        print(f"  {ch}: composite javaGT={ink_j} sim={ink_s} ratio={ink_s/ink_j:.3f} | "
              f"ring-only javaGT={ring_j} sim={ring_s} ratio={ring_s/ring_j:.3f}")

if __name__ == '__main__':
    g = run()
    run_border()
    print(f"\nCALIBRATED MAIN_GAMMA = {g}")
