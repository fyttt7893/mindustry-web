import struct
from PIL import Image

data = open('public/assets/sprites/sprites.aatls','rb').read()
pos = 6
def rdstr():
    global pos
    l = struct.unpack_from('>H', data, pos)[0]; pos += 2
    s = data[pos:pos+l].decode('utf8', 'replace'); pos += l
    return s

pages = []
regions = {}
while pos < len(data):
    pos += 1  # marker
    image = rdstr()
    pos += 8  # w,h + filters/wraps
    count = struct.unpack_from('>i', data, pos)[0]; pos += 4
    pidx = len(pages); pages.append(image)
    for _ in range(count):
        name = rdstr()
        left, top, rw, rh = struct.unpack_from('>hhhh', data, pos); pos += 8
        if data[pos]: pos += 9
        else: pos += 1
        if data[pos]: pos += 9
        else: pos += 1
        if data[pos]: pos += 9
        else: pos += 1
        regions[name] = (pidx, left, top, rw, rh)

imgs = {i: Image.open(f'public/assets/sprites/{n}').convert('RGBA') for i, n in enumerate(['sprites.png','sprites2.png','sprites3.png','sprites4.png'])}
import os
os.makedirs('agent-ctx/tmp-w13a2-sprites', exist_ok=True)
for name in ['duo','duo-preview','salvo-preview','salvo-barrel','salvo-side-l','salvo-side-r','block-2',
             'scathe-preview','scathe-mid','scathe-blade-l','scathe-side-l','scathe-missile','reinforced-block-4',
             'smite-preview','smite-mid','smite-blade-l','smite-front-l','smite-back-l',
             'malign-preview','malign-mouth','malign-mid','malign-main','malign-front-l','malign-back-l','malign-end','malign-spine-l',
             'lustre-preview','lustre-mid','lustre-blade-l','lustre-inner-l',
             'disperse-preview','disperse-mid','disperse-side-l','disperse-blade-l',
             'afflict','afflict-preview','afflict-blade-l',
             'sublimate','sublimate-preview','sublimate-back-l','sublimate-front-l','sublimate-nozzle-l',
             'titan','titan-preview','titan-barrel','titan-side-l',
             'diffuse','diffuse-preview','diffuse-front-l','cyclone','cyclone-preview','cyclone-barrel-1',
             'scatter','scatter-preview','scatter-mid','duo-barrel-l','duo-barrel-r']:
    if name not in regions:
        print('MISSING', name); continue
    p, l, t, w, h = regions[name]
    imgs[p].crop((l, t, l+w, t+h)).save(f'agent-ctx/tmp-w13a2-sprites/{name.replace("/","_")}.png')

# composite: block-2 base + salvo parts centered, vs salvo-preview — naive alpha-composite to see whether parts ≈ preview
def get(n): return Image.open(f'agent-ctx/tmp-w13a2-sprites/{n}.png')
base = get('block-2'); prev = get('salvo-preview')
canvas = Image.new('RGBA', prev.size, (0,0,0,0))
def paste(canvas, reg, cx, cy):
    x = int(cx - reg.width/2); y = int(cy - reg.height/2)
    canvas.alpha_composite(reg, (x, y))
W, H = prev.size
paste(canvas, base, W/2, H/2)
paste(canvas, get('salvo-barrel'), W/2, H/2)
paste(canvas, get('salvo-side-l'), W/2, H/2)
paste(canvas, get('salvo-side-r'), W/2, H/2)
canvas.save('agent-ctx/tmp-w13a2-sprites/salvo-composite.png')
print('composite done', canvas.size)

# center-of-mass check for mirrored part sprites
def com(n):
    p, l, t, w, h = regions[n]
    im = imgs[p].crop((l, t, l+w, t+h))
    tot = 0; sx = 0; sy = 0
    for yy in range(im.height):
        for xx in range(im.width):
            a = im.getpixel((xx, yy))[3]
            if a > 0:
                tot += a; sx += xx * a; sy += yy * a
    return (sx / tot / w - 0.5, sy / tot / h - 0.5) if tot else (0, 0)
for n in ['salvo-side-l','salvo-side-r','duo-barrel-l','duo-barrel-r','sublimate-back-l','diffuse-front-l','disperse-blade-l','afflict-blade-l','smite-front-l','malign-front-l','lustre-blade-l','scathe-blade-l','scathe-side-l','titan-side-l']:
    cx, cy = com(n)
    print(f'{n}: com offset ({cx:+.2f}, {cy:+.2f}) of width/height')
