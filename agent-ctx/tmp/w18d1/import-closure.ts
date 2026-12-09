// W18-D1: compute transitive import closure from the app entry and check
// whether the 5 new port files are reachable (wired) or dead code.
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';

const ROOT = '/home/z/my-project';
const targets = [
  'src/game/mindustry/ai/astar.ts',
  'src/game/mindustry/ai/types/assembler-ai.ts',
  'src/game/mindustry/ai/types/prebuild-ai.ts',
  'src/game/mindustry/gen/filters-extra.ts',
  'src/game/mindustry/entities/bullets-extra.ts',
];

const entries = ['src/app/page.tsx', 'src/game/boot/launcher.ts'];

const seen = new Set<string>();
const stack: string[] = [];
for (const e of entries) {
  const p = join(ROOT, e);
  if (existsSync(p)) { stack.push(p); }
}

function resolveSpec(fromFile: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('@/')) {
    base = join(ROOT, 'src', spec.slice(2));
  } else if (spec.startsWith('.')) {
    base = resolve(dirname(fromFile), spec);
  } else {
    return null; // npm package
  }
  for (const cand of [base + '.ts', base + '.tsx', base, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(cand) && cand.endsWith('.ts') || (existsSync(cand) && cand.endsWith('.tsx'))) {
      if (existsSync(cand)) return cand;
    }
  }
  // dir import without extension
  if (existsSync(base) && base.endsWith('.ts')) return base;
  return null;
}

const importRe = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

while (stack.length) {
  const f = stack.pop()!;
  if (seen.has(f)) continue;
  seen.add(f);
  let src = '';
  try { src = readFileSync(f, 'utf8'); } catch { continue; }
  // strip comments to avoid false positives
  src = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  let m: RegExpExecArray | null;
  importRe.lastIndex = 0;
  while ((m = importRe.exec(src))) {
    const spec = m[1] || m[2] || m[3];
    if (!spec) continue;
    const r = resolveSpec(f, spec);
    if (r && !seen.has(r)) stack.push(r);
  }
}

console.log(`closure size from entries (${entries.join(', ')}): ${seen.size} files`);
for (const t of targets) {
  const abs = join(ROOT, t);
  const hit = seen.has(abs);
  // find which files import it directly (for the report)
  console.log(`${t}: ${hit ? 'WIRED (in app graph)' : '*** DEAD CODE (not reachable from entry) ***'}`);
}
