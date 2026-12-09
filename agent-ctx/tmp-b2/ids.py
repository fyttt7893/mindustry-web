#!/usr/bin/env python3
# Parse Call.class (v159.7 server-release.jar) → Net.registerPacket order → packet IDs 6+.
# invokedynamic pattern per site: ba <u2 cpool idx> 00 00 | b8 <u2> | 57  (9 bytes)
import struct, sys

buf = open('/home/z/my-project/agent-ctx/tmp-b2/Call.class', 'rb').read()
p = 0
def u1():
    global p
    v = buf[p]; p += 1; return v
def u2():
    global p
    v = (buf[p] << 8) | buf[p+1]; p += 2; return v
def u4():
    global p
    v = int.from_bytes(buf[p:p+4], 'big'); p += 4; return v

assert u4() == 0xCAFEBABE
u2(); u2()
cpCount = u2()
cp = [None] * cpCount
i = 1
while i < cpCount:
    tag = u1()
    if tag == 1:
        ln = u2(); cp[i] = (tag, buf[p:p+ln].decode('latin1')); p += ln
    elif tag in (3, 4): cp[i] = (tag, u4())
    elif tag in (5, 6): u4(); u4(); cp[i] = (tag,); i += 1; cp[i] = None
    elif tag in (7, 8, 16, 19, 20): cp[i] = (tag, u2())
    elif tag in (9, 10, 11, 12, 17, 18): cp[i] = (tag, u2(), u2())
    elif tag == 15: cp[i] = (tag, u1(), u2())
    else: raise Exception(f'tag {tag} at {i}')
    i += 1

def utf8(idx): return cp[idx][1]

u2(); u2(); u2()
for _ in range(u2()): u2()
# fields
for _ in range(u2()):
    u2(); u2(); u2()
    for _ in range(u2()):
        u2(); p += u4()
# methods
methods = []
for _ in range(u2()):
    u2(); nameI = u2(); u2(); aN = u2()
    code = b''
    for _ in range(aN):
        ni = u2(); ln = u4()
        if utf8(ni) == 'Code':
            end = p + ln
            u2(); u2(); cl = u4()
            code = buf[p:p+cl]; p = end
        else:
            p += ln
    methods.append((utf8(nameI), code))
# class attrs
bootstraps = []
for _ in range(u2()):
    ni = u2(); ln = u4()
    if utf8(ni) == 'BootstrapMethods':
        end = p + ln
        for _ in range(u2()):
            u2(); argc = u2()
            bootstraps.append([u2() for _ in range(argc)])
        p = end
    else:
        p += ln

def bs_class(b):
    for a in bootstraps[b]:
        e = cp[a]
        if e and e[0] == 15:  # MethodHandle: (15, kind, ref)
            mref = cp[e[2]]          # Methodref (10, class_idx, nat_idx)
            cls_entry = cp[mref[1]]  # Class (7, utf8_idx)
            return utf8(cls_entry[1])
    return '?'

reg = [m for m in methods if m[0] == 'registerPackets'][0][1]
out = []
i = 0; n = 0
while i + 4 < len(reg) - 1:
    if reg[i] != 0xba:
        print(f'unexpected opcode {reg[i]:02x} at {i} (site {n})', file=sys.stderr); break
    cpIdx = (reg[i+1] << 8) | reg[i+2]
    e = cp[cpIdx]
    if not e or e[0] != 18:
        print(f'cp {cpIdx} tag={e[0] if e else None} bad site {n}', file=sys.stderr); break
    out.append((6 + n, bs_class(e[1])))
    i += 9; n += 1
print(f'sites={n} remaining={len(reg)-i}', file=sys.stderr)
for pid, cls in out:
    print(f'{pid}\t{cls}')
