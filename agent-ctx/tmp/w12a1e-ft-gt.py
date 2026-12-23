#!/usr/bin/env python3
"""W12-A1e: FreeType ground truth for the canvas-vs-FreeType coverage calibration.

Glyph set: e o a m i 0 8 M W (+ P l S for cross-check vs W12-R1-ft-def.txt) at
def-font size 18px, arc-exact flags (FreeTypeFontGenerator.getLoadingFlags
L154-155 autoMedium: FT_LOAD_FORCE_AUTOHINT|FT_LOAD_TARGET_NORMAL), gamma 1.8,
renderCount 2, def shadow (darkGray #3f3f3f offsetY 2, alpha 1.0) — the exact
Java def-font pipeline (arc @208a754044 FreeTypeFontGenerator.createGlyph +
FreeType.Bitmap.getPixmap + Pixmap.blend).

Outputs agent-ctx/tmp/w12a1e-ft-gt.json:
  per glyph: {left, top, adv, hinted_cov[][], unhinted_cov[][], java_main_ink,
              java_main_rows[], java_def_ink, java_def_rows[], raw_ink}
where java_main_* is the gamma+renderCount2 (no shadow) alpha map and java_def_*
is the full def pipeline (shadow stamped at +2y, main composited over twice).
"""
import freetype as ft
import json
import math

FONT = '/home/z/my-project/public/assets/fonts/font.woff'
SIZE = 18
GAMMA = 1.8
HINTED = ft.FT_LOAD_FORCE_AUTOHINT | ft.FT_LOAD_TARGET_NORMAL
UNHINTED = ft.FT_LOAD_NO_HINTING
GLYPHS = list('eoami08MW') + ['P', 'l', 'S']
SHADOW_RGB = 63  # Color.darkGray = 0x3f3f3f
SHADOW_A = 255   # shadowColor.a = 1.0 -> arc multiplies a*255/255


def gamma_a(cov):
    return int(255 * math.pow(cov / 255.0, GAMMA))


def blend_a(sa, da):
    # arc Pixmap.blend alpha: a = sa + (da - floor(da*sa/255))
    # == our TS blendAlpha(sa, da) = sa + floor(da*(255-sa)/255) (same value)
    return sa + (da - (da * sa) // 255)


def coverage(face, ch, flags):
    face.load_char(ch, flags)
    slot = face.glyph
    g = slot.get_glyph()
    b = g.to_bitmap(ft.FT_RENDER_MODE_NORMAL, None)
    bm = b.bitmap
    w, h, pitch = bm.width, bm.rows, abs(bm.pitch)
    buf = bm.buffer
    cov = [[buf[y * pitch + x] if x < w else 0 for x in range(w)] for y in range(h)]
    adv = ((slot.advance.x + 63) & ~63) >> 6  # FreeType.toInt
    return cov, b.left, b.top, adv


def java_pipeline(cov):
    """def-font pipeline: g=gamma(c); dMain=blend(g,g) (renderCount 2);
    shadow=(63,63,63,g) stamped at +2y; main composite over it 2x (associative
    with the doubled main: (M over M) over S). Returns alpha maps + inks."""
    h, w = len(cov), len(cov[0])
    g = [[gamma_a(cov[y][x]) for x in range(w)] for y in range(h)]
    dmain = [[blend_a(g[y][x], g[y][x]) for x in range(w)] for y in range(h)]
    main_ink = sum(sum(r) for r in dmain)
    main_rows = [sum(r) for r in dmain]

    sh = h + 2
    full = [[0] * w for _ in range(sh)]
    for y in range(sh):
        for x in range(w):
            s = 0
            if y >= 2 and y - 2 < h:
                ssrc = g[y - 2][x]          # shadow source = single gamma'd main
                if ssrc > 0:
                    full[y][x] = ssrc       # stamp alpha = ssrc*shadowA/255 = ssrc
    # Java: shadowPixmap.draw(mainPixmap) renderCount(2) times — SEQUENTIAL
    # integer blends of the single-gamma'd main over the stamp (closed-form
    # dMain-over-S differs by <=1/pixel; keep Java's exact semantics for GT).
    for _ in range(2):
        for y in range(sh):
            for x in range(w):
                a = g[y][x] if y < h else 0
                if a > 0:
                    full[y][x] = blend_a(a, full[y][x])
    full_ink = sum(sum(r) for r in full)
    full_rows = [sum(r) for r in full]
    return {
        'java_main_ink': main_ink, 'java_main_rows': main_rows,
        'java_def_ink': full_ink, 'java_def_rows': full_rows,
    }


def main():
    face = ft.Face(FONT)
    face.set_pixel_sizes(0, SIZE)
    out = {'size': SIZE, 'gamma': GAMMA, 'glyphs': {}}
    for ch in GLYPHS:
        cov, left, top, adv = coverage(face, ch, HINTED)
        entry = {'left': left, 'top': top, 'adv': adv,
                 'raw_ink': sum(sum(r) for r in cov),
                 'hinted_cov': cov}
        ucov, _, _, _ = coverage(face, ch, UNHINTED)
        entry['unhinted_cov'] = ucov
        entry.update(java_pipeline(cov))
        out['glyphs'][ch] = entry
        print(f"{ch}: w={len(cov[0])} h={len(cov)} raw={entry['raw_ink']} "
              f"main={entry['java_main_ink']} def={entry['java_def_ink']}")
    with open('/home/z/my-project/agent-ctx/tmp/w12a1e-ft-gt.json', 'w') as f:
        json.dump(out, f)
    print('wrote w12a1e-ft-gt.json')


if __name__ == '__main__':
    main()
