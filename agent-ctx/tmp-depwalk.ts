import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const root = '/home/z/my-project/src';
const seen = new Set<string>();
let found: string[] = [];

function resolveSpec(from: string, spec: string): string | null {
  if (spec.startsWith('@/')) return root + spec.slice('@/'.length);
  if (spec.startsWith('.') && !spec.endsWith('.png')) return resolve(dirname(from), spec);
  return null;
}

function deps(file: string, stack: string[]): void {
  if (seen.has(file)) return;
  seen.add(file);
  if (/maps\/maps/.test(file) && stack.length > 1) { found = stack; return; }
  let src = '';
  let real = '';
  for (const cand of [file + '.ts', file, file + '/index.ts']) {
    try { src = readFileSync(cand, 'utf8'); real = cand; break; } catch { /* next */ }
  }
  if (!src) return;
  const specs: string[] = [];
  // every quoted specifier after from/import/require/import(
  const re = /(?:from|import|require|import\()\s*['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) specs.push(m[1]);
  for (const spec of specs) {
    const target = resolveSpec(real, spec);
    if (target === null) continue;
    deps(target, [...stack, target]);
    if (found.length) return;
  }
}
const start = process.argv[2] ?? root + '/game/mindustry/io/saveio';
deps(start.replace(/\.ts$/, ''), [start]);
console.log(found.length ? 'PATH TO maps/maps:\n  ' + found.join('\n  <- ') : 'no path to maps/maps from ' + start);
