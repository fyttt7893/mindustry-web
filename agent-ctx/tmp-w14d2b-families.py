#!/usr/bin/env python3
"""W14-D2b part 2: dynamic key-family verification."""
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

def check(family, names, prefix='', suffix=''):
    missing = []
    for n in sorted(set(names)):
        k = f'{prefix}{n}{suffix}'
        if k not in en:
            missing.append((k, k in glob, k in zh))
    status = 'ALL OK' if not missing else f'{len(missing)} MISSING'
    print(f'--- {family}: {len(set(names))} names, {status}')
    for k, ing, inz in missing:
        print(f'    MISSING {k}  (in global.properties: {ing}; in zh: {inz})')
    return missing

# 1. settings names
settings = set()
for f in SRC.rglob('*.ts'):
    t = f.read_text(encoding='utf-8', errors='replace')
    for m in re.finditer(r'\.(?:checkPref|sliderPref|textPref|checkPrefNum)\(\s*[\x27"]([a-zA-Z0-9\-_]+)[\x27"]', t):
        settings.add(m.group(1))
check('setting.<name>.name', settings, 'setting.', '.name')
check('setting.<name>.description', settings, 'setting.', '.description')

# 2. Gamemode names
gm = set()
for f in SRC.rglob('*.ts'):
    t = f.read_text(encoding='utf-8', errors='replace')
    for m in re.finditer(r'Gamemode\.([a-zA-Z]+)', t):
        gm.add(m.group(1))
check('mode.<n>.name', gm, 'mode.', '.name')

# 3. LCategory names (logic categories)
lc = set()
for f in SRC.rglob('*.ts'):
    t = f.read_text(encoding='utf-8', errors='replace')
    for m in re.finditer(r'LCategory\.([a-zA-Z]+)', t):
        lc.add(m.group(1))
check('lcategory.<n>', lc, 'lcategory.', '')
check('lcategory.<n>.description', lc, 'lcategory.', '.description')

# 4. link names (About dialog)
links = set()
for f in SRC.rglob('*.ts'):
    t = f.read_text(encoding='utf-8', errors='replace')
    for m in re.finditer(r"link:\s*\[?\s*'([a-zA-Z0-9\.\-]+)'", t):
        links.add(m.group(1))
    for m in re.finditer(r"name:\s*'(discord|reddit|github|changelog|dev-builds|trello|itch\.io|google-play|f-droid|wiki|suggestions|bug)'", t):
        links.add(m.group(1))
if links:
    check('link.<n>.description', links, 'link.', '.description')
    check('link.<n>.title', links, 'link.', '.title')
else:
    print('--- links: no names found by regex (manual)')

# 5. difficulty names
check('difficulty.<n>', ['casual','easy','normal','hard','eradication'], 'difficulty.', '')

# 6. threat names
check('threat.<n>', ['low','medium','high','extreme','eradication','unreasonable'], 'threat.', '')

# 7. toolmode (editor)
tm = set()
for f in SRC.rglob('*.ts'):
    t = f.read_text(encoding='utf-8', errors='replace')
    for m in re.finditer(r"toolmode\.([a-zA-Z]+)", t):
        pass
# manual: find editor tool mode names
for f in SRC.rglob('*.ts'):
    t = f.read_text(encoding='utf-8', errors='replace')
    for m in re.finditer(r"name:\s*'(zoom|pick|pencil|eraser|line|rect|fill|spray|replace|draw|rotation|terrain|enemy|friendly)'", t):
        tm.add(m.group(1))
if tm:
    check('toolmode.<n>', tm, 'toolmode.', '')

# 8. StatUnit ids (dialogs-info UNIT_META)
st = []
for f in [SRC/'mindustry/ui/dialogs-info.ts']:
    t = f.read_text(encoding='utf-8', errors='replace')
    m = re.search(r'UNIT_META[^{]*\{(.*?)\n\}', t, re.S)
    if m:
        for mm in re.finditer(r'^\s*([a-zA-Z]+):\s*\{', m.group(1), re.M):
            st.append(mm.group(1))
check('unit.<n> (StatUnit)', st, 'unit.', '')

# 9. Stat ids: from the Stat record in dialogs-info
stat_ids = set()
t = (SRC/'mindustry/ui/dialogs-info.ts').read_text(encoding='utf-8', errors='replace')
for m in re.finditer(r"Stat\.([a-zA-Z][a-zA-Z0-9]*)\s*=", t):
    stat_ids.add(m.group(1))
for m in re.finditer(r"'([a-z][a-zA-Z0-9]*)':\s*\[", t):
    stat_ids.add(m.group(1))
# generic: any identifier used as Stat.X in dialogs-info / production
for f in [SRC/'mindustry/ui/dialogs-info.ts', SRC/'mindustry/world/blocks/production.ts', SRC/'mindustry/ui/format.ts']:
    try: tt = f.read_text(encoding='utf-8', errors='replace')
    except: continue
    for m in re.finditer(r'Stat\.([a-zA-Z][a-zA-Z0-9]*)', tt):
        stat_ids.add(m.group(1))
check('stat.<n>', stat_ids, 'stat.', '')

# 10. StatCat ids
cats = set()
t = (SRC/'mindustry/ui/dialogs-info.ts').read_text(encoding='utf-8', errors='replace')
for m in re.finditer(r"StatCat\.([a-zA-Z]+)", t):
    cats.add(m.group(1))
check('category.<n>', cats, 'category.', '')
