#!/usr/bin/env python3
"""W12-A1e: coverage-calibration analysis.

Inputs: w12a1e-ft-gt.json (FreeType autoMedium ground truth) and
w12a1e-canvas-sim.json (our pipeline replicated on Skia/@napi-rs/canvas).

1. Per-glyph ink table: FT GT vs canvas sim (raw / gamma+rc2 main / full def).
2. Best inverse-power correction P (c' = 255*(c/255)^P applied to mainCov
   BEFORE GAMMA_LUT) minimizing RMS relative def-ink error over the glyph set.
3. Per-pixel coverage model check: canvas cov vs FT cov after best-shift
   alignment — is a power law a good model? (median log-ratio + spread)
"""
import json
import math

GT = json.load(open('/home/z/my-project/agent-ctx/tmp/w12a1e-ft-gt.json'))['glyphs']
SIM = json.load(open('/home/z/my-project/agent-ctx/tmp/w12a1e-canvas-sim.json'))
GLYPHS = [c for c in 'eoami08MW'] + ['P', 'l', 'S']


def table():
    print('== per-glyph ink (alpha sums) ==')
    print(f"{'g':>2} {'rawFT':>6} {'rawCV':>6} {'rRaw':>6} | {'mainFT':>6} {'mainCV':>6} {'rMain':>6} | {'defFT':>6} {'defCV':>6} {'rDef':>6}")
    rs = []
    for ch in GLYPHS:
        g, s = GT[ch], SIM[ch]
        raw_cv = sum(sum(r) for r in s['cov'])
        r_raw = raw_cv / g['raw_ink']
        r_main = s['main_ink'] / g['java_main_ink']
        r_def = s['def_ink'] / g['java_def_ink']
        rs.append((r_raw, r_main, r_def))
        print(f"{ch:>2} {g['raw_ink']:6d} {raw_cv:6d} {r_raw:6.3f} | "
              f"{g['java_main_ink']:6d} {s['main_ink']:6d} {r_main:6.3f} | "
              f"{g['java_def_ink']:6d} {s['def_ink']:6d} {r_def:6.3f}")
    n = len(rs)
    for i, name in enumerate(['raw', 'main', 'def']):
        v = [r[i] for r in rs]
        print(f"ratio {name}: mean={sum(v)/n:.3f} min={min(v):.3f} max={max(v):.3f}")


def fit_P():
    print('\n== fit correction power P (def ink, RMS over glyph set) ==')
    best = None
    for key in SIM['e']['byP']:
        P = float(key)
        errs = []
        for ch in GLYPHS:
            gt = GT[ch]['java_def_ink']
            sim = SIM[ch]['byP'][key]['def']
            errs.append((sim - gt) / gt)
        rms = math.sqrt(sum(e * e for e in errs) / len(errs))
        worst = max(abs(e) for e in errs)
        if best is None or rms < best[0]:
            best = (rms, worst, P, errs)
    rms, worst, P, errs = best
    print(f"BEST P={P} rms={rms*100:.2f}% worst={worst*100:.2f}%")
    for ch, e in zip(GLYPHS, errs):
        print(f"  {ch}: delta={e*100:+.2f}%")
    # also main-ink at best P
    print('main-ink at best P:')
    for ch in GLYPHS:
        gt = GT[ch]['java_main_ink']
        sim = SIM[ch]['byP'][f'{P:.1f}']['main']
        print(f"  {ch}: delta={(sim-gt)/gt*100:+.2f}%")
    # second pass: refine at 0.05 granularity by recomputing from coverage
    return P


