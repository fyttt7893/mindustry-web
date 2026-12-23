#!/usr/bin/env python3
"""W12-R1: FreeType ground-truth glyph rasters for the def/outline/icon fonts.

Replicates arc FreeTypeFontGenerator.createGlyph EXACTLY (v159.7 arc @208a754044):
  set_pixel_sizes(0, size); load flags = FT_LOAD_FORCE_AUTOHINT|FT_LOAD_TARGET_NORMAL
  (Hinting.autoMedium default, FreeTypeFontGenerator.getLoadingFlags L154-155);
  FT_RENDER_MODE_NORMAL; getPixmap(color, gamma=1.8): a = int(255*(cov/255)^1.8);
  border: stroker(borderWidth*64, ROUND cap, ROUND join, 0), strokeBorder(outside),
  borderGamma 1.8; main composited over the lower layer renderCount(2) times with
  arc Pixmap.blend integer src-over; shadow: raw (63,63,63,a*mainA) stamp at +2y
  (Color.darkGray=0x3f3f3f, a=1), then main over it twice.
Outputs:
  agent-ctx/W12-R1-freetype-groundtruth.png  (8x nearest upscale, per-font rows)
  agent-ctx/W12-R1-freetype-groundtruth.txt  (metrics + per-glyph ink columns)
"""
import freetype as ft
from PIL import Image
import math, sys

FONT = '/home/z/my-project/public/assets/fonts/font.woff'
ICON = '/home/z/my-project/public/assets/fonts/icon.ttf'
GAMMA = 1.8
FLAGS = ft.FT_LOAD_FORCE_AUTOHINT | ft.FT_LOAD_TARGET_NORMAL

def clamp8(v): return 0 if v < 0 else (255 if v > 255 else int(v))

def blend(src, dst):
    """arc Pixmap.blend (Pixmap.java L709-725) — integer src-over, RGBA 0-255."""
    sa = src[3]
    if sa == 0: return dst
    da = dst[3]
    if da == 0: return src
    da2 = da - (da * sa) // 255
    a = da2 + sa
    if a == 0: return (0, 0, 0, 0)
    r = (dst[0] * da2 + src[0] * sa) // a
    g = (dst[1] * da2 + src[1] * sa) // a
    b = (dst[2] * da2 + src[2] * sa) // a
    return (r, g, b, a)

def gamma_a(cov):
    return int(255 * math.pow(cov / 255.0, GAMMA))

