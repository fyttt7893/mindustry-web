#!/usr/bin/env python3
"""W24-7 Java x11grab raw gray video -> per-frame means (cropped to game window 190,10 900x700)."""
import sys
import numpy as np

path = sys.argv[1]
W, H = 1280, 720
X0, Y0, CW, CH = 190, 10, 900, 700
frame_bytes = W * H
data = np.fromfile(path, dtype=np.uint8)
n = data.size // frame_bytes
frames = data[:n * frame_bytes].reshape(n, H, W)
crop = frames[:, Y0:Y0 + CH, X0:X0 + CW]
means = crop.mean(axis=(1, 2))
# also full-screen mean for reference
full = frames.mean(axis=(1, 2))
for i in range(n):
    print(f"{i}\t{means[i]:.2f}\t{full[i]:.2f}")
