// W18-D1 coverage audit: map every Java top-level type -> is it present in TS tree?
import { readdirSync, statSync, readFileSync } from 'fs';
import { join } from 'path';

const JAVA = '/home/z/mindustry-ref/core/core/src/mindustry';
const TS = '/home/z/my-project/src/game';

function walk(dir: string, ext: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    if (e.startsWith('.')) continue;
    const p = join(dir, e);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, ext, out);
    else if (e.endsWith(ext)) out.push(p);
  }
  return out;
}

// 1. collect Java types: path -> [classNames]
const javaFiles = walk(JAVA, '.java');
const javaTypes = new Map<string, string[]>(); // relPath -> type names
for (const f of javaFiles) {
  const src = readFileSync(f, 'utf8');
  const rel = f.slice(JAVA.length + 1);
  const names: string[] = [];
  const re = /^(?:@\w+(?:\([^)]*\))?\s*)*public\s+(?:static\s+|final\s+|abstract\s+)*((?:class|enum|interface))\s+(\w+)/gm;
  let m;
  while ((m = re.exec(src))) names.push(m[2]);
  if (names.length) javaTypes.set(rel, names);
}

// 2. TS corpus: concatenated all .ts under src/game + a symbol index
const tsFiles = walk(TS, '.ts');
let corpus = '';
const symLines: string[] = [];
for (const f of tsFiles) {
  const src = readFileSync(f, 'utf8');
  corpus += '\n' + src;
  // index declarations: class/enum/interface/const/function/type + export names
  const rel = f.slice(TS.length + 1);
  const re = /^\s*(?:export\s+)?(?:declare\s+)?(?:abstract\s+)?(class|enum|interface|type|const|function)\s+(\w+)/gm;
  let m;
  while ((m = re.exec(src))) symLines.push(`${rel}\t${m[1]}\t${m[2]}`);
}
// write symbol index for later per-class queries
const { writeFileSync } = await import('fs');
writeFileSync('/home/z/my-project/agent-ctx/w18d1-symbols.txt', symLines.join('\n'));

// 3. per-package coverage: a Java type counts "present" if its name is declared in TS
// (class X, enum X, interface X, type X, const X, function X) OR referenced as a value
// beyond import (heuristic: word-boundary occurrence count >= 2 anywhere).
const pkgs = new Map<string, { total: number; present: number; missing: string[] }>();
function pkgOf(rel: string): string {
  const parts = rel.split('/');
  parts.pop();
  return parts.join('/') || '(root)';
}
const missingReport: string[] = [];
for (const [rel, names] of javaTypes) {
  const pkg = pkgOf(rel);
  const rec = pkgs.get(pkg) || { total: 0, present: 0, missing: [] };
  for (const n of names) {
    rec.total++;
    const declared = symLines.some(l => l.endsWith('\t' + n));
    if (declared) rec.present++;
    else {
      const occ = corpus.split(new RegExp(`\\b${n}\\b`)).length - 1;
      if (occ >= 3) rec.present++; else rec.missing.push(n);
    }
  }
  pkgs.set(pkg, rec);
}
const rows = [...pkgs.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1);
let out = 'package\tjavaTypes\tported\tcoverage\tmissing\n';
for (const [pkg, r] of rows) {
  const pct = r.total ? Math.round(100 * r.present / r.total) : 100;
  out += `${pkg}\t${r.total}\t${r.present}\t${pct}%\t${r.missing.slice(0, 12).join(',')}\n`;
  if (r.missing.length) missingReport.push(`## ${pkg} (${r.missing.length} missing)\n  ${r.missing.join(', ')}\n`);
}
writeFileSync('/home/z/my-project/agent-ctx/w18d1-coverage.tsv', out);
writeFileSync('/home/z/my-project/agent-ctx/w18d1-missing.md', missingReport.join(''));
console.log(out);
console.log('TOTAL java types:', [...pkgs.values()].reduce((s, r) => s + r.total, 0));
console.log('TOTAL present:', [...pkgs.values()].reduce((s, r) => s + r.present, 0));