def render_glyph(face, ch, border=0, shadow=0, border_color=(63, 63, 63, 255), shadow_color=(63, 63, 63, 255)):
    """Returns (pixmap[(y,x)->rgba], left, top, advance, raw_cov) — arc createGlyph."""
    face.load_char(ch, FLAGS)
    slot = face.glyph
    main_glyph = slot.get_glyph()
    main_bm = main_glyph.to_bitmap(ft.FT_RENDER_MODE_NORMAL, None)
    bm = main_bm.bitmap
    rows, width = bm.rows, bm.width
    cov = [[bm.buffer[y * abs(bm.pitch) + x] if y < rows and x < width else 0 for x in range(width)] for y in range(rows)]
    main = [[(255, 255, 255, gamma_a(cov[y][x])) for x in range(width)] for y in range(rows)]
    left, top = main_bm.left, main_bm.top
    raw_cov = [cov[y][:] for y in range(rows)]

    if border > 0:
        stroker = ft.Stroker()
        stroker.set(int(border * 64), ft.FT_STROKER_LINECAP_ROUND, ft.FT_STROKER_LINEJOIN_ROUND, 0)
        border_glyph = slot.get_glyph()
        border_glyph.stroke(stroker, False)  # FT_Glyph_Stroke == StrokeBorder(inside=FALSE), same as arc jni
        border_bm = border_glyph.to_bitmap(ft.FT_RENDER_MODE_NORMAL, None)
        bbm = border_bm.bitmap
        bw, bh = bbm.width, bbm.rows
        # Java: getPixmap(borderColor, borderGamma): alpha = int(a * (cov/255)^gamma), a = borderColor.a*255
        bpix = [[(border_color[0], border_color[1], border_color[2],
                  int(border_color[3] * math.pow((bbm.buffer[y * abs(bbm.pitch) + x] if y < bh and x < bw else 0) / 255.0, GAMMA)))
                 for x in range(bw)] for y in range(bh)]
        offX = left - border_bm.left
        offY = -(top - border_bm.top)
        # draw main over border TWICE (renderCount=2)
        for _ in range(2):
            for y in range(len(main)):
                for x in range(len(main[0])):
                    by, bx = y + offY, x + offX
                    if 0 <= by < bh and 0 <= bx < bw:
                        bpix[by][bx] = blend(main[y][x], bpix[by][bx])
        main = bpix
        left, top = border_bm.left, border_bm.top

    if shadow != 0:
        sw, sh = len(main[0]) + abs(shadow), len(main) + abs(shadow)
        spix = [[(0, 0, 0, 0)] * sw for _ in range(sh)]
        for y in range(len(main)):
            for x in range(len(main[0])):
                a = main[y][x][3]
                if a == 0: continue
                spix[y + max(shadow, 0)][x + max(0, 0)] = (shadow_color[0], shadow_color[1], shadow_color[2], a * shadow_color[3] // 255)
        for _ in range(2):  # renderCount=2
            for y in range(len(main)):
                for x in range(len(main[0])):
                    spix[y][x] = blend(main[y][x], spix[y][x])
        main = spix

    if border == 0 and shadow == 0:
        # no border/shadow: self-draw renderCount-1 = 1 extra time
        for y in range(len(main)):
            for x in range(len(main[0])):
                main[y][x] = blend(main[y][x], main[y][x])

    advance = ((slot.advance.x + 63) & ~63) >> 6  # FreeType.toInt (ceil of 26.6)
    return main, left, top, advance, raw_cov

def pack_png(entries, out_png, out_txt, scale=8):
    """entries: list of (label, pixmap). Renders an 8x upscaled contact sheet."""
    pad = 2
    total_w = sum(len(p[0]) + pad for _, p, _, _, _ in entries) + pad
    max_h = max(len(p) for _, p, _, _, _ in entries) + pad * 2
    img = Image.new('RGBA', (total_w * scale, max_h * scale), (20, 20, 20, 255))
    lines = []
    x = pad
    for label, p, left, top, adv in entries:
        for y in range(len(p)):
            for xx in range(len(p[0])):
                c = p[y][xx]
                for sy in range(scale):
                    for sx in range(scale):
                        img.putpixel(((x + xx) * scale + sx, (pad + y) * scale + sy), c)
        # ink metrics: per-column alpha sums + total
        tot = sum(p[y][xx][3] for y in range(len(p)) for xx in range(len(p[0])))
        colsum = [sum(p[y][xx][3] for y in range(len(p))) for xx in range(len(p[0]))]
        lines.append(f"{label}: w={len(p[0])} h={len(p)} left={left} top={top} adv={adv} totalAlpha={tot}")
        lines.append(f"  colAlpha={colsum}")
        x += len(p[0]) + pad
    img.save(out_png)
    with open(out_txt, 'w') as f:
        f.write('\n'.join(lines) + '\n')
    print(f"wrote {out_png} ({img.size[0]}x{img.size[1]}) + {out_txt}")

face = ft.Face(FONT)
face.set_pixel_sizes(0, 18)
chars = 'PlaySettingsMxg'
entries = []
for ch in chars:
    p, left, top, adv, _ = render_glyph(face, ch, shadow=2)
    entries.append((f"def[{ch}]", p, left, top, adv))
pack_png(entries, '/home/z/my-project/agent-ctx/W12-R1-ft-def.png', '/home/z/my-project/agent-ctx/W12-R1-ft-def.txt')

entries = []
for ch in chars:
    p, left, top, adv, _ = render_glyph(face, ch, border=2)
    entries.append((f"outl[{ch}]", p, left, top, adv))
pack_png(entries, '/home/z/my-project/agent-ctx/W12-R1-ft-outline.png', '/home/z/my-project/agent-ctx/W12-R1-ft-outline.txt')

# icon font: plain 30px, and 48px with border 5 (iconLarge)
iface = ft.Face(ICON)
iface.set_pixel_sizes(0, 30)
entries = []
for cp in [0xE810, 0xF0B0, 0xE87C]:
    try:
        p, left, top, adv, _ = render_glyph(iface, chr(cp))
        entries.append((f"icon30[U+{cp:04X}]", p, left, top, adv))
    except Exception as e:
        print(f'icon30 U+{cp:04X}: {e}')
pack_png(entries, '/home/z/my-project/agent-ctx/W12-R1-ft-icon30.png', '/home/z/my-project/agent-ctx/W12-R1-ft-icon30.txt')

iface.set_pixel_sizes(0, 48)
entries = []
for cp in [0xE810, 0xF0B0]:
    try:
        p, left, top, adv, _ = render_glyph(iface, chr(cp), border=5)
        entries.append((f"iconL48[U+{cp:04X}]", p, left, top, adv))
    except Exception as e:
        print(f'iconL48 U+{cp:04X}: {e}')
pack_png(entries, '/home/z/my-project/agent-ctx/W12-R1-ft-iconL48.png', '/home/z/my-project/agent-ctx/W12-R1-ft-iconL48.txt')

# RAW coverage dump for 'e' (pre-gamma) — shows the autohint coverage structure
face.set_pixel_sizes(0, 18)
p, left, top, adv, raw = render_glyph(face, 'e')
with open('/home/z/my-project/agent-ctx/W12-R1-ft-raw-e.txt', 'w') as f:
    f.write(f"def 'e' raw FreeType coverage (autoMedium, pre-gamma), w={len(raw[0])} h={len(raw)} left={left} top={top} adv={adv}\n")
    for row in raw:
        f.write(' '.join(f'{v:3d}' for v in row) + '\n')
print('wrote raw coverage for e')
print('DONE')
