import struct
from PIL import Image

data = open('public/assets/sprites/sprites.aatls','rb').read()
pos = 6
def rdstr():
    global pos
    l = struct.unpack_from('>H', data, pos)[0]; pos += 2
    s = data[pos:pos+l].decode('utf8', 'replace'); pos += l
    return s
pages = []; regions = {}
while pos < len(data):
    pos += 1
    image = rdstr(); pos += 8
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
def crop(n):
    p, l, t, w, h = regions[n]
    return imgs[p].crop((l, t, l+w, t+h))

# Test: duo-preview == block-1 (scaled to 32?) + duo centered? sizes: preview 34x34, block-1 = ?, duo 26x28
b1 = crop('block-1'); duo = crop('duo'); prev = crop('duo-preview')
print('block-1', b1.size, 'duo', duo.size, 'prev', prev.size)
# paste block-1 centered on 34x34 canvas, duo centered on top
canvas = Image.new('RGBA', prev.size, (0,0,0,0))
canvas.alpha_composite(b1, (int(34/2 - b1.width/2), int(34/2 - b1.height/2)))
canvas.alpha_composite(duo, (int(34/2 - duo.width/2), int(34/2 - duo.height/2)))
# pixel diff
diff = 0; total = 0
for (pa, pb) in zip(canvas.getdata(), prev.getdata()):
    total += 1
    if (pa[3] > 0) != (pb[3] > 0): diff += 1
print(f'alpha-shape diff px: {diff}/{total}')
canvas.save('agent-ctx/tmp-w13a2-sprites/duo-reconstructed.png')

# salvo: preview 64x66; block-2 32x32? salvo-barrel etc.
b2 = crop('block-2')
print('block-2', b2.size)
