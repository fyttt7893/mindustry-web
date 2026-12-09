#!/usr/bin/env python3
"""W14-D2b part 4: keybinds, objectives, lst statements, teams, multiline literal sweep."""
import re, pathlib

ROOT = pathlib.Path('/home/z/my-project')
SRC = ROOT / 'src' / 'game'
BUNDLE = ROOT / 'public' / 'assets' / 'bundles' / 'bundle.properties'
ZH = ROOT / 'public' / 'assets' / 'bundles' / 'bundle_zh_CN.properties'
GLOBAL = pathlib.Path('/home/z/mindustry-ref/mindustry/core/assets/bundles/global.properties')

def parse(p):
    d = {}
    for raw in p.read_text(encoding='utf-8', errors='replace').splitlines():
        line = raw.lstrip()
        if not line or line[0] in '#!': continue
        m = re.match(r'([^:=\s]+)\s*[:=]\s*(.*)', line)
        if m: d[m.group(1)] = m.group(2)
    return d

en = parse(BUNDLE); zh = parse(ZH); glob = parse(GLOBAL)

# 1. keybinds: find the port's keybind name registry
kb_names = []
for f in SRC.rglob('*.ts'):
    t = f.read_text(encoding='utf-8', errors='replace')
    for m in re.finditer(r"KeyBinds?\.([a-zA-Z][a-zA-Z0-9]*)", t):
        kb_names.append(m.group(1))
# also look for a binds table
for f in SRC.rglob('*.ts'):
    t = f.read_text(encoding='utf-8', errors='replace')
    m = re.search(r"(?:binds|keybinds?)\s*[:=]\s*\[(.*?)\]", t, re.S)
    if m:
        kb_names += re.findall(r"name:\s*'([a-zA-Z0-9\-_]+)'", m.group(1))
uniq = sorted(set(kb_names))
miss = [n for n in uniq if f'keybind.{n}.name' not in en]
print(f'--- keybinds: {len(uniq)} names, missing keybind.<n>.name: {miss if miss else "ALL OK"}')

# 2. objectives: bundleGet('objective... / '@' texts in mapobjectives + map data keys
obj_keys = set()
for f in SRC.rglob('*.ts'):
    t = f.read_text(encoding='utf-8', errors='replace')
    for m in re.finditer(r"'@(onset|groundzero|objective|tutorial)[\w.]*'", t):
        obj_keys.add(m.group(0)[2:-1])
for m in re.finditer(r"'(objective\.[a-zA-Z]+)'", (SRC/'mindustry/logic/mapobjectives.ts').read_text()):
    obj_keys.add(m.group(1))
miss = [k for k in sorted(obj_keys) if k not in en]
print(f'--- objective keys used: {len(obj_keys)}, missing: {miss if miss else "ALL OK"}')

# 3. lst. statement tooltips
lst = set()
for f in SRC.rglob('*.ts'):
    t = f.read_text(encoding='utf-8', errors='replace')
    for m in re.finditer(r"lst\.([a-zA-Z]+)", t):
        lst.add(m.group(1))
print(f'--- lst.* referenced in port: {sorted(lst) if lst else "none"}')

# 4. teams
tm = set()
t = (SRC/'mindustry/core/teams.ts').read_text(encoding='utf-8', errors='replace')
m = re.search(r"localized\(\)[^}]*}", t, re.S)
print('--- teams.localized:', m.group(0)[:200].replace('\n', ' ') if m else 'not found')

# 5. multiline/tolerant literal sweep for bundle calls
call_re = re.compile(
    r'\b(?:bundleGet|bundle\.get|bundle\.format|bundle\.getOr|bundleFormat|bundle\.has)\s*\(\s*'
    r'([\'"`])((?:\\.|(?!\1)[\s\S])*?)\1')
missing = {}
total = 0
for f in sorted(SRC.rglob('*.ts')):
    t = f.read_text(encoding='utf-8', errors='replace')
    rel = str(f.relative_to(ROOT))
    for m in call_re.finditer(t):
        key = m.group(2)
        if '${' in key or '+' in key or not key:  # dynamic
            continue
        total += 1
        if key not in en:
            # find whether default follows
            tail = t[m.end():m.end()+120]
            nm = re.match(r'\s*([,)])', tail)
            has_def = bool(nm and nm.group(1) == ',')
            missing.setdefault(key, []).append((rel, t[:m.end()].count('\n'), has_def))
print(f'--- tolerant literal sweep: {total} literal calls, {len(missing)} distinct missing keys')
for k in sorted(missing):
    sites = missing[k]
    leak = any(not hd for _, _, hd in sites)
    print(f"  [{'RAW-LEAK' if leak else 'has-default'}] {k}")
    for rel, line, hd in sites[:4]:
        print(f'      {rel}:{line}')

# 6. check zh_CN has all keys the port uses from EN (fallback covers anyway)
# 7. '@...' label texts sweep (tolerant)
at_re = re.compile(r"[('\"`](?:@|\$)([a-zA-Z][\w.\-]*)['\"`]")
at_missing = {}
for f in sorted(SRC.rglob('*.ts')):
    t = f.read_text(encoding='utf-8', errors='replace')
    rel = str(f.relative_to(ROOT))
    for m in at_re.finditer(t):
        key = m.group(1)
        # skip icon refs like @Icons or colors
        if key[0].isupper(): continue
        if key not in en and key not in glob:
            at_missing.setdefault(key, []).append((rel, t[:m.start()].count('\n')))
print(f'--- @key label sweep: {len(at_missing)} missing')
for k in sorted(at_missing):
    print(f'  MISSING @{k}')
    for rel, line in at_missing[k][:3]:
        print(f'      {rel}:{line}')
