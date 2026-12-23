/**
 * W27-B1 PoC — minimal JVM method-body interpreter (research only).
 * Parses the Code attribute of `ShimTestMod.tick(II)I` straight from the
 * javac-compiled .class and executes it with a hand-rolled opcode switch.
 * Instruction subset: iload_*, istore_*, iconst_*, iinc, bipush, iadd, imul,
 * if_icmpge, goto, ireturn — exactly the "Tier A arithmetic" subset.
 */
import { readFileSync } from 'node:fs';

const bytes = new Uint8Array(readFileSync('/home/z/my-project/agent-ctx/pipeline/W27-B1-testmod/shimtest/ShimTestMod.class'));
const view = new DataView(bytes.buffer);

// --- constant pool (need Utf8 for method names only) ---
let p = 10;
const cpCount = view.getUint16(8, false);
const utf8s: Record<number, string> = {};
let i = 1;
while (i < cpCount) {
  const tag = bytes[p]!; p++;
  if (tag === 1) {
    const len = view.getUint16(p, false); p += 2;
    let s = '';
    for (let k = 0; k < len; k++) s += String.fromCharCode(bytes[p + k]!);
    utf8s[i] = s; p += len;
  } else if (tag === 7 || tag === 8 || tag === 16 || tag === 19 || tag === 20) { p += 2; }
  else if (tag === 15) { p += 3; } // MethodHandle
  else if (tag === 3 || tag === 4) { p += 4; }
  else if (tag === 5 || tag === 6) { p += 8; i++; }
  else { p += 4; }
  i++;
}

// --- this/super/interfaces ---
p += 2;
p += 2; // this_class
p += 2; // super_class
{
  const ifCount = view.getUint16(p, false);
  p += 2 + 2 * ifCount; // u2 count + u2 per interface
}

// --- fields: skip ---
p += 2;
{
  const count = view.getUint16(p - 2, false);
  for (let k = 0; k < count; k++) {
    p += 6;
    const attrs = view.getUint16(p, false); p += 2;
    for (let a = 0; a < attrs; a++) { p += 2; p += 4 + view.getUint32(p, false); }
  }
}

// --- methods: find `tick` and grab its Code ---
let code: Uint8Array | null = null;
{
  const mCount = view.getUint16(p, false); p += 2;
  for (let m = 0; m < mCount; m++) {
    p += 2;
    const nameIdx = view.getUint16(p, false); p += 2;
    const name = utf8s[nameIdx];
    p += 2; // descriptor
    const attrs = view.getUint16(p, false); p += 2;
    for (let a = 0; a < attrs; a++) {
      const attrName = utf8s[view.getUint16(p, false)]!;
      const attrLen = view.getUint32(p + 2, false);
      if (name === 'tick' && attrName === 'Code') {
        const off = p + 6;
        const maxStack = view.getUint16(off, false);
        const maxLocals = view.getUint16(off + 2, false);
        const codeLen = view.getUint32(off + 4, false);
        code = bytes.subarray(off + 8, off + 8 + codeLen);
        console.log(`found tick: maxStack=${maxStack} maxLocals=${maxLocals} codeLen=${codeLen}`);
      }
      p += 6 + attrLen;
    }
  }
}
if (code == null) throw new Error('tick Code not found');

// --- interpreter ---
function interpret(code: Uint8Array, args: number[]): number {
  const locals: number[] = [...args];
  const stack: number[] = [];
  let pc = 0;
  for (;;) {
    const op = code[pc++]!;
    switch (op) {
      case 0x1a: case 0x1b: case 0x1c: case 0x1d: // iload_0..3
        stack.push(locals[op - 0x1a]!); break;
      case 0x3b: case 0x3c: case 0x3d: case 0x3e: // istore_0..3
        locals[op - 0x3b] = stack.pop()!; break;
      case 0x02: case 0x03: case 0x04: case 0x05: case 0x06: case 0x07: case 0x08: // iconst_m1..5
        stack.push(op - 0x03); break;
      case 0x10: stack.push((code[pc]! << 24) >> 24); pc += 1; break; // bipush (signed byte)
      case 0x60: stack.push((stack.pop()! + stack.pop()!) | 0); break; // iadd
      case 0x68: { const b = stack.pop()!, a = stack.pop()!; stack.push((a * b) | 0); break; } // imul
      case 0xa2: { // if_icmpge (signed s2 branch offset)
        const b = stack.pop()!, a = stack.pop()!;
        const off = ((code[pc]! << 8) | code[pc + 1]!) << 16 >> 16;
        const target = off + pc - 1;
        if (a >= b) pc = target; else pc += 2;
        break;
      }
      case 0xa7: { // goto (signed s2)
        const off = ((code[pc]! << 8) | code[pc + 1]!) << 16 >> 16;
        pc = off + pc - 1;
        break;
      }
      case 0x84: { const idx = code[pc]!; const delta = (code[pc + 1]! << 24) >> 24; locals[idx]! += delta; pc += 2; break; } // iinc
      case 0xac: return stack.pop()!; // ireturn
      default: throw new Error(`opcode 0x${op.toString(16)} not in PoC subset (pc=${pc - 1})`);
    }
  }
}

const result = interpret(code, [3, 2]);
const expected = (() => { let t = 3; for (let i = 0; i < 8; i++) t += 2 * i; return t; })();
console.log(`tick(3,2) = ${result} (expected ${expected}) ${result === expected ? 'PASS' : 'FAIL'}`);
