#!/usr/bin/env python3
"""W14-A2d: FreeType glyph metrics for the '1x' harness.

Dumps per-codepoint hinted metrics (arc autoMedium flags = FT_LOAD_FORCE_AUTOHINT |
FT_LOAD_TARGET_NORMAL, the exact FreeTypeFontGenerator.getLoadingFlags settings)
from font.woff @18px: advance via arc FreeType.toInt (ceil of 26.6), ink box
(bitmap_left, bitmap_width), y metrics (bitmap_top, bitmap_rows) — the exact
numbers Java's FreeTypeFontGenerator.createGlyph stores per glyph.

Output: agent-ctx/tmp/w14a2d/metrics.json  { cp: {adv, left, width, top, rows} }
"""
import json
import freetype as ft

FONT = '/home/z/my-project/public/assets/fonts/font.woff'
SIZE = 18
FLAGS = ft.FT_LOAD_FORCE_AUTOHINT | ft.FT_LOAD_TARGET_NORMAL

face = ft.Face(FONT)
face.set_char_size(0, SIZE * 64, 72, 72)  # 18px at 72dpi (arc: SizeParameters dpi)

def to_int(v):
    # arc FreeType.toInt: ((v + 63) & -64) >> 6  (ceil of the 26.6 value)
    return ((v + 63) & -64) >> 6

# every ASCII printable + the CJK used in the harness strings
chars = [chr(c) for c in range(0x20, 0x7F)]
chars += list('装填倍数穿透搜索伤害闪电分裂子弹装填建筑护甲反制减伤生成每秒')
extra = {
    'stat': '1x', 'lightgray': 'x',
}
out = {}
for ch in chars:
    cp = ord(ch)
    if face.get_char_index(cp) == 0:
        continue
    face.load_glyph(face.get_char_index(cp), FLAGS)
    g = face.glyph
    adv = to_int(g.advance.x)
    out[cp] = {
        'adv': adv,
        'left': g.bitmap_left if g.bitmap.width else 0,
        'width': g.bitmap.width,
        'top': g.bitmap_top if g.bitmap.rows else 0,
        'rows': g.bitmap.rows,
    }

with open('/home/z/my-project/agent-ctx/tmp/w14a2d/metrics.json', 'w') as f:
    json.dump(out, f)

# quick sanity table for the '1x' glyphs
for ch in '1x 0M装填':
    cp = ord(ch)
    m = out.get(cp)
    print(ch, cp, m)
print('count', len(out))
