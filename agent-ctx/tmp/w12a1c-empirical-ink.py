#!/usr/bin/env python3
"""W12-A1c: empirical def-font ink measurement — 'PLAY' button (def 18px,
white + 2px darkGray shadow) from ours + vanilla menu screenshots vs the
Java FreeType ground truth (autoMedium, gamma 1.8, renderCount 2, shadow)."""
from PIL import Image
import freetype as ft
from freetype import FT_LOAD_FORCE_AUTOHINT, FT_LOAD_TARGET_NORMAL, FT_RENDER_MODE_NORMAL
import math

FONT = '/home/z/my-project/public/assets/fonts/font.woff'
HINTED = FT_LOAD_FORCE_AUTOHINT | FT_LOAD_TARGET_NORMAL

def gamma_a(cov, g=1.8):
    return int(255 * math.pow(cov / 255.0, g))

def blend(px, sa, dst):
    if sa == 0: return dst
    if dst[3] == 0: return px
    da = dst[3] - (dst[3] * sa) // 255
    a = da + sa
    if a == 0: return (0, 0, 0, 0)
    return ((px[0] * da + dst[0] * sa) // a, (px[1] * da + dst[1] * sa) // a,
            (px[2] * da + dst[2] * sa) // a, a)

def java_glyph(face, ch):
    """arc createGlyph with shadow(2) — full composite, returns pixmap+origin."""
    face.load_char(ch, HINTED)
    slot = face.glyph
    g = slot.get_glyph()
    b = g.to_bitmap(FT_RENDER_MODE_NORMAL, None)
    bm = b.bitmap
    w, h, pitch = bm.width, bm.rows, abs(bm.pitch)
    main = [[(255, 255, 255, gamma_a(bm.buffer[y * pitch + x] if x < w else 0))
             for x in range(w)] for y in range(h)]
    # shadow: stamp (63,63,63, mainA) at +2y, then main over it twice
    sw, sh = w, h + 2
    spix = [[(0, 0, 0, 0)] * sw for _ in range(sh)]
    for y in range(h):
        for x in range(w):
            a = main[y][x][3]
            if a == 0: continue
            spix[y + 2][x] = (63, 63, 63, a)
    for _ in range(2):
        for y in range(h):
            for x in range(w):
                spix[y][x] = blend(main[y][x], main[y][x][3], spix[y][x])
    return spix, b.left, b.top

def java_string_ink(text):
    face = ft.Face(FONT)
    face.set_pixel_sizes(0, 18)
    total = 0
    for ch in text:
        p, _, _ = java_glyph(face, ch)
        total += sum(c[3] for row in p for c in row)
    return total

def measure_ink(path, box, label, shadow_rgb=63):
    """Estimate total text alpha (body + shadow) in a screenshot box.
    bg per row = modal luminance of the row (text is sparse); alpha from
    L vs bg for body (brighter) and shadow (darker) pixels."""
    img = Image.open(path).convert('RGBA').crop(box)
    W, H = img.size
    px = img.load()
    ink = 0.0
    for y in range(H):
        # modal luminance (bg)
        hist = {}
        for x in range(W):
            r, g, b, a = px[x, y]
            L = (r + g + b) // 3
            hist[L] = hist.get(L, 0) + 1
        bg = max(hist.items(), key=lambda kv: kv[1])[0]
        for x in range(W):
            r, g, b, a = px[x, y]
            L = (r + g + b) // 3
            if L > bg + 12:
                ink += min(1.0, (L - bg) / max(1, 255 - bg))
            elif L < bg - 12:
                ink += min(1.0, (bg - L) / max(1, bg - shadow_rgb))
    print(f"{label}: est ink={ink:.0f} (box={box})")
    return ink

if __name__ == '__main__':
    gt = java_string_ink('PLAY')
    print(f"JAVA GT 'PLAY' ink (body+shadow) = {gt}")
    ours = measure_ink('agent-ctx/W12-D1-01-menu.png', (140, 210, 300, 245), 'OURS   PLAY')
    van = measure_ink('agent-ctx/evidence-orig-menu.png', (288, 208, 440, 245), 'VANILLA PLAY')
    print(f"ratio ours/GT   = {ours/gt:.3f}")
    print(f"ratio vanilla/GT= {van/gt:.3f}")
    print(f"ratio ours/van  = {ours/van:.3f}")
