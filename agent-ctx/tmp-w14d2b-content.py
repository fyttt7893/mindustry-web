#!/usr/bin/env python3
"""W14-D2b part 3: content-name key sweep (block/item/liquid/unit/status/weather/planet/sector)."""
import re, pathlib

ROOT = pathlib.Path('/home/z/my-project')
C = ROOT / 'src' / 'game' / 'mindustry' / 'content'
BUNDLE = ROOT / 'public' / 'assets' / 'bundles' / 'bundle.properties'
ZH = ROOT / 'public' / 'assets' / 'bundles' / 'bundle_zh_CN.properties'
VANB = pathlib.Path('/home/z/mindustry-ref/mindustry/core/assets/bundles')

def parse(p):
    d = {}
    for raw in p.read_text(encoding='utf-8', errors='replace').splitlines():
        line = raw.lstrip()
        if not line or line[0] in '#!': continue
        m = re.match(r'([^:=\s]+)\s*[:=]\s*(.*)', line)
        if m: d[m.group(1)] = m.group(2)
    return d

en = parse(BUNDLE); zh = parse(ZH); glob = parse(VANB / 'global.properties')

def extract_names(path, ctor_re):
    names = []
    t = path.read_text(encoding='utf-8', errors='replace')
    for m in re.finditer(ctor_re, t):
        names.append(m.group(1))
    return names

families = {
    'block': [C/'blocks.ts', C/'blocks-def.ts'],
    'item': [C/'items.ts'],
    'liquid': [C/'liquids.ts'],
    'status': [C/'statuses.ts'],
    'unit': [C/'units.ts'],
    'weather': [C/'weathers.ts'],
    'planet': [C/'planets.ts'],
}
for prefix, files in families.items():
    names = []
    for f in files:
        if not f.exists(): continue
        names += extract_names(f, r"new\s+\w*(?:Block|Item|Liquid|Status|Unit|Weather|Planet)\w*\(\s*'([\w\-]+)'")
    # dedupe preserving order
    seen, ordered = set(), []
    for n in names:
        if n not in seen:
            seen.add(n); ordered.append(n)
    miss_name, miss_desc = [], []
    for n in ordered:
        if f'{prefix}.{n}.name' not in en:
            miss_name.append(n)
        if f'{prefix}.{n}.description' not in en:
            miss_desc.append(n)
    print(f'--- {prefix}: {len(ordered)} content names')
    if miss_name:
        print(f'    .name MISSING ({len(miss_name)}): ' + ', '.join(miss_name))
    else:
        print('    .name: ALL OK')
    if miss_desc:
        print(f'    .description missing ({len(miss_desc)}): ' + ', '.join(miss_desc[:40]) + (' ...' if len(miss_desc) > 40 else ''))

# sector presets from dialogs-campaign
t = (ROOT/'src/game/mindustry/ui/dialogs-campaign.ts').read_text(encoding='utf-8', errors='replace')
presets = re.findall(r"name:\s*'([\w\-]+)'", t)
presets = [p for p in presets if p not in ('casual','easy','normal','hard','eradication')]
seen, ordered = set(), []
for p in presets:
    if p not in seen: seen.add(p); ordered.append(p)
miss = [p for p in ordered if f'sector.{p}.name' not in en and f'sector.{p}.name' not in glob]
print(f'--- sector presets: {len(ordered)} names, missing .name: {miss if miss else "ALL OK"}')
missc = [p for p in ordered if f'sector.{p}.credit' not in en and f'sector.{p}.credit' not in glob]
print(f'    .credit missing (en+global): {len(missc)} of {len(ordered)}: {missc[:35]}')
