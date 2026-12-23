// Re-check each audit-missing Java type with a loose word search in the port.
// Pure-bun implementation (no exec/rg shell escaping issues).
import { readFileSync, writeFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

const ROOT = '/home/z/my-project/src/game/mindustry';
function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    if (e.startsWith('.')) continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (e.endsWith('.ts')) out.push(p);
  }
  return out;
}
const files = walk(ROOT);
console.log('scanning', files.length, 'ts files');
const cache = new Map<string, string>();
for (const f of files) cache.set(f, readFileSync(f, 'utf8'));

const missing = readFileSync('/home/z/my-project/agent-ctx/w18d1-missing.md', 'utf8');
const names: string[] = [];
for (const m of missing.matchAll(/^## .*\n\s+(.+)$/gm)) {
  for (const n of m[1].split(',').map(s => s.trim()).filter(Boolean)) names.push(n);
}
console.log('rechecking', names.length, 'missing names');
let out = '';
for (const n of names) {
  const re = new RegExp(`\\b${n}\\b`);
  const hits: string[] = [];
  for (const [f, src] of cache) {
    if (re.test(src)) hits.push(f.slice(ROOT.length + 1));
    if (hits.length >= 3) break;
  }
  if (hits.length) out += `FOUND\t${n}\t${hits.join(',')}\n`;
}
writeFileSync('/home/z/my-project/agent-ctx/w18d1-recheck.txt', out);
console.log(out);
