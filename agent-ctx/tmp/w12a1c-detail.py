#!/usr/bin/env python3
"""W12-A1c: detailed pixel analysis of outline-font text: ours vs vanilla.
Counts #3f3f3f-ish ring pixels per row; dumps ASCII previews."""
from PIL import Image

def near(c, t, tol):
    return all(abs(c[i] - t[i]) <= tol for i in range(3))

def analyze(path, label, box, out_png=None):
    img = Image.open(path).convert('RGBA')
    img = img.crop(box)
    W, H = img.size
    px = img.load()
    print(f"== {label} crop={box} size={W}x{H} (origin at x={box[0]},y={box[1]})")
    for y in range(H):
        ring = 0; white = 0; xs = []
        for x in range(W):
            r, g, b, a = px[x, y]
            if a <= 50: continue
            if r > 195 and g > 195 and b > 195:
                white += 1
            elif near((r, g, b), (63, 63, 63), 22):
                ring += 1; xs.append(x)
        xr = f"x[{xs[0]}..{xs[-1]}]" if xs else ""
        print(f"  y={box[1]+y:4d} ring={ring:4d} white={white:4d} {xr}")
    if out_png:
        img.resize((W*6, H*6), Image.NEAREST).save(out_png)
        print(f"  saved {out_png}")

def ascii_dump(path, label, box, width=110):
    img = Image.open(path).convert('RGBA').crop(box)
    W, H = img.size
    px = img.load()
    print(f"== ASCII {label} crop={box}")
    step = max(1, W // width)
    for y in range(H):
        line = []
        for x in range(0, W, step):
            r, g, b, a = px[x, y]
            if a <= 50: line.append(' ')
            elif r > 195 and g > 195 and b > 195: line.append('#')
            elif near((r, g, b), (63, 63, 63), 25): line.append('@')
            elif r < 120: line.append('.')
            else: line.append('+')
        print(''.join(line))

if __name__ == '__main__':
    # ours menu version text (below logo, centered): rows 112-127 x 488-792
    analyze('/home/z/my-project/agent-ctx/W12-D1-01-menu.png', 'OURS menu version text', (470, 100, 820, 140),
            '/home/z/my-project/agent-ctx/tmp/w12a1c-ours-ver.png')
    ascii_dump('/home/z/my-project/agent-ctx/W12-D1-01-menu.png', 'OURS menu version text', (470, 100, 820, 140))
    # vanilla same text: logo ends 142; version below
    analyze('/home/z/my-project/agent-ctx/evidence-orig-menu.png', 'VANILLA menu version text', (470, 144, 820, 190),
            '/home/z/my-project/agent-ctx/tmp/w12a1c-van-ver.png')
    ascii_dump('/home/z/my-project/agent-ctx/evidence-orig-menu.png', 'VANILLA menu version text', (470, 144, 820, 190))
