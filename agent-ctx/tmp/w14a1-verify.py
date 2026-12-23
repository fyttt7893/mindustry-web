#!/usr/bin/env python3
"""W14-A1 pre-edit verification: integer-math facts for the font raster pipeline.

Q1: is arc Pixmap.blend's alpha (s + d - floor(s*d/255)) associative under the
    renderCount=2 groupings Java performs sequentially?
      Java shadow:  blend(m, blend(m, s))   (two draw calls, src = single M)
      ours closed:  blend(blend(m, m), s)   (current font.ts)
    (also covers the border composite blend(m, blend(m, b)).)
Q2: does the current font.ts blendAlpha form (sa + floor(da*(255-sa)/255))
    differ from arc's (sa + da - floor(da*sa/255))? By how much?
Q3: RGB path: Java's two sequential blends vs our closed-form single blend.
"""
import itertools

def arc_blend_a(sa, da):
    # arc Pixmap.blend (Pixmap.java L719-720): dst_a -= (dst_a*src_a)/255 (int div)
    return sa + (da - (da * sa) // 255)

def arc_blend_rgb(dst_r, dst_a, src_r, sa):
    # Pixmap.java L721-723: (dst_r*dst_a' + src_r*sa)/a — caller supplies a
    da2 = dst_a - (dst_a * sa) // 255
    a = da2 + sa
    if a == 0:
        return (0, 0)
    return ((dst_r * da2 + src_r * sa) // a, a)

def old_blend_alpha(sa, da):
    return sa + (da * (255 - sa)) // 255

# Q1: associativity of the alpha under renderCount=2 groupings
mismatch = 0
maxdelta = 0
examples = []
for m in range(256):
    for s in range(256):
        seq = arc_blend_a(m, arc_blend_a(m, s))     # Java: M over (M over S)
        closed = arc_blend_a(arc_blend_a(m, m), s)  # ours: (M over M) over S
        if seq != closed:
            mismatch += 1
            d = abs(seq - closed)
            maxdelta = max(maxdelta, d)
            if len(examples) < 10:
                examples.append((m, s, seq, closed))
print(f"Q1 alpha associativity: {mismatch}/65536 mismatches, max delta {maxdelta}")
for e in examples:
    print("   m=%d s=%d sequential=%d closed=%d" % e)

# Q2: old font.ts blendAlpha vs arc form
mismatch2 = 0
maxdelta2 = 0
ex2 = []
for sa in range(256):
    for da in range(256):
        j = arc_blend_a(sa, da)
        o = old_blend_alpha(sa, da)
        if j != o:
            mismatch2 += 1
            maxdelta2 = max(maxdelta2, j - o)
            if len(ex2) < 5:
                ex2.append((sa, da, j, o))
print(f"Q2 old-vs-arc blendAlpha: {mismatch2}/65536 mismatches, max delta {maxdelta2} (arc - old)")
for e in ex2:
    print("   sa=%d da=%d arc=%d old=%d" % e)

# Q3: RGB sequential vs closed (white main over dark-gray shadow/border layer)
rgb_mismatch = 0
rgb_ex = []
for m in range(256):
    for s in range(256):
        # Java sequential: draw1 white(m) over (63, s); draw2 white(m) over result
        r1, a1 = arc_blend_rgb(63, s, 255, m)
        r2, a2 = arc_blend_rgb(r1, a1, 255, m)
        # ours closed: single blend of (M over M) [alpha mm, rgb stays 255]
        # over (63, s) — src=(255, mm), dst=(63, s)
        mm = arc_blend_a(m, m)
        rC, aC = arc_blend_rgb(63, s, 255, mm)
        if r2 != rC:
            rgb_mismatch += 1
            if len(rgb_ex) < 8:
                rgb_ex.append((m, s, r2, a2, rC, aC))
        if a2 != aC and len(rgb_ex) < 8:
            rgb_ex.append(('A', m, s, a2, aC))
print(f"Q3 rgb sequential-vs-closed: {rgb_mismatch}/65536 rgb mismatches")
for e in rgb_ex:
    print("   ", e)
print("DONE")
