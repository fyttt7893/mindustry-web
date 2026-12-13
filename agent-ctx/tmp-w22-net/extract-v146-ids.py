import struct

def parse_class(path):
    data = open(path,'rb').read()
    cpcount = struct.unpack_from('>H', data, 8)[0]
    pos = 10
    cp = {}
    i = 1
    while i < cpcount:
        tag = data[pos]; pos += 1
        if tag == 1:
            ln = struct.unpack_from('>H', data, pos)[0]
            cp[i] = data[pos+2:pos+2+ln].decode('utf-8','replace'); pos += 2 + ln
        elif tag in (3,4): cp[i] = struct.unpack_from('>I', data, pos)[0]; pos += 4
        elif tag in (5,6): cp[i] = struct.unpack_from('>Q', data, pos)[0]; pos += 8; i += 1
        elif tag == 7: cp[i] = ('class', struct.unpack_from('>H', data, pos)[0]); pos += 2
        elif tag == 8: cp[i] = ('str', struct.unpack_from('>H', data, pos)[0]); pos += 2
        elif tag in (9,10,11):
            ci, ni = struct.unpack_from('>HH', data, pos); pos += 4; cp[i] = ('ref', tag, ci, ni)
        elif tag == 12:
            ni, di = struct.unpack_from('>HH', data, pos); pos += 4; cp[i] = ('nat', ni, di)
        elif tag == 15:
            kind = data[pos]; idx = struct.unpack_from('>H', data, pos+1)[0]; pos += 3; cp[i] = ('mh', kind, idx)
        elif tag == 16: cp[i] = ('mt', struct.unpack_from('>H', data, pos)[0]); pos += 2
        elif tag in (17,18):
            bi, ni = struct.unpack_from('>HH', data, pos); pos += 4; cp[i] = ('dyn', bi, ni)
        elif tag in (19,20): cp[i] = ('mod', struct.unpack_from('>H', data, pos)[0]); pos += 2
        else: raise Exception(f'unknown tag {tag} at {i}')
        i += 1
    return data, cp, pos

def parse_members(data, cp, pos):
    pos += 6  # access, this, super
    icount = struct.unpack_from('>H', data, pos)[0]; pos += 2 + 2*icount
    fcount = struct.unpack_from('>H', data, pos)[0]; pos += 2
    for _ in range(fcount):
        pos += 6
        acount = struct.unpack_from('>H', data, pos)[0]; pos += 2
        for _ in range(acount):
            pos += 2; ln = struct.unpack_from('>I', data, pos)[0]; pos += 4 + ln
    mcount = struct.unpack_from('>H', data, pos)[0]; pos += 2
    out = []
    for _ in range(mcount):
        acc, ni, di = struct.unpack_from('>HHH', data, pos); pos += 6
        acount = struct.unpack_from('>H', data, pos)[0]; pos += 2
        code = None
        for _ in range(acount):
            ai = struct.unpack_from('>H', data, pos)[0]; pos += 2
            ln = struct.unpack_from('>I', data, pos)[0]; pos += 4
            if cp[ai] == 'Code':
                code = data[pos:pos+ln]
            pos += ln
        out.append((cp[ni], cp[di], code))
    return out, pos

def parse_bootstrap(data, cp, pos):
    acount = struct.unpack_from('>H', data, pos)[0]; pos += 2
    bms = {}
    for _ in range(acount):
        ai = struct.unpack_from('>H', data, pos)[0]; pos += 2
        ln = struct.unpack_from('>I', data, pos)[0]; pos += 4
        name = cp[ai]
        body = data[pos:pos+ln]
        if name == 'BootstrapMethods':
            n = struct.unpack_from('>H', body, 0)[0]; off = 2
            for j in range(n):
                mref, nargs = struct.unpack_from('>HH', body, off); off += 4
                args = []
                for _ in range(nargs):
                    args.append(struct.unpack_from('>H', body, off)[0]); off += 2
                bms[j] = (mref, args)
        pos += ln
    return bms

def classname(cp, idx):
    e = cp[idx]
    if isinstance(e, tuple) and e[0] == 'class':
        return cp[e[1]]
    return None

def mh_target(cp, mh_idx):
    e = cp[mh_idx]
    if isinstance(e, tuple) and e[0] == 'mh':
        ref = cp[e[2]]
        if isinstance(ref, tuple) and ref[0] == 'ref':
            cls = classname(cp, ref[2])
            nat = cp[ref[3]]
            mname = cp[nat[1]]
            return cls, mname
    return None, None

data, cp, pos = parse_class('mindustry/gen/Call.class')
members, pos = parse_members(data, cp, pos)
bms = parse_bootstrap(data, cp, pos)

reg_code = None
for name, desc, code in members:
    if name == 'registerPackets':
        reg_code = code
print('found registerPackets:', reg_code is not None)

clen = struct.unpack_from('>I', reg_code, 4)[0]
body = reg_code[8:8+clen]
order = []
i = 0
while i < len(body):
    op = body[i]
    if op == 0xBA:  # invokedynamic
        idx = struct.unpack_from('>H', body, i+1)[0]
        e = cp[idx]  # ('dyn', bootstrap_index, nat_index)
        bmi, nati = e[1], e[2]
        if bmi in bms:
            args = bms[bmi][1]
            # first MethodHandle arg = implementation
            for a in args:
                t = cp[a]
                if isinstance(t, tuple) and t[0] == 'mh':
                    cls, mname = mh_target(cp, a)
                    order.append((cls, mname))
                    break
        i += 5
        continue
    i += 1

packets = []
for cls, mname in order:
    if cls and 'Packet' in cls:
        packets.append((cls.split('$')[-1], mname))
print('registerPackets invokedynamic sequence (packet classes):')
for k, (n, m) in enumerate(packets):
    print(f'  {k}: {n} ({m})')
print('total:', len(packets))

# Now Net.class base registrations
data, cp, pos = parse_class('mindustry/net/Net.class')
members, pos = parse_members(data, cp, pos)
bms = parse_bootstrap(data, cp, pos)
clinit = None
for name, desc, code in members:
    if name == '<clinit>':
        clinit = code
clen = struct.unpack_from('>I', clinit, 4)[0]
body = clinit[8:8+clen]
base_order = []
i = 0
while i < len(body):
    op = body[i]
    if op == 0xBA:
        idx = struct.unpack_from('>H', body, i+1)[0]
        e = cp[idx]
        bmi, nati = e[1], e[2]
        if bmi in bms:
            for a in bms[bmi][1]:
                t = cp[a]
                if isinstance(t, tuple) and t[0] == 'mh':
                    cls, mname = mh_target(cp, a)
                    base_order.append((cls, mname))
                    break
        i += 5
        continue
    i += 1
print('Net <clinit> base registrations:')
for k, (cls, m) in enumerate(base_order):
    print(f'  {k}: {cls} ({m})')

base = len(base_order)
print(f'\nBASE = {base}')
ids = {}
for n, m in packets:
    ids.setdefault(n, base + [p[0] for p in packets].index(n))
for want in ['ConnectConfirmCallPacket','KickCallPacket','KickCallPacket2','SendChatMessageCallPacket','SendMessageCallPacket','SendMessageCallPacket2']:
    print(f'  v146 {want} = {ids.get(want)}')
