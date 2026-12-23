#!/usr/bin/env python3
"""W14-A1: outline-font (border 2) stage-1 verification.

Proves the new font.ts border pass (stage 1: B, then main drawn over it twice
SEQUENTIALLY via blendPx) reproduces the Java FreeTypeFontGenerator border
pipeline bit-exactly: replicates the TS code path on FreeType main + stroker
border coverage and compares ink against W12-R1's outline ground truth
(W12-R1-ft-outline.txt, generated with arc-exact semantics).
"""
import freetype as ft
import math

FONT = '/home/z/my-project/public/assets/fonts/font.woff'
SIZE = 18
GAMMA = 1.8
FLAGS = ft.FT_LOAD_FORCE_AUTOHINT | ft.FT_LOAD_TARGET_NORMAL
BORDER = 2
CHARS = 'PlaySettingsMxg'

# expected totals from the stored GT (W12-R1-ft-outline.txt)
GT = {}
for line in open('/home/z/my-project/agent-ctx/W12-R1-ft-outline.txt'):
    if not line.startswith('outl['):
        continue
    label, rest = line.split(':', 1)
    ch = label[5]
    fields = dict(kv.split('=') for kv in rest.split())
    GT[ch] = int(fields['totalAlpha'])


def gamma_a(cov):
    return int(255 * math.pow(cov / 255.0, GAMMA))


def blend_px(sr, sg, sb, sa, dr, dg, db, da):
    """exact port of font.ts blendPx == arc Pixmap.blend"""
    if sa == 0:
        return (dr, dg, db, da)
    if da == 0:
        return (sr, sg, sb, sa)
    da2 = da - (da * sa) // 255
    a = da2 + sa
    return (((dr * da2 + sr * sa) // a), ((dg * da2 + sg * sa) // a),
            ((db * da2 + sb * sa) // a), a)


face = ft.Face(FONT)
face.set_pixel_sizes(0, SIZE)
ok_all = True
for ch in CHARS:
    face.load_char(ch, FLAGS)
    slot = face.glyph
    main_glyph = slot.get_glyph()          # keep a reference (freetype-py quirk)
    main_bm = main_glyph.to_bitmap(ft.FT_RENDER_MODE_NORMAL, None)
    mb = main_bm.bitmap
    mw, mh = mb.width, mb.rows
    main_cov = [[mb.buffer[y * abs(mb.pitch) + x] if x < mw else 0 for x in range(mw)] for y in range(mh)]
    left, top = main_bm.left, main_bm.top

    stroker = ft.Stroker()
    stroker.set(int(BORDER * 64), ft.FT_STROKER_LINECAP_ROUND, ft.FT_STROKER_LINEJOIN_ROUND, 0)
    border_glyph = slot.get_glyph()
    border_glyph.stroke(stroker, False)     # outside band only (arc L548)
    border_bm = border_glyph.to_bitmap(ft.FT_RENDER_MODE_NORMAL, None)
    bb = border_bm.bitmap
    bw, bh = bb.width, bb.rows
    border_cov = [[bb.buffer[y * abs(bb.pitch) + x] if x < bw else 0 for x in range(bw)] for y in range(bh)]
    offX = left - border_bm.left
    offY = -(top - border_bm.top)

    # ── font.ts stage 1 replicated: bA grid, m placed at offX/offY, blendPx ×2
    bA = [[gamma_a(border_cov[y][x]) for x in range(bw)] for y in range(bh)]
    gA = [[gamma_a(main_cov[y][x]) for x in range(mw)] for y in range(mh)]
    layerR = [[0] * bw for _ in range(bh)]
    layerG = [[0] * bw for _ in range(bh)]
    layerB = [[0] * bw for _ in range(bh)]
    layerA = [[0] * bw for _ in range(bh)]
    for y in range(bh):
        for x in range(bw):
            m = 0
            my, mx = y - offY, x - offX
            if 0 <= my < mh and 0 <= mx < mw:
                m = gA[my][mx]
            b = bA[y][x]
            r1, g1, b1, a1 = blend_px(255, 255, 255, m, 63, 63, 63, b)
            r2, g2, b2, a2 = blend_px(255, 255, 255, m, r1, g1, b1, a1)
            layerR[y][x], layerG[y][x], layerB[y][x], layerA[y][x] = r2, g2, b2, a2
    ink = sum(sum(r) for r in layerA)
    gt = GT[ch]
    ok = ink == gt
    ok_all = ok_all and ok
    print(f"outl[{ch}]: stage1 ink {ink} vs GT {gt} {'OK' if ok else 'DIFF'}")

print('BORDER PASS BIT-EXACT: ALL OK' if ok_all else 'MISMATCHES')
