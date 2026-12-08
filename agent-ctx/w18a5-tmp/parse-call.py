#!/usr/bin/env python3
"""W18-A5: dump the read()/write() method invocation order of generated
Mindustry *CallPacket classes (ground-truth wire format)."""
import sys, struct, os

def parse_class(path):
    data = open(path, 'rb').read()
    if data[:4] != b'\xca\xfe\xba\xbe':
        raise ValueError('not a class file')
    pos = 8
    cp_count = struct.unpack_from('>H', data, pos)[0]; pos += 2
    cp = [None] * cp_count  # 1-indexed
    i = 1
    while i < cp_count:
        tag = data[pos]; pos += 1
        if tag == 1:  # Utf8
            ln = struct.unpack_from('>H', data, pos)[0]; pos += 2
            cp[i] = ('u', data[pos:pos+ln].decode('utf-8', 'replace')); pos += ln
        elif tag == 3: cp[i] = ('i', struct.unpack_from('>i', data, pos)[0]); pos += 4
        elif tag == 4: cp[i] = ('f', struct.unpack_from('>f', data, pos)[0]); pos += 4
        elif tag == 5: cp[i] = ('l', struct.unpack_from('>q', data, pos)[0]); pos += 8; i += 1
        elif tag == 6: cp[i] = ('d', struct.unpack_from('>d', data, pos)[0]); pos += 8; i += 1
        elif tag == 7: cp[i] = ('c', struct.unpack_from('>H', data, pos)[0]); pos += 2
        elif tag == 8: cp[i] = ('s', struct.unpack_from('>H', data, pos)[0]); pos += 2
        elif tag in (9, 10, 11):  # Field/Method/InterfaceMethodref (5 bytes)
            cp[i] = ('r', tag, struct.unpack_from('>HH', data, pos)); pos += 4
        elif tag == 12:  # NameAndType
            cp[i] = ('n', struct.unpack_from('>HH', data, pos)); pos += 4
        elif tag == 15: cp[i] = ('h', struct.unpack_from('>BH', data, pos)); pos += 3
        elif tag == 16: cp[i] = ('m', struct.unpack_from('>H', data, pos)); pos += 2
        elif tag == 17: cp[i] = ('dy', struct.unpack_from('>HH', data, pos)); pos += 4
        elif tag == 18: cp[i] = ('in', struct.unpack_from('>HH', data, pos)); pos += 4
        elif tag == 19: cp[i] = ('mo', struct.unpack_from('>H', data, pos)); pos += 2
        elif tag == 20: cp[i] = ('mt', struct.unpack_from('>H', data, pos)); pos += 2
        else:
            raise ValueError(f'unknown cp tag {tag} at {pos-1}')
        i += 1

    def utf(idx): return cp[idx][1] if cp[idx] and cp[idx][0] == 'u' else f'?{idx}'
    def cls_name(idx):
        e = cp[idx]
        if e and e[0] == 'c': return utf(e[1])
        return f'?{idx}'

    def ref_name(idx):
        e = cp[idx]
        if e and e[0] == 'r':
            _, cls, nat = e[1], e[2][0], e[2][1]
            n = cp[nat]
            name = utf(n[1][0]); desc = utf(n[1][1])
            return f'{cls_name(cls)}.{name}:{desc}'
        return f'?{idx}'

    access, this_c, super_c = struct.unpack_from('>HHH', data, pos); pos += 6
    ifc_count = struct.unpack_from('>H', data, pos)[0]; pos += 2
    pos += ifc_count * 2
    fields_count = struct.unpack_from('>H', data, pos)[0]; pos += 2
    def skip_attrs(p):
        n = struct.unpack_from('>H', data, p)[0]; p += 2
        for _ in range(n):
            _, ln = struct.unpack_from('>HI', data, p); p += 6
            p += ln
        return p
    for _ in range(fields_count):
        p = pos + 6
        pos = skip_attrs(p)
    methods_count = struct.unpack_from('>H', data, pos)[0]; pos += 2
    out = []
    for _ in range(methods_count):
        maccess, name_idx, desc_idx = struct.unpack_from('>HHH', data, pos); pos += 6
        name = utf(name_idx); desc = utf(desc_idx)
        attr_count = struct.unpack_from('>H', data, pos)[0]; pos += 2
        code = None
        for _ in range(attr_count):
            aname_idx, alen = struct.unpack_from('>HI', data, pos); pos += 6
            aname = utf(aname_idx)
            if aname == 'Code':
                code = data[pos:pos+alen]
            pos += alen
        if code is None or name not in ('read', 'write'):
            continue
        # parse Code attr: u2 max_stack, u2 max_locals, u4 code_len
        max_stack, max_locals, code_len = struct.unpack_from('>HHI', code, 0)
        body = code[8:8+code_len]
        LEN = {0: 1, 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1, 9: 1, 10: 1, 11: 1, 12: 1, 13: 1, 14: 1, 15: 1, 16: 2, 17: 3, 18: 2, 19: 3, 20: 3, 21: 2, 22: 2, 23: 2, 24: 2, 25: 2, 26: 1, 27: 1, 28: 1, 29: 1, 30: 1, 31: 1, 32: 1, 33: 1, 34: 1, 35: 1, 36: 1, 37: 1, 38: 1, 39: 1, 40: 1, 41: 1, 42: 1, 43: 1, 44: 1, 45: 1, 46: 1, 47: 1, 48: 1, 49: 1, 50: 1, 51: 1, 52: 1, 53: 1, 54: 2, 55: 2, 56: 2, 57: 2, 58: 2, 59: 1, 60: 1, 61: 1, 62: 1, 63: 1, 64: 1, 65: 1, 66: 1, 67: 1, 68: 1, 69: 1, 70: 1, 71: 1, 72: 1, 73: 1, 74: 1, 75: 1, 76: 1, 77: 1, 78: 1, 79: 1, 80: 1, 81: 1, 82: 1, 83: 1, 84: 1, 85: 1, 86: 1, 87: 1, 88: 1, 89: 1, 90: 1, 91: 1, 92: 1, 93: 1, 94: 1, 95: 1, 96: 1, 97: 1, 98: 1, 99: 1, 100: 1, 101: 1, 102: 1, 103: 1, 104: 1, 105: 1, 106: 1, 107: 1, 108: 1, 109: 1, 110: 1, 111: 1, 112: 1, 113: 1, 114: 1, 115: 1, 116: 1, 117: 1, 118: 1, 119: 1, 120: 1, 121: 1, 122: 1, 123: 1, 124: 1, 125: 1, 126: 1, 127: 1, 128: 1, 129: 1, 130: 1, 131: 1, 132: 3, 133: 1, 134: 1, 135: 1, 136: 1, 137: 1, 138: 1, 139: 1, 140: 1, 141: 1, 142: 1, 143: 1, 144: 1, 145: 1, 146: 1, 147: 1, 148: 1, 149: 1, 150: 1, 151: 1, 152: 1, 153: 3, 154: 3, 155: 3, 156: 3, 157: 3, 158: 3, 159: 3, 160: 3, 161: 3, 162: 3, 163: 3, 164: 3, 165: 3, 166: 3, 167: 3, 168: 3, 169: 2, 170: 1, 171: 1, 172: 1, 173: 1, 174: 1, 175: 1, 176: 1, 177: 1, 178: 3, 179: 3, 180: 3, 181: 3, 182: 3, 183: 3, 184: 3, 185: 5, 186: 3, 187: 3, 188: 2, 189: 1, 190: 1, 191: 1, 192: 1, 193: 1, 194: 1, 195: 1, 196: 1, 197: 4, 198: 3, 199: 3, 200: 5, 201: 5}
        calls = []
        b = 0
        while b < len(body):
            op = body[b]
            if op in (0xb6, 0xb7, 0xb8, 0xba):
                idx = (body[b+1] << 8) | body[b+2]
                calls.append(ref_name(idx))
            if op == 0xb9:
                idx = (body[b+1] << 8) | body[b+2]
                calls.append(ref_name(idx))
            if op in (0xaa, 0xab):
                pad = (4 - ((b + 1) % 4)) % 4
                if op == 0xaa:
                    default, lo, hi = struct.unpack_from('>iii', body, b + 1 + pad)
                    b = b + 1 + pad + 12 + 4 * (hi - lo + 1)
                else:
                    default, npairs = struct.unpack_from('>ii', body, b + 1 + pad)
                    b = b + 1 + pad + 8 + 8 * npairs
                continue
            if op == 0xc4:
                wop = body[b+1]
                if wop == 0x84:
                    b += 6
                else:
                    b += 4
                continue
            b += LEN.get(op, 1)
        out.append((name, desc, calls))
    return out

if __name__ == '__main__':
    base = sys.argv[1]
    for cls in sys.argv[2:]:
        path = os.path.join(base, cls + '.class')
        if not os.path.exists(path):
            print(f'== {cls}: MISSING'); continue
        print(f'== {cls}')
        for name, desc, calls in parse_class(path):
            interesting = [c for c in calls
                           if '/TypeIO.' in c or 'Writes' in c or 'Reads' in c or 'Json' in c
                           or 'String' in c.split(':')[0] or 'writeUTF' in c or 'readUTF' in c]
            print(f'  {name}{desc}')
            for c in calls:
                print(f'    {c}')
