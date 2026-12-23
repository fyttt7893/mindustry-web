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
    marker = data[pos]; pos += 1
    assert marker == 1
    image = rdstr()
    w, h = struct.unpack_from('>hh', data, pos); pos += 4
    pos += 4  # filters + wraps
    count = struct.unpack_from('>i', data, pos)[0]; pos += 4
    pages.append((image, w, h))
    for _ in range(count):
        name = rdstr()
        left, top, rw, rh = struct.unpack_from('>hhhh', data, pos); pos += 8
        ox = oy = 0
        if data[pos]: pos += 1; ox, oy, ow, oh = struct.unpack_from('>hhhh', data, pos); pos += 8
        else: pos += 1
        if data[pos]: pos += 1; pos += 8
        else: pos += 1
        if data[pos]: pos += 1; pos += 8
        else: pos += 1
        regions[name] = (left, top, rw, rh)

print('pages:', pages)
img = Image.open('public/assets/sprites/sprites.png').convert('RGBA')
print('png size:', img.size)

import os
os.makedirs('agent-ctx/tmp-w13a2-sprites', exist_ok=True)
for name in ['duo','duo-preview','duo-barrel-l','duo-barrel-r','salvo-preview','salvo-barrel','salvo-side-l','salvo-side-r','block-2',
             'scathe-preview','scathe-mid','scathe-blade-l','scathe-side-l','scathe-missile','reinforced-block-4',
             'smite-preview','smite-mid','smite-blade-l','smite-front-l','smite-back-l',
             'malign-preview','malign-mouth','malign-mid','malign-main','malign-front-l','malign-back-l','malign-end','malign-spine-l',
             'lustre-preview','lustre-mid','lustre-blade-l','lustre-inner-l',
             'disperse-preview','disperse-mid','disperse-side-l','disperse-blade-l',
             'afflict','afflict-preview','afflict-blade-l','reinforced-block-4',
             'sublimate','sublimate-preview','sublimate-back-l','sublimate-front-l','sublimate-nozzle-l',
             'titan','titan-preview','titan-barrel','titan-side-l',
             'diffuse','diffuse-preview','diffuse-front-l','cyclone','cyclone-preview','cyclone-barrel-1',
             'scatter','scatter-preview','scatter-mid']:
    if name not in regions:
        print('MISSING', name); continue
    l, t, w, h = regions[name]
    img.crop((l, t, l+w, t+h)).save(f'agent-ctx/tmp-w13a2-sprites/{name.replace("/","_")}.png')
print('done')
