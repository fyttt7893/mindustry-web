#!/usr/bin/env python3
"""W14-A1 post-edit pipeline verification.

Replicates font.ts rasterizePixels' integer pipeline (OLD pre-W14-A1 closed
form vs NEW sequential form) on W12-A1e's stored canvas coverage
(agent-ctx/tmp/w12a1e-canvas-sim.json, @napi-rs/canvas = Skia replica of the
exact rasterize function) and compares ink totals against the Java FreeType
ground truth (w12a1e-ft-gt.json, cross-checked vs W12-R1's published totals).

Validates:
  1. OLD replication @ P=2.45 == W12-A1e's published "after" numbers.
  2. NEW (sequential, arc-blend-exact) ink vs Java GT — the remaining delta is
     purely canvas-coverage-vs-autohint (the 2.45 calibration target).
  3. NEW pipeline with GT hinted coverage == Java GT ink EXACTLY (proves the
     integer math is now bit-identical to the Java pipeline).
"""
import json
import math

SIM = json.load(open('/home/z/my-project/agent-ctx/tmp/w12a1e-canvas-sim.json'))
GT = json.load(open('/home/z/my-project/agent-ctx/tmp/w12a1e-ft-gt.json'))['glyphs']

P = 2.45
# font.ts LUTs (MAIN_COV_LUT: Math.round; GAMMA_LUT: Math.floor)
MAIN_COV_LUT = [round(255 * (c / 255.0) ** P) for c in range(256)]
GAMMA_LUT = [math.floor(255 * (c / 255.0) ** 1.8) for c in range(256)]

SHADOW_OFF = 2
SH_RGB = (63, 63, 63)
SH_A = 1.0


def old_blend_alpha(sa, da):
    return sa + (da * (255 - sa)) // 255


