// W18-D1: per-package Java class coverage vs TS tree (name-level, same
// methodology as prior waves). Produces the final coverage table.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const JAVA_ROOT = '/home/z/mindustry-ref/core/core/src/mindustry';
const TS_ROOT = '/home/z/my-project/src/game/mindustry';

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

// --- collect Java classes per package (dir under mindustry/) ---
const javaFiles = existsSync(JAVA_ROOT) ? walk(JAVA_ROOT).filter((f) => f.endsWith('.java')) : [];
type JPkg = { pkg: string; cls: string; file: string };
const javaClasses: JPkg[] = javaFiles.map((f) => {
  const rel = relative(JAVA_ROOT, f);
  const pkg = rel.split('/').slice(0, -1).join('/');
  const cls = rel.split('/').pop()!.replace(/\.java$/, '');
  return { pkg, cls, file: rel };
});

// --- collect TS identifiers: all exported/class names via regex ---
const tsFiles = walk(TS_ROOT).filter((f) => f.endsWith('.ts'));
const tsIndex = new Map<string, Set<string>>(); // name -> files
const tsAll = new Set<string>();
for (const f of tsFiles) {
  const src = readFileSync(f, 'utf8');
  const rel = relative(TS_ROOT, f);
  // prior methodology was "name found in TS tree" (word search incl. comments):
  for (const m of src.matchAll(/export\s+(?:abstract\s+)?(?:class|const|function|enum|interface|type)\s+([A-Za-z0-9_]+)/g)) {
    const n = m[1];
    if (!tsAll.has(n)) { tsAll.add(n); }
    if (!tsIndex.has(n)) tsIndex.set(n, new Set());
    tsIndex.get(n)!.add(rel);
  }
}

// plain-text word search fallback (comments mention names too; prior waves
// used "found in TS tree" which included comment mentions — replicate BOTH):
const tsBlob = tsFiles.map((f) => readFileSync(f, 'utf8')).join('\n');

// --- report per package ---
const pkgs = [...new Set(javaClasses.map((c) => c.pkg))].sort();
type Row = { pkg: string; total: number; ported: number; missing: string[] };
const rows: Row[] = [];
for (const pkg of pkgs) {
  const cls = javaClasses.filter((c) => c.pkg === pkg);
  const missing: string[] = [];
  let ported = 0;
  for (const c of cls) {
    const re = new RegExp(`\\b${c.cls}\\b`);
    const found = re.test(tsBlob);
    if (found) ported++;
    else missing.push(c.cls);
  }
  rows.push({ pkg, total: cls.length, ported, missing });
}

let totalJava = 0, totalPorted = 0;
for (const r of rows) {
  totalJava += r.total; totalPorted += r.ported;
  const pct = ((r.ported / r.total) * 100).toFixed(0);
  console.log(`${r.pkg.padEnd(28)} ${String(r.ported).padStart(3)}/${String(r.total).padEnd(3)} ${pct.padStart(3)}%  missing: ${r.missing.join(', ') || '—'}`);
}
console.log('='.repeat(60));
console.log(`TOTAL ${totalPorted}/${totalJava} (${((totalPorted / totalJava) * 100).toFixed(1)}%)`);
