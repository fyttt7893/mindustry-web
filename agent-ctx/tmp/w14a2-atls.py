import struct
data = open('public/assets/sprites/sprites.aatls','rb').read()
pos = 6
def rd_str():
    global pos
    ln = struct.unpack_from('>H', data, pos)[0]; pos += 2
    s = data[pos:pos+ln].decode('utf-8', 'replace'); pos += ln
    return s
def rd_byte():
    global pos
    v = data[pos]; pos += 1; return v
def rd_short():
    global pos
    v = struct.unpack_from('>h', data, pos)[0]; pos += 2; return v
def rd_int():
    global pos
    v = struct.unpack_from('>i', data, pos)[0]; pos += 4; return v
want = {'underline','underline-white','button','selection','cursor'}
while pos < len(data):
    assert rd_byte() == 1
    image = rd_str()
    w, h = rd_short(), rd_short()
    minf, magf, wx, wy = rd_byte(), rd_byte(), rd_byte(), rd_byte()
    count = rd_int()
    for j in range(count):
        name = rd_str()
        left, top, rw, rh = rd_short(), rd_short(), rd_short(), rd_short()
        if rd_byte():
            ox, oy, ow, oh = rd_short(), rd_short(), rd_short(), rd_short()
        else:
            ow, oh = rw, rh
        splits = pads = None
        if rd_byte():
            splits = [rd_short() for _ in range(4)]
        if rd_byte():
            pads = [rd_short() for _ in range(4)]
        if name in want:
            print(f"{name}: page={image} size={rw}x{rh} orig={ow}x{oh} splits={splits} pads={pads}")