def arc_blend_alpha(sa, da):
    return sa + (da - (da * sa) // 255)


def blend_px(sr, sg, sb, sa, dr, dg, db, da):
    """arc Pixmap.blend — exact port of the new font.ts blendPx."""
    if sa == 0:
        return (dr, dg, db, da)
    if da == 0:
        return (sr, sg, sb, sa)
    da2 = da - (da * sa) // 255
    a = da2 + sa
    return (((dr * da2 + sr * sa) // a), ((dg * da2 + sg * sa) // a),
            ((db * da2 + sb * sa) // a), a)


def alphas(cov):
    return [[GAMMA_LUT[MAIN_COV_LUT[cov[y][x]]] for x in range(len(cov[0]))]
            for y in range(len(cov))]


def old_pipeline(cov):
    """pre-W14-A1 font.ts: closed-form composites, old blendAlpha."""
    h, w = len(cov), len(cov[0])
    g = alphas(cov)
    main_ink = 0
    def_ink = 0
    for y in range(h):
        for x in range(w):
            gv = g[y][x]
            dmain = old_blend_alpha(gv, gv)
            main_ink += dmain
            af = dmain
            if y >= SHADOW_OFF:
                s_src = g[y - SHADOW_OFF][x]
                if s_src > 0:
                    saa = math.floor(s_src * SH_A)
                    dstw = (saa * (255 - af)) // 255
                    af = af + dstw
            def_ink += af
    return main_ink, def_ink


def new_pipeline(cov):
    """W14-A1 font.ts: sequential draws, arc-exact blendPx."""
    h, w = len(cov), len(cov[0])
    g = alphas(cov)
    main_ink = 0
    def_ink = 0
    for y in range(h):
        for x in range(w):
            la = g[y][x]
            main_ink += arc_blend_alpha(la, la)
            if y < SHADOW_OFF:
                fa = arc_blend_alpha(la, la)
            else:
                s_src = g[y - SHADOW_OFF][x]
                if s_src > 0:
                    saa = math.floor(s_src * SH_A)
                    _, _, _, a1 = blend_px(255, 255, 255, la, *SH_RGB, saa)
                    _, _, _, fa = blend_px(255, 255, 255, la, 63, 63, 63, a1)
                else:
                    fa = arc_blend_alpha(la, la)
            def_ink += fa
    return main_ink, def_ink


# ── 1+2: canvas coverage through old/new pipelines vs Java GT ────────────────
print('glyph | Java GT (main/def) | OLD @2.45 (main/def) dDef% | NEW @2.45 (main/def) dDef%')
tot_old = tot_new = tot_gt = 0
worst_old = worst_new = 0.0
for ch in sorted(SIM.keys()):
    cov = SIM[ch]['cov']
    om, od = old_pipeline(cov)
    nm, nd = new_pipeline(cov)
    gm, gd = GT[ch]['java_main_ink'], GT[ch]['java_def_ink']
    dod = (od - gd) / gd * 100
    dnd = (nd - gd) / gd * 100
    tot_old += od; tot_new += nd; tot_gt += gd
    worst_old = max(worst_old, abs(dod)); worst_new = max(worst_new, abs(dnd))
    print(f'  {ch}  | {gm:6d} {gd:6d} | {om:6d} {od:6d} {dod:+6.2f}% | {nm:6d} {nd:6d} {dnd:+6.2f}%')
print(f'SET   |          {tot_gt:6d} |           {tot_old:6d} {(tot_old-tot_gt)/tot_gt*100:+6.2f}% |           {tot_new:6d} {(tot_new-tot_gt)/tot_gt*100:+6.2f}%')
print(f'worst |{'':13} {worst_old:21.2f}% | {worst_new:27.2f}%')

# ── 3: NEW pipeline (calibration DISABLED — MAIN_COV_LUT identity, as the
# font.ts comment prescribes for a pre-baked FreeType atlas) on the GT hinted
# coverage must equal the Java GT ink EXACTLY — proves the integer math
# (sequential draws + arc blendPx) is bit-identical to Java's pipeline. ──────
def new_pipeline_uncalibrated(cov):
    # def-font box: the canvas box already carries shadowExtra rows; the GT
    # hinted_cov does not — pad 2 empty rows (the shadow tail) to match.
    h, w = len(cov), len(cov[0])
    cov = [row[:] for row in cov] + [[0] * w for _ in range(SHADOW_OFF)]
    h += SHADOW_OFF
    g = [[GAMMA_LUT[cov[y][x]] for x in range(len(cov[0]))] for y in range(len(cov))]
    main_ink = 0
    def_ink = 0
    for y in range(h):
        for x in range(w):
            la = g[y][x]
            main_ink += arc_blend_alpha(la, la)
            if y < SHADOW_OFF:
                fa = arc_blend_alpha(la, la)
            else:
                s_src = g[y - SHADOW_OFF][x]
                if s_src > 0:
                    saa = math.floor(s_src * SH_A)
                    _, _, _, a1 = blend_px(255, 255, 255, la, *SH_RGB, saa)
                    _, _, _, fa = blend_px(255, 255, 255, la, 63, 63, 63, a1)
                else:
                    fa = arc_blend_alpha(la, la)
            def_ink += fa
    return main_ink, def_ink


print('\nNEW pipeline (uncalibrated) on FreeType hinted coverage vs Java GT (must be EXACT):')
exact = True
for ch, e in GT.items():
    nm, nd = new_pipeline_uncalibrated(e['hinted_cov'])
    ok_m = nm == e['java_main_ink']
    ok_d = nd == e['java_def_ink']
    if not (ok_m and ok_d):
        exact = False
        print(f'  {ch}: main {nm} vs {e["java_main_ink"]} {"OK" if ok_m else "DIFF"}; '
              f'def {nd} vs {e["java_def_ink"]} {"OK" if ok_d else "DIFF"}')
print('ALL EXACT' if exact else 'MISMATCHES FOUND')
print('DONE')
