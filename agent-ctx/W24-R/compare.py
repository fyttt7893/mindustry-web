#!/usr/bin/env python3
"""W24-R pixel compare (recreated after sandbox reset; interface per W24-8 doc).

Usage: python3 compare.py A.png B.png [--align "dx,dy"] [--heatmap out.png]
       [--report out.json] [--threshold 12] [--grid 8x6]
       [--cropA "x,y,w,h"] [--cropB "x,y,w,h"]
"""
import argparse, json, sys
import numpy as np
from PIL import Image

def load(p, crop):
    img = np.asarray(Image.open(p).convert('RGB'), dtype=np.int16)
    if crop:
        x, y, w, h = map(int, crop.split(','))
        img = img[y:y+h, x:x+w]
    return img

def stats(a, b, thr):
    d = np.abs(a - b)
    diffpix = (d > thr).any(axis=2)
    rate = float(diffpix.mean())
    mse = float((np.asarray(a, dtype=np.float64) - b).pow(2).mean()) if False else float(((a.astype(np.float64) - b.astype(np.float64)) ** 2).mean())
    psnr = float('inf') if mse == 0 else 10 * __import__('math').log10(255**2 / mse)
    mch = float(d.mean()); mx = int(d.max())
    return rate, mse, psnr, mch, mx, diffpix

def grid_rates(diffpix, gx, gy):
    H, W = diffpix.shape
    ry = max(1, H // gy); rx = max(1, W // gx)
    out = []
    for iy in range(gy):
        row = []
        for ix in range(gx):
            cell = diffpix[iy*ry:(iy+1)*ry, ix*rx:(ix+1)*rx]
            row.append(round(float(cell.mean()), 3))
        out.append(row)
    return out

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('A'); ap.add_argument('B')
    ap.add_argument('--align'); ap.add_argument('--heatmap')
    ap.add_argument('--report'); ap.add_argument('--threshold', type=int, default=12)
    ap.add_argument('--grid', default='8x6')
    ap.add_argument('--cropA'); ap.add_argument('--cropB')
    args = ap.parse_args()

    a = load(args.A, args.cropA); b = load(args.B, args.cropB)
    if args.align:
        dx, dy = map(int, args.align.split(','))
        a = np.roll(a, (dy, dx), axis=(0, 1))
    if a.shape != b.shape:
        h = min(a.shape[0], b.shape[0]); w = min(a.shape[1], b.shape[1])
        a, b = a[:h, :w], b[:h, :w]
    rate, mse, psnr, mch, mx, diffpix = stats(a, b, args.threshold)
    gx, gy = map(int, args.grid.split('x'))
    res = {'diff_rate': round(rate, 4), 'mse': round(mse, 2), 'psnr': round(psnr, 2),
           'mean_ch': round(mch, 2), 'max_ch': mx, 'grid': grid_rates(diffpix, gx, gy)}
    print(json.dumps(res, indent=1))
    if args.report:
        open(args.report, 'w').write(json.dumps(res, indent=1))
    if args.heatmap:
        hm = Image.open(args.A).convert('RGB').copy()
        if args.cropA:
            x, y, w, h = map(int, args.cropA.split(','))
            hm = hm.crop((x, y, x+w, y+h))
        overlay = np.zeros((hm.height, hm.width, 4), dtype=np.uint8)
        overlay[diffpix] = [255, 0, 0, 110]
        hm = hm.convert('RGBA')
        hm.alpha_composite(Image.fromarray(overlay, 'RGBA'))
        hm.convert('RGB').save(args.heatmap)

main()
