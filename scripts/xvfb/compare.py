#!/usr/bin/env python3
"""W22 pixel-level comparison tool (Issue 6 acceptance).

Compares a JS build screenshot against a Java baseline screenshot and
reports a per-channel difference rate plus a heatmap diff image.

Usage:
  compare.py <baseline.png> <candidate.png> [out_diff.png]

Method (mirrors `magick compare -metric AE` adapted for tolerance):
  - Both images resized/padded to common canvas.
  - Pixel "equal" when every RGB channel differs by <= TOL (default 12/255,
    absorbing anti-aliasing & JPEG noise; Mindustry renders solid pixels so
    genuine layout/color changes blow far past this threshold).
  - diff rate = differing pixels / total pixels.
  - Writes heatmap of differing regions for visual triage.
"""
import sys

from PIL import Image, ImageChops

TOL = 12  # per-channel tolerance


def load(path):
    im = Image.open(path).convert("RGB")
    return im


def compare(base_path, cand_path, diff_out=None):
    a, b = load(base_path), load(cand_path)
    W, H = max(a.width, b.width), max(a.height, b.height)
    # center both on the larger canvas to align viewports
    def pad(im):
        canvas = Image.new("RGB", (W, H), (0, 0, 0))
        canvas.paste(im, ((W - im.width) // 2, (H - im.height) // 2))
        return canvas
    a, b = pad(a), pad(b)
    diff = ImageChops.difference(a, b)
    px = diff.load()
    n = W * H
    bad = 0
    for y in range(H):
        for x in range(W):
            r, g, bl = px[x, y]
            if r > TOL or g > TOL or bl > TOL:
                bad += 1
                px[x, y] = (255, 0, 0)
            else:
                px[x, y] = (0, 0, 0)
    rate = bad / n * 100.0
    if diff_out:
        diff.save(diff_out)
    print(f"canvas={W}x{H} pixels={n} differing={bad} rate={rate:.3f}%")
    return rate


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    r = compare(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
    sys.exit(0 if r < 1.0 else 3)