def refit(P0):
    print(f'\n== refine P around {P0} (recompute from coverage grids) ==')
    GAMMA = 1.8
    GL = [int(255 * math.pow(c / 255.0, GAMMA)) for c in range(256)]

    def blend(sa, da):
        return sa + (da * (255 - sa)) // 255

    def ink(cov, P):
        h, w = len(cov), len(cov[0])
        g = [[GL[min(255, max(0, round(255 * math.pow(cov[y][x] / 255.0, P))))] for x in range(w)] for y in range(h)]
        dm = [[blend(v, v) for v in r] for r in g]
        main = sum(sum(r) for r in dm)
        tot = 0
        for y in range(h):
            for x in range(w):
                a = dm[y][x]
                if y >= 2:
                    s = g[y - 2][x]
                    if s > 0:
                        a = a + (s * (255 - a)) // 255
                tot += a
        return main, tot

    best = None
    Pi = P0 - 0.3
    while Pi <= P0 + 0.3 + 1e-9:
        errs, errs_main = [], []
        for ch in GLYPHS:
            gt, sm = GT[ch], SIM[ch]
            m, t = ink(sm['cov'], Pi)
            errs.append((t - gt['java_def_ink']) / gt['java_def_ink'])
            errs_main.append((m - gt['java_main_ink']) / gt['java_main_ink'])
        rms = math.sqrt(sum(e * e for e in errs) / len(errs))
        worst = max(abs(e) for e in errs)
        if best is None or rms < best[0]:
            best = (rms, worst, Pi, errs, errs_main)
        Pi += 0.05
    rms, worst, P, errs, errs_main = best
    print(f"BEST P={P:.2f} def-ink rms={rms*100:.2f}% worst={worst*100:.2f}% | "
          f"main-ink rms={math.sqrt(sum(e*e for e in errs_main)/len(errs_main))*100:.2f}% "
          f"worst={max(abs(e) for e in errs_main)*100:.2f}%")
    for ch, e, em in zip(GLYPHS, errs, errs_main):
        print(f"  {ch}: def={e*100:+6.2f}%  main={em*100:+6.2f}%")
    return P


def perpixel(P_fit):
    print(f'\n== per-pixel coverage model check (canvas c vs FT cov, P-fit={P_fit}) ==')
    # align by best MSE over shifts, then collect (cv, ft) pairs on AA pixels
    for ch in GLYPHS:
        cv = SIM[ch]['cov']
        ft = GT[ch]['hinted_cov']
        h, w = len(cv), len(cv[0])
        fh, fw = len(ft), len(ft[0])
        best = None
        for dy in range(-3, 4):
            for dx in range(-3, 4):
                mse = 0
                cnt = 0
                for y in range(h):
                    for x in range(w):
                        fy, fx = y + dy, x + dx
                        f = ft[fy][fx] if 0 <= fy < fh and 0 <= fx < fw else 0
                        mse += (cv[y][x] - f) ** 2
                        cnt += 1
                mse /= cnt
                if best is None or mse < best[0]:
                    best = (mse, dy, dx)
        mse, dy, dx = best
        pairs = []
        for y in range(h):
            for x in range(w):
                fy, fx = y + dy, x + dx
                f = ft[fy][fx] if 0 <= fy < fh and 0 <= fx < fw else 0
                c = cv[y][x]
                if c > 0 or f > 0:
                    pairs.append((c, f))
        # power-law fit on nonzero pairs: log(ft)/log(cv)
        logs = []
        for c, f in pairs:
            if c >= 8 and f >= 8 and c < 250 and f < 250:
                logs.append(math.log(f / 255.0) / math.log(c / 255.0))
        logs.sort()
        med = logs[len(logs) // 2] if logs else float('nan')
        # also: coverage-cdf (how many px >= thresholds) to show boldness structure
        hi_cv = sum(1 for c, f in pairs if c >= 200)
        hi_ft = sum(1 for c, f in pairs if f >= 200)
        mid_cv = sum(1 for c, f in pairs if 50 <= c < 200)
        mid_ft = sum(1 for c, f in pairs if 50 <= f < 200)
        print(f"  {ch}: shift=({dy},{dx}) mse={mse:6.1f} px={len(pairs):4d} | "
              f"AA-median pow(logft/logcv)={med:.3f} n={len(logs)} | "
              f"high(>=200): cv={hi_cv} ft={hi_ft} | mid(50..199): cv={mid_cv} ft={mid_ft}")


table()
P = fit_P()
P2 = refit(P)
perpixel(P2)
print(f"\nCALIBRATED MAIN-COVERAGE POWER = {P2:.2f}")
